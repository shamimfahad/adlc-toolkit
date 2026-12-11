# Untrusted keys are written with defineProperty ^L-REQ-004-7

> **File:** `knowledge/lessons/LESSON-REQ-004-7-define-untrusted-keys.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-004-7 |
| Captured | 2026-12-11 |
| REQ | REQ-004 |
| Component | a2ui |
| Tags | javascript, security, a2ui |
| Severity | guideline |
| Lesson | Do write untrusted keys with `Object.defineProperty` into a prototype-free object; `obj[key] = v` with key `__proto__` sets the prototype even after an `Object.hasOwn` read. |
| Saw in | `core/extras/claude/mods/adlc-flightdeck/hooks/a2ui.ts:36` |
| Detectable | test — a data-model path `/__proto__/y` writes an own key and pollutes nothing |
| Enforced by | `core/extras/claude/mods/adlc-flightdeck/tests/a2ui.test.tsx` |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
