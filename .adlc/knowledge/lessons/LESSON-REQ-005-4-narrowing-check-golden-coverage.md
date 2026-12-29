# Narrowing the page is checked against what the goldens stop drawing ^L-REQ-005-4

> **File:** `knowledge/lessons/LESSON-REQ-005-4-narrowing-check-golden-coverage.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-005-4 |
| Captured | 2026-12-29 |
| REQ | REQ-005 |
| Component | flightdeck goldens |
| Tags | flightdeck, goldens, parity, layout |
| Severity | guideline |
| Lesson | When a change narrows a page, list the Button keys and outcomes that vanish from the goldens before recapturing — add a wider cell to keep them drawn, and re-probe any cell named for an outcome (fold-scrolls-*) so its tree still shows that outcome. |
| Saw in | `core/extras/claude/mods/adlc-flightdeck/tests/parity.test.tsx` (the 180 and FOLDS cells) |
| Detectable | no |
| Enforced by | — |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
