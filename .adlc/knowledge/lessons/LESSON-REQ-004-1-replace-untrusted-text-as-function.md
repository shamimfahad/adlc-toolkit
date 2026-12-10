# Untrusted text never goes into a replacement string ^L-REQ-004-1

> **File:** `knowledge/lessons/LESSON-REQ-004-1-replace-untrusted-text-as-function.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-004-1 |
| Captured | 2026-12-11 |
| REQ | REQ-004 |
| Component | flightdeck |
| Tags | javascript, security, flightdeck, links |
| Severity | trap |
| Lesson | Pass untrusted text to `String.replace` as a function, never as the replacement string, and fill a multi-placeholder template in one regex pass; `$&` and `$'` expand, and a chained replace re-scans what the previous one inserted. |
| Saw in | `core/extras/claude/mods/adlc-flightdeck/hooks/evidence.ts:30` |
| Detectable | test — a path holding `$&`, `$'` or `{line}` comes out literal in the link |
| Enforced by | `core/extras/claude/mods/adlc-flightdeck/tests/evidence.test.tsx` |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
