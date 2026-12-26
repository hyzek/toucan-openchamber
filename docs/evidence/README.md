# Toucan fork evidence

Provenance for the Toucan-on-OpenChamber captures in this folder.

- **Date:** 2026-12-26
- **Code:** worktree `feat/toucan-ui` of the fork
  [`hyzek/toucan-openchamber`](https://github.com/hyzek/toucan-openchamber)
  (upstream `e4c5101`, OpenChamber 2.12.0).
- **Runtime:** built server (`node packages/web/build/bin/cli.js serve --port 3901`
  from `packages/web`) with its bundled OpenCode server (`serve.mjs`, OpenCode
  2.6.7), temporary data directory, local loopback, no UI password for the
  captures.
- **Browser:** Playwright Chromium, 1440×920 viewport, device scale factor 1.
  Pointer parked away from controls and focus blurred before each capture.
- **Workspace:** a throwaway git repo at `C:\toucan-demo\garden-notes` with
  `README.md`, `greeting.txt` and `planting.md`. The browser context was seeded
  with OpenChamber's own workspace store (`projects` and `activeProjectId`) to
  verify the handoff from the classic UI. No personal paths or credentials
  appear in the captures.
- **Toucan UI version:** `0.1.0` Charcoal (`packages/toucan/VERSION`);
  **gateway:** `2.12.0`.

| File | Surface | Facts observed in the run |
| --- | --- | --- |
| [`01-toucan-home-dark.png`](01-toucan-home-dark.png) | Toucan Code Home (Dark) | Title `Toucan`, `data-host="gateway"`, 0 window controls, 0 resize handles; OpenChamber workspace `Garden notes` resolved as active (`C:\toucan-demo\garden-notes`, branch `main`); sidebar `rgb(31, 31, 31)`, main canvas `rgb(25, 25, 25)`; footer chip `OpenCode · Local v2.6.7`; no toast on first connect |
| [`02-toucan-thread-live-dark.png`](02-toucan-thread-live-dark.png) | Live read turn, expanded | Status sequence `Thinking` → `Working · Reading greeting.txt` → `Thinking`; finished `Worked for 3s · Read 1 file`; flat tool log `Read greeting.txt lines 1`; answer `hello from the fork`; real model/build footer |
| [`03-toucan-thread-changes-dark.png`](03-toucan-thread-changes-dark.png) | Live edit turn, expanded | Statuses included `Working · Reading planting.md`, `Working · Editing planting.md`, `Waiting for shell · git diff -- planting.md; git status --short`; finished `Worked for 10s · Edited 1 file +2 −1 · Ran 1 command · Read 2 files`; changed-files header `1 Changed file +2 −1`; Summary Changes `1 file +1 −0`; Summary Context `1.3%` / `12.6k` of 1M; OpenCode Go usage and 32 skills live |
| [`04-toucan-diff-dark.png`](04-toucan-diff-dark.png) | Inline diff inside the thread | `planting.md` opened; full-height wrapped diff shows lines 1–6 with the added `- [ ] Sunflowers`; no inner scroll; changed-files row expanded |
| [`05-toucan-changes-dark.png`](05-toucan-changes-dark.png) | Changes page | Heading `Changes`, session title/branch `main · 1 files +1 −0`; file nav `planting.md +1 −0`; diff panel shows the real session diff (`1 additions, 0 deletions`) |
| [`06-toucan-model-picker-dark.png`](06-toucan-model-picker-dark.png) | Model picker on Home | 430 px picker fits below the titlebar (`top: 48`, `height: 395`); live provider groups `Basalt`, `DeepSeek`, `OpenAI`, `OpenCode API`, `OpenCode Go`, `OpenRouter`, `Sable`, `Strata`; selected `DeepSeek V4.1 Flash 1214 · Max` |
| [`07-toucan-settings-dark.png`](07-toucan-settings-dark.png) | Settings sheet (Dark) | Build facts: `Version 0.1.0`, `Host OpenChamber gateway v2.12.0`, `Platform Win32`, `Local server OpenChamber 2.12.0 · OpenCode v2.6.7`, `Renderer React 19 · OpenChamber gateway`; footer `Toucan 0.1.0 · Charcoal`, `Live local OpenCode data` |
| [`08-toucan-settings-light.png`](08-toucan-settings-light.png) | Settings sheet (Light) | Light theme `paper` applies live; `--bg` `#f8f7f5`, sidebar `rgb(241, 240, 237)`; same gateway facts |
| [`09-toucan-server-popover-dark.png`](09-toucan-server-popover-dark.png) | Sidebar server popover | `OpenChamber gateway`, `OpenCode service ready behind the gateway`; Endpoint `http://127.0.0.1:3901`; Gateway `OpenChamber 2.12.0`; OpenCode `2.6.7`; process PID; Auth `Handled by the OpenChamber host`; Terminals `Persistent PTY` |
| [`10-toucan-statistics-live-dark.png`](10-toucan-statistics-live-dark.png) | Live Statistics page | No `DEMO DATA` tag; live 30-day OpenCode aggregates (`Sessions 166`, `Prompts 1,004`, `Tokens 13.4B`, `Cost $12.60`, `Active days 29`, `Longest streak 21`), 12 cards, daily activity bars, provider history and segmented controls |
| [`11-toucan-home-light.png`](11-toucan-home-light.png) | Toucan Code Home (Light) | Light paper theme, same `Garden notes` project, gradient-free flat surfaces, sidebar/ main colours from `--bg` / chrome tokens; live provider/model/effort in the composer |
| [`12-toucan-classic-fallback.png`](12-toucan-classic-fallback.png) | Classic OpenChamber UI at `/classic.html` | After dismissing the upstream first-run tour, the original OpenChamber light UI renders from the same server and data; kept as fallback and sign-in gate. Upstream optional account/source-control probes log 404/422 in this standalone build (not present on the Toucan surface) |

## Checks behind the captures

- `bun run type-check:toucan`, `bun run test:toucan` (10 files / 61 tests),
  `bunx vitest run src/toucan/gateway.test.ts` (17 tests),
  `bun run --cwd packages/web type-check:server`, `bunx tsc -b` in
  `packages/web`, and `bun run build:web` all passed before the captures.
- Live flows in the same built server: queue/Steer/Stop during a running shell
  turn (dev HMR iteration), MCP disable persistence (temporary project-scoped
  config, removed afterwards), protected-server password handoff on a second
  port with `--ui-password`, and the `/classic.html?next=/` bounce.
- Zero console errors, page errors or failed requests were recorded on the
  Toucan surface across Home, all Garden notes sessions, Changes, model picker,
  Settings (Dark/Light), server popover and Statistics.
- The full upstream `packages/web` suite is not green on this Windows host
  (808 of 967 files passed, 142 failed on platform-dependent server tests such
  as POSIX paths, missing `sleep` and EPERM cleanup). `bunx vitest run src`
  passed 21 of 22 files / 359 tests; the one failing file
  (`runtimeConfig.auth-isolation.test.ts`, 6 tests) spawns a bare `bun`
  executable that `spawnSync` cannot start from this Node process. The new
  gateway tests and the Toucan tests pass; no upstream server code was changed.

## Not captured

- A live permission approval card (mapped and unit-tested; not triggered).
- A successful live MCP enable against a valid external MCP server.
- Plan tasks from `todowrite` (tool unavailable in the test server's session).
- Electron, mobile, VS Code extension and mini-chat surfaces.
