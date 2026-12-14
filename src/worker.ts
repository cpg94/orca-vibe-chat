// The plugin's own worker. It runs the Vibe CLI the way `vibe -p` runs it (headless, streaming),
// keeps the session id so the next message continues the same conversation, and posts every
// entry Vibe emits to the open panels. A save restarts the worker, so nothing that must last
// lives in memory: the panel keeps the session id and the transcript in its persisted atoms.
import { spawn, type ChildProcess } from 'node:child_process'
import type { OrcaWorkerApi } from 'orca/worker'
import type { ChatEntry } from './protocol'

let child: ChildProcess | null = null
let sessionId: string | null = null
let cancelled = false
let stdoutBuffer = ''
let stderrTail = ''

async function setting(orca: OrcaWorkerApi, key: string): Promise<string> {
  try {
    const value = await orca.settings.get(key)
    return typeof value === 'string' ? value.trim() : ''
  } catch {
    return ''
  }
}

/** The focused workspace's folder, so Vibe sees the repo the person is looking at. */
async function focusedPath(orca: OrcaWorkerApi): Promise<string | null> {
  try {
    const context = await orca.host.call('workspace.readContext')
    const id = (context as { id?: string } | null)?.id
    if (!id) return null
    const listed = (await orca.host.call('workspace.list')) as {
      workspaces?: readonly { id: string; path: string }[]
    }
    const row = listed?.workspaces?.find((workspace) => workspace.id === id)
    return typeof row?.path === 'string' ? row.path : null
  } catch {
    return null
  }
}

function textOfContent(content: unknown): string {
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    if (block && typeof block === 'object' && (block as { type?: string }).type === 'text') {
      const text = String((block as { text?: unknown }).text ?? '').trim()
      if (text) parts.push(text)
    }
  }
  return parts.join('\n\n')
}

/** One journal entry as the panel wants it, or null when it is noise (hook chatter, user echo). */
function toEntry(raw: unknown): ChatEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const entry = raw as {
    id?: unknown
    type?: unknown
    role?: unknown
    message?: unknown
    content?: unknown
    detail?: { kind?: unknown; display?: Record<string, unknown> }
  }
  const id = String(entry.id ?? '')
  if (!id) return null

  if (entry.type === 'message') {
    if (entry.role === 'user') return null
    const text = textOfContent(entry.content)
    return text ? { id, kind: 'assistant', text } : null
  }
  if (entry.type === 'effect') {
    const display = entry.detail?.display ?? {}
    const line = display.settledMessage ?? display.summary ?? display.message
    return line ? { id, kind: 'tool', text: String(line) } : null
  }
  if (entry.type === 'notice') {
    const kind = String(entry.detail?.kind ?? '')
    if (kind.startsWith('hook_')) return null
    const text = String(entry.message ?? '').trim()
    return text ? { id, kind: 'note', text } : null
  }
  return null
}

export default function activate(orca: OrcaWorkerApi): void {
  const status = (running: boolean, error: string | null = null): void => {
    orca.panels.post('chat.status', { running, sessionId, error })
  }

  const consume = (line: string): void => {
    const trimmed = line.trim()
    if (!trimmed.startsWith('{')) return
    let raw: unknown
    try {
      raw = JSON.parse(trimmed)
    } catch {
      return
    }
    const fromEntry = (raw as { sessionId?: unknown }).sessionId
    if (typeof fromEntry === 'string' && fromEntry) sessionId = fromEntry
    const entry = toEntry(raw)
    if (entry) orca.panels.post('chat.entry', { entry })
  }

  orca.panels.handle('vibe.start', async ({ text, sessionId: previous }) => {
    if (child) throw Object.assign(new Error('Vibe is still working on the last message'), { code: 'busy' })
    if (previous !== undefined) sessionId = previous ?? null

    const command = (await setting(orca, 'binPath')) || 'vibe'
    const extra = (await setting(orca, 'extraArgs')).split(/\s+/).filter(Boolean)
    const cwd = await focusedPath(orca)
    const args = ['-p', text, '--output', 'streaming', ...extra]
    if (sessionId) args.push('--resume', sessionId)
    if (cwd) args.push('--workdir', cwd)

    cancelled = false
    stdoutBuffer = ''
    stderrTail = ''
    status(true)

    const proc = spawn(command, args, { cwd: cwd ?? undefined, stdio: ['ignore', 'pipe', 'pipe'] })
    child = proc

    proc.stdout?.setEncoding('utf8')
    proc.stdout?.on('data', (chunk: string) => {
      stdoutBuffer += chunk
      let index = stdoutBuffer.indexOf('\n')
      while (index >= 0) {
        consume(stdoutBuffer.slice(0, index))
        stdoutBuffer = stdoutBuffer.slice(index + 1)
        index = stdoutBuffer.indexOf('\n')
      }
    })
    proc.stderr?.setEncoding('utf8')
    proc.stderr?.on('data', (chunk: string) => {
      stderrTail = (stderrTail + chunk).slice(-2000)
    })
    proc.on('error', (failure: Error) => {
      if (child === proc) child = null
      status(
        false,
        `Could not run \`${command}\`: ${failure.message}. Set the Vibe executable in this plugin's settings, with an absolute path if \`vibe\` is not on Orca's PATH.`
      )
    })
    proc.on('close', (code: number | null) => {
      if (stdoutBuffer.trim()) consume(stdoutBuffer)
      stdoutBuffer = ''
      if (child === proc) child = null
      const failed = code !== 0 && !cancelled
      status(false, failed ? `vibe exited with code ${code}. ${stderrTail.trim()}`.trim() : null)
    })

    return { sessionId, cwd }
  })

  orca.panels.handle('vibe.cancel', async () => {
    const running = child
    if (!running) return { cancelled: false }
    cancelled = true
    running.kill('SIGTERM')
    return { cancelled: true }
  })

  orca.panels.handle('chat.snapshot', async () => ({ running: child !== null, sessionId }))
}

export function deactivate(): void {
  child?.kill('SIGTERM')
  child = null
}
