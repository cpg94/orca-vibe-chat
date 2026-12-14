# Vibe Chat

A full-tab chat with [Mistral Vibe](https://docs.mistral.ai/vibe/code/overview) inside Orca, plus
the plugin worker that backs it.

Why a tab and not an agent pane: Orca gives Claude and Codex their own chat pane, but that is
built into the app. A plugin cannot contribute one — `contributes.agentHarnesses` is reserved, so
the agent pane, its status and its resume flow are Orca's own code. The widest surface a plugin
can take over is a **custom editor tab**, which is what this is: the whole editor area, not a
narrow sidebar, with the chat as the document.

## Opening it

- Tab bar **+** menu → **Vibe Chat** (or the command palette), which creates an untitled
  `.vibechat` file opened by this editor.
- Any existing `.vibechat` file opens in it by default.

## How it works

```
tab (src/chat.ts)                 worker (src/worker.ts)                CLI
  transcript + textarea   ──►    vibe.start: spawn ───────────►   vibe -p <text> \
  Enter/Shift+Enter              parse stdout lines                  --output streaming \
  transcript + session            chat.entry / chat.status           [--resume <session>] \
  in orca.storage                                                      [--workdir <workspace>]
```

- The worker keeps the Vibe **session id** and passes `--resume` on the next message, so a chat
  continues across turns; "New chat" drops it.
- `--workdir` is the focused workspace's folder, read with `workspace.readContext` +
  `workspace.list` (`workspace:read`).
- Vibe's journal entries become transcript lines: assistant text → rendered Markdown
  (`src/markdown.ts`, a small renderer, because a frame cannot import a library), tool effects →
  a quiet monospace line, hook chatter → dropped. An entry id seen twice replaces its line, so a
  settling entry never duplicates.
- No approval flags are passed: your `~/.vibe/config.toml` decides the model and the approval
  policy, exactly as for `vibe -p` in a terminal.

Capabilities: `storage:own` (transcript and session), `settings:own` (`binPath`, `extraArgs`),
`workspace:read` (the workspace folder). No network, no terminal access.

## Identity

`id` is `vibe-chat` and `publisher` is `cpg94`, so the install identity is `cpg94.vibe-chat`. Both
matter: an id starting with `orca-`, or a publisher that is not the repository owner, is reserved
for Orca's official catalog and refuses to install anywhere else. `publisher` is otherwise
deprecated — Orca derives it from the repository owner — so keep it equal to that owner or delete
it (deleting it needs Orca `>=1.4.246`, which this plugin already requires).

## Settings

| Key         | Default | Use                                                          |
| ----------- | ------- | ------------------------------------------------------------ |
| `binPath`   | `vibe`  | Absolute path if `vibe` is not on Orca's `PATH`               |
| `extraArgs` | —       | Extra flags on every turn, e.g. `--model mistral-medium-3.5`  |

## Verify

```sh
orca plugin validate .     # manifest, ids, capabilities
bun test dev/              # the Markdown renderer
bun run dev/smoke.ts       # two real turns against the CLI: streaming, --workdir, --resume
orca plugin test .         # src/worker.test.ts, on a machine whose Orca has the plugin service
```

**Not yet verified:** the tab's rendering. This machine runs Orca headless
(`installMode: unsupported-headless-serve`), which has no plugin service, and its artifact lacks
`resources/plugins/…`, so `orca plugin test`, `orca plugin check` and `orca plugin types` fail
here with `ERR_MODULE_NOT_FOUND`. Load it on a desktop Orca with `orca plugin dev watch .` — it
prints a PNG of the tab after each save — and approve the capability list Orca shows.

## Publish

There is no `publish` command: Git and `gh`, under your own identity.

```sh
gh repo create <owner>/orca-vibe-chat --public --source=. --push   # owner becomes the publisher
git tag -a v0.2.0 -m v0.2.0 && git push origin v0.2.0
gh repo edit <owner>/orca-vibe-chat --add-topic orca-plugin
orca plugin release-entry . --json        # the catalog entry, if it belongs in one
```

Then check `https://www.onorca.dev/plugins/<owner>/orca-vibe-chat`. Bump `version` in
`orca-plugin.json` for each release, and keep `orca plugin validate .` passing.
