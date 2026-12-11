# P14 fixtures: Ink in a mod (probe-only)

Four tiny plugins, one question each, for plan v1.17 §4 option B ("mount `@evanyu/a2ui-ink`"). They live beside the probe kit, not in it, because a module the engine refuses to load would take the whole kit down with it. Never shipped; no dependency here reaches the mod.

| Fixture | What it tries | Result on 2.1.332 |
|---|---|---|
| `v1-bare-ink` | `import { Box } from 'ink'` (ink 6.3.1 installed in the plugin) | refused at load: `cannot import "ink" (from hooks/register.tsx): a hooks module imports its own files by relative path and "claude-code", nothing else` |
| `v2-relative-ink` | the same Ink by relative path into the plugin's own `node_modules` | the path is accepted, but Ink's own import is refused: `cannot import "node:stream" (from node_modules/ink/build/render.js)` |
| `v3-a2ui-ink` | `import { A2uiSurface } from '@evanyu/a2ui-ink'` (0.1.0) | refused at load, as v1. Its root export is also the v0.9 renderer (`@a2ui/web_core/v0_9`), and its components call React hooks (`useFocus`, `useInput`) |
| `v4-foreign-element` | no import; returns elements a bundled Ink would produce | `h(fn)` and an off-allowlist prop: the mod's tree is dropped and the engine's own band drawn. A React-shaped element: `returned a drawing with a function where plain data goes; a closure rides only in an element's onPress or onEvent` and the hook is skipped |

Run:

```sh
for v in v1-bare-ink v2-relative-ink v3-a2ui-ink; do (cd $v && npm install --cache "$TMPDIR/npm-cache"); claude plugin validate $v 2>&1 | grep 'cannot import'; done
claude plugin test v4-foreign-element
```

`v4`'s `react-obj` test fails by design: the failure text is the evidence. Saved outputs: `validate-output-v1-v3.txt`, `test-output-v4.txt`.
