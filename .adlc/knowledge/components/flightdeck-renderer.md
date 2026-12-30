# Component — flightdeck renderer (A2UI builder, processor, mapper)

| Field | Value |
|---|---|
| Path | `core/extras/claude/mods/adlc-flightdeck/hooks/{surfaces.ts,a2ui.ts,mapper.tsx,aside.ts,theme.ts}`; the cockpit's navigator: `hooks/navigator.tsx`; work-item scan: `hooks/{register.tsx,vault.ts}` |
| Status | in use from mod 0.12.0; three-column cockpit from 0.13.0 |
| Owner | flightdeck mod |
| Touched by | REQ-004, BUG-001, REQ-005 |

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
  R -->|FlightNav props| N[navigator.tsx · Client]
  N -->|post: pick / tab, checked by navPost| R
```

| Module | Job |
|---|---|
| `surfaces.ts` | Pure builder: model → `createSurface` / `updateComponents` / `updateDataModel` messages per render. Lays out rows and counts them. Caps a note's DiagramBlock and KeyValue at 8 rows. Prefixes a note's ids with `aside-`, except `root`. |
| `a2ui.ts` | Pure processor `apply(state, message)`: four message kinds plus `{ "@path" }` bindings, in prototype-free maps written with `defineProperty`. |
| `mapper.tsx` | `mapSurface(surface, els, ctx)`: one adapter per catalog component; actions are data and the closures come from `ctx`. Unknown components draw nothing and are counted. |
| `aside.ts` | Pure, Node-importable rules for Claude's note: surface id, gate stamp, `adlc_modelAllowed`, 12 components / 4096 bytes, Callout needs a FileLink, `openFile` only, the repo-relative path rule (stricter than the CLI: no backticks). |
| `theme.ts` | Leaf module for the palette, so the mapper never imports the builder. |
| `model.ts` | `bandState()` (plan v1.17 §3 precedence), the pure `scanQueue` rescan queue, and the cockpit's layout helpers: `paneWidths`, `windowOf`, `navPost`, `navFault`, the `FlightNav` props type. |
| `navigator.tsx` | The three-column cockpit's REQ and phase lists, a `Client` region (not a surface): draws from `FlightNav` props (`navProps`, `navLines`), hit-tests clicks against the same lines (`navHit`), takes keys after a click, and posts `{kind:'pick',req}` or `{kind:'tab',tab}`. Not drawn through the mapper ([[architecture/adr-006-pane-navigator-client|ADR-006]]). |

## Things to know

- **Parity is the contract.** 72 `drawn()` trees in `tests/golden/` must stay byte-identical ([[knowledge/gotchas#^g19|G19]]). Seven were recaptured on purpose in 0.12.2 (the `YOU SAID` removal), and in 0.13.0 (REQ-005) every cockpit cell was recaptured, nine added and five retired; REQ-006 added `band-idle-120`; only the six older `band-*` rows are still 0.11.0's. `buttons.json` (rewritten each time) lists every pressable key, and every one is pressed in a test, or listed in `knownUnpressed` with its reason.
- **The idle row (REQ-006).** With nothing in flight the one-row band is `buildIdleBandRow` (`hooks/surfaces.ts`, `req: null`), drawn by the `StatusLine` adapter as `✈ flightdeck · nothing in flight`; its press is `openOn(…, idle)`, which clears the view and focus so the cockpit opens on the empty list (a click only: `/flight toggle` and `max` keep the old landing).
- **The note is mapped with `ref` only**, never the page's full ctx, so nothing in it can answer the gate ([[knowledge/lessons#^L-REQ-004-4|L-REQ-004-4]]). It draws below the evidence and above the options, under a dim `Claude's note` label, at max height only (m11 is open).
- **Two chrome slots live outside the surface.** `ctx.chrome('top' | 'open')` hands the GateCard adapter rows that `register.tsx` draws, and the builder counts them by `topRows`/`openRow`. ADR-005 doesn't name them yet (M1, open).
- **Checked against the catalog in the hook suite.** `tests/hooks/flightdeck-catalog.test.mjs` runs every built surface through `adlc-ui.mjs`'s `checkSurface`, and fails under `CI` when `claude` is missing ([[knowledge/lessons#^L-REQ-004-2|L-REQ-004-2]]). `flightdeck-aside-parity` and `flightdeck-a2ui-parity` hold `aside.ts` and `apply` to the CLI.
- **Not drawn through it:** the chat gate card, the history, settings, REQ-list and dispatch pages, the three-column navigator, and the stacked cockpit's REQ list (`stackedReqs` in `register.tsx`).

## The cockpit's layout (REQ-005, mod 0.13.0)

`cockpit` in `register.tsx` draws the open band in one of two layouts. Both start with the `controls` head: the `Band` adapter's top row, `✈ ‹ REQ › ‹ phase ›` (Buttons `fly`, `step-req-prev/next`, `step-phase-prev/next`), the ring, history · settings · ⤢ · ×, with no chips and no tabs. History, settings and the REQ list still use the chip head (`head(null)`).

- **Widths** (`paneWidths`, `model.ts`): `W` is `bodyColumns` less 2 (the frame's `paddingX` of 1 a side); REQs `rw` = 20% of W clamped 18–28, phases `pw` = 24% clamped 20–30, details `dw` = W − rw − pw − 2 (a one-column gap after each list). 84 → 18/20/42, 120 → 24/28/64, 180 → 28/30/118. `fits` needs `bodyColumns ≥ narrowAt` and `dw ≥ DETAILS_MIN` (36).
- **Wide** (`fits`, the terminal surface, the engine offers `Client`, and no navigator fault this session): the controls row, then a Box row of the navigator Client (`key="nav"`, `module="./navigator.tsx"`, width `rw + 1 + pw`), a one-column gap, and the details at `dw`. The page is built at `DW = dw`, and its narrow flag, story board and fold decisions come from `dw`, not the band (ADV-003): at 120 the details take their narrow forms.
- **The navigator's props** (`FlightNav`): plain data only, windowed by `windowOf` to `NAV_REQS_MAX` (100) REQs round the one shown, titles clipped to `NAV_TITLE_MAX` (120), with `total` for the count. A Client whose props pass 100,000 serialized characters makes the engine drop the whole band tree, not just the Client.
- **Posts are untrusted.** The `ui.message` hook passes each through `navPost`: element `nav` and module `hooks/navigator.tsx` (the engine names it by its path under the plugin, not the literal), exactly the keys `kind,req` with a REQ id on the deck, or `kind,tab` with an integer 1–5. Anything else is passed on untouched. A `ui.fault` that `navFault` matches sets the module-level `navFailed`, and the cockpit stacks until the mod reloads.
- **Keys.** The engine sends keys only to a Client region, and only after a click gives it focus; Escape hands it back, never reaching the module. The navigator takes ↑↓ (move in a column), ←→ and tab (switch column), return (open); letters are never forwarded, so a stray key can't answer a gate. A click is hit-tested against the same lines that were drawn (`navLines` → `navHit`). Keyboard only: ctrl+x tab, then Tab through the controls row.
- **Stacked** (below `narrowAt`, `dw` under 36, any surface but the terminal, no `Client` element, or after a fault): `head('list')` gives the controls row and the `PhaseStrip` list; between them `stackedReqs` draws at most `STACK_REQS` (5) REQ rows round the one shown (shared `reqRow`, the `reqs-REQ-…` keys) and a `reqs-more` Button that opens the `reqs` tab; then a rule and the details in `<Box key="details">` at full `W`. The details' `chrome` is 1 in both layouts: the lists above are not counted in the page budget, so the details fold as in the band and the cockpit scrolls past the lists. There is no list home and no `‹ back` row.

## How it finds work items

What the pages draw comes from one scan of the vault (`hooks/register.tsx`, BUG-001, mod 0.12.1–0.12.3):

- **The vault:** `findVault` (`register.tsx`) walks up from the session's cwd to the first `.adlc/`. `scanVault` walks its `specs/` and `bugs/` (`walk`): `REQ-*`/`BUG-*` folders and `*.md` records.
- **The worktrees:** `refreshWorktrees` asks `git worktree list --porcelain` from the vault's checkout at most every 60 s (`WORKTREES_EVERY_MS`). After a tool call writes into a worktree's vault, names a path in one's vault in a shell command, or runs `git worktree` (`worktreesSoon`, set in the tool-call hook), the gap drops to 5 s (`WORKTREES_SOON_MS`): the next scan at least 5 s after the last refresh asks again, so up to about 15 s when only the heartbeat scans. A scan starts it with `void` and never awaits it (in `scanVault`); a changed list or set of owned folders queues a rescan. A failed ask keeps the last list. Bare, prunable and the vault's own checkout are skipped (`worktreeRoots`, `hooks/vault.ts`).
- **Ownership:** the refresh walks each worktree and keeps a folder only when its `pipeline-state.json` names that worktree in `worktree` or `workPath` (`ownsWorktree`, `vault.ts`, letter case folded by `ownerKey`). Records in worktrees are never taken. Scans read only those kept folders, through an mtime cache (`ownerOf`, `register.tsx`).
- **Same id in both places** (`withWorktrees`): one entry. The worktree's copy wins only when its state is newer than the main copy's (newest of its states and its record), or as new with both live (`liveCopy`: running, or at a ship gate whose marker is still there, and not under `_archive/`). Between worktrees: the live copy, then the newer state.
- **From inside a worktree** the "main" vault is that worktree's; the main checkout is read like any other worktree, so its branch-mode REQs (`workPath` = main checkout) show too.
- **Overlapping scans** write only if no later-started scan has written yet (`scanGen` / `scanLanded`, checked before each group of atom writes). The module memory a scan builds (`folderOf`, `stateOf`, `recordOf`, the phase ages and their saved copy) is kept only once its first check passes, so a scan overtaken before its first write changes nothing, atoms or memory. The checks are not a lock: a scan overtaken between two groups has already written the earlier groups, which the newer scan then writes over.
- The compact brief (`compactBrief`, `vault.ts`) prints a worktree folder once, absolute, and lists its files under it.

## Related

- [[architecture/adr-005-mod-a2ui-mapper|ADR-005]] · [[architecture/adr-004-zero-dep-a2ui-checker|ADR-004]] · [[knowledge/components/adlc-ui]] · REQ-004
- [[architecture/adr-006-pane-navigator-client|ADR-006]] (the navigator) · REQ-005
- Gotchas: [[knowledge/gotchas#^g16|G16]]–[[knowledge/gotchas#^g21|G21]]
