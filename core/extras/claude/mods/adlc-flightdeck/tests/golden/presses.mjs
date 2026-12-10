// The keys the mod's test files press (REQ-004 TASK-001; ADV-008). Shared by capture.mjs and buttons.test.mjs.
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const TESTS_DIR = dirname(dirname(fileURLToPath(import.meta.url)))

/**
 * Every `press({ … key: … })` in tests/*.test.ts(x): a quoted key as written, and a template literal as a pattern
 * (each `${…}` matches one or more characters). A key pressed through a variable is not seen: list it in
 * buttons.test.mjs's PATTERNS with the test that presses it.
 */
export function pressedKeys(testsDir = TESTS_DIR) {
  const literal = new Set()
  const patterns = []
  for (const f of readdirSync(testsDir).sort()) {
    if (!/\.test\.tsx?$/.test(f)) continue
    const src = readFileSync(join(testsDir, f), 'utf8')
    for (const m of src.matchAll(/press\(\{[^{}]*?\bkey:\s*(['"`])((?:\\.|(?!\1).)*)\1/g)) {
      if (m[1] !== '`' || !m[2].includes('${')) literal.add(m[2])
      else patterns.push(new RegExp(`^${m[2].split(/\$\{[^}]*\}/).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+')}$`))
    }
  }
  return { literal, patterns }
}
