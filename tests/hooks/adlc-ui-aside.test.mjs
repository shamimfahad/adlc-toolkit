// Tests for scripts/adlc-ui.mjs `aside` and `stats` (REQ-003 TASK-003): REQ resolution, the
// attendance rules (marker, autopilot, sprint registry — also from a worktree), the snapshot and
// log writes, and the per-gate counts (AC5, AC7-AC9). Run: node --test tests/hooks/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync, realpathSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync, execFileSync } from 'node:child_process';
import { loadCatalog, fold, checkSurface, parseMessages, resolveReq, unattended, writeAside, asideStats } from '../../scripts/adlc-ui.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = join(ROOT, 'scripts', 'adlc-ui.mjs');
const ADLC = join(ROOT, 'scripts', 'adlc.mjs');
const CAT = loadCatalog();
const ID = 'REQ-900';
const SURFACE = `aside:${ID}`;

const marker = (phase) => `Phase: ${phase}\nREQ: ${ID}-fixture\nGate: 2/5\nAwaiting: approve the plan.\n`;
/** A throwaway vault with one REQ folder at the partitioned depth; `opts` adds marker/state/files. */
function vault({ phase = 'architect', state = { currentPhase: 2, gateState: 'awaiting' }, root } = {}) {
  const base = root ?? realpathSync(mkdtempSync(join(tmpdir(), 'adlc-ui-aside-')));
  const v = join(base, '.adlc');
  const folder = join(v, 'specs', '2026-11', 'sf', `${ID}-fixture`);
  mkdirSync(folder, { recursive: true });
  if (state) writeFileSync(join(folder, 'pipeline-state.json'), JSON.stringify(state));
  if (phase) writeFileSync(join(folder, '.awaiting-approval'), marker(phase));
  return { base, vault: v, folder, ui: join(folder, 'ui'), done: () => rmSync(base, { recursive: true, force: true }) };
}
const create = (surfaceId = SURFACE, extra = {}) => ({ version: '1.0', createSurface: { surfaceId, catalogId: CAT.catalogId, ...extra } });
const update = (components, surfaceId = SURFACE) => ({ version: '1.0', updateComponents: { surfaceId, components } });
const GOOD = () => [
  { id: 'root', component: 'Callout', tone: 'risk', text: 'The retry loop has no backoff cap.', children: ['f1'] },
  { id: 'f1', component: 'FileLink', path: 'src/net/retry.ts', line: 42 },
];
const jsonl = (...messages) => messages.map((m) => JSON.stringify(m)).join('\n');
const goodInput = (surfaceId = SURFACE, components = GOOD()) => jsonl(create(surfaceId), update(components, surfaceId));
const log = (v) => (existsSync(join(v.ui, 'asides.jsonl')) ? readFileSync(join(v.ui, 'asides.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
/** Nothing at all was written: no ui/ folder (no aside.json, no log, no temp file). */
const nothingWritten = (v) => assert.equal(existsSync(v.ui), false, `ui/ holds ${existsSync(v.ui) ? readdirSync(v.ui).join(', ') : ''}`);
const write = (v, input = goodInput(), req = ID) => writeAside({ vault: v.vault, req, input });

// ---------- a valid write ----------

test('aside: a valid write produces an aside.json that folds and checks clean, and one log line with the gate', () => {
  const v = vault({ phase: 'architect' });
  try {
    const r = write(v);
    assert.equal(r.code, 0, r.message);
    const text = readFileSync(join(v.ui, 'aside.json'), 'utf8');
    const { messages, problems: parseProblems } = parseMessages(text);
    assert.deepEqual(parseProblems, []);
    assert.equal(messages.length, 1, 'the snapshot is one createSurface message');
    const { surfaces, problems } = fold(messages);
    assert.deepEqual(problems, []);
    assert.deepEqual(Object.keys(surfaces), [SURFACE]);
    assert.deepEqual(checkSurface(surfaces[SURFACE], CAT), []);
    const lines = log(v);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].gate, 'architect');
    assert.equal(lines[0].surface, SURFACE);
    assert.equal(lines[0].components, 2);
    assert.equal(lines[0].bytes, Buffer.byteLength(text));
    assert.ok(!Number.isNaN(Date.parse(lines[0].at)));
    assert.deepEqual(readdirSync(v.ui).sort(), ['aside.json', 'asides.jsonl'], 'no temp file left behind');
  } finally { v.done(); }
});

test('aside: the snapshot carries metadata.extensions.adlc_gate equal to the marker Phase (ADV-004)', () => {
  const v = vault({ phase: 'verify' });
  try {
    assert.equal(write(v).code, 0);
    const snap = JSON.parse(readFileSync(join(v.ui, 'aside.json'), 'utf8'));
    assert.equal(snap.version, '1.0');
    assert.equal(snap.createSurface.surfaceId, SURFACE);
    assert.equal(snap.createSurface.catalogId, CAT.catalogId);
    assert.equal(snap.createSurface.metadata.extensions.adlc_gate, 'verify');
    assert.equal(snap.createSurface.metadata.extensions.adlc_writtenAt, log(v)[0].at);
  } finally { v.done(); }
});

test('aside: the snapshot holds the folded surface, not the raw messages (upsert by id)', () => {
  const v = vault();
  try {
    const later = [{ id: 'root', component: 'Callout', tone: 'info', text: 'See the plan.', children: ['f1'] }, { id: 'f1', component: 'FileLink', path: 'docs/plan.md' }];
    assert.equal(write(v, jsonl(create(), update(GOOD()), update(later))).code, 0);
    const snap = JSON.parse(readFileSync(join(v.ui, 'aside.json'), 'utf8'));
    assert.deepEqual(snap.createSurface.components, later);
  } finally { v.done(); }
});

test('aside: a second write replaces aside.json whole and adds a second log line; stats sums the gate', () => {
  const v = vault({ phase: 'architect' });
  try {
    assert.equal(write(v).code, 0);
    const small = [{ id: 'root', component: 'Note', text: 'Second thought.' }];
    assert.equal(write(v, goodInput(SURFACE, small)).code, 0);
    const snap = JSON.parse(readFileSync(join(v.ui, 'aside.json'), 'utf8'));
    assert.deepEqual(snap.createSurface.components, small, 'replaced whole, not merged');
    const lines = log(v);
    assert.equal(lines.length, 2);
    const s = asideStats(v.vault);
    assert.deepEqual(s.rows, [{ req: ID, path: `specs/2026-11/sf/${ID}-fixture`, gate: 'architect', writes: 2, bytes: lines[0].bytes + lines[1].bytes }]);
    const cli = spawnSync(process.execPath, [SCRIPT, 'stats', '--json', '--vault', v.vault], { encoding: 'utf8' });
    assert.equal(cli.status, 0, cli.stderr);
    const out = JSON.parse(cli.stdout);
    assert.equal(out.writes, 2);
    assert.equal(out.bytes, lines[0].bytes + lines[1].bytes);
    assert.equal(out.rows[0].writes, 2);
  } finally { v.done(); }
});

// ---------- refusals: each writes nothing ----------

/** Runs `fn` on a fresh vault, then asserts the refusal: exit 1, one sentence matching `why`, nothing written. */
function refused(name, setup, why, input = () => goodInput(), req = ID) {
  test(`aside refused: ${name}`, () => {
    const v = vault();
    try {
      setup?.(v);
      const r = write(v, input(), req);
      assert.equal(r.code, 1, r.message);
      assert.match(r.message, why);
      assert.match(r.message, /Nothing was written\.$/);
      assert.equal(r.message.split('\n').length, 1, 'one sentence, one line');
      nothingWritten(v);
    } finally { v.done(); }
  });
}

refused('no marker', (v) => rmSync(join(v.folder, '.awaiting-approval')), /no open gate/);
refused('a marker with no Phase: line', (v) => writeFileSync(join(v.folder, '.awaiting-approval'), 'REQ: x\n'), /no Phase: line/);
refused('mode "ship" in pipeline-state', (v) => writeFileSync(join(v.folder, 'pipeline-state.json'), JSON.stringify({ mode: 'ship' })), /autopilot/);
refused('an unreadable pipeline-state (fails closed)', (v) => writeFileSync(join(v.folder, 'pipeline-state.json'), '{nope'), /cannot be read/);
refused('a running sprint registry lists the REQ', (v) => {
  mkdirSync(join(v.vault, 'sprints', '2026-11'), { recursive: true });
  writeFileSync(join(v.vault, 'sprints', '2026-11', 'SPRINT-2026-11-25-1000.json'), JSON.stringify({ reqs: [{ id: `${ID}-fixture`, worktree: 'x', branch: 'y', status: 'running' }] }));
}, /lists REQ-900 as running/);
refused('wrong surface id', null, /exactly one surface, aside:REQ-900/, () => goodInput('aside:REQ-901'));
refused('two surfaces', null, /exactly one surface/, () => jsonl(create(), update(GOOD()), create('band'), update([{ id: 'root', component: 'Note', text: 'x' }], 'band')));
refused('13 components (over asideComponentsMax)', null, /13 components, over the limit of 12/, () => {
  const notes = Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, component: 'Note', text: `note ${i}` }));
  return goodInput(SURFACE, [{ id: 'root', component: 'Callout', text: 'x', children: ['f1'] }, { id: 'f1', component: 'FileLink', path: 'a.md' }, ...notes.slice(0, 11)]);
});
refused('more than 4096 bytes', null, /would be \d+ bytes, over the limit of 4096/, () => goodInput(SURFACE, [{ id: 'root', component: 'Note', text: 'x'.repeat(4200) }]));
refused('a surface problem (hook-only component)', null, /first: not-model-allowed — /, () => goodInput(SURFACE, [{ id: 'root', component: 'Markdown', text: 'x' }]));
refused('a different catalogId', null, /must name the catalog/, () => jsonl(create(SURFACE, { catalogId: 'https://example.com/other.json' }), update(GOOD())));
refused('bad JSON on stdin', null, /do not fold cleanly/, () => '{not json');
refused('unknown REQ', null, /No work folder for REQ-777/, undefined, 'REQ-777');

test('aside refused: two folders match the id → names both, writes nothing', () => {
  const v = vault();
  try {
    const twin = join(v.vault, 'bugs', `${ID}-twin`);
    mkdirSync(twin, { recursive: true });
    writeFileSync(join(twin, '.awaiting-approval'), marker('architect'));
    const r = write(v);
    assert.equal(r.code, 1);
    assert.match(r.message, /matches 2 folders/);
    assert.match(r.message, /REQ-900-fixture/);
    assert.match(r.message, /REQ-900-twin/);
    nothingWritten(v);
    assert.equal(existsSync(join(twin, 'ui')), false);
  } finally { v.done(); }
});

// ---------- resolveReq ----------

test('resolveReq: id, folder name, vault-relative and absolute path; skips _archive/', () => {
  const v = vault();
  try {
    mkdirSync(join(v.vault, 'specs', '_archive', `${ID}-fixture`), { recursive: true });
    const rel = `specs/2026-11/sf/${ID}-fixture`;
    for (const ref of [ID, `${ID}-fixture`, rel, `${rel}/`, v.folder]) {
      const r = resolveReq(v.vault, ref);
      assert.equal(r.folder, v.folder, ref);
      assert.equal(r.path, rel, ref);
      assert.equal(r.id, ID, ref);
    }
    assert.throws(() => resolveReq(v.vault, 'REQ-90'), /No work folder/);
    assert.throws(() => resolveReq(v.vault, 'specs/nope/REQ-1-x'), /No work folder at/);
  } finally { v.done(); }
});

test('unattended: a registry that lists the REQ as done, or another REQ as running, does not refuse', () => {
  const v = vault();
  try {
    mkdirSync(join(v.vault, 'sprints'), { recursive: true });
    writeFileSync(join(v.vault, 'sprints', 'SPRINT-2026-11-25-1000.json'), JSON.stringify({ reqs: [{ id: `${ID}-fixture`, status: 'done' }, { id: 'REQ-9001-other', status: 'running' }] }));
    assert.equal(unattended(v.vault, v.folder), null);
  } finally { v.done(); }
});

// ---------- worktree: the registry lives only in the main checkout (ADV-003) ----------

test('aside refused from a worktree when the main checkout registry lists the REQ as running', () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'adlc-ui-wt-')));
  const main = join(base, 'main');
  const wt = join(base, 'wt');
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-C', cwd, ...args], { stdio: 'ignore' });
  try {
    mkdirSync(main, { recursive: true });
    git(main, 'init', '-q');
    git(main, 'commit', '-q', '--allow-empty', '-m', 'init');
    git(main, 'worktree', 'add', '-q', wt);
    mkdirSync(join(main, '.adlc', 'sprints'), { recursive: true });
    writeFileSync(join(main, '.adlc', 'sprints', 'SPRINT-2026-11-25-1000.json'), JSON.stringify({ reqs: [{ id: `${ID}-fixture`, status: 'running' }] }));
    const v = vault({ root: wt });
    assert.equal(existsSync(join(v.vault, 'sprints')), false, 'the worktree vault has no registry of its own');
    const r = spawnSync(process.execPath, [SCRIPT, 'aside', '--req', ID], { encoding: 'utf8', cwd: wt, input: goodInput() });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /lists REQ-900 as running/);
    nothingWritten(v);
  } finally { rmSync(base, { recursive: true, force: true }); }
});

// ---------- the CLI ----------

test('cli aside: a valid write exits 0 through stdin; --req without a value exits 2', () => {
  const v = vault();
  try {
    const ok = spawnSync(process.execPath, [SCRIPT, 'aside', '--req', ID, '--vault', v.vault], { encoding: 'utf8', input: goodInput() });
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /Wrote .*ui\/aside\.json/);
    const bad = spawnSync(process.execPath, [SCRIPT, 'aside', '--vault', v.vault], { encoding: 'utf8', input: goodInput() });
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /usage:/);
  } finally { v.done(); }
});

test('stats: counts only live REQs, per gate; an empty vault reports zero', () => {
  const v = vault({ phase: 'architect' });
  try {
    assert.equal(asideStats(v.vault).writes, 0);
    assert.equal(write(v).code, 0);
    writeFileSync(join(v.folder, '.awaiting-approval'), marker('verify'));
    assert.equal(write(v).code, 0);
    const s = asideStats(v.vault);
    assert.deepEqual(s.rows.map((r) => [r.gate, r.writes]).sort(), [['architect', 1], ['verify', 1]]);
    // a cleaned-up REQ (only in _archive/) is not counted
    const archived = join(v.vault, 'specs', '_archive', 'REQ-800-old', 'ui');
    mkdirSync(archived, { recursive: true });
    writeFileSync(join(archived, 'asides.jsonl'), `${JSON.stringify({ at: 'x', gate: 'architect', bytes: 10, components: 1 })}\n`);
    assert.equal(asideStats(v.vault).writes, 2);
    const text = spawnSync(process.execPath, [SCRIPT, 'stats', '--vault', v.vault], { encoding: 'utf8' });
    assert.equal(text.status, 0, text.stderr);
    assert.match(text.stdout, /^ASIDES · 2 writes/);
    assert.match(text.stdout, /REQ-900\s+verify\s+1/);
  } finally { v.done(); }
});

// ---------- review round 1 ----------

refused('an unreadable SPRINT-*.json (fails closed)', (v) => {
  mkdirSync(join(v.vault, 'sprints'), { recursive: true });
  writeFileSync(join(v.vault, 'sprints', 'SPRINT-2026-11-25-1000.json'), '{nope');
}, /the sprint registry .*SPRINT-2026-11-25-1000\.json cannot be read/);

test('resolveReq: refuses paths that land outside the vault\'s live specs/ or bugs/ ', () => {
  const v = vault();
  const outside = realpathSync(mkdtempSync(join(tmpdir(), 'adlc-ui-out-')));
  try {
    const stray = join(outside, `${ID}-stray`);
    mkdirSync(stray);
    const archived = join(v.vault, 'specs', '_archive', `${ID}-old`);
    mkdirSync(archived, { recursive: true });
    const loose = join(v.vault, 'context', `${ID}-loose`);
    mkdirSync(loose, { recursive: true });
    const link = join(v.vault, 'specs', `${ID}-link`);
    symlinkSync(stray, link);
    for (const ref of [stray, relative(v.vault, stray), `specs/../${relative(v.vault, stray)}`, archived, 'specs/_archive/' + `${ID}-old`, loose, `context/${ID}-loose`, link]) {
      assert.throws(() => resolveReq(v.vault, ref), /is not a live work folder under specs\/ or bugs\//, ref);
    }
    // the same vault spelled through a symlinked parent still resolves (macOS /var vs /private/var)
    const alias = join(outside, 'alias');
    symlinkSync(v.base, alias);
    const r = resolveReq(join(alias, '.adlc'), join(alias, '.adlc', 'specs', '2026-11', 'sf', `${ID}-fixture`));
    assert.equal(r.path, `specs/2026-11/sf/${ID}-fixture`);
    assert.equal(r.folder, join(alias, '.adlc', 'specs', '2026-11', 'sf', `${ID}-fixture`));
    const w = writeAside({ vault: v.vault, req: stray, input: goodInput() });
    assert.equal(w.code, 1);
    assert.match(w.message, /Nothing was written\.$/);
    assert.equal(existsSync(join(stray, 'ui')), false);
  } finally { v.done(); rmSync(outside, { recursive: true, force: true }); }
});

test('aside: the log append fails → one sentence, exit 1, no stack trace; the snapshot stays', () => {
  const v = vault();
  try {
    mkdirSync(join(v.ui, 'asides.jsonl'), { recursive: true }); // a directory where the log file goes
    const r = write(v);
    assert.equal(r.code, 1, r.message);
    assert.match(r.message, /^Wrote .*ui\/aside\.json, but could not log it to ui\/asides\.jsonl \(EISDIR\)/);
    assert.equal(r.message.split('\n').length, 1);
    assert.ok(existsSync(join(v.ui, 'aside.json')));
    const cli = spawnSync(process.execPath, [SCRIPT, 'aside', '--req', ID, '--vault', v.vault], { encoding: 'utf8', input: goodInput() });
    assert.equal(cli.status, 1, cli.stderr);
    assert.doesNotMatch(cli.stderr, /\bat .*\.mjs:\d+/, 'no stack trace');
    assert.equal(cli.stderr.trim().split('\n').length, 1);
  } finally { v.done(); }
});

test('cli aside: --catalog is a usage error (exit 2), and nothing is written', () => {
  const v = vault();
  try {
    for (const args of [['--catalog', join(ROOT, 'core', 'ui', 'adlc-catalog.v1.json')], ['--catalog']]) {
      const r = spawnSync(process.execPath, [SCRIPT, 'aside', '--req', ID, '--vault', v.vault, ...args], { encoding: 'utf8', input: goodInput() });
      assert.equal(r.status, 2, r.stdout + r.stderr);
      assert.match(r.stderr, /^ui aside takes no --catalog/);
      assert.doesNotMatch(r.stderr, /ui aside [^\n]*--catalog <path>/, 'usage no longer offers --catalog for aside');
    }
    nothingWritten(v);
  } finally { v.done(); }
});

test('cli: a flag without its value on aside and stats → exit 2', () => {
  const v = vault();
  try {
    for (const args of [['aside', '--req', ID, '--vault'], ['aside', '--req', '--vault', v.vault], ['stats', '--vault'], ['stats', '--json', '--vault']]) {
      const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', input: goodInput() });
      assert.equal(r.status, 2, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
      assert.match(r.stderr, /usage:/);
    }
    nothingWritten(v);
  } finally { v.done(); }
});

test('cli: ui aside through scripts/adlc.mjs writes, and passes a refusal\'s exit 1 through', () => {
  const v = vault();
  try {
    const ok = spawnSync(process.execPath, [ADLC, 'ui', 'aside', '--req', ID, '--vault', v.vault], { encoding: 'utf8', input: goodInput() });
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /Wrote .*ui\/aside\.json/);
    assert.equal(log(v).length, 1);
    const no = spawnSync(process.execPath, [ADLC, 'ui', 'aside', '--req', 'REQ-777', '--vault', v.vault], { encoding: 'utf8', input: goodInput() });
    assert.equal(no.status, 1, no.stdout + no.stderr);
    assert.match(no.stderr, /No work folder for REQ-777/);
  } finally { v.done(); }
});

// ---------- review round 2 ----------

test('resolveReq: an _ARCHIVE spelling on a case-insensitive disk is still refused', (t) => {
  const v = vault();
  try {
    const archived = join(v.vault, 'specs', '_archive', '2026-10', 'sf', 'REQ-sf-001-old');
    mkdirSync(archived, { recursive: true });
    writeFileSync(join(archived, '.awaiting-approval'), marker('architect'));
    const upper = 'specs/_ARCHIVE/2026-10/sf/REQ-sf-001-old';
    if (!existsSync(join(v.vault, upper))) { t.skip('this file system is case-sensitive, so _ARCHIVE is a different, missing folder'); return; }
    assert.throws(() => resolveReq(v.vault, upper), /is not a live work folder under specs\/ or bugs\//);
    const w = writeAside({ vault: v.vault, req: upper, input: goodInput('aside:REQ-sf-001') });
    assert.equal(w.code, 1, w.message);
    assert.match(w.message, /Nothing was written\.$/);
    assert.equal(existsSync(join(archived, 'ui')), false);
    // the stats walk skips it in any case too
    mkdirSync(join(v.vault, 'bugs', '_Archive', 'BUG-001-old'), { recursive: true });
    assert.ok(!resolveReqSafe(v.vault, 'BUG-001'));
  } finally { v.done(); }
});
const resolveReqSafe = (vaultDir, ref) => { try { return resolveReq(vaultDir, ref); } catch { return null; } };

test('resolveReq: a symlink alias named for another id is refused; one with the same id takes the real folder\'s id', () => {
  const v = vault();
  try {
    const alias = join(v.vault, 'specs', 'REQ-9-alias');
    symlinkSync(v.folder, alias);
    assert.throws(() => resolveReq(v.vault, 'specs/REQ-9-alias'), /names REQ-9 but is the folder of REQ-900, so it is refused/);
    const w = write(v, goodInput('aside:REQ-9'), 'specs/REQ-9-alias');
    assert.equal(w.code, 1, w.message);
    nothingWritten(v);
    const same = join(v.vault, 'specs', `${ID}-other-name`);
    symlinkSync(v.folder, same);
    const r = resolveReq(v.vault, `specs/${ID}-other-name`);
    assert.equal(r.id, ID);
    assert.equal(r.path, `specs/2026-11/sf/${ID}-fixture`);
  } finally { v.done(); }
});

test('aside: ui/ cannot be created → "Cannot write", exit 1', () => {
  const v = vault();
  try {
    writeFileSync(v.ui, 'a file where the ui/ folder goes');
    const r = write(v);
    assert.equal(r.code, 1, r.message);
    assert.match(r.message, /^Cannot write specs\/2026-11\/sf\/REQ-900-fixture\/ui\/aside\.json \(E[A-Z]+\)\. Nothing was written\.$/);
    assert.equal(readFileSync(v.ui, 'utf8'), 'a file where the ui/ folder goes');
    const cli = spawnSync(process.execPath, [SCRIPT, 'aside', '--req', ID, '--vault', v.vault], { encoding: 'utf8', input: goodInput() });
    assert.equal(cli.status, 1, cli.stderr);
    assert.match(cli.stderr, /^Cannot write /);
    assert.doesNotMatch(cli.stderr, /\bat .*\.mjs:\d+/, 'no stack trace');
  } finally { v.done(); }
});

test('aside: the rename fails (a directory named aside.json) → "Cannot write", exit 1, no temp file left in ui/', () => {
  const v = vault();
  try {
    mkdirSync(join(v.ui, 'aside.json'), { recursive: true }); // a directory where the snapshot file goes
    const r = write(v);
    assert.equal(r.code, 1, r.message);
    assert.match(r.message, /^Cannot write specs\/2026-11\/sf\/REQ-900-fixture\/ui\/aside\.json \(E[A-Z]+\)\. Nothing was written\.$/);
    assert.deepEqual(readdirSync(v.ui), ['aside.json'], 'only the blocking directory is left — no temp file');
    const cli = spawnSync(process.execPath, [SCRIPT, 'aside', '--req', ID, '--vault', v.vault], { encoding: 'utf8', input: goodInput() });
    assert.equal(cli.status, 1, cli.stdout + cli.stderr);
    assert.match(cli.stderr.trim(), /^Cannot write specs\/2026-11\/sf\/REQ-900-fixture\/ui\/aside\.json \(E[A-Z]+\)\. Nothing was written\.$/);
    assert.doesNotMatch(cli.stderr, /\bat .*\.mjs:\d+/, 'no stack trace');
    assert.deepEqual(readdirSync(v.ui), ['aside.json'], 'the CLI leaves no temp file either');
  } finally { v.done(); }
});

test('cli: a missing vault → one sentence, exit 1, for aside and stats', () => {
  const empty = realpathSync(mkdtempSync(join(tmpdir(), 'adlc-ui-novault-')));
  try {
    const gone = join(empty, 'nope', '.adlc');
    const a = spawnSync(process.execPath, [SCRIPT, 'aside', '--req', ID, '--vault', gone], { encoding: 'utf8', input: goodInput() });
    assert.equal(a.status, 1, a.stdout + a.stderr);
    assert.equal(a.stderr.trim(), `No vault at ${gone}. Nothing was written.`);
    const s = spawnSync(process.execPath, [SCRIPT, 'stats', '--vault', gone], { encoding: 'utf8' });
    assert.equal(s.status, 1, s.stdout + s.stderr);
    assert.equal(s.stderr.trim(), `No vault at ${gone}.`);
    assert.equal(existsSync(gone), false);
    // no --vault, and no .adlc here or above → the "pass --vault" sentence
    for (let d = empty; ; d = dirname(d)) {
      assert.equal(existsSync(join(d, '.adlc')), false, `the temp dir must have no .adlc above it, but ${d} has one`);
      if (dirname(d) === d) break;
    }
    const here = spawnSync(process.execPath, [SCRIPT, 'stats'], { encoding: 'utf8', cwd: empty });
    assert.equal(here.status, 1, here.stdout + here.stderr);
    assert.equal(here.stderr.trim(), 'No .adlc vault found here or above; pass --vault <dir>.');
  } finally { rmSync(empty, { recursive: true, force: true }); }
});
