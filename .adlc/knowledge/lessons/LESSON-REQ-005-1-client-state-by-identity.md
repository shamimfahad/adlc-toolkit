# A Client's local state is keyed by identity and never set during a draw ^L-REQ-005-1

> **File:** `knowledge/lessons/LESSON-REQ-005-1-client-state-by-identity.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-005-1 |
| Captured | 2026-12-29 |
| REQ | REQ-005 |
| Component | flightdeck navigator |
| Tags | flightdeck, client, keys, state |
| Severity | guideline |
| Lesson | In a `Client` module, keep local highlight state by item id (not row index) and reset it when the selection it was set under changes; let key handlers update their own running copy before `setState`, since redraws wait for the next frame; and keep per-draw memory in a module WeakMap keyed by `surface`, never `setState` during the draw. |
| Saw in | `core/extras/claude/mods/adlc-flightdeck/hooks/navigator.tsx` (`navInput`, `seen`) |
| Detectable | no |
| Enforced by | — |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
