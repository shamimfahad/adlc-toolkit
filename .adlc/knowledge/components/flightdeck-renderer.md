# Component — flightdeck renderer (A2UI builder, processor, mapper)

| Field | Value |
|---|---|
| Path | `core/extras/claude/mods/adlc-flightdeck/hooks/{surfaces.ts,a2ui.ts,mapper.tsx,aside.ts,theme.ts}` |
| Status | in use from mod 0.12.0 |
| Owner | flightdeck mod |
| Touched by | REQ-004 |

The flightdeck mod's drawing path for the `band`, `gate:<REQ>` and `phase:<REQ>:<n>` surfaces, from mod 0.12.0. The decision is [[architecture/adr-005-mod-a2ui-mapper|ADR-005]]; the rules it mirrors are in [[knowledge/components/adlc-ui]].

## How it fits

```mermaid
flowchart LR
  M[model.ts + evidence readers] --> B[surfaces.ts builder]
  B -->|A2UI messages, in memory| P[a2ui.ts processor]
  P -->|surface state| X[mapper.tsx · 19 adapters]
  R[register.tsx] -->|ctx: closures, chrome| X
  X --> E[engine elements]
  F[(REQ/ui/aside.json)] --> A[aside.ts checkAside]
  A --> B
```

| Module | Job |
|---|---|
| `surfaces.ts` | Pure builder: model → `createSurface` / `updateComponents` / `updateDataModel` messages per render. Lays out rows and counts them. Caps a note's DiagramBlock and KeyValue at 8 rows. Prefixes a note's ids with `aside-`, except `root`. |
| `a2ui.ts` | Pure processor `apply(state, message)`: four message kinds plus `{ "@path" }` bindings, in prototype-free maps written with `defineProperty`. |
| `mapper.tsx` | `mapSurface(surface, els, ctx)`: one adapter per catalog component; actions are data and the closures come from `ctx`. Unknown components draw nothing and are counted. |
| `aside.ts` | Pure, Node-importable rules for Claude's note: surface id, gate stamp, `adlc_modelAllowed`, 12 components / 4096 bytes, Callout needs a FileLink, `openFile` only, the repo-relative path rule (stricter than the CLI: no backticks). |
| `theme.ts` | Leaf module for the palette, so the mapper never imports the builder. |
| `model.ts` | `bandState()` (plan v1.17 §3 precedence) and the pure `scanQueue` rescan queue. |

## Things to know

- **Parity is the contract.** 67 `drawn()` trees from 0.11.0 in `tests/golden/` must stay byte-identical ([[knowledge/gotchas#^g19|G19]]); `buttons.json` lists every pressable key, and every one is pressed in a test.
- **The note is mapped with `ref` only**, never the page's full ctx, so nothing in it can answer the gate ([[knowledge/lessons#^L-REQ-004-4|L-REQ-004-4]]). It draws below the evidence and above the options, under a dim `Claude's note` label, at max height only (m11 is open).
- **Two chrome slots live outside the surface.** `ctx.chrome('top' | 'open')` hands the GateCard adapter rows that `register.tsx` draws, and the builder counts them by `topRows`/`openRow`. ADR-005 doesn't name them yet (M1, open).
- **Checked against the catalog in the hook suite.** `tests/hooks/flightdeck-catalog.test.mjs` runs every built surface through `adlc-ui.mjs`'s `checkSurface`, and fails under `CI` when `claude` is missing ([[knowledge/lessons#^L-REQ-004-2|L-REQ-004-2]]). `flightdeck-aside-parity` and `flightdeck-a2ui-parity` hold `aside.ts` and `apply` to the CLI.
- **Not drawn through it:** the chat gate card and the history, settings, REQ-list and dispatch pages.

## Related

- [[architecture/adr-005-mod-a2ui-mapper|ADR-005]] · [[architecture/adr-004-zero-dep-a2ui-checker|ADR-004]] · [[knowledge/components/adlc-ui]] · REQ-004
- Gotchas: [[knowledge/gotchas#^g16|G16]]–[[knowledge/gotchas#^g21|G21]]
