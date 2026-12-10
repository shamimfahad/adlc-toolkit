# A test that claims a refusal is proven by deleting the refusal ^L-REQ-004-3

> **File:** `knowledge/lessons/LESSON-REQ-004-3-prove-tests-by-mutation.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-004-3 |
| Captured | 2026-12-11 |
| REQ | REQ-004 |
| Component | tests |
| Tags | tests, mutation, review, parity |
| Severity | guideline |
| Lesson | Prove a refusal or coverage test by deleting or weakening the line it guards and watching it fail; a malformed input is often stopped by an earlier check, and a one-way parity test passes when both copies are loose. |
| Saw in | `core/extras/claude/mods/adlc-flightdeck/tests/aside.test.tsx:172`, `tests/hooks/flightdeck-aside-parity.test.mjs:90` |
| Detectable | no |
| Enforced by | — |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
