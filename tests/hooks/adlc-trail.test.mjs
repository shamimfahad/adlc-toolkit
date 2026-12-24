// Tests for core/extras/claude/hooks/adlc-trail.mjs (REQ-002): the reader condition, ask rounds that
// never close a gate round, the DEBRIEF header, and stats. Run: node --test tests/hooks/*.test.mjs
// Lives outside core/ on purpose: the build copies core/extras to users, and tests are not theirs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { readerOf, autoPhasesOf, ASK_LINE, TRAILER, isFinished } from '../../core/extras/claude/hooks/adlc-trail.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'core', 'extras', 'claude', 'hooks', 'adlc-trail.mjs');
const NOW = Date.parse('2026-11-08T12:00:00Z');
const hoursAgo = (h) => new Date(NOW - h * 3_600_000).toISOString();
const ME = 'Shamim Fahad';

/** A REQ the user flew themselves, recently, looking at the code: warm. Each test tips one input. */
function base() {
  return {
    1: { gates: [{ at: hoursAgo(5), decision: 'approve', via: 'typed', by: ME }] },
    2: { gates: [{ at: hoursAgo(4), decision: 'approve', via: 'typed', by: ME }] },
    3: { gates: [{ at: hoursAgo(3), decision: 'approve', viewed: '5/6', via: 'pane', by: ME }] },
    4: { gates: [{ at: hoursAgo(1), decision: 'approve', viewed: '4/6', via: 'pane', by: ME }] },
  };
}
const reader = (phases, extra = {}) => readerOf({ phases, user: ME, now: NOW, autoPhases: [], ...extra });

// ---------- readerOf ----------

test('readerOf: the user flew it, recently, looking → warm', () => {
  const r = reader(base());
  assert.equal(r.reader, 'warm');
  assert.match(r.why, /you answered 4 gates · last 1h ago/);
});

test('readerOf: lowest viewed under 1/2 at review → cold', () => {
  const p = base(); p[4].gates[0].viewed = '2/7';
  const r = reader(p);
  assert.equal(r.reader, 'cold');
  assert.match(r.why, /viewed 2\/7 at review/);
});

test('readerOf: exactly 1/2 is not under 1/2', () => {
  const p = base(); p[3].gates[0].viewed = '3/6';
  assert.equal(reader(p).reader, 'warm');
});

test('readerOf: a pane round at implement/review with no viewed count → cold', () => {
  const p = base(); delete p[3].gates[0].viewed; delete p[4].gates[0].viewed;
  p[4].gates[0].via = 'typed'; // one pane round unseen of four: under half, so only the viewed reason fires
  const r = reader(p);
  assert.equal(r.reader, 'cold');
  assert.equal(r.why, 'no viewed count at implement or review');
});

test('readerOf: every round typed, recent, no viewed count → warm (CORR-001)', () => {
  const p = base(); delete p[3].gates[0].viewed; delete p[4].gates[0].viewed;
  p[3].gates[0].via = 'typed'; p[4].gates[0].via = 'typed';
  const r = reader(p);
  assert.equal(r.reader, 'warm');
  assert.match(r.why, /you answered 4 gates · last 1h ago/);
});

test('readerOf: half the implement/review rounds answered from the pane unseen → cold (CORR-006)', () => {
  const p = base();
  p[3].gates.unshift({ at: hoursAgo(3.5), decision: 'fix', via: 'pane', by: ME });
  p[4].gates.unshift({ at: hoursAgo(1.5), decision: 'revise', via: 'pane', by: ME });
  const r = reader(p);
  assert.equal(r.reader, 'cold');
  assert.equal(r.why, '2 of 4 gates at implement and review answered from the pane unseen');
});

test('readerOf: one unseen pane round of three at implement/review is under half → warm', () => {
  const p = base(); p[4].gates.unshift({ at: hoursAgo(1.5), decision: 'revise', via: 'pane', by: ME });
  assert.equal(reader(p).reader, 'warm');
});

test('readerOf: pane answers at spec, architect and ship (no viewed there) never count → warm (CORR-006)', () => {
  const p = base(); p[1].gates[0].via = 'pane'; p[2].gates[0].via = 'pane';
  p[5] = { gates: [{ at: hoursAgo(0.5), decision: 'approve', via: 'pane', by: ME }] };
  const r = reader(p);
  assert.equal(r.reader, 'warm');
  assert.match(r.why, /you answered 5 gates/);
});

test('readerOf: all four gates from the pane, every file viewed at implement and review → warm', () => {
  const p = base(); for (const ph of Object.values(p)) ph.gates[0].via = 'pane';
  p[3].gates[0].viewed = '6/6'; p[4].gates[0].viewed = '6/6';
  const r = reader(p);
  assert.equal(r.reader, 'warm');
  assert.match(r.why, /you answered 4 gates · last 1h ago/);
});

test('readerOf: a phase cleared by the decision-maker → cold', () => {
  const r = reader(base(), { autoPhases: [2] });
  assert.equal(r.reader, 'cold');
  assert.match(r.why, /architect cleared by the decision-maker/);
});

test('readerOf: 24 hours or more since the last gate round → cold', () => {
  const r = readerOf({ phases: base(), user: ME, now: NOW + 23 * 3_600_000, autoPhases: [] });
  assert.equal(r.reader, 'cold');
  assert.match(r.why, /24h since the last gate/);
  assert.equal(readerOf({ phases: base(), user: ME, now: NOW + 22 * 3_600_000 }).reader, 'warm');
});

test('readerOf: days are counted from 48h', () => {
  const r = readerOf({ phases: base(), user: ME, now: NOW + 71 * 3_600_000 });
  assert.match(r.why, /3 days since the last gate/);
});

test('readerOf: every gate round by someone else → handover', () => {
  const p = base(); for (const ph of Object.values(p)) ph.gates[0].by = 'Ada Lovelace';
  const r = reader(p);
  assert.equal(r.reader, 'handover');
  assert.match(r.why, /Ada Lovelace, none by you/);
});

test('readerOf: handover wins over cold (first match)', () => {
  const p = base(); for (const ph of Object.values(p)) ph.gates[0].by = 'Ada Lovelace';
  p[4].gates[0].viewed = '0/9';
  assert.equal(reader(p, { autoPhases: [1] }).reader, 'handover');
});

test('readerOf: a mixed REQ (one round by the user) is not a handover', () => {
  const p = base(); for (const n of [1, 2, 3]) p[n].gates[0].by = 'Ada Lovelace';
  assert.equal(reader(p).reader, 'warm');
});

test('readerOf: an empty user (no git name) skips the handover rule (R2-003)', () => {
  const p = base(); for (const ph of Object.values(p)) ph.gates[0].by = 'Ada Lovelace';
  assert.equal(readerOf({ phases: p, user: '', now: NOW }).reader, 'warm');
  assert.equal(readerOf({ phases: p, user: '   ', now: NOW }).reader, 'warm');
  p[4].gates[0].viewed = '1/9';
  assert.equal(readerOf({ phases: p, user: '', now: NOW }).reader, 'cold');
});

test('readerOf: rounds with no `by` never make a handover (R2-003)', () => {
  const p = base(); for (const ph of Object.values(p)) delete ph.gates[0].by;
  assert.equal(reader(p).reader, 'warm');
  p[4].gates[0].viewed = '1/9';
  assert.equal(reader(p).reader, 'cold');
});

test('readerOf: author match ignores case and spaces', () => {
  assert.equal(readerOf({ phases: base(), user: '  shamim fahad ', now: NOW }).reader, 'warm');
});

test('readerOf: a fresh summary by the user with every gate round by others → handover (ADV-003)', () => {
  const p = base(); for (const ph of Object.values(p)) ph.gates[0].by = 'Ada Lovelace';
  p[5] = { gates: [{ at: hoursAgo(0), decision: 'summary', note: 'compaction in register', via: 'typed', by: ME }] };
  assert.equal(reader(p).reader, 'handover');
});

test('readerOf: ask rounds never reset the clock', () => {
  const p = base();
  p[5] = { gates: [
    { at: new Date(NOW + 30 * 3_600_000).toISOString(), decision: 'summary', via: 'typed', by: ME },
    { at: new Date(NOW + 30 * 3_600_000).toISOString(), decision: 'debrief', note: 'lead', via: 'typed', by: ME },
  ] };
  p[2].gates.unshift({ at: new Date(NOW + 30 * 3_600_000).toISOString(), decision: 'predict', note: 'x', via: 'typed', by: ME });
  const r = readerOf({ phases: p, user: ME, now: NOW + 30 * 3_600_000 });
  assert.equal(r.reader, 'cold');
  assert.match(r.why, /since the last gate/);
});

test('readerOf: open (undecided) rounds are ignored', () => {
  const p = base(); p[5] = { gates: [{ at: hoursAgo(0), card: { verdict: 'ready' } }] };
  assert.equal(reader(p).reader, 'warm');
});

test('readerOf: no gate answered yet → warm, and it says so', () => {
  assert.deepEqual(reader({}), { reader: 'warm', why: 'no gate answered yet' });
  assert.equal(readerOf().reader, 'warm');
});

test('readerOf: several tips are all named', () => {
  const p = base(); p[4].gates[0].viewed = '1/9';
  const r = reader(p, { autoPhases: [3] });
  assert.match(r.why, /viewed 1\/9 at review · implement cleared by the decision-maker/);
});

// ---------- autoPhasesOf ----------

const DECISIONS = `# Gate decisions — REQ-900

## [2026-11-07T10:00Z] ARCHITECT gate — APPROVE

| Field | Value |
|---|---|
| Verdict | APPROVE |

## [2026-11-07T11:00Z] REVIEW gate — HALT

**Open question for the human:** …

## [2026-11-07T12:00Z] implement gate — REWORK
`;

test('autoPhasesOf: APPROVE counts; HALT and REWORK went to a human', () => {
  assert.deepEqual(autoPhasesOf(DECISIONS), [2]);
});

test('autoPhasesOf: the phase-name map', () => {
  const entry = (name) => `## [t] ${name} gate — APPROVE\n`;
  assert.deepEqual(autoPhasesOf(['spec', 'architect', 'implement', 'verify', 'review', 'ship', 'nonsense'].map(entry).join('')), [1, 2, 3, 4, 5]);
  assert.deepEqual(autoPhasesOf(''), []);
  assert.deepEqual(autoPhasesOf(null), []);
});

// ---------- ASK_LINE ----------

test('ASK_LINE: DEBRIEF, ASK · Predict and ASK · Summary are not gates', () => {
  assert.ok(ASK_LINE.test('DEBRIEF · REQ-002-debrief · for: lead'));
  assert.ok(ASK_LINE.test('intro\n**DEBRIEF · REQ-002'));
  assert.ok(ASK_LINE.test('## ASK · Predict · REQ-002'));
  assert.ok(ASK_LINE.test('ASK · Summary · REQ-002'));
});

test('ASK_LINE: a gate card and a mid-line mention are not asks', () => {
  assert.ok(!ASK_LINE.test('GATE 5/5 · REQ-002 · ship'));
  assert.ok(!ASK_LINE.test('see the DEBRIEF · section'));
  assert.ok(!ASK_LINE.test('DEBRIEF\nIN ONE BREATH'));
});

// ---------- the CLI, against a throwaway vault ----------

function vault(phases, extra = {}) {
  const root = mkdtempSync(join(tmpdir(), 'adlc-trail-'));
  const folder = join(root, '.adlc', 'specs', 'REQ-900-fixture');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'pipeline-state.json'), JSON.stringify({ req: 'REQ-900-fixture', currentPhase: 5, gateState: 'awaiting', phases }, null, 2));
  for (const [name, text] of Object.entries(extra)) writeFileSync(join(folder, name), text);
  return { root, folder, vault: join(root, '.adlc'), state: () => JSON.parse(readFileSync(join(folder, 'pipeline-state.json'), 'utf8')), done: () => rmSync(root, { recursive: true, force: true }) };
}
const run = (v, ...args) => {
  const r = spawnSync(process.execPath, [SCRIPT, ...args, '--vault', v.vault], { encoding: 'utf8', cwd: v.root });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};

test('import runs nothing: the module loads without reading stdin or exiting', () => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(SCRIPT)}); console.log('alive');`], { encoding: 'utf8', input: '{"hook_event_name":"Stop"}' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'alive');
});

test('the main guard still runs the CLI through a symlink (an installed hook)', (t) => {
  const v = vault({});
  t.after(v.done);
  const link = join(v.root, 'adlc-trail.mjs');
  symlinkSync(SCRIPT, link);
  const r = spawnSync(process.execPath, [link, 'reader', '--req', 'REQ-900-fixture', '--by', ME, '--vault', v.vault], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'warm — no gate answered yet');
});

test('trail gate --decision debrief leaves an open gate round open; the answer closes it', (t) => {
  const v = vault({ 5: { gates: [{ at: hoursAgo(0), card: { verdict: 'ready to ship' } }] } });
  t.after(v.done);
  const out = run(v, 'gate', '--req', 'REQ-900-fixture', '--decision', 'debrief', '--note', 'lead · the trail', '--by', ME);
  assert.match(out, /phase 5 round 1 → debrief/);
  let g = v.state().phases[5].gates;
  assert.equal(g.length, 2);
  assert.equal(g[0].decision, 'debrief');
  assert.equal(g[0].note, 'lead · the trail');
  assert.equal(g[1].decision, undefined);
  assert.equal(g[1].card.verdict, 'ready to ship');
  run(v, 'gate', '--req', 'REQ-900-fixture', '--decision', 'approve', '--by', ME);
  g = v.state().phases[5].gates;
  assert.equal(g.length, 2);
  assert.equal(g[1].decision, 'approve');
  assert.equal(g[1].card.verdict, 'ready to ship');
});

test('trail gate: summary and predict also never close an open round', (t) => {
  const v = vault({ 5: { gates: [{ at: hoursAgo(0), card: { verdict: 'v' } }] } });
  t.after(v.done);
  run(v, 'gate', '--req', 'REQ-900-fixture', '--decision', 'summary', '--note', 'my words', '--by', ME);
  run(v, 'gate', '--req', 'REQ-900-fixture', '--decision', 'predict', '--note', 'skip', '--by', ME);
  const g = v.state().phases[5].gates;
  assert.deepEqual(g.map((r) => r.decision ?? null), ['summary', 'predict', null]);
});

test('trail gate --decision debrief with no open round appends', (t) => {
  const v = vault({ 5: { gates: [{ at: hoursAgo(1), decision: 'revise', by: ME }] } });
  t.after(v.done);
  const out = run(v, 'gate', '--req', 'REQ-900-fixture', '--decision', 'debrief', '--note', 'skip', '--by', ME);
  assert.match(out, /round 2 → debrief/);
  assert.deepEqual(v.state().phases[5].gates.map((r) => r.decision), ['revise', 'debrief']);
});

test('trail stats: a debrief round is not a gate round; debrief asked / skipped is reported', (t) => {
  const v = vault({
    4: { gates: [{ at: hoursAgo(2), decision: 'approve', viewed: '3/4', via: 'pane', by: ME }] },
    5: { gates: [{ at: hoursAgo(1), decision: 'debrief', note: 'skip', via: 'typed', by: ME }, { at: hoursAgo(0), card: { verdict: 'v' } }] },
  });
  t.after(v.done);
  const s = JSON.parse(run(v, 'stats', '--json'));
  assert.equal(s.compactions.gates, 2); // the approve and the open ship round, not the debrief
  assert.equal(s.via.answers, 1);
  assert.deepEqual(s.debrief, { items: 1, asked: 1, skipped: 1 });
  assert.equal(s.perItem[0].debrief, 'skipped');
  assert.match(run(v, 'stats'), /^debrief {5}1 of 1 items asked · 1 skipped$/m);
});

test('trail reader: autoPhases from gate-decisions.md (APPROVE counts, HALT does not)', (t) => {
  const recent = { 3: { gates: [{ at: new Date().toISOString(), decision: 'approve', viewed: '6/6', via: 'pane', by: ME }] } };
  const v = vault(recent, { 'gate-decisions.md': DECISIONS });
  t.after(v.done);
  const out = run(v, 'reader', '--req', 'REQ-900-fixture', '--by', ME);
  assert.match(out, /^cold — architect cleared by the decision-maker$/);
  const w = vault(recent, { 'gate-decisions.md': '## [t] REVIEW gate — HALT\n' });
  t.after(w.done);
  assert.match(run(w, 'reader', '--req', 'REQ-900-fixture', '--by', ME), /^warm — you answered 1 gate · last under an hour ago$/);
});

// ---------- the address: the item, gate and round a cockpit reply answers (GATE-PROTOCOL → The address) ----------

const OPEN = () => ({ 5: { gates: [{ at: hoursAgo(0), card: { verdict: 'v' } }] } });
const gate = (v, note, ...more) => spawnSync(process.execPath, [SCRIPT, 'gate', '--req', 'REQ-900-fixture', '--decision', 'approve', '--note', note, '--by', ME, ...more, '--vault', v.vault], { encoding: 'utf8', cwd: v.root });

test('TRAILER: the addressed and the older forms', () => {
  const groups = (s) => { const m = TRAILER.exec(s); return m && m.slice(1); };
  assert.deepEqual(groups('approve\n\n[flightdeck] REQ-sf-042 · implement gate · round 2 · viewed 4/7 files'), ['REQ-sf-042', 'implement', '2', '4', '7']);
  assert.deepEqual(groups('approve\n\n[flightdeck] BUG-017 · ship gate · round 1 · pane'), ['BUG-017', 'ship', '1', undefined, undefined]);
  assert.deepEqual(groups('approve [flightdeck] viewed 1/1 file'), [undefined, undefined, undefined, '1', '1']);
  assert.deepEqual(groups('approve\n\n[flightdeck] pane'), [undefined, undefined, undefined, undefined, undefined]);
  assert.equal(groups('approve [flightdeck] REQ-1 · ship gate · pane'), null); // half an address is no trailer
  assert.equal(groups('[flightdeck] pane, then more words'), null);
});

test('trail gate: an addressed reply with a viewed count closes the round and is marked addressed', (t) => {
  const v = vault(OPEN());
  t.after(v.done);
  const r = gate(v, 'approve but watch the cap\n\n[flightdeck] REQ-900 · ship gate · round 1 · viewed 4/7 files');
  assert.equal(r.status, 0, r.stderr);
  const [g, ...rest] = v.state().phases[5].gates;
  assert.equal(rest.length, 0);
  assert.deepEqual([g.decision, g.note, g.viewed, g.via, g.addressed], ['approve', 'approve but watch the cap', '4/7', 'pane', true]);
});

test('trail gate: an addressed reply ending in pane; the ID and the full folder name both name the item', (t) => {
  for (const id of ['REQ-900', 'REQ-900-fixture']) {
    const v = vault(OPEN());
    t.after(v.done);
    const r = gate(v, `approve\n\n[flightdeck] ${id} · ship gate · round 1 · pane`);
    assert.equal(r.status, 0, r.stderr);
    const g = v.state().phases[5].gates[0];
    assert.deepEqual([g.decision, g.note, g.viewed, g.via, g.addressed], ['approve', undefined, undefined, 'pane', true]);
  }
});

test('trail gate: the older trailers still parse, with no address; a typed reply has neither', (t) => {
  const v = vault({});
  t.after(v.done);
  assert.equal(gate(v, 'approve\n\n[flightdeck] viewed 4/7 files').status, 0);
  assert.equal(gate(v, 'approve\n\n[flightdeck] pane').status, 0);
  assert.equal(gate(v, 'approve').status, 0);
  assert.deepEqual(v.state().phases[5].gates.map((g) => [g.via, g.viewed, g.note, g.addressed]), [['pane', '4/7', undefined, undefined], ['pane', undefined, undefined, undefined], ['typed', undefined, undefined, undefined]]);
});

test('trail gate: a reply addressed to another item is refused and nothing is written', (t) => {
  const v = vault(OPEN());
  t.after(v.done);
  const file = join(v.folder, 'pipeline-state.json');
  const before = readFileSync(file, 'utf8');
  for (const id of ['REQ-901-other', 'REQ-900-other-slug', 'REQ-9', 'BUG-900-fixture']) {
    const r = gate(v, `approve\n\n[flightdeck] ${id} · ship gate · round 1 · pane`);
    assert.equal(r.status, 1);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, `trail: reply addressed to ${id}, not REQ-900-fixture — not recorded\n`);
    assert.equal(readFileSync(file, 'utf8'), before);
  }
});

test('trail gate: a gate or round that differs is recorded — the skill judges those', (t) => {
  const v = vault(OPEN());
  t.after(v.done);
  assert.equal(gate(v, 'approve\n\n[flightdeck] REQ-900 · verify gate · round 9 · pane').status, 0);
  assert.equal(v.state().phases[5].gates[0].addressed, true);
});

// ---------- a shipped item is finished: the hook leaves it alone, stats count it with the records ----------

test('finished items: status shipped, and the older signals, are not in flight', (t) => {
  const setState = (v, over) => writeFileSync(join(v.folder, 'pipeline-state.json'), JSON.stringify({ req: 'REQ-900-fixture', phases: {}, ...over }));
  const start = (v) => {
    const r = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', cwd: v.root, input: JSON.stringify({ hook_event_name: 'SessionStart', cwd: v.root, session_id: 's1' }) });
    assert.equal(r.status, 0, r.stderr);
    return Object.keys(v.state().phases).length;
  };
  const v = vault({});
  t.after(v.done);
  for (const done of [{ currentPhase: 5, gateState: 'cleared', status: 'shipped' }, { currentPhase: 1, gateState: 'cleared', status: 'shipped' }, { currentPhase: 5, gateState: 'awaiting', prState: 'merged' }, { currentPhase: 5, gateState: 'cleared', prState: 'awaiting-user-action' }]) {
    setState(v, done);
    assert.equal(start(v), 0, JSON.stringify(done));
    const s = JSON.parse(run(v, 'stats', '--json'));
    assert.deepEqual([s.items, s.inFlight, s.records], [1, 0, 1]);
  }
  setState(v, { currentPhase: 5, gateState: 'awaiting' });
  assert.equal(start(v), 1); // control: a ship gate still open is in flight
  assert.equal(JSON.parse(run(v, 'stats', '--json')).inFlight, 1);
});

// One table, every reader: the hook, the mod's isActive (read as text and run), the statusline, the index and the compact brief.
const FINISHED = [
  [true, 'shipped', { currentPhase: 5, gateState: 'cleared', status: 'shipped' }],
  [true, 'reported merge', { currentPhase: 5, gateState: 'awaiting', prState: 'merged' }],
  [true, 'old REQ approved at ship', { currentPhase: 5, gateState: 'cleared', currentPhaseGate: 'ship', prState: 'awaiting-user-action' }],
  [true, 'old REQ, no gate name', { currentPhase: 5, gateState: 'cleared' }],
  [true, 'old bug approved at ship', { kind: 'bugfix', currentPhase: 5, gateState: 'cleared', currentPhaseGate: 'ship' }],
  [true, 'old task approved at ship', { kind: 'task', currentPhase: 3, gateState: 'cleared', currentPhaseGate: 'ship' }],
  [false, 'phase 5, verify cleared: ship under way', { currentPhase: 5, gateState: 'cleared', currentPhaseGate: 'verify' }],
  [false, 'phase 5, ship open', { currentPhase: 5, gateState: 'awaiting', currentPhaseGate: 'ship' }],
  [false, 'REQ at phase 3', { currentPhase: 3, gateState: 'cleared', currentPhaseGate: 'implement' }],
  [false, 'task past its plan gate', { kind: 'task', currentPhase: 1, gateState: 'cleared', currentPhaseGate: 'plan' }],
  [false, 'task implementing', { kind: 'task', currentPhase: 3, gateState: 'cleared', currentPhaseGate: 'plan' }],
];
const CORE = join(dirname(SCRIPT), '..', '..', '..');

/** The mod's own isActive, lifted from model.ts with its helpers and stripped of types. */
async function modIsActive() {
  const src = readFileSync(join(CORE, 'extras', 'claude', 'mods', 'adlc-flightdeck', 'hooks', 'model.ts'), 'utf8');
  const from = src.indexOf('const lastPhaseOf'), start = src.indexOf('export function isActive'), end = src.indexOf('\n}', start) + 2;
  assert.ok(from >= 0 && start > from, 'isActive or lastPhaseOf moved in model.ts');
  const js = src.slice(from, end).replace(/: (?:PipelineState|boolean)\b/g, '');
  return (await import(`data:text/javascript,${encodeURIComponent(`const REQ_PHASES = [1, 2, 3, 4, 5];\n${js}`)}`)).isActive;
}

test('finished: the hook, the mod, the statusline, the index and the compact brief agree', async (t) => {
  const isActive = await modIsActive();
  for (const [done, name, st] of FINISHED) {
    for (const marker of [false, true]) {
      const v = vault({}, marker ? { '.awaiting-approval': 'Phase: ship\n' } : {});
      t.after(v.done);
      writeFileSync(join(v.folder, 'pipeline-state.json'), JSON.stringify(st));
      const label = `${name}${marker ? ' + marker' : ''}`;
      const want = marker ? st.status === 'shipped' || st.prState === 'merged' : done; // the marker wins over a cleared gate only
      assert.equal(isFinished(st, marker), want, `hook: ${label}`);
      assert.equal(!isActive(st, marker), want, `mod: ${label}`);
      const sh = (file, input, ...args) => spawnSync(process.execPath, [file, ...args], { encoding: 'utf8', cwd: v.root, input: JSON.stringify(input) });
      assert.equal(sh(join(CORE, 'extras', 'claude', 'statusline', 'adlc-statusline.mjs'), { cwd: v.root }).stdout === '', want, `statusline: ${label}`);
      assert.equal(sh(join(CORE, '..', 'scripts', 'vault-gen.mjs'), {}, 'index', '--vault', v.vault).status, 0);
      assert.equal(!/\| in flight/.test(readFileSync(join(v.vault, 'index.md'), 'utf8')), want, `index: ${label}`);
      const brief = sh(join(CORE, 'extras', 'claude', 'hooks', 'adlc-knowledge.mjs'), { hook_event_name: 'SessionStart', source: 'compact', cwd: v.root });
      assert.equal(!brief.stdout.includes('REQ-900-fixture'), want, `compact brief: ${label}`);
    }
  }
});

test('compact brief: the item at a gate wins over one touched later', (t) => {
  const v = vault({}, { '.awaiting-approval': 'Phase: ship\n' });
  t.after(v.done);
  const later = join(v.vault, 'specs', 'REQ-901-later');
  mkdirSync(later);
  writeFileSync(join(later, 'pipeline-state.json'), JSON.stringify({ currentPhase: 2, gateState: 'cleared', currentPhaseGate: 'architect' }));
  utimesSync(join(v.folder, 'pipeline-state.json'), new Date(NOW - 9e6), new Date(NOW - 9e6));
  const r = spawnSync(process.execPath, [join(CORE, 'extras', 'claude', 'hooks', 'adlc-knowledge.mjs')], { encoding: 'utf8', cwd: v.root, input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'compact', cwd: v.root }) });
  assert.match(r.stdout, /REQ-900-fixture/);
  assert.doesNotMatch(r.stdout, /REQ-901-later/);
});

// ---------- the hook's Stop path (AC7), the way Claude Code runs it: event JSON on stdin ----------

function stop(v, text) {
  const r = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', cwd: v.root, input: JSON.stringify({ hook_event_name: 'Stop', cwd: v.root, transcript_path: join(v.root, 't.jsonl'), last_assistant_message: text }) });
  assert.equal(r.status, 0, r.stderr);
}

test('Stop: a DEBRIEF · turn at an open marker opens no gate round (AC7)', (t) => {
  const v = vault({ 5: { gates: [{ at: hoursAgo(1), decision: 'approve', by: ME }] } }, { '.awaiting-approval': 'Ask: ship it?\n' });
  t.after(v.done);
  stop(v, 'DEBRIEF · REQ-900-fixture · for: lead\nIN ONE BREATH  the trail now says who reads it\nGATE 5/5 · REQ-900-fixture · ship\nready');
  assert.deepEqual(v.state().phases[5].gates.map((r) => r.decision), ['approve']);
  // Control: the same vault and marker with a plain gate card does open a round, so the check above is not vacuous.
  stop(v, 'GATE 5/5 · REQ-900-fixture · ship\nready to ship');
  const g = v.state().phases[5].gates;
  assert.equal(g.length, 2);
  assert.equal(g[1].decision, undefined);
  assert.equal(g[1].card.verdict, 'ready to ship');
});

// ---------- stats: predict answered · unsure · skipped (1.15), in the folder and in the record ----------

test('trail stats (folder): predict "unsure" is counted apart from skip and from a guess', (t) => {
  const v = vault({ 2: { gates: [{ at: hoursAgo(3), decision: 'predict', note: 'unsure', via: 'typed', by: ME }, { at: hoursAgo(2), decision: 'approve', via: 'pane', by: ME }] } });
  t.after(v.done);
  const s = JSON.parse(run(v, 'stats', '--json'));
  assert.deepEqual(s.predict, { gates: 1, asked: 1, answered: 0, unsure: 1, skipped: 0 });
  assert.equal(s.perItem[0].predict, 'unsure');
  assert.equal(s.via.answers, 1); // the ask is not a gate round
  assert.match(run(v, 'stats'), /^predict {5}1 of 1 architect gates asked · 0 answered · 1 unsure · 0 skipped$/m);
});

test('trail stats (folder): predict skip → skipped; a typed guess → answered', (t) => {
  const v = vault({ 2: { gates: [{ at: hoursAgo(3), decision: 'predict', note: 'skip', via: 'typed', by: ME }] } });
  t.after(v.done);
  assert.equal(JSON.parse(run(v, 'stats', '--json')).perItem[0].predict, 'skipped');
  const w = vault({ 2: { gates: [{ at: hoursAgo(3), decision: 'predict', note: 'retry.ts and the gateway, as a policy object', via: 'typed', by: ME }] } });
  t.after(w.done);
  assert.equal(JSON.parse(run(w, 'stats', '--json')).perItem[0].predict, 'answered');
});

/** A vault holding only committed records (the working sets deleted at merged): name → trail lines. */
function records(map) {
  const root = mkdtempSync(join(tmpdir(), 'adlc-trail-rec-'));
  const shelf = join(root, '.adlc', 'specs');
  mkdirSync(shelf, { recursive: true });
  for (const [name, trail] of Object.entries(map)) writeFileSync(join(shelf, `${name}.md`), `# ${name}\n\n## Goal\n\nShipped.\n\n## Trail\n\n${trail}\n\n## Later\n\n_Append-only._\n`);
  return { root, vault: join(root, '.adlc'), done: () => rmSync(root, { recursive: true, force: true }) };
}
const statsOf = (v) => {
  const r = spawnSync(process.execPath, [SCRIPT, 'stats', '--json', '--vault', v.vault], { encoding: 'utf8', cwd: v.root });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
const item = (s, id) => s.perItem.find((it) => it.id === id);

test('trail stats (record): the 1.15 asks clause — "skip" skipped, "unsure" unsure, a guess answered; asks are never rounds', (t) => {
  const v = records({
    'REQ-901-skips': [
      '- 1 spec · 1 round (approve · via pane)',
      '- 2 architect · 1 round (approve · via pane) · asks: predict "skip" · 2 agents',
      '- 5 ship · 1 round (approve · typed) · asks: summary "skip" · debrief "skip"',
    ].join('\n'),
    'REQ-902-unsure': [
      '- 2 architect · 1 round (approve · typed) · asks: predict "unsure" · 2 agents',
      '- 5 ship · 1 round (approve · via pane) · asks: summary "I made retries back off; checked the tests" · debrief "lead · why a dialog"',
    ].join('\n'),
    'REQ-903-guess': '- 2 architect · 2 rounds (revise · typed → approve · via pane) · asks: predict "retry.ts and the gateway" · 3 agents',
  });
  t.after(v.done);
  const s = statsOf(v);
  assert.deepEqual(s.predict, { gates: 3, asked: 3, answered: 1, unsure: 1, skipped: 1 });
  assert.deepEqual(s.summary, { gates: 3, asked: 2, answered: 1, skipped: 1 });
  assert.deepEqual(s.debrief, { items: 3, asked: 2, skipped: 1 });
  assert.equal(item(s, 'REQ-901').predict, 'skipped');
  assert.equal(item(s, 'REQ-902').predict, 'unsure');
  assert.equal(item(s, 'REQ-903').predict, 'answered');
  assert.equal(item(s, 'REQ-902').debrief, 'answered');
  // Rounds: 3 + 2 + 2 gate answers; no ask was counted as one.
  assert.equal(s.via.answers, 7);
  assert.deepEqual(item(s, 'REQ-903').via, { pane: 1, typed: 1 });
  const r = spawnSync(process.execPath, [SCRIPT, 'stats', '--vault', v.vault], { encoding: 'utf8', cwd: v.root });
  assert.match(r.stdout, /^predict {5}3 of 3 architect gates asked · 1 answered · 1 unsure · 1 skipped$/m);
  assert.match(r.stdout, /^summary {5}2 of 3 ship gates asked · 1 answered · 1 skipped$/m);
});

test('trail stats (record): pre-1.15 shapes — an ask inside the parentheses is no round, and "skip" there is skipped (S12)', (t) => {
  const v = records({
    // REQ-002's shape: the ask written as a round.
    'REQ-904-old-inside': '- 2 architect · 2 rounds (predict "skip" · approve · via pane)',
    // REQ-001's shape: the ask before the round count.
    'REQ-905-old-before': '- 2 architect · predict "explore" · 1 round (approve · via pane) · 2 agents',
  });
  t.after(v.done);
  const s = statsOf(v);
  assert.equal(item(s, 'REQ-904').predict, 'skipped'); // before 1.15 any quoted predict counted as answered
  assert.equal(item(s, 'REQ-905').predict, 'answered');
  assert.deepEqual(item(s, 'REQ-904').via, { pane: 1, typed: 0 }); // the approve only, not `predict "skip"`
  assert.deepEqual(item(s, 'REQ-905').via, { pane: 1, typed: 0 }); // the round is read past the ask
});

test('trail stats (record): a hand-edited note holding a `"` is read to the end of its clause', (t) => {
  const v = records({
    'REQ-906-quote': '- 2 architect · 1 round (approve · via pane) · asks: predict "unsure" of the "retry" path" · 2 agents\n- 5 ship · 1 round (approve · typed) · asks: summary "skip" · debrief "lead · why a "policy" object"',
  });
  t.after(v.done);
  const s = statsOf(v);
  assert.equal(item(s, 'REQ-906').predict, 'answered'); // the whole note, not just `unsure`
  assert.equal(item(s, 'REQ-906').summary, 'skipped');
  assert.equal(item(s, 'REQ-906').debrief, 'answered');
  assert.equal(s.via.answers, 2);
});

test('Stop: a gate card with the story line after its verdict opens a round; the verdict is still the line under the header (1.15)', (t) => {
  const v = vault({ 5: { gates: [] } }, { '.awaiting-approval': 'Ask: ship it?\nOptions:\n  - approve — run the merge checklist\n' });
  t.after(v.done);
  stop(v, 'GATE 5/5 · Wrap up · REQ-900-fixture\n   PR + vault ready — run the checklist\nIN ONE BREATH  Payment calls now retry with backoff, not fail checkout.\n\nMY READ  approve\nDecision →  approve (recommended — run the merge checklist)');
  const g = v.state().phases[5].gates;
  assert.equal(g.length, 1);
  assert.equal(g[0].card.verdict, 'PR + vault ready — run the checklist');
  assert.deepEqual(g[0].ask.options, ['approve']);
});
