# A form the layout stops drawing is deleted whole, with its state and docs ^L-REQ-005-2

> **File:** `knowledge/lessons/LESSON-REQ-005-2-retire-a-form-whole.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-005-2 |
| Captured | 2026-12-29 |
| REQ | REQ-005 |
| Component | flightdeck |
| Tags | flightdeck, refactor, dead-code, docs |
| Severity | guideline |
| Lesson | When a layout stops drawing a component form, delete its builder fields, adapter branch, view state and tests in the same change, then grep the vault and README for its names; a form kept alive by its own test outlives the layout by rounds. |
| Saw in | `core/extras/claude/mods/adlc-flightdeck/hooks/mapper.tsx` (PhaseStrip), `hooks/surfaces.ts` (`phaseForm`) |
| Detectable | no |
| Enforced by | — |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
