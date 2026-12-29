# ADR-006 — The pane's REQ and phase lists are a Client navigator; details stay on the mapper ^ADR-006

| Field | Value |
|---|---|
| Status | accepted |
| Decided | 2026-12-28 (accepted at REQ-005's architect gate) |
| Author | Shamim Fahad |
| Supersedes | (none) — amends [[architecture/adr-005-mod-a2ui-mapper|ADR-005]] |
| Superseded by | (none) |
| Based on | REQ-005 · its `exploration.md` · the engine's `ClientProps`, `ClientSurface.onKey`/`post` types |

## Context

REQ-005 lays the open pane out in three columns: REQs, phases, details. The user asked for click and Tab and also arrow keys (2026-12-28). The band's own Buttons take clicks, Tab/Enter focus and one-letter hotkeys, but no arrow keys: the engine sends keys only to a `Client` region's `onKey`, once a click gives it focus (Escape hands it back). A `Client` draws from plain-data props in a surface module and reaches the hooks module only by `post`.

ADR-005 draws the band, gate and phase pages through the mod's A2UI mapper and proves them with golden trees. It already exempts the REQ list, history and settings ("not surfaces, keep their own drawing"). PhaseStrip, though, is a catalog component, and the catalog (locked v1, REQ-003) has no layout component.

## Considered options

### Option 1 — a catalog container (`Columns`) in a catalog v1.1

**Pros:** every part keeps a catalog name. **Cons:** reopens REQ-003's lock, its tests and the ajv probe; still gives no arrow keys.

### Option 2 — a Box row in the hooks module, Buttons only

**Pros:** smallest; no new path. **Cons:** no arrow keys, which the user asked for.

### Option 3 — the REQ and phase lists as one Client navigator; details on the mapper, side by side in a Box row

**Pros:** arrow keys plus clicks; the details (gate options, links, picks) keep their closures and the golden proof; no catalog change. **Cons:** a second drawing path for the two lists; keys only after a click into it; the navigator's post is untrusted input to validate.

## Decision

Option 3. In the wide pane (`bodyColumns ≥ narrowAt`) the REQ list and phase list are drawn by `hooks/navigator.tsx` as a `Client` from plain data; the details column stays `phasePage` → `buildPage` → `mapSurface`. PhaseStrip keeps its mapper path only in the stacked pane, as the list form of the band head (`head('list')`); no other band form builds it. The arrangement row itself is chrome of the pane, not a surface.

The pane stacks (REQs, phases, then details, top to bottom, no navigator) in five cases: the band is narrower than `narrowAt`; the details column would be under `DETAILS_MIN` (36) wide; the pane is drawn off the terminal surface (the desktop app); the engine has no `Client` element to draw the navigator with (`hasClient` false in `paneLayout`); or the navigator Client has faulted this session (a `ui.fault` naming it), after which it stays stacked until the session ends.

## Consequences

- ADR-005's surfaces are unchanged; its exemption list gains "the wide pane's navigator".
- Golden trees still prove the details column and the narrow pane; the navigator is proven by its own tests (keys, pointer, posts) and by the wide pane goldens recaptured in REQ-005 and listed (G19).
- Every `post` is validated (a known REQ id, a tab 1..5); nothing else from it is used.
- A later webview renderer would need its own navigator; the props are data, so it can reuse them.
