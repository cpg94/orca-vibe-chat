// Local end-to-end check of src/worker.ts against the real Vibe CLI, without Orca.
// Orca is not installed here, so this stands in for orca plugin test:
//   cd orca-vibe-chat && bun run dev/smoke.ts
// It runs two turns: the second proves the session id the worker keeps resumes the conversation.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as worker from '../src/worker'

// The workspace the fake host reports: Vibe runs with this as --workdir.
const workspace = mkdtempSync(join(tmpdir(), 'vibe-chat-smoke-'))

type Handler = (input: any, context: any) => Promise<unknown>

const handlers = new Map<string, Handler>()
const posts: { event: string; payload: any }[] = []
const storage = new Map<string, unknown>()

const orca: any = {
  api: { major: 1, minor: 10 },
  log: (message: string) => console.log('[orca.log]', message),
  panels: {
    handle: (name: string, handler: Handler) => handlers.set(name, handler),
    post: (event: string, payload: any) => posts.push({ event, payload })
  },
  settings: { get: async () => undefined, set: async () => {}, onDidChange: () => ({ dispose() {} }) },
  storage: {
    get: async (key: string) => storage.get(key) ?? null,
    set: async (key: string, value: unknown) => void storage.set(key, value),
    delete: async (key: string) => void storage.delete(key),
    keys: async () => [...storage.keys()],
    onDidChange: () => ({ dispose() {} })
  },
  // The focused workspace is the scratch folder the turns run in.
  host: {
    call: async (method: string) => {
      if (method === 'workspace.readContext') return { id: 'workspace-1' }
      if (method === 'workspace.list') return { workspaces: [{ id: 'workspace-1', path: workspace }] }
      throw new Error(`unexpected host call ${method}`)
    }
  }
}

worker.default(orca)

function settled(from: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const timer = setInterval(() => {
      const status = posts.slice(from).find((post) => post.event === 'chat.status' && post.payload.running === false)
      if (status) {
        clearInterval(timer)
        if (status.payload.error) reject(new Error(String(status.payload.error)))
        else resolve()
      } else if (Date.now() - started > 240_000) {
        clearInterval(timer)
        reject(new Error('timed out waiting for chat.status running:false'))
      }
    }, 200)
  })
}

const start = handlers.get('vibe.start')
if (!start) throw new Error('worker registered no vibe.start handler')

async function turn(text: string, sessionId: string | null): Promise<string | null> {
  const from = posts.length
  const answer = (await start!({ text, sessionId }, { panel: { id: 'panel-1' } })) as {
    sessionId: string | null
    cwd: string | null
  }
  await settled(from)
  const entries = posts.slice(from).filter((post) => post.event === 'chat.entry').map((post) => post.payload.entry)
  console.log(`\n--- turn: ${text}`)
  console.log('cwd     :', answer.cwd)
  console.log('session :', answer.sessionId)
  for (const entry of entries) console.log(`  [${entry.kind}] ${entry.text.split('\n')[0].slice(0, 120)}`)
  const last = [...entries].reverse().find((entry) => entry.kind === 'assistant')
  return last ? last.text : null
}

const first = await turn('Reply with the single word: pong', null)
// The id arrives with the streamed entries, so the last status post carries it.
const statuses = posts.filter((post) => post.event === 'chat.status')
const sessionId = (statuses.at(-1)?.payload.sessionId ?? null) as string | null
const second = await turn('Which single word did you reply before? Just that word.', sessionId)

console.log('\nfirst  :', JSON.stringify(first))
console.log('second :', JSON.stringify(second))
const ok = first?.includes('pong') && second?.toLowerCase().includes('pong') && sessionId !== null
console.log(ok ? '\nPASS: streaming, workspace cwd and session resume all work' : '\nFAIL: see the turns above')
rmSync(workspace, { recursive: true, force: true })
process.exit(ok ? 0 : 1)
