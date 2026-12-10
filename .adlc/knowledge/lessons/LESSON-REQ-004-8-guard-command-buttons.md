# A button that starts a command is guarded while it runs ^L-REQ-004-8

> **File:** `knowledge/lessons/LESSON-REQ-004-8-guard-command-buttons.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-004-8 |
| Captured | 2026-12-11 |
| REQ | REQ-004 |
| Component | flightdeck |
| Tags | flightdeck, ui, buttons |
| Severity | guideline |
| Lesson | Do set an in-flight flag before the await in every button that starts a queued command; a second press otherwise runs it twice. |
| Saw in | `core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx:884` |
| Detectable | test — resume pressed twice while the first is in flight runs `/proceed` once |
| Enforced by | `core/extras/claude/mods/adlc-flightdeck/tests/mapper.test.tsx` |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
