// Runs src/worker.ts's activate(orca) with the orca object Orca passes, over a mock host.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

test('reports an idle snapshot and cancels nothing when nothing runs', async () => {
  const host = mockHost()
  const worker = await mountWorker(main, { host })

  assert.deepEqual(await worker.request('chat.snapshot'), { running: false, sessionId: null })
  assert.deepEqual(await worker.request('vibe.cancel'), { cancelled: false })
  assert.deepEqual(worker.refusals, [])

  await worker.deactivate()
})
