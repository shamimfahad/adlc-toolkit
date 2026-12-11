# Tests never read fixtures from an untracked folder ^L-REQ-003-5

> **File:** `knowledge/lessons/LESSON-REQ-003-5-no-untracked-fixtures.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-003-5 |
| Captured | 2026-11-25 |
| REQ | REQ-003 |
| Component | tests |
| Tags | tests, fixtures, probes |
| Severity | guideline |
| Lesson | Don't point a test at a probe or plan folder; copy the fixture under `tests/` in the same change, or the suite fails on a clean clone. |
| Saw in | `tests/hooks/adlc-ui-validate.test.mjs:14` |
| Detectable | grep — `grep -n 'docs/plans' tests/**/*.test.mjs` must be empty |
| Enforced by | — |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
