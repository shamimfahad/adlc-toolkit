# Every model-sized list a layout counts is capped ^L-REQ-004-5

> **File:** `knowledge/lessons/LESSON-REQ-004-5-cap-model-sized-lists.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-004-5 |
| Captured | 2026-12-11 |
| REQ | REQ-004 |
| Component | flightdeck |
| Tags | flightdeck, layout, aside |
| Severity | guideline |
| Lesson | Do cap every model-sized list a layout counts rows for, not only the one that looked big; a 4 KB note holds 400 KeyValue rows. |
| Saw in | `core/extras/claude/mods/adlc-flightdeck/hooks/surfaces.ts:828` |
| Detectable | test — a 200-row KeyValue lays out at the cap with a `… N more rows` tail |
| Enforced by | `core/extras/claude/mods/adlc-flightdeck/tests/aside.test.tsx` |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
