# @toucan/ui

Toucan's v0.15 **Charcoal** UI, carried into the Toucan fork of OpenChamber.

- `src/components`, `src/data`, `src/lib`, `src/styles`, `src/types.ts` come
  from the Toucan desktop prototype and keep its design contract: flat neutral
  charcoal/paper surfaces, one selectable accent, 760 px composers, compact
  working presentation, static status shimmer, word-chunk streaming out of the
  bottom fade, queue/Steer/Pending/Stop, shared `DiffView`, resizable Sidebar
  and Summary, and live Statistics/Changes pages.
- `src/lib/bridge.ts` talks to a `window.toucanHost` host. The original Rust
  desktop host and this fork's OpenChamber gateway (`packages/web/src/toucan`)
  both implement that contract.
- `src/lib/opencode/discover.ts` merges workspaces already configured in
  OpenChamber/OpenCode into Toucan's project list.
- `VERSION` (`0.1.0`) is the Toucan UI version used by the gateway's
  `host.info`; the package version mirrors the OpenChamber monorepo.

The package is built through `packages/web` (Vite alias `@toucan/ui`), not as a
standalone app. Tests run with `bun run --cwd packages/toucan test`; type-check
with `bun run --cwd packages/toucan type-check`.

See the repository root [`TOUCAN.md`](../../TOUCAN.md) for architecture, run
instructions and verification.
