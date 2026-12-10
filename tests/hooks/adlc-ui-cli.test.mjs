// Tests for `node scripts/adlc.mjs ui …` (REQ-003 TASK-004, AC10): the dispatcher hands the verb to
// scripts/adlc-ui.mjs and passes its exit code through; usage lists the ui verbs. Run: node --test tests/hooks/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ADLC = join(ROOT, 'scripts', 'adlc.mjs');
const run = (args) => spawnSync(process.execPath, [ADLC, ...args], { encoding: 'utf8' });

test('adlc.mjs ui validate → PASS, exit 0', () => {
  const r = run(['ui', 'validate']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.trim(), 'PASS');
});

test('adlc.mjs ui validate --surface <bad> → FAIL, exit 1', () => {
  const dir = mkdtempSync(join(tmpdir(), 'adlc-ui-cli-'));
  try {
    const f = join(dir, 'bad.jsonl');
    // An update before any create, of a component the catalog does not know.
    writeFileSync(f, `${JSON.stringify({ version: '1.0', updateComponents: { surfaceId: 'aside:REQ-003', components: [{ id: 'root', component: 'Nope' }] } })}\n`);
    const r = run(['ui', 'validate', '--surface', f]);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /FAIL \(\d+ problems?\)\s*$/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('adlc.mjs ui with no verb, or an unknown verb → usage, exit 2', () => {
  for (const args of [['ui'], ['ui', 'nope']]) {
    const r = run(args);
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /ui validate/);
  }
});

test('adlc.mjs with no args prints a usage that lists ui validate, ui aside and ui stats', () => {
  const r = run([]);
  assert.equal(r.status, 0, r.stderr);
  const out = r.stdout + r.stderr;
  for (const verb of ['ui validate', 'ui aside', 'ui stats']) assert.ok(out.includes(verb), `usage lacks "${verb}":\n${out}`);
});
