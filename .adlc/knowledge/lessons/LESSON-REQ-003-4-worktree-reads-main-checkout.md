# Gitignored pipeline files live in the main checkout, not the worktree ^L-REQ-003-4

> **File:** `knowledge/lessons/LESSON-REQ-003-4-worktree-reads-main-checkout.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-003-4 |
| Captured | 2026-11-25 |
| REQ | REQ-003 |
| Component | scripts |
| Tags | scripts, worktree, sprint, vault |
| Severity | trap |
| Lesson | Do read gitignored pipeline files (sprint registries, local.yml) from the main checkout via `git rev-parse --git-common-dir` as well as the vault; a worktree's `.adlc/` never has them. |
| Saw in | `scripts/adlc-ui.mjs` (sprintDirs) |
| Detectable | test — temp repo + `git worktree add` with the registry only in the main checkout |
| Enforced by | `tests/hooks/adlc-ui-aside.test.mjs` |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
