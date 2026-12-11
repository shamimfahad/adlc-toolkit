# ADR-005 — The flightdeck mod draws through its own A2UI mapper, built per render, proven by golden trees ^ADR-005

| Field | Value |
|---|---|
| Status | accepted |
| Decided | 2026-12-10 (accepted at REQ-004's architect gate) |
| Author | Shamim Fahad |
| Supersedes | (none) |
| Superseded by | (none) |
| Based on | REQ-004 · `docs/plans/plan-v1.17-a2ui.md` §2, §4, Probe results (P14, P16) · ADR-004 |

## Context

Plan v1.17 makes the A2UI catalog (`core/ui/adlc-catalog.v1.json`) the flightdeck's UI contract. P14 showed that the engine won't load Ink or any A2UI renderer package in a mod, and that a render may only return plain-data elements. So the mod needs its own mapper from catalog components to engine elements. Three things were not settled:

- where the surfaces are built;
- what happens to the parts of today's page that no catalog component names (the GATE line, the compact-first toggle, the review compose row, the band's `resume` and `⤢` buttons);
- how "the page looks the same" is proven.

The catalog was locked as v1 in REQ-003.

## Considered options

### Option 1 — build in `scan()`, extend the catalog for the chrome

Build surfaces when the vault is scanned and add hook-only components (`GateLine`, `CompactToggle`, …) to the catalog. **Pros:** every pixel has a catalog name, which is cleanest for a 1.18 webview. **Cons:**
- it reopens the v1 catalog REQ-003 just locked, and REQ-003's tests and the ajv conformance probe;
- `scan()` doesn't know the viewport or the press-time state (view, layout, pending), so the layout would still have to be worked out at render.

### Option 2 — build per render, leave the chrome outside the mapper

Map only what the catalog names, and keep the GATE line and the controls in `cockpit()` as hand-drawn JSX around the mapped surface. **Pros:** least work. **Cons:** two drawing paths stay forever, and the gate page is only half drawn through the contract.

### Option 3 — build per render; the owning component's adapter draws its chrome from bound data; golden trees prove parity

The builder runs inside the render, from what the render already reads, and does the layout arithmetic (wrapping, `fitStory` folds, row counts) as data. Chrome with no component of its own belongs to the component it sits in:
- `GateCard` draws the GATE line, summary, consequence and compact-first row;
- `FindingsGrid` draws the review compose row;
- `Band` draws `resume` and `⤢`.

Each takes these from its props and from data bound in the surface's data model. Closures come from a `ctx` the mapper passes (today's `choose`, `ref`, `ringOf`), so actions stay data. Parity is proven by `drawn()` trees captured from 0.11.0 before any change, compared with `toEqual`, and never regenerated.

**Pros:**
- one drawing path;
- no catalog change;
- the arithmetic and the JSX each move without changing;
- the proof is mechanical.

**Cons:** a second renderer (1.18's webview) has to implement the same adapter conventions for the chrome, because the catalog alone doesn't describe them.

## Decision

Option 3.

## Consequences

- `hooks/surfaces.ts` (builder), `hooks/a2ui.ts` (processor) and `hooks/mapper.tsx` (adapters) are the mod's drawing path for `band`, `gate:<REQ>` and `phase:<REQ>:<n>`. History, settings, the REQ list, dispatch and the chat gate card are not surfaces (plan §2) and keep their own drawing.
- `tests/golden/*.json` are the 0.11.0 contract for those pages. A golden that differs is a finding to fix, not a file to refresh. Changing what a page shows later means a new golden in the same change, stated in its REQ.
- The chrome conventions (which bound data each adapter reads) are documented in the mod README, so the 1.18 renderer can follow them. If they grow, a v2 catalog with hook-only components is the way out, at which point this ADR is superseded.
- The surfaces this builds are terminal-shaped: text is wrapped at the band's width and folds are decided for its height, because parity with 0.11.0 needs exactly that (REQ-004 ADV-005). They are not the renderer-neutral export. 1.18 builds its own surfaces for a webview, and a v2 catalog with hook-only components is the exit if the two need to merge.
- The mod's copy of the aside rules (`hooks/aside.ts`) mirrors `scripts/adlc-ui.mjs` (ADR-004) and is held to it by a Node parity test.

## Related

- REQ-004 · ADR-004 · `docs/plans/plan-v1.17-a2ui.md` · [[knowledge/components/flightdeck-renderer]]
