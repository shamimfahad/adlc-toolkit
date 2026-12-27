# Test an overlap or never-awaited claim with a stub that holds ^L-BUG-001-4

> **File:** `knowledge/lessons/LESSON-BUG-001-4-hold-stubs-for-async-claims.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-BUG-001-4 |
| Captured | 2026-12-27 |
| REQ | BUG-001 |
| Component | tests |
| Tags | tests, async, race, mutation |
| Severity | guideline |
| Lesson | Prove an overlap guard or a 'never awaited' claim with a stub that holds until the test releases it (an fs read, an atom write); a stub that answers at once passes with or without the guard. Kill the mutant to show it. |
| Saw in | `treeWorld` (`hold`/`release`) and `atomGate` in `core/extras/claude/mods/adlc-flightdeck/tests/band.test.tsx` |
| Detectable | no |
| Enforced by | — |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
