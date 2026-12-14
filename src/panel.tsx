// A sidebar chat for Mistral Vibe. The panel draws the transcript and owns the session id; the
// worker runs `vibe -p … --output streaming` and posts each entry back (see src/worker.ts).
// No build step: save and Orca reloads the panel.
import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Heading,
  Markdown,
  plugin,
  read,
  Row,
  set,
  Spinner,
  Stack,
  Text,
  Textarea,
  update,
  type PanelContext
} from 'orca'
import type { ChatEntry } from './protocol'

/** The transcript, kept in the plugin's storage so it survives a panel or app restart. */
const messages = atom<ChatEntry[]>('messages', [], { persist: 'plugin' })
/** The Vibe session the next message continues. */
const sessionId = atom<string | null>('session', null, { persist: 'plugin' })
/** What the person typed but has not sent. */
const draft = atom('draft', '')
/** A turn is running: the worker said so, or we just started one. */
const busy = atom('busy', false)
/** Why the last attempt could not start. */
const failure = atom<string | null>('failure', null)

function append(entry: ChatEntry): void {
  update(messages, (list) => {
    const index = list.findIndex((item) => item.id === entry.id)
    if (index === -1) return [...list, entry]
    const next = list.slice()
    next[index] = entry
    return next
  })
}

function describe(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

async function send(): Promise<void> {
  const text = read(draft).trim()
  if (!text || read(busy)) return
  append({ id: `user-${Date.now()}`, kind: 'user', text })
  set(draft, '')
  set(failure, null)
  set(busy, true)
  try {
    const answer = await plugin.request('vibe.start', { text, sessionId: read(sessionId) })
    if (answer.sessionId) set(sessionId, answer.sessionId)
  } catch (error) {
    set(busy, false)
    set(failure, describe(error))
  }
}

async function stop(): Promise<void> {
  try {
    await plugin.request('vibe.cancel')
  } catch {
    // Nothing was running; the next status post settles the state.
  }
}

function newChat(): void {
  if (read(busy)) return
  set(messages, [])
  set(sessionId, null)
  set(draft, '')
  set(failure, null)
}

/** Runs once before the first render; what it pushes to `subscriptions` ends with the panel. */
export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    plugin.on('chat.entry', ({ entry }) => append(entry)),
    plugin.on('chat.status', ({ running, sessionId: next, error }) => {
      set(busy, running)
      if (next) set(sessionId, next)
      if (error) set(failure, error)
    })
  )
  void plugin.request('chat.snapshot').then((answer) => {
    set(busy, answer.running)
    if (answer.sessionId) set(sessionId, answer.sessionId)
  }, () => undefined)
}

function Line({ entry }: { entry: ChatEntry }) {
  if (entry.kind === 'user') return <Text weight="medium">{entry.text}</Text>
  if (entry.kind === 'assistant') return <Markdown content={entry.text} />
  if (entry.kind === 'tool') return <Text muted size="xs">{entry.text}</Text>
  return <Text muted size="xs" tone="warning">{entry.text}</Text>
}

export default function Panel() {
  const transcript = read(messages)
  const running = read(busy)
  const current = read(sessionId)
  const problem = read(failure)

  return (
    <Stack gap="sm">
      <Row justify="between" align="center">
        <Heading level={3}>Vibe</Heading>
        <Badge tone={running ? 'accent' : current ? 'success' : 'neutral'}>
          {running ? 'working' : current ? 'in a chat' : 'new chat'}
        </Badge>
      </Row>
      {problem ? (
        <Callout tone="danger" title="Vibe could not start">
          {problem}
        </Callout>
      ) : null}
      <Box direction="column" gap="sm" scroll="y">
        {transcript.length === 0 ? (
          <Text muted size="sm">
            Ask Vibe anything. It runs in the focused workspace with your Vibe config, and the
            conversation continues until you start a new chat.
          </Text>
        ) : (
          transcript.map((entry) => <Line key={entry.id} entry={entry} />)
        )}
        {running ? <Spinner label="Vibe is working" /> : null}
      </Box>
      <Textarea
        label="Message"
        labelHidden
        rows={3}
        value={read(draft)}
        placeholder="Ask Vibe…"
        disabled={running}
        onChange={(value: string) => set(draft, value)}
        onSubmit={() => void send()}
      />
      <Row gap="xs">
        <Button onPress={() => void send()} disabled={running}>
          Send
        </Button>
        <Button variant="ghost" onPress={() => void stop()} disabled={!running}>
          Stop
        </Button>
        <Button variant="ghost" onPress={newChat} disabled={running}>
          New chat
        </Button>
      </Row>
    </Stack>
  )
}
