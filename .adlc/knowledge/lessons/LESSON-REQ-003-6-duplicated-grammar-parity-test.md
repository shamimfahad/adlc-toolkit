# Duplicated data in zero-dependency scripts gets a parity test ^L-REQ-003-6

> **File:** `knowledge/lessons/LESSON-REQ-003-6-duplicated-grammar-parity-test.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-003-6 |
| Captured | 2026-11-25 |
| REQ | REQ-003 |
| Component | scripts |
| Tags | scripts, id-pattern, catalog, parity |
| Severity | guideline |
| Lesson | When a pattern or rule set must be copied across zero-dependency scripts (or a doc says a data file is the only rule book), add a test that compares the copies or names the exceptions; a comment is not enough. |
| Saw in | `scripts/adlc-ui.mjs:412`, `scripts/vault-gen.mjs:39` |
| Detectable | test |
| Enforced by | `tests/hooks/work-id-parity.test.mjs` |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
