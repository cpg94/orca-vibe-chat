// `orca plugin test .` runs this in Node with the same runtime and checks Orca uses.
import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'

const calls: unknown[] = []

test('sends the draft and draws what the worker posts', async () => {
  const host = mockHost({
    requests: {
      'chat.snapshot': () => ({ running: false, sessionId: null }),
      'vibe.start': (input: { text: string }) => {
        calls.push(input)
        return { sessionId: 'session-1', cwd: '/tmp/project' }
      },
      'vibe.cancel': () => ({ cancelled: true })
    }
  })
  const view = await mount(panel, { host })

  await view.type({ label: 'Message' }, 'say pong', { submit: true })
  assert.equal(calls.length, 1)
  assert.equal((calls[0] as { text: string }).text, 'say pong')

  // The worker streams the answer back as a post, not as a request's answer.
  await view.post('chat.entry', { entry: { id: 'a-1', kind: 'assistant', text: 'pong' } })
  assert.ok(JSON.stringify(view.tree()).includes('pong'))

  // Vibe re-emits an entry as it settles: the same id replaces the text, never duplicates it.
  await view.post('chat.entry', { entry: { id: 'a-1', kind: 'assistant', text: 'pong, twice' } })
  await view.post('chat.entry', { entry: { id: 'e-1', kind: 'tool', text: 'bash: ls -1' } })
  const tree = JSON.stringify(view.tree())
  assert.ok(tree.includes('pong, twice'))
  assert.equal(tree.includes('"pong"'), false)

  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})
