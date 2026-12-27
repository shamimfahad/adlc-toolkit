# Overlapping async runs: number them, and guard every side effect ^L-BUG-001-3

> **File:** `knowledge/lessons/LESSON-BUG-001-3-newer-run-wins-every-effect.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-BUG-001-3 |
| Captured | 2026-12-27 |
| REQ | BUG-001 |
| Component | flightdeck |
| Tags | flightdeck, async, race, scan |
| Severity | guideline |
| Lesson | To stop overlapping async runs landing out of order, number them and let one write only while no later-started run has written; check before every group of side effects (module memory and store too, not just the screen), and don't serialise them, since one hung run would then block the rest. |
| Saw in | `scanVault` (`lands()`, `scanGen`/`scanLanded`) in `core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx` |
| Detectable | no |
| Enforced by | — |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
