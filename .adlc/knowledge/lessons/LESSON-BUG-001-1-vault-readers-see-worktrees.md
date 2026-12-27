# A vault reader must also read worktree-mode REQ folders, owned by their state ^L-BUG-001-1

> **File:** `knowledge/lessons/LESSON-BUG-001-1-vault-readers-see-worktrees.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-BUG-001-1 |
| Captured | 2026-12-27 |
| REQ | BUG-001 |
| Component | flightdeck |
| Tags | flightdeck, worktree, vault, scan |
| Severity | trap |
| Lesson | Do read a worktree-mode REQ's folder from its worktree's own `.adlc/`, not just the cwd's vault, and take a worktree folder only when its `pipeline-state.json` names that worktree (`worktree`/`workPath`): every worktree also holds its branch's stale copies of other REQs. The other direction of L-REQ-003-4. |
| Saw in | `ownsWorktree` in `core/extras/claude/mods/adlc-flightdeck/hooks/vault.ts`, `withWorktrees` in `hooks/register.tsx` |
| Detectable | no |
| Enforced by | — |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
