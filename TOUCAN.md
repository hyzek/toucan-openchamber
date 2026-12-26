# Toucan on OpenChamber

This repository is the **Toucan fork of OpenChamber**:
[`hyzek/toucan-openchamber`](https://github.com/hyzek/toucan-openchamber), forked
from [`openchamber/openchamber`](https://github.com/openchamber/openchamber)
at `e4c5101` (OpenChamber 2.12.0, MIT).

The point of the fork is not to keep growing a hand-written OpenCode proxy next
to OpenChamber. It keeps **OpenChamber's server, runtimes and gateway** and
puts the **Toucan v0.15 Charcoal UI** on top as the primary surface. OpenChamber
still owns service discovery, credentials, the allowlisted proxy, the coalesced
event hub, configuration writes and the classic UI; Toucan owns the shell,
composer, thread, Summary, pages and Charcoal design rules.

![Toucan Home through the OpenChamber gateway](docs/evidence/01-toucan-home-dark.png)

## Topology

```text
Browser / desktop webview
  Toucan Charcoal UI (`@toucan/ui`, packages/toucan)
        │  window.toucanHost.call(...) / .on(...)
        ▼
  Toucan gateway host (packages/web/src/toucan/gateway.ts, install.ts)
        │  runtimeFetch + OpenChamber URL resolver
        │  /api/global/event/ws (heartbeat, cursor replay, upstream-unavailable)
        ▼
  OpenChamber server (packages/web/server → build/server)
        │  auth gate, proxy, directory trust, config layer, git runtime
        ▼
  OpenCode v2 service (managed bundled server or shared/local service)
```

- **`/`** serves the Toucan UI.
- **`/classic.html`** keeps the original OpenChamber UI, including its PWA
  service worker and the password/passkey/account sign-in screen.
- **`/mobile.html`** and **`/mini-chat.html`** remain OpenChamber's entries.
- OpenChamber's `packages/ui` is untouched. Toucan's source lives in
  `packages/toucan`; the gateway adapter lives in `packages/web/src/toucan`.

### Sign-in handoff

When the gateway requires a UI session, Toucan redirects to
`/classic.html?next=/…`, lets OpenChamber's existing auth gate handle password,
passkey and account sign-in, then returns to the Toucan surface automatically.
No auth UI was invented in the Charcoal layer.

## What moved from `toucan-desktop`

The complete v0.15 Charcoal frontend was carried over (`packages/toucan/src`):
LiveStudio and demo App, Sidebar, Titlebar, AppMenu, Composer, ModelPicker,
ContextMeter, Thread, DiffView, AskUserCard, SummaryPanel, CommandPalette,
SettingsSheet, NewProjectDialog, ServerPopover, Toasts, BrandMark, RichText,
Statistics, Changes, Under construction pages, the five scripted demo scenarios,
the Live demo chat, bundled fonts and the five stylesheets. Its 56 existing
Vitest tests were carried over unchanged.

Small, deliberate adaptations for the fork:

| Area | Change |
| --- | --- |
| Host capability | `window.toucanHost` may declare `surface: 'gateway'` and `windowControls: false`; native window controls, resize handles and titlebar drag are hidden when no desktop window exists |
| Workspace discovery | `opencode.projects.discover` reads OpenChamber's configured workspace list (`localStorage` `projects` / `activeProjectId`) and resolves each through the gateway; on a fresh origin it falls back to up to eight recent git workspaces from `/api/project` |
| Projects | Discovered workspaces keep OpenChamber's label and active workspace, merge by canonical path with existing Toucan projects, and carry real branch/worktree data from OpenChamber's `/api/git/worktrees` |
| Live ordering | Newest live sessions sort first so a new chat lands at the top of Chats |
| Copy | Server popover, Settings build facts, MCP note, add-project copy and command-palette detail describe the OpenChamber gateway honestly rather than the Rust host |
| Events | The gateway host batches raw wire events (~16 ms), tracks the OpenChamber cursor, and surfaces `ready` / `unavailable` / `reconnecting` without firing a fake "reconnected" on the first connect |

The old Rust host is not required. The desktop-only `toucan-desktop` repo is
still the upstream source of the UI; this fork is the integration target.

## Gateway host (`packages/web/src/toucan/gateway.ts`)

`createGatewayHost()` implements the same typed `window.toucanHost` contract the
Toucan UI already used:

- **Catalog:** `/api/model`, `/api/provider`, `/api/model/default`, `/api/agent`,
  `/api/command`, `/api/skill`, `/api/config`, `/api/mcp`,
  `/api/experimental/usage/limits` — sanitized in the browser bridge so
  provider settings, headers, API keys, raw config documents and skill bodies
  never reach the Charcoal UI.
- **Projects/worktrees:** `/api/location`, `/api/vcs`, `/api/project`,
  `/api/git/worktrees` (OpenChamber git runtime; prunable checkouts are
  filtered), `/api/worktree`.
- **Sessions:** paginated `/api/session` and `/api/session/:id/message`, plus
  create/update/delete, prompt, command, shell, interrupt, agent/model/move.
- **Inbox/approvals:** `/inbox` list/cancel/delivery, forms, permission replies,
  diff, and `/api/experimental/session/:id/context/usage`.
- **MCP:** runtime `POST /api/experimental/mcp/:name/connect|disconnect`, with
  persistence through OpenChamber's config layer
  (`PATCH /api/config/mcp/:name` with `{ disabled }`). Persistence is attempted
  before the runtime call so a slow or failed connect does not lose the choice.
- **Statistics:** `/api/experimental/session/stats`.
- **Status:** `/health` + `/api/info` + `/api/system/info`. Connected requires
  an OpenCode service version and a healthy, ready gateway. The popover shows
  endpoint, gateway version, OpenCode version/PID, auth owner and capabilities;
  the Rust password path is not referenced in gateway mode.
- **Events:** `/api/global/event/ws?heartbeat=15000&scopedGaps=1` with
  `lastEventId` cursor replay. `ready`, `event`, `error`,
  `backpressure` and `upstream-unavailable` frames map to Toucan's
  `opencode:connection` / `opencode:events` events.
- **Errors:** HTTP failures become safe `opencode_*` errors with a 400-char
  message cap; unsupported methods throw `Unknown host method`.

The production transport uses OpenChamber's own `runtimeFetch`, runtime URL
resolver and `openRuntimeWebSocket`, so cookies, URL auth tokens, remote runtime
configuration and the realtime proxy keep working.

## Build and run

From this repository root (verified with Bun 1.3.11, Node 26.4.0,
`opencode` CLI installed):

```powershell
bun install --frozen-lockfile
bun run build:web
node packages/web/build/bin/cli.js serve --port 3000 --foreground
# open http://127.0.0.1:3000/            → Toucan
# open http://127.0.0.1:3000/classic.html → classic OpenChamber UI
```

- `bun run build:web` builds the server and the Vite bundle. `packages/web/dist`
  contains `index.html` (Toucan), `classic.html`, `mobile.html`,
  `mini-chat.html` and hashed assets.
- To keep test data away from your real config, set
  `OPENCHAMBER_DATA_DIR` to a temporary directory before serving.
- `--ui-password <password>` works: Toucan hands off to the classic sign-in
  gate and returns after login.
- `bun run --cwd packages/web dev` / Vite HMR still works with
  `OPENCHAMBER_PORT=3001 OPENCHAMBER_ALLOW_DEV_ORIGINS=1 bun run dev:web:server`
  for the API side.

## Verification

Run on 2026-12-26 from the `feat/toucan-ui` worktree in
`C:/Users/admin/source/repos/toucan-openchamber-toucan-ui`:

| Check | Result |
| --- | --- |
| `bun run type-check:toucan` | pass |
| `bun run test:toucan` | 10 files, 61 tests pass (56 carried-over + 5 project-discovery tests) |
| `bun run --cwd packages/web type-check:server` | pass |
| `bunx tsc -b` in `packages/web` | pass |
| `bunx vitest run src/toucan/gateway.test.ts` | 17 tests pass |
| `bunx vitest run src` in `packages/web` | 21 of 22 files pass (359 tests); only `runtimeConfig.auth-isolation.test.ts` (6 tests) fails because it spawns a bare `bun` executable, which `spawnSync` cannot launch from this Windows Node process — an environment limitation, not gateway code |
| `bun run --cwd packages/web test` (full upstream web suite) | not green on this Windows host: 808 files / 17,337 tests passed, 142 files / 666 tests failed, 17 skipped; the failures are upstream platform-dependent server tests (POSIX paths, missing `sleep`, `CLAUDE_CONFIG_DIR`, EPERM cleanup), not the Toucan gateway tests |
| `bun run --cwd packages/web lint` | pass |
| `bun run build:web` | pass — server + Vite bundle + service worker |
| Built server smoke (`node packages/web/build/bin/cli.js serve --port 3901`) | bundled OpenCode server ready; `/` returns Toucan, `/classic.html` returns OpenChamber |
| Live browser run (Playwright Chromium 1440×920, zero console/page errors on Toucan) | projects/sessions loaded through the gateway; Home, thread, tool log, inline diff, Changes page, model picker, Settings (Dark/Light), server popover and live Statistics verified |
| Live read turn | `Read greeting.txt and reply with its exact contents.` → statuses `Thinking` → `Working · Reading greeting.txt` → `Thinking` → `Worked for 3s · Read 1 file` + `hello from the fork` |
| Live edit turn | `Append …` → `Working · Editing planting.md` → `Waiting for shell · git diff -- planting.md; git status --short` → `Worked for 10s · Edited 1 file +2 −1 · Ran 1 command · Read 2 files`; `1 Changed file +2 −1`, inline diff, Changes page `1 files +1 −0` |
| Live queue/Steer/Stop (dev HMR run) | `Add follow-up…`, queue row, Steer → dimmed Pending bubble → processed; Stop square → `Failed · Step interrupted` |
| Live MCP toggle | temporary project-scoped MCP config created, row shown as `local · pending`, disabled → toast `toucan-probe MCP disabled`, row `disabled`, `.opencode/opencode.json` gained `"disabled": true` |
| Protected-server sign-in handoff | `--ui-password testpass` on port 3902 → `/classic.html?next=%2F` login → returned to `/` (`Toucan`, `gateway`, `OpenCode · Local v2.6.7`) |
| Classic fallback | `/classic.html` renders upstream OpenChamber UI after first-run tour Skip; `/classic.html?next=/` bounces to Toucan when auth is disabled |
| Evidence | 12 PNGs in [`docs/evidence/`](docs/evidence/README.md) |

Live checks used the built server with its bundled OpenCode server and a
throwaway workspace at `C:\toucan-demo\garden-notes` (no personal paths in
captures). The Statistics screenshot shows live aggregates from the local
OpenCode history; the usage/cost numbers are real local values, not fixtures.

### Not exercised live

- A permission approval card triggered by a real tool call (forms/permission
  routes are mapped and unit-tested; the build agent auto-approved in this
  environment).
- A successful MCP *enable* against a valid MCP server. The disable path was
  exercised live; enabling an invalid `node -e` probe caused OpenCode's connect
  call to stall and was cleaned up. Unit tests cover persist-first order and the
  runtime-warning path.
- Plan from `todowrite`: the installed OpenCode build did not expose a
  `todowrite` tool in this session, so the Plan section honestly stayed empty.
- OpenChamber's full web suite is not green on this Windows host (808/967
  files passed; failures are platform-dependent upstream server tests). The
  server, UI, VS Code and Electron suites were not fully triaged or verified
  here, and Electron packaging, mobile, VS Code extension and mini-chat
  surfaces were not exercised. They still build from the untouched upstream
  packages; only the web root and classic fallback were exercised.

### Known limits

- The four Toucan sidebar pages that were under construction in v0.15
  (Issues & PRs, Scheduled tasks, Archive, Integrations) remain under
  construction in this pass; OpenChamber's full surfaces for those features are
  available in `/classic.html`.
- The classic OpenChamber UI logs upstream optional account/source-control
  probe failures (404/422) in this standalone build; the Toucan surface logs
  zero console errors in the verified flows.
- Grip drag reorder is intentionally static in live mode (OpenCode's inbox has
  no reorder route).

## Attribution

OpenChamber is MIT-licensed; its `LICENSE` and copyright notice are preserved
at the repository root. Toucan's Charcoal UI originates from the
`toucan-desktop` project; its fonts are bundled from Fontsource (SIL OFL) and
icons from Lucide (ISC).
