# Path safety refuses whole classes, compared case-insensitively ^L-REQ-003-3

> **File:** `knowledge/lessons/LESSON-REQ-003-3-refuse-classes-not-spellings.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-003-3 |
| Captured | 2026-11-25 |
| REQ | REQ-003 |
| Component | adlc-ui |
| Tags | adlc-ui, paths, security |
| Severity | guideline |
| Lesson | Do refuse a whole class (any %, any control or format character, a padded ..) and compare folder names case-insensitively; a list of bad spellings is always one short. |
| Saw in | `scripts/adlc-ui.mjs:372`, `scripts/adlc-ui.mjs:496` |
| Detectable | test |
| Enforced by | `tests/hooks/adlc-ui-aside.test.mjs` |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
