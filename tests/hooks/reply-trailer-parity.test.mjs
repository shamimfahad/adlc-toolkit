// The cockpit's trailer grammar (GATE-PROTOCOL → The address) lives twice: TRAILER in the trail hook, which lifts
// it out of a reply, and REPLY_TRAILER in the flightdeck mod's vault.ts, which reads the replies it sends (the mod
// cannot import the hook). This test reads both as text and fails when they differ. Run: node --test tests/hooks/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLAUDE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'core', 'extras', 'claude');
const HOOK = join(CLAUDE, 'hooks', 'adlc-trail.mjs');
const MOD = join(CLAUDE, 'mods', 'adlc-flightdeck', 'hooks', 'vault.ts');

/** The regex literal assigned to `const <name>`, as written, without a trailing semicolon. */
function literalOf(file, name) {
  const m = new RegExp(`const ${name}\\s*=\\s*(/.*/[a-z]*);?[ \\t]*\\r?$`, 'm').exec(readFileSync(file, 'utf8'));
  assert.ok(m, `no ${name} regex in ${file}`);
  return m[1];
}

test('the hook and the mod read the same reply trailer', () => {
  assert.equal(literalOf(MOD, 'REPLY_TRAILER'), literalOf(HOOK, 'TRAILER'));
});
