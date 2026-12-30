# REQ-006 — The flightdeck idle band

> **File:** `specs/2026-12/sf/REQ-006-flightdeck-idle-band.md` — the record beside the REQ's working folder. Written once at wrap-up; edited only at the ship gate's approve and `## Later`.

| Field | Value |
|---|---|
| Status | shipped |
| Path kind | /task |
| Opened → shipped | 2026-12-30 → 2026-12-30 |
| Branch · PR | `feat/REQ-005-flightdeck-vertical-pane` (REQ-005's branch, per the owner) · goes into REQ-005's PR |
| Commits | — |
| Review rounds | 2 |
| Cost | — |
| Source | the owner: "when i click the little close, the small bar no longer appears … could we maybe show that" (2026-12-30); "Idle bar" chosen in a dialog |

## Goal

With nothing in flight, the flightdeck collapsed to its one row (`×`, `/flight close`) came to show `✈ flightdeck · nothing in flight`, a row that opens the cockpit, instead of drawing nothing.

## Acceptance criteria

- [x] AC1 — the idle row draws, with the ring and `⤢`; other mods' band rows stay under it (`band-idle-120`, the band tests)
- [x] AC2 — a click opens the cockpit on the `nothing in flight` list, also right after a ship (review C1)
- [x] AC3 — rows with a REQ unchanged: the six older band goldens byte-identical

## What changed

- `hooks/surfaces.ts` `buildIdleBandRow`; `hooks/mapper.tsx` StatusLine's no-REQ text; `hooks/register.tsx` the AbovePrompt hook's empty branch, `openOn(…, idle)` (clears view and focus), no-REQ phases `todo` (C2).
- Tests: one band test updated, two new (per key, live versioned atoms, the opened cockpit asserted); golden `band-idle-120` (72 in all). Mod README, CHANGELOG, G19, the renderer page.

## Decisions

- Idle row rather than renaming `×` (the owner, in a dialog). Built on REQ-005's branch and PR (the owner).
- `/flight toggle` and `max` from the idle row keep the old landing (they may show the just-shipped REQ); only the click clears it.

## Verification

Round 1: 1 major (no golden cell, R1), 4 minor (C1 stale pick, C2 phases all cleared, R3 test stubbed the written atom, R2 docs) — all fixed after "fix all". Round 2: resolved, confirmed by each reviewer; nits fixed; R2-3 (G17 exception) at approve. Mutants for C1 and C2 each fail both new tests. Mod 572/572, 72 goldens byte-identical on re-capture, buttons 3/3, hooks 135/135, tsc only the older parity error.

## Knowledge

- Lesson [[knowledge/lessons#^L-REQ-006-1|L-REQ-006-1]] — a new surface builder needs a parity cell in the same change.
- G19 (72 goldens); G17 now allows a versioned live stub (answers `state.set` itself, honours `ifVersion`).

## Follow-ups

- `/flight toggle`/`max` could also land on the empty list when nothing is in flight (not promised).

## Trail

1. plan · approve (pane)
2. ship · round 1 · fix all
3. ship · round 2 · approve (viewed 0/365) — shipped
