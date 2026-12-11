# The write-time checker is never looser than the renderer ^L-REQ-004-9

> **File:** `knowledge/lessons/LESSON-REQ-004-9-write-checker-not-looser.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-004-9 |
| Captured | 2026-12-11 |
| REQ | REQ-004 |
| Component | adlc-ui |
| Tags | adlc-ui, aside, catalog, parity |
| Severity | guideline |
| Lesson | Don't let the write-time checker accept what the read-time renderer refuses; the model is told its note was written and nothing draws. |
| Saw in | `core/extras/claude/mods/adlc-flightdeck/hooks/aside.ts:142`, `scripts/adlc-ui.mjs` |
| Detectable | test — the aside parity test could fail, not log, when the mod refuses a path the CLI accepts (backtick, `@call` text) |
| Enforced by | — |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
