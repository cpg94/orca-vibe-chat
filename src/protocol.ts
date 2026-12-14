// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
export {}

/** One line of the conversation the panel draws. */
export type ChatEntry = {
  /** Unique per entry: a repeated id replaces the earlier text (Vibe re-emits an entry as it settles). */
  id: string
  kind: 'user' | 'assistant' | 'tool' | 'note'
  text: string
}

declare module 'orca' {
  interface PluginRequests {
    /** Starts one Vibe turn; answers as soon as the CLI is running, not when it finishes. */
    'vibe.start': {
      input: { text: string; sessionId?: string | null }
      output: { sessionId: string | null; cwd: string | null }
    }
    /** Stops the running turn, if any. */
    'vibe.cancel': { output: { cancelled: boolean } }
    /** What the worker holds now, for a panel that just opened. */
    'chat.snapshot': { output: { running: boolean; sessionId: string | null } }
  }
  interface PluginPanelEvents {
    /** A conversation entry, posted to every open panel. */
    'chat.entry': { entry: ChatEntry }
    /** The turn started or ended; `error` is set when the CLI died. */
    'chat.status': { running: boolean; sessionId: string | null; error?: string | null }
  }
}
