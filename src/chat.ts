// The editor entry: a full-tab Vibe chat, the shape Claude gets as its own pane in Orca.
// Orca opens it for any `.vibechat` file (`contributes.customEditors`) and the tab bar's + menu
// creates one (`contributes.newFiles`). The conversation is driven by src/worker.ts, which runs
// `vibe -p … --output streaming`; this file only draws and forwards.
import { renderMarkdown } from './markdown'
import type { ChatEntry } from './protocol'

type Disposable = { dispose(): void }

type FrameBridge = {
  plugin: {
    request(name: string, input?: unknown): Promise<unknown>
    on(event: string, handler: (payload: any) => void): Disposable
  }
  storage: {
    get(key: string): Promise<unknown>
    set(key: string, value: unknown): Promise<void>
  }
}

const bridge = (globalThis as { orca?: FrameBridge }).orca
if (!bridge) throw new Error('this file runs as a custom editor')

const MAX_KEPT = 400

const style = document.createElement('style')
style.textContent = `
  .vibe { display:flex; flex-direction:column; height:100vh;
    color:var(--orca-foreground); background:var(--orca-background);
    font:13px/1.55 ui-sans-serif,system-ui,sans-serif; }
  .vibe header { display:flex; align-items:center; gap:8px; padding:8px 12px;
    border-bottom:1px solid var(--orca-muted); }
  .vibe header .title { font-weight:600; }
  .vibe header .status { font-size:11px; color:var(--orca-muted-foreground); }
  .vibe header .grow { flex:1; }
  .vibe main { flex:1; overflow-y:auto; padding:12px; display:flex; flex-direction:column; gap:10px; }
  .vibe main .empty { color:var(--orca-muted-foreground); margin:0; }
  .vibe .turn { border-radius:6px; padding:8px 10px; }
  .vibe .turn.user { background:var(--orca-card); border:1px solid var(--orca-muted);
    white-space:pre-wrap; align-self:flex-end; max-width:85%; }
  .vibe .turn.assistant { max-width:100%; }
  .vibe .turn.note { color:var(--orca-muted-foreground); font-size:11px; padding:0 10px; }
  .vibe .turn.tool { color:var(--orca-muted-foreground); font-size:11px; padding:0 10px;
    font-family:ui-monospace,monospace; }
  .vibe .turn.assistant p, .vibe .turn.assistant ul, .vibe .turn.assistant ol { margin:0 0 8px; }
  .vibe .turn.assistant > :last-child { margin-bottom:0; }
  .vibe .turn.assistant h3,.vibe .turn.assistant h4,.vibe .turn.assistant h5 { margin:10px 0 6px; font-size:13px; }
  .vibe .turn.assistant code { background:var(--orca-card); border-radius:4px; padding:1px 4px;
    font-family:ui-monospace,monospace; font-size:12px; }
  .vibe .turn.assistant pre.code { margin:0 0 8px; padding:8px 10px; overflow-x:auto;
    background:var(--orca-card); border:1px solid var(--orca-muted); border-radius:6px; }
  .vibe .turn.assistant pre.code code { background:none; padding:0; }
  .vibe .turn.assistant ul, .vibe .turn.assistant ol { padding-left:20px; }
  .vibe .turn.assistant a { color:var(--orca-primary); }
  .vibe footer { border-top:1px solid var(--orca-muted); padding:8px 12px; display:flex;
    flex-direction:column; gap:6px; }
  .vibe footer .row { display:flex; align-items:center; gap:8px; }
  .vibe footer .hint { color:var(--orca-muted-foreground); font-size:11px; flex:1;
    overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .vibe textarea { box-sizing:border-box; width:100%; resize:vertical; min-height:56px;
    padding:8px 10px; border-radius:6px; border:1px solid var(--orca-muted);
    color:var(--orca-foreground); background:var(--orca-card);
    font:13px/1.5 ui-sans-serif,system-ui,sans-serif; }
  .vibe textarea:focus { outline:2px solid var(--orca-primary); outline-offset:-1px; }
  .vibe button { font:inherit; padding:4px 10px; border-radius:6px; cursor:pointer;
    border:1px solid var(--orca-muted); background:var(--orca-card); color:var(--orca-foreground); }
  .vibe button.primary { background:var(--orca-primary); color:var(--orca-primary-foreground);
    border-color:var(--orca-primary); }
  .vibe button:disabled { opacity:0.5; cursor:default; }
  .vibe .error { color:var(--orca-foreground); background:var(--orca-card);
    border:1px solid var(--orca-muted); border-left:3px solid var(--orca-primary);
    border-radius:6px; padding:6px 10px; font-size:12px; }
`

const root = document.createElement('div')
root.className = 'vibe'
root.innerHTML = `
  <header>
    <span class="title">Vibe</span>
    <span class="status" data-role="status">new chat</span>
    <span class="grow"></span>
    <button data-action="stop">Stop</button>
    <button data-action="new">New chat</button>
  </header>
  <main data-role="transcript">
    <p class="empty">Ask Vibe anything. It runs in this workspace with your Vibe config, and the
conversation continues until you start a new chat.</p>
  </main>
  <footer>
    <div class="error" data-role="error" hidden></div>
    <textarea data-role="input" rows="3"
      placeholder="Ask Vibe… (Enter sends, Shift+Enter for a new line)"></textarea>
    <div class="row">
      <button class="primary" data-action="send">Send</button>
      <span class="hint" data-role="hint"></span>
    </div>
  </footer>
`

document.head.append(style)
document.body.style.margin = '0'
document.body.append(root)

const query = <T extends HTMLElement>(role: string): T => {
  const element = root.querySelector<T>(`[data-role="${role}"]`)
  if (!element) throw new Error(`missing ${role}`)
  return element
}

const transcript = query<HTMLElement>('transcript')
const input = query<HTMLTextAreaElement>('input')
const status = query<HTMLElement>('status')
const hint = query<HTMLElement>('hint')
const errorBox = query<HTMLElement>('error')
const sendButton = query<HTMLButtonElement>('send')
const stopButton = query<HTMLButtonElement>('stop')

let messages: ChatEntry[] = []
let sessionId: string | null = null
let running = false

function paintStatus(): void {
  status.textContent = running ? 'working' : sessionId ? 'in a chat' : 'new chat'
  sendButton.disabled = running
  stopButton.disabled = !running
  input.disabled = running
  hint.textContent = sessionId ? `session ${sessionId.slice(0, 8)}` : 'a new Vibe session'
  if (!running) input.focus()
}

function persist(): void {
  void bridge.storage.set('messages', messages.slice(-MAX_KEPT))
  void bridge.storage.set('session', sessionId)
}

function line(entry: ChatEntry): HTMLElement {
  const element = document.createElement('div')
  element.className = `turn ${entry.kind}`
  if (entry.kind === 'assistant') element.innerHTML = renderMarkdown(entry.text)
  else element.textContent = entry.text
  return element
}

function render(): void {
  transcript.textContent = ''
  if (messages.length === 0) {
    const empty = document.createElement('p')
    empty.className = 'empty'
    empty.textContent =
      'Ask Vibe anything. It runs in this workspace with your Vibe config, and the conversation ' +
      'continues until you start a new chat.'
    transcript.append(empty)
    return
  }
  for (const entry of messages) transcript.append(line(entry))
  transcript.scrollTop = transcript.scrollHeight
}

function append(entry: ChatEntry): void {
  const index = messages.findIndex((item) => item.id === entry.id)
  if (index === -1) messages.push(entry)
  else messages[index] = entry
  persist()
  render()
}

function setRunning(next: boolean, problem?: string | null): void {
  running = next
  errorBox.hidden = !problem
  errorBox.textContent = problem ?? ''
  paintStatus()
}

async function send(): Promise<void> {
  const text = input.value.trim()
  if (!text || running) return
  append({ id: `user-${Date.now()}`, kind: 'user', text })
  input.value = ''
  setRunning(true, null)
  try {
    const answer = (await bridge.plugin.request('vibe.start', { text, sessionId })) as {
      sessionId?: string | null
    }
    if (answer?.sessionId) {
      sessionId = answer.sessionId
      persist()
      paintStatus()
    }
  } catch (failure) {
    setRunning(false, failure instanceof Error ? failure.message : String(failure))
  }
}

sendButton.addEventListener('click', () => void send())
stopButton.addEventListener('click', () => void bridge.plugin.request('vibe.cancel'))
query<HTMLButtonElement>('new').addEventListener('click', () => {
  if (running) return
  messages = []
  sessionId = null
  persist()
  render()
  paintStatus()
})
input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    void send()
  }
})

bridge.plugin.on('chat.entry', (payload: { entry: ChatEntry }) => append(payload.entry))
bridge.plugin.on(
  'chat.status',
  (payload: { running: boolean; sessionId: string | null; error?: string | null }) => {
    if (payload.sessionId) sessionId = payload.sessionId
    persist()
    setRunning(payload.running, payload.error ?? null)
  }
)

const storedMessages = await bridge.storage.get('messages')
if (Array.isArray(storedMessages)) messages = storedMessages as ChatEntry[]
const storedSession = await bridge.storage.get('session')
if (typeof storedSession === 'string') sessionId = storedSession
render()
paintStatus()

const snapshot = (await bridge.plugin.request('chat.snapshot').catch(() => null)) as {
  running?: boolean
  sessionId?: string | null
} | null
if (snapshot?.sessionId) sessionId = snapshot.sessionId
setRunning(snapshot?.running ?? false, null)
