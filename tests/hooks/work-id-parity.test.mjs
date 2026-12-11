// The work-item id pattern (REQ-042, REQ-sf-042, BUG-7, ...) lives in five places that cannot share one
// import: core/manifest.json -> layout.idPattern (the source), scripts/vault-gen.mjs and scripts/adlc-ui.mjs
// (WORK_ID_SRC), the trail hook (ID_SRC) and the flightdeck mod's model.ts (ID_SRC; the mod cannot import
// the hook or the scripts). This test reads each as text and fails when any copy differs.
// Grammar: core/VAULT-LAYOUT.md -> Work-item IDs. Run: node --test tests/hooks/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const COPIES = [
  ['scripts/vault-gen.mjs', 'WORK_ID_SRC'],
  ['scripts/adlc-ui.mjs', 'WORK_ID_SRC'],
  ['core/extras/claude/hooks/adlc-trail.mjs', 'ID_SRC'],
  ['core/extras/claude/mods/adlc-flightdeck/hooks/model.ts', 'ID_SRC'],
];

/** The pattern a `const NAME = '...'` line holds, with the JS string escaping undone (`\\d` -> `\d`). */
function patternOf(rel, name) {
  const text = readFileSync(join(ROOT, rel), 'utf8');
  const m = new RegExp(`(?:^|\\n)\\s*(?:export\\s+)?const ${name}\\s*=\\s*'([^'\\n]*)'`).exec(text);
  assert.ok(m, `no single-quoted const ${name} in ${rel}`);
  return m[1].replace(/\\(.)/g, '$1');
}

test('every copy of the work-id pattern equals core/manifest.json -> layout.idPattern', () => {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'core', 'manifest.json'), 'utf8'));
  const source = manifest.layout && manifest.layout.idPattern;
  assert.equal(typeof source, 'string', 'core/manifest.json has no layout.idPattern');
  for (const [rel, name] of COPIES) {
    assert.equal(patternOf(rel, name), source, `${rel} ${name} drifted from core/manifest.json layout.idPattern`);
  }
});

test('the pattern still reads every id scheme the vault grammar names', () => {
  const id = new RegExp(`^${patternOf(...COPIES[1])}$`);
  for (const ok of ['REQ-042', 'REQ-sf-042', 'REQ-842', 'BUG-7']) assert.match(ok, id);
  for (const bad of ['REQ-1sf-042', 'TASK-1', 'REQ-', 'req-042']) assert.doesNotMatch(bad, id);
});
