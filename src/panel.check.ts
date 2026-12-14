// `orca plugin check` renders the panel once per scenario, each with the worker on a fresh
// host. Seed the transcript (the persisted atoms) so check shows more than the empty state.
import { defineCheck } from 'orca/testing'

export default defineCheck({
  fresh: {},
  conversation: {
    storage: {
      messages: [
        { id: 'user-1', kind: 'user', text: 'How many files are in this folder?' },
        { id: 'tool-1', kind: 'tool', text: 'bash: ls -1' },
        { id: 'a-1', kind: 'assistant', text: 'Four files:\n\n```\nalpha.txt\nbeta.md\n```' }
      ],
      session: 'session-1'
    }
  },
  failed: {
    storage: { messages: [], session: null },
    results: {
      'workspace.readContext': null
    }
  }
})
