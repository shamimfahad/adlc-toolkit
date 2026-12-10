# Timer logic lives in a pure function that tolerates a silent clock ^L-REQ-004-6

> **File:** `knowledge/lessons/LESSON-REQ-004-6-engine-timers-pure-queue.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-004-6 |
| Captured | 2026-12-11 |
| REQ | REQ-004 |
| Component | flightdeck |
| Tags | flightdeck, engine, clock, timers |
| Severity | trap |
| Lesson | Don't rely on `$.clock.after` to report a refusal; keep timer logic in a pure function that takes the clock as closures, calls it inside the same try as the state it sets, and treats a queue older than a bound as lost. |
| Saw in | `core/extras/claude/mods/adlc-flightdeck/hooks/model.ts:887` |
| Detectable | test — a refused timer, a throwing clock and a rejecting clock each leave later rescans running |
| Enforced by | `core/extras/claude/mods/adlc-flightdeck/tests/flightdeck.test.tsx` |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
