# Component — flightdeck renderer (A2UI builder, processor, mapper)

| Field | Value |
|---|---|
| Path | `core/extras/claude/mods/adlc-flightdeck/hooks/{surfaces.ts,a2ui.ts,mapper.tsx,aside.ts,theme.ts}`; work-item scan: `hooks/{register.tsx,vault.ts}` |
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

- **Parity is the contract.** 67 `drawn()` trees in `tests/golden/` must stay byte-identical ([[knowledge/gotchas#^g19|G19]]). They are 0.11.0's trees except seven that 0.12.2 recaptured on purpose (the `YOU SAID` removal): `req-2-architect-gate-max-80`, `-max-100`, `-max-120`, `req-2-architect-gate-open-120`, `req-2-cleared-max-80`, `req-2-cleared-max-120` and `bug-2-plan-gate-max-120`. `buttons.json` (also rewritten in 0.12.2) lists every pressable key, and every one is pressed in a test.
- **The note is mapped with `ref` only**, never the page's full ctx, so nothing in it can answer the gate ([[knowledge/lessons#^L-REQ-004-4|L-REQ-004-4]]). It draws below the evidence and above the options, under a dim `Claude's note` label, at max height only (m11 is open).
- **Two chrome slots live outside the surface.** `ctx.chrome('top' | 'open')` hands the GateCard adapter rows that `register.tsx` draws, and the builder counts them by `topRows`/`openRow`. ADR-005 doesn't name them yet (M1, open).
- **Checked against the catalog in the hook suite.** `tests/hooks/flightdeck-catalog.test.mjs` runs every built surface through `adlc-ui.mjs`'s `checkSurface`, and fails under `CI` when `claude` is missing ([[knowledge/lessons#^L-REQ-004-2|L-REQ-004-2]]). `flightdeck-aside-parity` and `flightdeck-a2ui-parity` hold `aside.ts` and `apply` to the CLI.
- **Not drawn through it:** the chat gate card and the history, settings, REQ-list and dispatch pages.

## How it finds work items

What the pages draw comes from one scan of the vault (`hooks/register.tsx`, BUG-001, mod 0.12.1–0.12.3):

- **The vault:** `findVault` (`register.tsx:199`) walks up from the session's cwd to the first `.adlc/`. `scanVault` (`:421`) walks its `specs/` and `bugs/` (`walk`, `:275`): `REQ-*`/`BUG-*` folders and `*.md` records.
- **The worktrees:** `refreshWorktrees` (`:297`) asks `git worktree list --porcelain` from the vault's checkout at most every 60 s (`WORKTREES_EVERY_MS`, `:105`). After a tool call writes into a worktree's vault, names a path in one's vault in a shell command, or runs `git worktree` (`:1261`), the gap drops to 5 s: the next scan at least 5 s after the last refresh asks again, so up to about 15 s when only the heartbeat scans. A scan starts it with `void` and never awaits it (`:433`); a changed list or set of owned folders queues a rescan. A failed ask keeps the last list. Bare, prunable and the vault's own checkout are skipped (`worktreeRoots`, `hooks/vault.ts:218`).
- **Ownership:** the refresh walks each worktree and keeps a folder only when its `pipeline-state.json` names that worktree in `worktree` or `workPath` (`ownsWorktree`, `vault.ts:231`, letter case folded by `ownerKey`, `:192`). Records in worktrees are never taken. Scans read only those kept folders, through an mtime cache (`ownerOf`, `register.tsx:328`).
- **Same id in both places** (`withWorktrees`, `:365`): one entry. The worktree's copy wins only when its state is newer than the main copy's (newest of its states and its record), or as new with both live (`liveCopy`, `:347`: running, or at a ship gate whose marker is still there, and not under `_archive/`). Between worktrees: the live copy, then the newer state.
- **From inside a worktree** the "main" vault is that worktree's; the main checkout is read like any other worktree, so its branch-mode REQs (`workPath` = main checkout) show too.
- **Overlapping scans** write only if no later-started scan has written yet (`scanGen` / `scanLanded`, checked before each group of atom writes). The module memory a scan builds (`folderOf`, `stateOf`, `recordOf`, the phase ages and their saved copy) is kept only once its first check passes, so a scan overtaken before its first write changes nothing, atoms or memory. The checks are not a lock: a scan overtaken between two groups has already written the earlier groups, which the newer scan then writes over.
- The compact brief (`compactBrief`, `vault.ts:506`) prints a worktree folder once, absolute, and lists its files under it.

## Related

- [[architecture/adr-005-mod-a2ui-mapper|ADR-005]] · [[architecture/adr-004-zero-dep-a2ui-checker|ADR-004]] · [[knowledge/components/adlc-ui]] · REQ-004
- Gotchas: [[knowledge/gotchas#^g16|G16]]–[[knowledge/gotchas#^g21|G21]]
