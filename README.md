# Vibe Chat

A right-sidebar Orca panel that chats with [Mistral Vibe](https://docs.mistral.ai/vibe/code/overview),
plus the plugin worker that backs it.

Why it exists: Orca ships a chat-style pane for Claude and Codex, but launches Vibe as a bare
CLI terminal. This panel gives Vibe the same shape as the other agents.

## How it works

```
panel (src/panel.tsx)            worker (src/worker.ts)                CLI
  textarea + transcript   ──►   vibe.start: spawn ────────────►   vibe -p <text> \
  persisted atoms               parse stdout lines                    --output streaming \
  (messages, session)     ◄──   chat.entry / chat.status              [--resume <session>] \
                                                                      [--workdir <workspace>]
```

- The worker keeps the Vibe **session id** and passes `--resume` on the next message, so a chat
  continues across turns; "New chat" drops it.
- `--workdir` is the focused workspace's folder, read with `workspace.readContext` +
  `workspace.list` (`workspace:read`).
- Vibe's journal entries are mapped to panel lines: assistant text → `Markdown`, tool effects →
  a quiet line, hook chatter → dropped. An entry id seen twice replaces its line, so a settling
  entry never duplicates.
- No approval flags are passed: your `~/.vibe/config.toml` decides the model and the approval
  policy, exactly as for `vibe -p` in a terminal.

Capabilities: `storage:own` (transcript and session in the plugin store), `settings:own`
(`binPath`, `extraArgs`), `workspace:read` (the workspace folder). No network, no terminal.

## Identity

`id` is `vibe-chat` and `publisher` is `cpg94`, so the install identity is `cpg94.vibe-chat`. Both
matter: an id starting with `orca-`, or a publisher that is not the repository owner, is reserved
for Orca's official catalog and refuses to install anywhere else. `publisher` is otherwise
deprecated — Orca derives it from the repository owner — so keep it equal to that owner or delete
it (deleting it needs Orca `>=1.4.246`, which this plugin already requires).

## Settings

| Key        | Default | Use                                                        |
| ---------- | ------- | ---------------------------------------------------------- |
| `binPath`  | `vibe`  | Absolute path if `vibe` is not on Orca's `PATH`            |
| `extraArgs`| —       | Extra flags on every turn, e.g. `--model mistral-medium-3.5` |

## Status

- `orca plugin validate .` → ok.
- The worker was checked end to end against the real CLI (`bun run dev/smoke.ts`): streaming
  parse, workspace `--workdir`, and session resume across two turns.

**Not yet verified:** the panel's rendering, because this machine runs Orca headless
(`orca-serve`, `installMode: unsupported-headless-serve`), which has no plugin service — and the
headless artifact also lacks `resources/plugins/…`, so `orca plugin test`, `plugin check` and
`plugin types` fail here with `ERR_MODULE_NOT_FOUND`. Run those on a machine with the Orca
desktop app:

```sh
orca plugin validate .
orca plugin test .        # src/panel.test.tsx, src/worker.test.ts
orca plugin check .       # renders the panel per src/panel.check.ts scenario
orca plugin dev load .    # then approve the capability list Orca prints
orca plugin dev watch .   # logs, reloads and a PNG per save
```

`dev load` prints the access the plugin asks for and the `--approve <fingerprint>` command; the
plugin only loads once a person approves it.

## Develop

```sh
orca plugin validate .
bun run dev/smoke.ts   # two real turns against vibe, no Orca needed
```

## Publish

There is no `publish` command: Git and `gh`, under your own identity.

```sh
gh repo create <owner>/orca-vibe-chat --public --source=. --push   # owner becomes the publisher
git tag -a v0.1.0 -m v0.1.0 && git push origin v0.1.0
gh repo edit <owner>/orca-vibe-chat --add-topic orca-plugin
orca plugin release-entry . --json        # the catalog entry, if it belongs in one
```

Then check `https://www.onorca.dev/plugins/<owner>/orca-vibe-chat`. Bump `version` in
`orca-plugin.json` for each release, and keep `orca plugin validate .` passing.
