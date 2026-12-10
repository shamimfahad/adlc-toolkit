# A model-written surface is mapped with only the closures it may use ^L-REQ-004-4

> **File:** `knowledge/lessons/LESSON-REQ-004-4-narrow-ctx-for-model-surfaces.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-004-4 |
| Captured | 2026-12-11 |
| REQ | REQ-004 |
| Component | flightdeck |
| Tags | flightdeck, a2ui, aside, guardrail |
| Severity | trap |
| Lesson | Do map a model-written surface with a ctx holding only the closures it may use, and prefix its ids (all but `root`) before drawing it into a page; the full adapter map and shared keys would let it reach a gate option's press. |
| Saw in | `core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx:1839`, `core/extras/claude/mods/adlc-flightdeck/hooks/surfaces.ts:800` |
| Detectable | test — a forged aside with a GateOption draws no pressable reply button |
| Enforced by | `core/extras/claude/mods/adlc-flightdeck/tests/aside.test.tsx` |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
