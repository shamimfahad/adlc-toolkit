# Every built surface is checked against the catalog, in the default run ^L-REQ-004-2

> **File:** `knowledge/lessons/LESSON-REQ-004-2-check-every-builder-against-catalog.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-004-2 |
| Captured | 2026-12-11 |
| REQ | REQ-004 |
| Component | flightdeck |
| Tags | flightdeck, a2ui, catalog, tests |
| Severity | trap |
| Lesson | Do run every surface every builder makes (not only the model-written ones) through the catalog checker, in the default test run; a contract checked by hand, or for some builders only, drifts unseen. |
| Saw in | `core/extras/claude/mods/adlc-flightdeck/hooks/surfaces.ts:801`, `core/extras/claude/mods/adlc-flightdeck/hooks/surfaces.ts:555` |
| Detectable | test — a builder output that fails `checkSurface` fails the hook suite |
| Enforced by | `tests/hooks/flightdeck-catalog.test.mjs` |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
