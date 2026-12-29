# A layout fallback that depends on a fault flag is a pure function with a table test ^L-REQ-005-3

> **File:** `knowledge/lessons/LESSON-REQ-005-3-fault-fallback-pure-function.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-005-3 |
| Captured | 2026-12-29 |
| REQ | REQ-005 |
| Component | flightdeck |
| Tags | flightdeck, tests, fallback, mutation |
| Severity | guideline |
| Lesson | Put a layout or fallback decision that depends on a runtime fault flag in a pure function and test it input by input; the test kit cannot raise the fault, so inline wiring survives its own removal and only a live check can prove the end-to-end path. |
| Saw in | `core/extras/claude/mods/adlc-flightdeck/hooks/model.ts` (`paneLayout`) |
| Detectable | no |
| Enforced by | — |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
