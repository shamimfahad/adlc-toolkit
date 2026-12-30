import type { On } from 'claude-code'
import { describe, expect, mock, test, type TestBody } from 'claude-code/testing'

import type { FlightDeck, FlightGateAsk, FlightGit, FlightItem, FlightLane, FlightTrail } from '../types'
import {
  COMPACT_TIMEOUT_MS, autoCompactApplies, buildReq, describeTool, displayLabel, eta, fitCell, fitStory, gateNumber, idOf, isApproveLike, markSpans, nodeCount, optionRows, parseDebrief, parseQa,
  parseDispatch, parseGateCard, parseTable, ringGlyph, rowCount, runs, scanQueue, shortLabel, splitFolder, storyGist, storyLines, tablePlan, taskGlyphs, timeline,
  type FlightNav,
} from '../hooks/model'
import {
  filterItems, firstLine, hotFor, hotTail, notesFor, optionsFromDecision, parseHot, parseMarker, parseRecord, partsOf, phaseLine, phaseOf,
  addressFor, addressIn, openRound, recordDecisionsFor, replyFor, replyOf, inFlight, sectionOf, sprintMembers, stripOf, idOrder, flyingTarget,
} from '../hooks/vault'
import { planVsActual, summaryGaps } from '../hooks/evidence'

const CARD = [
  'Implementation is done. Here is the gate.',
  '',
  '```',
  'GATE 3/5 · Implement · REQ-042-payment-retries — retry with backoff',
  '   7/7 tasks landed, 41 tests pass — recommend approve',
  '',
  'READY      5 commits drafted in commits-draft.md · 14 files, +412 −88',
  'NEEDS YOU  ⚠ TASK-005 edited Startup.cs (outside the blast radius)',
  '           ? keep the 3-retry default, or make it config',
  'CHECKS     ✓ build · ✓ tests 41/41 · ✓ lint · ⚠ coverage 71%',
  '',
  'MY READ    approve — the Startup.cs edit is the DI line TASK-005 needed',
  'Decision → approve — moves on to review · revise — say what to change · abort — stops REQ-042',
  '```',
].join('\n')

const DEBRIEF = [
  'DEBRIEF · REQ-002-debrief · for: lead · reader: cold — viewed 2/7 at review · 3 days since the last gate · written 2026-11-08T10:02Z at 9fa7fc2',
  'IN ONE BREATH',
  'The pane tells the story of a REQ.',
  'One file, eight sections.',
  '',
  'WHY',
  'today → nothing · after → debrief.md — requirement.md',
  'WHAT CHANGED',
  '```mermaid',
  'flowchart LR',
  '  A --> B',
  '```',
  '◆ core/skills/debrief.md:12 — the new skill — AC1',
  '◆ hooks/model.ts — parseDebrief — the mod reads the file — never recomputes',
  '◇ README.md — skill count — the list grew (unplanned)',
  'HOW',
  'T1,T2 → T3 · 3 agents — ADR-003',
  'WHAT WAS CHECKED',
  '✓ tests 41/41 — verify-output.md:14',
  'WHAT TO WATCH',
  '⚠ the pin is not verified live — README · Debrief',
  'SAY IT TO YOUR LEAD',
  '"I added a debrief."',
  'QUESTIONS YOU MAY GET',
  'Q why not a dialog? → ADR-003',
].join('\n')

describe('model', () => {
  test('phase rail: implement running, two phases done', () => {
    const r = buildReq('REQ-042-payment-retries', { currentPhase: 3, gateState: 'awaiting' }, false, null, 0)
    expect(r.id).toBe('REQ-042')
    expect(r.phases.map(p => p.state)).toEqual(['done', 'done', 'now', 'todo', 'todo'])
  })

  test('phase rail: waiting shows a gate, cleared advances', () => {
    expect(buildReq('REQ-7-x', { currentPhase: 2, gateState: 'awaiting' }, true, 1, 0).phases[1]?.state).toBe('gate')
    expect(buildReq('REQ-7-x', { currentPhase: 2, gateState: 'cleared' }, false, null, 0).phaseName).toBe('implement')
  })

  test('dispatch prompt → REQ and TASK', () => {
    expect(parseDispatch('Task: TASK-004\nTask file: .adlc/specs/2026-10/sf/REQ-042-pay/tasks/TASK-004.md'))
      .toEqual({ req: 'REQ-042', task: 'TASK-004' })
  })

  test('tool descriptions', () => {
    expect(describeTool('Edit', { file_path: 'D:\\repo\\src\\RetryPolicy.cs' })).toBe('Edit RetryPolicy.cs')
    expect(describeTool('Bash', { command: 'dotnet   test' })).toBe('$ dotnet test')
    expect(describeTool('Bash', { command: 'cd /repo && grep -n "x" README.md', description: 'Find  the day picker copy' })).toBe('Find the day picker copy')
  })

  test('timeline: void before take-off, idle gaps, writes outrank reads, failures marked', () => {
    const now = 60_000
    const cells = timeline(
      [
        { t: 31_000, k: 'read', err: false, d: '' },
        { t: 31_500, k: 'write', err: false, d: '' },
        { t: 55_000, k: 'run', err: true, d: '' },
      ],
      30_000, null, now, 12, 60_000, 2,
    )
    expect(cells.slice(0, 5).every(c => c.kind === 'void')).toBe(true) // 0–25s: before it started
    expect(cells[6]?.kind).toBe('write') // 30–35s: read + write → write
    expect(cells[8]?.kind).toBe('idle')
    const last = cells[11]
    expect(last?.kind === 'run' && last.err).toBe(true)
    expect(runs(cells).map(r => r.key)).toEqual(['void', 'write', 'idle', 'err'])
  })

  test('eta waits for two samples', () => {
    expect(eta([60_000], 5, 1)).toBe(null)
    expect(eta([60_000, 120_000], 4, 2)).toBe(180_000)
  })

  test('task constellation', () => {
    expect(taskGlyphs([{ id: 'TASK-001', status: 'complete' }, { id: 'TASK-002', status: 'pending' }, { id: 'TASK-003', status: 'pending' }], new Set(['TASK-002']), 0))
      .toBe('● ◐ ○')
  })

  test('gate card: fenced card parses into its spine, prose around it kept', () => {
    const c = parseGateCard(CARD)
    expect(c?.n).toBe(3)
    expect(c?.phase).toBe('Implement')
    expect(c?.req).toBe('REQ-042')
    expect(c?.title).toBe('retry with backoff')
    expect(c?.verdict).toBe('7/7 tasks landed, 41 tests pass — recommend approve')
    expect(c?.sections.map(s => s.label)).toEqual(['READY', 'NEEDS YOU', 'CHECKS', 'MY READ'])
    expect(c?.sections[1]?.lines.length).toBe(2)
    expect(c?.decision?.startsWith('approve')).toBe(true)
    expect(c?.before).toBe('Implementation is done. Here is the gate.')
    expect(c?.after).toBe('')
  })

  test('gate card: unfenced card and title from the slug', () => {
    const c = parseGateCard('GATE 1/5 · Spec · REQ-007-dark-mode\n   clean — recommend approve\n\nCHECKS   ✓ testable · ✓ non-goals\nMY READ  approve')
    expect(c?.title).toBe('dark mode')
    expect(c?.sections.length).toBe(2)
  })

  test('gate card: on a ship card YOUR SUMMARY after SAY IT is its own section, not folded into SAY IT', () => {
    const c = parseGateCard([
      'GATE 5/5 · Wrapup · REQ-042-retry-backoff',
      '   clean wrap — recommend approve',
      '',
      'SAY IT      "I made payment calls retry with backoff, so a blip no',
      '            longer fails checkout."',
      'YOUR SUMMARY  names 5 of 7 changed files · not mentioned:',
      '            Startup.cs, docs/retries.md',
      '',
      'MY READ     approve',
    ].join('\n'))
    expect(c?.sections.map(s => s.label)).toEqual(['SAY IT', 'YOUR SUMMARY', 'MY READ'])
    const say = c?.sections.find(s => s.label === 'SAY IT')
    expect(say?.lines.join(' ')).not.toMatch(/YOUR SUMMARY|names 5 of 7/)
    const yours = c?.sections.find(s => s.label === 'YOUR SUMMARY')
    expect(yours?.lines.join(' ')).toMatch(/^names 5 of 7 changed files · not mentioned:.*Startup\.cs, docs\/retries\.md$/)
  })

  test('gate card: prose that only mentions a gate is left alone', () => {
    expect(parseGateCard('We are at GATE 2/5 now, see above.')).toBe(null)
  })

  test('debrief: a full file parses into head, eight sections and the file rows', () => {
    const d = parseDebrief(DEBRIEF)
    expect(d.head).toEqual({
      req: 'REQ-002', slug: 'debrief', gate: null, forWho: 'lead', reader: 'cold',
      why: 'viewed 2/7 at review · 3 days since the last gate', written: '2026-11-08T10:02Z', sha: '9fa7fc2',
    })
    expect(d.sections.map(s => s.label)).toEqual([
      'IN ONE BREATH', 'WHY', 'WHAT CHANGED', 'HOW', 'WHAT WAS CHECKED', 'WHAT TO WATCH', 'SAY IT TO YOUR LEAD', 'QUESTIONS YOU MAY GET',
    ])
    expect(d.sections[0]?.lines).toEqual(['The pane tells the story of a REQ.', 'One file, eight sections.'])
    const changed = d.sections[2]?.lines ?? []
    expect(changed).toEqual(['```mermaid', 'flowchart LR', '  A --> B', '```'])
    expect(d.files).toEqual([
      { planned: true, path: 'core/skills/debrief.md', line: 12, what: 'the new skill', why: 'AC1' },
      { planned: true, path: 'hooks/model.ts', what: 'parseDebrief', why: 'the mod reads the file — never recomputes' },
      { planned: false, path: 'README.md', what: 'skill count', why: 'the list grew' },
    ])
    expect(d.before).toEqual([])
  })

  test('debrief: partial, empty, no head, CRLF', () => {
    const partial = parseDebrief('DEBRIEF · REQ-7-x · for: me · reader: warm\nIN ONE BREATH\nshort\nWHAT TO WATCH\n⚠ one\nSAY IT TO YOUR LEAD\n"done"')
    expect(partial.head?.reader).toBe('warm')
    expect(partial.head?.why).toBe('')
    expect(partial.head?.written).toBe(null)
    expect(partial.sections.map(s => s.label)).toEqual(['IN ONE BREATH', 'WHAT TO WATCH', 'SAY IT TO YOUR LEAD'])
    expect(partial.files).toEqual([])

    expect(parseDebrief('')).toEqual({ head: null, sections: [], files: [], before: [] })
    expect(parseDebrief(undefined as unknown as string).sections).toEqual([])

    const headless = parseDebrief('some prose first\n## WHY\ntoday → after')
    expect(headless.head).toBe(null)
    expect(headless.before).toEqual(['some prose first'])
    expect(headless.sections).toEqual([{ label: 'WHY', lines: ['today → after'], blocks: [{ kind: 'text', lines: ['today → after'] }] }])

    const crlf = parseDebrief(DEBRIEF.replace(/\n/g, '\r\n'))
    expect(crlf).toEqual(parseDebrief(DEBRIEF))
    expect(crlf.head?.sha).toBe('9fa7fc2')
  })

  test('debrief: an unknown label stays a line of the section before; a head with no why keeps the written tail', () => {
    const d = parseDebrief('**DEBRIEF · REQ-sf-033 · for: a handover · reader: handover · written 2026-11-08T10:02Z at abc1234**\n**HOW**\nT1 → T2\nEXTRA NOTES\nkept\nhow\nWHAT CHANGED\n◇ docs/x.md:3 — moved\nnot a file row')
    expect(d.head).toEqual({ req: 'REQ-sf-033', slug: '', gate: null, forWho: 'a handover', reader: 'handover', why: '', written: '2026-11-08T10:02Z', sha: 'abc1234' })
    expect(d.sections.map(x => ({ label: x.label, lines: x.lines }))).toEqual([
      { label: 'HOW', lines: ['T1 → T2', 'EXTRA NOTES', 'kept', 'how'] },
      { label: 'WHAT CHANGED', lines: ['not a file row'] },
    ])
    expect(d.files).toEqual([{ planned: false, path: 'docs/x.md', line: 3, what: 'moved', why: '' }])
    // ◆ outside WHAT CHANGED is plain text; an unknown reader is not a head.
    expect(parseDebrief('WHY\n◆ a — b — c').files).toEqual([])
    expect(parseDebrief('DEBRIEF · REQ-1 · for: me · reader: lukewarm').head).toBe(null)
  })

  test('debrief: a label inside a code fence is a line of the fence, not a new section', () => {
    const d = parseDebrief('WHAT CHANGED\n```text\nWHY\n◆ not/a/file.ts — x — y\n```\n◆ a.ts — what — why\nWHY\nthe real one')
    expect(d.sections.map(s => s.label)).toEqual(['WHAT CHANGED', 'WHY'])
    expect(d.sections[0]?.lines).toEqual(['```text', 'WHY', '◆ not/a/file.ts — x — y', '```'])
    expect(d.files.map(f => f.path)).toEqual(['a.ts'])
    expect(d.sections[1]?.lines).toEqual(['the real one'])
  })

  test('context ring: one glyph per bucket, edges included', () => {
    const at = (xs: number[]) => xs.map(ringGlyph).join('')
    expect(at([0, 12, 12.5])).toBe('○○○')
    expect(at([13, 25, 37])).toBe('◔◔◔')
    expect(at([38, 50, 62])).toBe('◑◑◑')
    expect(at([63, 75, 87])).toBe('◕◕◕')
    expect(at([88, 99, 100])).toBe('●●●')
  })

  test('approve-like: a plain approve (or approve, reject ADR-NNN), nothing after it', () => {
    for (const l of ['approve', 'Approve', '  approve ', 'approve, reject ADR-002', 'approve,  Reject adr-014',
      'approve\n\n[flightdeck] pane', 'approve\n\n[flightdeck] REQ-042 · implement gate · round 1 · viewed 1/2 files', 'approve, reject ADR-002\n\n[flightdeck] viewed 3/4 files']) expect(isApproveLike(l)).toBe(true)
    for (const l of ['approved', 'approves', 'revise <what>', 'fix all', 'fix <ids|all-major>', 'abort', 'merged', '', 'not approve']) expect(isApproveLike(l)).toBe(false)
    // A note after the approve is rework the next phase needs its context for: not approve-like.
    for (const l of ['approve, but rename X first', 'approve — looks right', 'approve. also tighten AC2', 'approve, reject ADR-002 and rename X',
      'approve [flightdeck] pane', 'approve\n\n[flightdeck] pane\nand one more thing']) expect(isApproveLike(l)).toBe(false)
    // Placeholders are dropped from an option's label only: typed, a bracketed part is the person's own note.
    expect(isApproveLike('approve <note>')).toBe(true)
    expect(isApproveLike('approve <but rename X first>', 'typed')).toBe(false)
    expect(isApproveLike('approve\n\n[flightdeck] pane', 'typed')).toBe(true)
    expect(autoCompactApplies({ compact: 'button', compactAt: 70, autoCompact: 'approve' }, null, 'approve <but rename X first>', 2, 'typed')).toBe(false)
  })

  test('auto compact: off, never, the ship gate and non-approve answers never compact; past needs a known percent at the threshold', () => {
    const s = (autoCompact: 'off' | 'approve' | 'past', compact: 'button' | 'suggest' | 'never' = 'button') => ({ compact, compactAt: 70, autoCompact })
    expect(autoCompactApplies(s('off'), 95, 'approve', 2)).toBe(false)
    expect(autoCompactApplies(s('approve', 'never'), 95, 'approve', 2)).toBe(false)
    expect(autoCompactApplies(s('past', 'never'), 95, 'approve', 2)).toBe(false)
    expect(autoCompactApplies(s('approve'), 95, 'approve', 5)).toBe(false) // ship: no next phase
    expect(autoCompactApplies(s('approve'), 95, 'revise keep 3 retries', 2)).toBe(false)
    expect(autoCompactApplies(s('approve'), 95, 'fix all', 4)).toBe(false)
    expect(autoCompactApplies(s('approve'), null, 'approve', 2)).toBe(true) // on approve: the percent does not matter
    expect(autoCompactApplies(s('approve', 'suggest'), 10, 'approve, reject ADR-002', 1)).toBe(true)
    expect(autoCompactApplies(s('past'), 70, 'approve', 3)).toBe(true) // at the threshold counts
    expect(autoCompactApplies(s('past'), 69, 'approve', 3)).toBe(false)
    expect(autoCompactApplies(s('past'), null, 'approve', 3)).toBe(false) // unknown percent: not past anything
  })

  test('marker spans carry tone', () => {
    expect(markSpans('✓ build · ⚠ coverage').map(s => s.tone)).toEqual(['ok', 'plain', 'warn', 'plain'])
  })
})

const deck: FlightDeck = {
  vault: 'D:/repo/.adlc',
  scannedAt: 0,
  reqs: [buildReq('REQ-042-payment-retries', { currentPhase: 3, gateState: 'awaiting', taskStatus: { 'TASK-001': 'complete', 'TASK-002': 'pending' } }, false, null, 0)],
}
const lane: FlightLane = {
  id: 'a1', agent: 'task-implementer', label: 'retry policy', req: 'REQ-042', task: 'TASK-002', phase: 'implement',
  startedAt: 1000, doing: 'Edit RetryPolicy.cs', trail: [{ t: 4000, k: 'write', err: false, d: 'Edit RetryPolicy.cs' }],
  endedAt: null, tokens: null, wrote: 0, isFailed: false,
}
const BAND = (isWorking: boolean) => ({
  component: 'AbovePrompt' as const,
  props: { hasSurvey: false, isWorking, maxRows: 24, bodyColumns: 120, scroll: { offset: 0, bodyRows: 23 }, view: {} },
})

const stale = buildReq('BUG-016-old-thing', { currentPhase: 4, gateState: 'awaiting' }, false, null, 0)
const vaultDeck: FlightDeck = { ...deck, reqs: [...deck.reqs, stale] }
type Key = 'deck' | 'lanes' | 'focus' | 'fuel' | 'agents' | 'now' | 'view' | 'items' | 'settings' | 'trail' | 'filters' | 'git' | 'viewed' | 'picks' | 'gate' | 'strip' | 'layout' | 'pending'
const state = (on: On, key: Key, value: unknown) =>
  on('state.get', { plugin: 'adlc-flightdeck', key } as never, async () => ({ value: { value, version: 1 } }) as never)

describe('band', () => {
  test('names no REQ until this session flies one, even with REQs open in the vault: the idle row, then the engine\'s band', async ($, on) => {
    on('clock.now', async () => ({ value: 5000 }))
    state(on, 'deck', vaultDeck)
    on('ui.render', { component: 'AbovePrompt' }, async ($, e) => { const { Text } = $.ui.resolve(e); return <Text>engine</Text> })
    for (const surface of ['terminal', 'desktop'] as const) {
      const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface, ...BAND(false) })
      expect(await ui.find({ type: 'Text', text: /engine/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /BUG-016/ })).toBeUndefined()
      expect((await ui.find({ key: 'band-open' }))?.text).toMatch(/✈ flightdeck · nothing in flight/) // REQ-006
      await ui.unmount()
    }
  })

  // REQ-006: the idle row. The layout, view and focus are live (the press's writes land and the next draw reads them);
  // REQ-042 has just shipped and the view and focus still name it (C1: the press must not open on it).
  for (const key of ['band-open', 'expand']) test(`REQ-006: nothing in flight, one row: the idle row; pressing ${key} opens the cockpit on the empty list`, async ($, on) => {
    on('clock.now', async () => ({ value: 5000 }))
    const shipped = buildReq('REQ-042-payment-retries', { currentPhase: 5, status: 'shipped' } as never, false, null, 0)
    state(on, 'deck', { ...deck, reqs: [shipped] })
    const box: Record<string, unknown> = { layout: { height: 'band' }, focus: 'REQ-042', view: { req: 'REQ-042', tab: 5, sub: { kind: 'page' } } }
    const ver: Record<string, number> = { layout: 1, focus: 1, view: 1 }
    for (const k of Object.keys(box)) on('state.get', { plugin: 'adlc-flightdeck', key: k } as never, async () => ({ value: { value: box[k], version: ver[k] } }) as never)
    on('state.set', async ($, e, next) => {
      const { key: k, value, ifVersion } = e as { key: string; value: unknown; ifVersion?: number }
      if (!(k in box)) return next(e)
      if (ifVersion !== undefined && ifVersion !== ver[k]) return { value: { isSet: false, version: ver[k] } } as never
      box[k] = value
      ver[k] = (ver[k] ?? 0) + 1
      return { value: { isSet: true, version: ver[k] } } as never
    })
    const band =await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...BAND(false) })
    expect((await band.find({ key: 'band-open' }))?.text).toBe('✈ flightdeck · nothing in flight')
    expect(await band.find({ key: 'expand' })).toBeDefined()
    expect(await band.find({ text: /resume/ })).toBeUndefined()
    await band.press({ key })
    // The press starts openOn and does not wait for it (`void …`): let its three writes land.
    for (let i = 0; i < 200 && (box.layout as { height: string }).height === 'band'; i++) await Promise.resolve()
    await band.unmount()
    expect(box.layout).toMatchObject({ height: 'open' })
    expect(box.focus).toBeNull()
    expect(box.view).toMatchObject({ req: null })
    const open = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'desktop', ...BAND(false) }) // the stacked pane: its lists are in the tree
    expect(await open.find({ type: 'Text', text: /nothing in flight/ })).toBeDefined()
    expect(await open.find({ type: 'Text', text: /Not flying a REQ in this session/ })).toBeDefined()
    expect(await open.find({ type: 'Text', text: /REQ-042(?!`)/ })).toBeUndefined() // only the hint's example names it
    expect(await open.find({ type: 'Text', text: /✓/ })).toBeUndefined() // C2: no phase drawn as done with no REQ
    await open.unmount()
  })

  test('one line for the REQ being flown, with details', async ($, on) => {
    on('clock.now', async () => ({ value: 5000 }))
    state(on, 'deck', vaultDeck)
    state(on, 'focus', 'REQ-042')
    state(on, 'lanes', [lane])
    for (const surface of ['terminal', 'desktop'] as const) {
      const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface, ...BAND(true) })
      expect(await ui.find({ type: 'Text', text: /REQ-042/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /1 flying/ })).toBeDefined()
      expect(await ui.find({ key: 'expand' })).toBeDefined() // ⤢ opens the cockpit in place
      expect(await ui.find({ type: 'Text', text: /-30s/ })).toBeUndefined() // the tower lives in the pane
      expect(await ui.find({ type: 'Text', text: /BUG-016/ })).toBeUndefined()
      await ui.unmount()
    }
  })

  test('at a gate: resume only for a gate this session has not seen', async ($, on) => {
    const gated: FlightDeck = { ...deck, reqs: [buildReq('REQ-042-payment-retries', { currentPhase: 3, gateState: 'awaiting' }, true, 0, 0)] }
    on('clock.now', async () => ({ value: 5000 }))
    state(on, 'deck', gated)
    state(on, 'focus', 'REQ-042')
    let seen = false // case 1: no card captured here (a gate opened in another session); case 2: this session emitted it
    on('state.get', { plugin: 'adlc-flightdeck', key: 'trail' } as never, async () => ({ value: { value: seen ? { 'REQ-042': { implement: { rounds: [], runs: [], card: { at: 10, text: CARD } } } } : {}, version: 1 } }) as never)
    for (const surface of ['terminal', 'desktop'] as const) {
      seen = false
      const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface, ...BAND(false) })
      expect(await ui.find({ type: 'Text', text: /· gate: waiting/ })).toBeDefined()
      expect(await ui.find({ key: 'resume-REQ-042' })).toBeDefined()
      await ui.unmount()
      seen = true
      const ui2 = await $.ui.mount({ plugin: 'adlc-flightdeck', surface, ...BAND(false) })
      expect(await ui2.find({ type: 'Text', text: /· gate: approve\?/ })).toBeDefined() // the card's MY READ: the band asks the recommended option
      expect(await ui2.find({ key: 'resume-REQ-042' })).toBeUndefined()
      await ui2.unmount()
    }
  })
})

const HOT = [
  '# Hot Log', '', '## Entries', '',
  '## [2026-06-21] verify-gate-cleared | REQ-001-priorities | findings: C0/M3/m9 all fixed, 20 tests green',
  '## [2026-06-21] implement-gate-cleared | REQ-001-priorities | 3 tasks, 12 tests green',
  '## [2026-06-21] adr-accepted | ADR-001 — priority read-time default',
  '## [2026-06-21] architect-gate-cleared | REQ-001-priorities | 3 tasks, ADR-001 proposed',
  '## [2026-06-21] req-reverted | REQ-001-priorities | -1 phases | review → implement',
  '## [2026-06-21] spec-gate-cleared | REQ-001-priorities',
  '## [2026-06-20] req-created | REQ-002-other | something else',
].join('\n')

const RECORD = [
  '# REQ-042 — retry with backoff', '',
  '| Field | Value |', '|---|---|', '| Status | merged |', '| Review rounds | 2 |', '',
  '## Goal', '', 'Retries now back off.', '',
  '## Decisions', '',
  '- ADR-031 accepted — retries are idempotent by request key',
  '- Spec gate: dropped the admin override',
  '- Review gate: kept the 3-attempt cap',
  '', '## Verification', '', '- Verdict: **PASS** after round 2',
].join('\n')

describe('vault readers', () => {
  test('hot.md lines parse and filter by REQ and phase, REQ-wide events ride along', () => {
    const evs = parseHot(HOT)
    expect(evs.length).toBe(7)
    expect(evs[0]?.event).toBe('verify-gate-cleared')
    expect(evs[0]?.req).toBe('REQ-001')
    expect(hotTail(evs[0] as never)).toBe('findings: C0/M3/m9 all fixed, 20 tests green')
    expect(hotFor(evs, 'REQ-001', 'req').length).toBe(5)
    expect(hotFor(evs, 'REQ-001', 'req', 4).map(e => e.event)).toEqual(['verify-gate-cleared', 'req-reverted'])
    expect(hotFor(evs, 'REQ-001', 'req', 1).map(e => e.event)).toEqual(['req-reverted', 'spec-gate-cleared'])
  })

  test('phase aliases: verify is review for a REQ, review is verify for a BUG', () => {
    expect(phaseOf('req', 'verify-gate-cleared')).toBe(4)
    expect(phaseOf('req', 'wrapup')).toBe(5)
    expect(phaseOf('bug', 'review')).toBe(4)
    expect(phaseOf('bug', 'report')).toBe(1)
    expect(phaseOf('req', 'req-cancelled')).toBe(null)
  })

  test('notes[] lines land on their phase; TASK lines on implement', () => {
    const notes = ['spec-gate-cleared 2026-09-08', 'TASK-003 done: 41 passed', 'verify: typecheck ✓']
    expect(notesFor('req', 1, notes)).toEqual(['spec-gate-cleared 2026-09-08'])
    expect(notesFor('req', 3, notes)).toEqual(['TASK-003 done: 41 passed'])
    expect(notesFor('req', 4, notes)).toEqual(['verify: typecheck ✓'])
  })

  test('record: title, header fields, sections, and decisions per phase', () => {
    const r = parseRecord(RECORD)
    expect(r.id).toBe('REQ-042')
    expect(r.title).toBe('retry with backoff')
    expect(r.fields.status).toBe('merged')
    expect(r.sections.goal).toBe('Retries now back off.')
    expect(recordDecisionsFor('req', 1, r.sections.decisions)).toEqual(['Spec gate: dropped the admin override'])
    expect(recordDecisionsFor('req', 2, r.sections.decisions)).toEqual(['ADR-031 accepted — retries are idempotent by request key'])
    expect(recordDecisionsFor('req', 4, r.sections.decisions)).toEqual(['Review gate: kept the 3-attempt cap'])
    expect(sectionOf(RECORD, 'verification')).toBe('- Verdict: **PASS** after round 2')
    expect(sectionOf(RECORD, 'nope')).toBe(null)
  })

  test('paths: month and author from a partitioned vault', () => {
    expect(partsOf('specs/2026-08/sf/REQ-042-slug')).toEqual({ month: '2026-08', author: 'sf', archived: false })
    expect(partsOf('specs/REQ-042-slug')).toEqual({ month: null, author: null, archived: false })
    expect(partsOf('specs/_archive/2026-08/sf/REQ-042-slug.md')).toEqual({ month: '2026-08', author: 'sf', archived: true })
  })

  test('a reply → decision, note and the trailer lifted out', () => {
    const opts = parseMarker(MARKER).options
    expect(replyOf('approve', opts)).toEqual({ decision: 'approve', note: '', viewed: null })
    expect(replyOf('fix C1,M1 · accept m2', opts)).toEqual({ decision: 'fix', note: 'C1,M1 · accept m2', viewed: null })
    expect(replyOf('fix all\n\n[flightdeck] viewed 4/7 files', opts)).toEqual({ decision: 'fix all', note: '', viewed: '4/7' })
    expect(replyOf('revise: tighten AC2 [flightdeck] viewed 4/7 files', opts)).toEqual({ decision: 'revise', note: 'tighten AC2', viewed: '4/7' })
    expect(replyOf('approve\n\n[flightdeck] pane', opts)).toEqual({ decision: 'approve', note: '', viewed: null })
    expect(replyOf('why is C1 critical?', opts).decision).toBe('') // a question names no option: the gate stays open
    expect(replyOf('approved it yesterday', opts).decision).toBe('') // a word that starts like an option is not one
    expect(replyOf('revise keep the default', []).decision).toBe('revise') // no options captured: the gate verbs
    expect(firstLine('# Done\n\n**TASK-003** landed — 4 tests', 40)).toBe('TASK-003 landed — 4 tests')
  })

  test('history filter: mode, author, text', () => {
    const it = (id: string, state: FlightItem['state'], author: string | null, touchedAt: number): FlightItem =>
      ({ id, title: `${id} thing`, kind: 'req', state, phase: 5, phaseName: 'ship', author, month: null, touchedAt, folder: null, record: null })
    const items = [it('REQ-1', 'merged', 'sf', 1), it('REQ-2', 'flying', 'sf', 3), it('REQ-3', 'gate', 'jd', 2)]
    expect(filterItems(items, 'all', null, '').map(i => i.id)).toEqual(['REQ-2', 'REQ-3', 'REQ-1'])
    expect(filterItems(items, 'flying', null, '').map(i => i.id)).toEqual(['REQ-2', 'REQ-3'])
    expect(filterItems(items, 'done', null, '').map(i => i.id)).toEqual(['REQ-1'])
    expect(filterItems(items, 'all', 'jd', '').map(i => i.id)).toEqual(['REQ-3'])
    expect(filterItems(items, 'all', null, 'req-1').map(i => i.id)).toEqual(['REQ-1'])
  })
})

// 0.7.0: the cockpit is the above-prompt band at full height (`max`); no pane.
const PANE_PROPS = { hasSurvey: false, isWorking: false, maxRows: 400, bodyColumns: 120, scroll: { offset: 0, bodyRows: 399 }, view: {} }
const items: FlightItem[] = [
  { id: 'REQ-042', title: 'payment retries', kind: 'req', state: 'flying', phase: 3, phaseName: 'implement', author: 'sf', month: '2026-10', touchedAt: 1000, folder: 'D:/repo/.adlc/specs/REQ-042-payment-retries', record: null },
  { id: 'BUG-016', title: 'old thing', kind: 'bug', state: 'flying', phase: 4, phaseName: 'verify', author: 'jd', month: '2026-09', touchedAt: 500, folder: 'D:/repo/.adlc/bugs/BUG-016-old-thing', record: null },
  { id: 'REQ-007', title: 'dark mode', kind: 'req', state: 'merged', phase: 5, phaseName: 'ship', author: 'sf', month: '2026-08', touchedAt: 100, folder: null, record: 'D:/repo/.adlc/specs/REQ-007-dark-mode.md' },
]
const trail: FlightTrail = {
  'REQ-042': {
    implement: {
      rounds: [{ at: 0, decision: 'revise', note: 'keep 3 retries but make it config' }, { at: 60_000, decision: 'approve', note: '' }],
      runs: [{ id: 'a0', agent: 'codebase-explorer', task: null, startedAt: 0, endedAt: 31_000, tokens: 41_000, verdict: 'recon done — 3 similar patterns', isFailed: false }],
      card: { at: 0, text: CARD },
    },
  },
}
const settings = { openOnStart: false, band: true, cards: true, narrowAt: 84, showAll: false, history: 'all' as const, editorUri: 'vscode://file/{path}:{line}:{col}', compact: 'button' as const, compactAt: 70, autoCompact: 'off' as const }
const mountPane = ($: Parameters<TestBody>[0], surface: 'terminal' | 'desktop') =>
  $.ui.mount({ plugin: 'adlc-flightdeck', surface, component: 'AbovePrompt', props: PANE_PROPS, viewport: { columns: 124, rows: 800 } })

describe('cockpit pane', () => {
  test('a phase in progress: the GATE line says so, then what is flying for it and what each agent is doing', async ($, on) => {
    on('clock.now', async () => ({ value: 5000 }))
    state(on, 'deck', vaultDeck)
    state(on, 'focus', 'REQ-042')
    state(on, 'lanes', [lane])
    state(on, 'items', items)
    state(on, 'trail', trail)
    state(on, 'settings', settings)
    state(on, 'layout', { height: 'max', narrow: false })
    state(on, 'view', { req: 'REQ-042', tab: 3, sub: { kind: 'page' }, home: false })
    for (const surface of ['terminal', 'desktop'] as const) {
      const ui = await mountPane($, surface)
      expect(await ui.find({ type: 'Text', text: /in progress — implement/ })).toBeDefined()
      if (surface === 'terminal') expect((await navOf(ui))?.sel).toEqual({ req: 'REQ-042', tab: 3 }) // REQ-005: the navigator, not tabs
      else { // the desktop stacks (TASK-007): the REQ row and the phase rows above the page, no ‹ back
        expect(await ui.find({ key: 'reqs-REQ-042' })).toBeDefined()
        expect(await ui.find({ key: 'home-3' })).toBeDefined()
        expect(await ui.find({ key: 'home' })).toBeUndefined()
      }
      expect(await ui.find({ key: 'tab-history' })).toBeDefined()
      expect(await ui.find({ key: 'tab-settings' })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^SO FAR$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /1\/2 tasks/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /task-implementer · TASK-002/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /Edit RetryPolicy\.cs/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /revise · 2 rounds/ })).toBeUndefined() // a phase in progress has no cleared line
      expect(await ui.find({ type: 'Text', text: /BUG-016/ })).toBeUndefined()
      await ui.unmount()
    }
  })

  // Agent numbers: the place in $.agent.list(), worked out at draw (2 s cache), so each look moves the clock past it.
  describe('agent numbers', () => {
    const laneA: FlightLane = { ...lane, id: 'num-a', agent: 'alpha-agent', task: 'TASK-001' }
    const laneB: FlightLane = { ...lane, id: 'num-b', agent: 'beta-agent', task: 'TASK-002' }
    const flying = (on: On, clock: () => number, list: () => { id: string }[], sub: unknown = { kind: 'page' }) => {
      on('clock.now', async () => ({ value: clock() }))
      on('agent.list', async () => ({ value: list() }) as never)
      state(on, 'deck', vaultDeck)
      state(on, 'focus', 'REQ-042')
      state(on, 'lanes', [laneA, laneB])
      state(on, 'items', items)
      state(on, 'trail', trail)
      state(on, 'settings', settings)
      state(on, 'layout', { height: 'max', narrow: false })
      state(on, 'view', { req: 'REQ-042', tab: 3, sub })
    }
    const num = async (ui: Awaited<ReturnType<typeof mountPane>>, n: number) => ui.find({ type: 'Text', text: new RegExp(`^#${n} $`) })

    test('SO FAR numbers each lane by its place in the list', async ($, on) => {
      flying(on, () => 100_000, () => [{ id: 'num-b' }, { id: 'num-a' }])
      const ui = await mountPane($, 'terminal')
      expect(await ui.find({ type: 'Text', text: /#1 beta-agent · TASK-002/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /#2 alpha-agent · TASK-001/ })).toBeDefined()
      expect((await num(ui, 1))?.props.dimColor).toBeFalsy()
      await ui.unmount()
    })

    test('an earlier agent leaves the list: the later one renumbers, the dropped one keeps its number, dimmed', async ($, on) => {
      let t = 200_000
      let list = [{ id: 'num-a' }, { id: 'num-b' }]
      flying(on, () => t, () => list)
      const first = await mountPane($, 'terminal')
      expect(await first.find({ type: 'Text', text: /#1 alpha-agent/ })).toBeDefined()
      expect(await first.find({ type: 'Text', text: /#2 beta-agent/ })).toBeDefined()
      await first.unmount()
      list = [{ id: 'num-b' }]
      t += 3000 // past the 2 s cache
      const ui = await mountPane($, 'terminal')
      expect(await ui.find({ type: 'Text', text: /#1 beta-agent/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /#1 alpha-agent/ })).toBeDefined() // the last number it was drawn with
      expect(await ui.find({ type: 'Text', text: /#2 / })).toBeUndefined()
      expect((await ui.findAll({ type: 'Text', text: /^#1 $/ })).map(t => !!t.props.dimColor).sort()).toEqual([false, true]) // only the dropped one dim
      await ui.unmount()
    })

    test('the list throws: rows draw without numbers, nothing breaks', async ($, on) => {
      flying(on, () => 300_000, () => { throw new Error('no list') })
      const ui = await mountPane($, 'terminal')
      expect(await ui.find({ type: 'Text', text: /^SO FAR$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /alpha-agent · TASK-001/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /#\d+ / })).toBeUndefined()
      await ui.unmount()
    })

    test('the lane view header carries the number too', async ($, on) => {
      flying(on, () => 400_000, () => [{ id: 'num-b' }, { id: 'num-a' }], { kind: 'lane', id: 'num-a' })
      const ui = await mountPane($, 'terminal')
      expect(await num(ui, 2)).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^alpha-agent$/ })).toBeDefined()
      await ui.unmount()
    })
  })

  test('a cleared phase: the decision, the rounds, on the tab and on the GATE line', async ($, on) => {
    on('clock.now', async () => ({ value: 5000 }))
    state(on, 'deck', { ...vaultDeck, reqs: [buildReq('REQ-042-payment-retries', { currentPhase: 4 }, false, null, 0)] })
    state(on, 'focus', 'REQ-042')
    state(on, 'items', items)
    state(on, 'trail', trail)
    state(on, 'settings', settings)
    state(on, 'layout', { height: 'max', narrow: false })
    state(on, 'view', { req: 'REQ-042', tab: 3, sub: { kind: 'page' } })
    const ui = await mountPane($, 'terminal')
    expect(await ui.find({ type: 'Text', text: /cleared · approve · round 2/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /approve · 2 rounds/, in: 'nav' })).toBeDefined() // the phase's result, in the navigator
    await ui.unmount()
  })

  test('a REQ opened from history rides the navigator as the one shown when nothing else is in flight', async ($, on) => {
    on('clock.now', async () => ({ value: 5000 }))
    state(on, 'deck', vaultDeck)
    state(on, 'focus', 'REQ-042')
    state(on, 'items', items)
    state(on, 'trail', {})
    state(on, 'settings', settings)
    state(on, 'layout', { height: 'max', narrow: false })
    state(on, 'view', { req: 'BUG-016', tab: 4, sub: { kind: 'page' } })
    const ui = await mountPane($, 'terminal')
    const nav = await navOf(ui)
    expect(nav?.sel).toEqual({ req: 'BUG-016', tab: 4 })
    expect(nav?.reqs.map(r => r.id)).toContain('BUG-016')
    expect((await ui.find({ type: 'Text', text: /^BUG-016$/, in: 'nav' }))?.props.bold).toBe(true) // ▸ the one shown
    expect(nav?.phases.map(p => p.name)).toEqual(['report', 'plan', 'fix', 'verify', 'ship']) // its phases
    await ui.unmount()
  })

  test('history lists every item with its state, date and author, and a first / last state each', async ($, on) => {
    on('clock.now', async () => ({ value: 3 * 86_400_000 }))
    state(on, 'deck', vaultDeck)
    state(on, 'focus', 'REQ-042')
    state(on, 'items', items)
    state(on, 'trail', {})
    state(on, 'settings', settings)
    state(on, 'layout', { height: 'max', narrow: false })
    state(on, 'view', { req: 'REQ-042', tab: 'history', sub: { kind: 'page' }, hist: { id: 'REQ-007', which: 'last' } })
    for (const surface of ['terminal', 'desktop'] as const) {
      const ui = await mountPane($, surface)
      expect(await ui.find({ key: 'hist-REQ-042' })).toBeDefined()
      expect(await ui.find({ key: 'hist-BUG-016' })).toBeDefined()
      expect(await ui.find({ key: 'hist-REQ-007' })).toBeDefined()
      expect(await ui.find({ key: 'hist-REQ-007-first' })).toBeDefined()
      expect(await ui.find({ key: 'hist-REQ-007-last' })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /3 REQs/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /shipped/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /last state · nothing in hot\.md for REQ-007/ })).toBeDefined()
      await ui.unmount()
    }
  })

  test('settings shows each switch', async ($, on) => {
    on('clock.now', async () => ({ value: 5000 }))
    state(on, 'deck', vaultDeck)
    state(on, 'focus', 'REQ-042')
    state(on, 'items', items)
    state(on, 'trail', {})
    state(on, 'settings', settings)
    state(on, 'layout', { height: 'max', narrow: false })
    state(on, 'view', { req: 'REQ-042', tab: 'settings', sub: { kind: 'page' } })
    const ui = await mountPane($, 'terminal')
    expect(await ui.find({ key: 'set-editor' })).toBeDefined()
    for (const k of ['set-compact-button', 'set-compact-suggest', 'set-compact-never', 'set-compact-at-70', 'set-auto-compact-off', 'set-auto-compact-approve', 'set-auto-compact-past', 'set-narrow-84', 'set-open-off', 'set-cards-on', 'set-show-all-off', 'set-forget', 'set-forget-viewed']) {
      expect(await ui.find({ key: k })).toBeDefined()
    }
    expect(await ui.find({ key: 'set-columns' })).toBeUndefined() // no pane, no pane width
    expect(await ui.find({ type: 'Text', text: /^KEYS$/ })).toBeDefined()
    await ui.unmount()
  })

  test('settings: auto compact offers three choices, the current one in accent, and a press is kept in the store', async ($, on) => {
    on('clock.now', async () => ({ value: 5000 }))
    state(on, 'deck', vaultDeck)
    state(on, 'focus', 'REQ-042')
    state(on, 'items', items)
    state(on, 'trail', {})
    state(on, 'layout', { height: 'max', narrow: false })
    state(on, 'view', { req: 'REQ-042', tab: 'settings', sub: { kind: 'page' } })
    const stored: { key: string; value: unknown }[] = []
    on('store.set', async ($, e, next) => { stored.push({ key: e.key, value: e.value }); return next(e) })
    const ui = await mountPane($, 'terminal') // settings left to the real state: the defaults, then the press
    // Each choice's label Text — the one between the faint brackets — and its colour.
    const label = async (v: string) => {
      const kids = ((await ui.find({ key: `set-auto-compact-${v}` }))?.children ?? []) as { type?: string; props?: { color?: unknown }; children?: unknown[] }[]
      const t = kids.find(k => k.type === 'Text' && !(k.children ?? []).includes('['))
      return { text: (t?.children ?? []).join(''), color: t?.props?.color }
    }
    expect(await label('off')).toEqual({ text: 'off', color: 'autoAccept' }) // the default
    expect(await label('approve')).toEqual({ text: 'on approve', color: undefined })
    expect(await label('past')).toEqual({ text: 'past compact at', color: undefined })
    await ui.press({ key: 'set-auto-compact-approve' })
    await settle(() => stored.some(x => x.key === 'settings'))
    expect((stored.find(x => x.key === 'settings')?.value as { autoCompact?: string }).autoCompact).toBe('approve')
    expect((await label('approve')).color).toBe('autoAccept')
    expect((await label('off')).color).toBeUndefined()
    await ui.unmount()
  })
})

describe('gate card', () => {
  test('a gate message draws as a card; plain prose is left to the engine', async ($, on) => {
    const gated: FlightDeck = { ...deck, reqs: [buildReq('REQ-042-payment-retries', { currentPhase: 3, gateState: 'awaiting' }, true, 0, 0)] }
    on('clock.now', async () => ({ value: 42_000 }))
    on('state.get', { plugin: 'adlc-flightdeck', key: 'deck' }, async () => ({ value: { value: gated as unknown, version: 1 } }))
    on('state.get', { plugin: 'adlc-flightdeck', key: 'fuel' }, async () => ({
      value: { value: { 'REQ-042': { implement: { fresh: 123_000, read: 2_000_000, wrote: 20_000 } }, 'REQ-040': { review: { fresh: 90_000, read: 0, wrote: 0 } }, 'REQ-041': { review: { fresh: 86_000, read: 0, wrote: 0 } } } as unknown, version: 1 },
    }))
    for (const surface of ['terminal', 'desktop'] as const) {
      const ui = await $.ui.mount({
        plugin: 'adlc-flightdeck', surface, component: 'AssistantMessage',
        props: { text: CARD, isFirstOfReply: true },
        viewport: { columns: 110, rows: 40 },
      })
      expect(await ui.find({ type: 'Text', text: /GATE 3\/5/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /NEEDS YOU/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /waiting 0:42/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /next: review ≈ 88k tok \(avg of 2\)/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /your call — reply in the prompt, or pick in the flightdeck above it/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /dialog/ })).toBeUndefined() // the open card's last line names the cockpit, not a dialog
      await ui.unmount()
    }
  })
})

// ---------- 0.6.0: ids by their full name, the gate is the turn ----------

const MARKER = [
  'Phase: verify',
  'REQ: REQ-sf-033-payment-retries',
  'Gate: 4/5',
  'Awaiting: review the findings, decide which to fix.',
  'Ask: 3 findings — 1 needs a call. Fix before this ships?',
  'Options:',
  '  - approve — accept the findings as they are; moves on to /wrapup',
  '  - fix all — I fix every actionable finding, re-check, gate comes back',
  '  - fix <ids> — the same loop, only the findings you name',
  '  - revise <what> — other changes to the review',
  '  - abort — stops this REQ; nothing is committed',
  'Recommended: fix all',
  'Files:',
  '  - .adlc/specs/2026-10/sf/REQ-sf-033-payment-retries/verification.md',
].join('\n')

const IMPLEMENT_MARKER = [
  'Phase: implement', 'REQ: REQ-042-payment-retries', 'Gate: 3/5', 'Awaiting: review the code.', 'Ask: 7/7 tasks landed. Run the commits?',
  'Options:', '  - approve — run the commits in commits-draft.md, then /review', '  - revise <what> — I change the code, re-check, ask again',
  '  - abort — discards the uncommitted code; cleanup commands follow', 'Recommended: approve',
].join('\n')

const gated: FlightDeck = { vault: 'D:/repo/.adlc', scannedAt: 0, reqs: [buildReq('REQ-042-payment-retries', { currentPhase: 3, gateState: 'awaiting' }, true, 0, 0)] }
const gitFacts: Record<string, FlightGit> = {
  'REQ-042': {
    at: 0, cwd: 'D:/repo', base: 'abc', baseName: 'main', branch: 'feat/REQ-042', me: 'sf', error: null, tip: 'feat/REQ-042', checkedOut: true,
    touched: [{ path: 'src/pay/RetryPolicy.cs', status: 'M', add: 12, del: 3 }, { path: 'src/pay/Startup.cs', status: 'M', add: 1, del: 0 }],
    hashes: { 'src/pay/retrypolicy.cs': 'h1', 'src/pay/startup.cs': 'h2' }, authors: {},
  },
}
const atGate = (on: On, extra: Partial<Record<Key, unknown>> = {}) => {
  on('clock.now', async () => ({ value: 5000 }))
  const seed: Partial<Record<Key, unknown>> = {
    deck: gated, focus: 'REQ-042', lanes: [], items, trail: {}, settings, git: gitFacts, layout: { height: 'max', narrow: false },
    viewed: { 'REQ-042': { 'src/pay/retrypolicy.cs': 'h1' } }, picks: {},
    gate: { 'REQ-042': parseMarker(IMPLEMENT_MARKER) } as Record<string, FlightGateAsk>,
    view: { req: 'REQ-042', tab: 3, sub: { kind: 'page' }, home: false },
    ...extra,
  }
  // A key passed as undefined is left to the real state: a pressed control that writes it then lands (a stub's version never moves).
  for (const [k, v] of Object.entries(seed)) if (v !== undefined) state(on, k as Key, v)
}
// The test host runs hooks off the press; give them a few ticks (setTimeout is there at run time, not in the hooks' lib types).
const tick = (globalThis as unknown as { setTimeout: (f: () => void, ms: number) => unknown }).setTimeout
const settle = async (until: () => boolean) => { for (let i = 0; i < 40 && !until(); i++) await new Promise<void>(r => { tick(() => r(), 5) }) }
// REQ-005: from narrowAt up the page is the wide pane's details column. From 140 columns the navigator is 28 + 30 wide
// with two gaps, so a band 60 wider than a test's old width gives the page exactly the width it had there; below
// narrowAt the pane stacks, as before.
const detailsAt = (cols: number) => (cols >= 84 ? cols + 60 : cols)
/** What the wide pane shows, read off its navigator's props (the REQs, the phases, the selection). */
const navOf = async (ui: { find: (q: { type: string }) => Promise<{ props: Record<string, unknown> } | undefined> }) =>
  (await ui.find({ type: 'Client' }))?.props.props as FlightNav | undefined
/** A phase opened as the navigator opens it: its post. */
const tabPost = (ui: { post: (data: { kind: 'tab'; tab: number }, scope: { in: string }) => Promise<void> }, n: number) => ui.post({ kind: 'tab', tab: n }, { in: 'nav' })

describe('0.6.0', () => {
  test('ids: REQ-sf-033 resolves whole — never REQ-033, and L-REQ-035-1 is not REQ-035', () => {
    expect(splitFolder('REQ-sf-033-gate-turn')).toEqual({ id: 'REQ-sf-033', title: 'gate turn', kind: 'req' })
    expect(splitFolder('REQ-042-2fa-login').id).toBe('REQ-042') // a slug that starts with a digit is not a prefix
    expect(splitFolder('BUG-sf-7-null-ref').kind).toBe('bug')
    expect(idOf('the lesson L-REQ-035-1 says jitter')).toBe(null)
    expect(idOf('/proceed REQ-sf-033')).toBe('REQ-sf-033')
    expect(idOf('REQ-035 is next')).toBe('REQ-035')
    expect(parseGateCard('GATE 4/5 · Review · REQ-sf-033 — gate turn\n   3 findings\n\nMY READ  fix all')?.req).toBe('REQ-sf-033')
    const hot = parseHot('## [2026-10-24] verify-gate-cleared | REQ-sf-033-gate-turn | findings fixed')
    expect(hot[0]?.req).toBe('REQ-sf-033')
    expect(hotTail(hot[0] as never)).toBe('findings fixed')
    expect(parseDispatch('Task file: .adlc/specs/2026-10/sf/REQ-sf-033-x/tasks/TASK-002.md').req).toBe('REQ-sf-033')
    expect(parseRecord('# REQ-sf-033 — gate turn\n').id).toBe('REQ-sf-033')
  })

  test('focus: a prompt that mentions a lesson id keeps the REQ being flown', async ($, on) => {
    on('clock.now', async () => ({ value: 5000 }))
    const flown: FlightDeck = { vault: 'D:/repo/.adlc', scannedAt: 0, reqs: [buildReq('REQ-sf-033-gate-turn', { currentPhase: 3 }, false, null, 0)] }
    state(on, 'deck', flown)
    state(on, 'items', [])
    state(on, 'lanes', [])
    on('prompt.submit', async ($, e) => ({ text: e.text }))
    const typed = (text: string) => ({ text, wait: false, origin: { kind: 'composer' } }) as never // a prompt as the person types it
    await $.prompt.submit(typed('/proceed REQ-sf-033'))
    await $.prompt.submit(typed('the lesson L-REQ-035-1 says jitter; also see REQ-035 in the old log'))
    const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...BAND(false) })
    expect(await ui.find({ type: 'Text', text: /REQ-sf-033/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /REQ-035/ })).toBeUndefined()
    await ui.unmount()
  })

  test('marker: Ask, Options and Recommended parse; a 1.11 marker gives no options and the card\'s Decision line fills in', () => {
    const m = parseMarker(MARKER)
    expect(m.phase).toBe('verify')
    expect(m.ask).toBe('3 findings — 1 needs a call. Fix before this ships?')
    expect(m.options.map(o => o.label)).toEqual(['approve', 'fix all', 'fix <ids>', 'revise <what>', 'abort'])
    expect(m.options.filter(o => o.recommended).map(o => o.label)).toEqual(['fix all'])
    expect(m.options[2]?.needsArg).toBe(true)
    expect(m.options[4]?.consequence).toBe('stops this REQ; nothing is committed')
    expect(m.files).toEqual(['.adlc/specs/2026-10/sf/REQ-sf-033-payment-retries/verification.md'])
    const old = parseMarker('Phase: verify\nREQ: REQ-042-x\nAwaiting: review\nFiles:\n  - .adlc/specs/REQ-042-x/verification.md\n')
    expect(old.options).toEqual([])
    const card = parseGateCard(CARD)
    const fromCard = optionsFromDecision(card?.decision ?? null, 'approve — the Startup.cs edit is the DI line')
    expect(fromCard.map(o => o.label)).toEqual(['approve', 'revise', 'abort'])
    expect(fromCard[0]?.recommended).toBe(true)
    const paren = optionsFromDecision('approve · fix all (recommended — I fix, then re-check) · fix <ids|all-major> · revise <what> · abort', '')
    expect(paren.find(o => o.recommended)?.label).toBe('fix all')
    expect(paren.find(o => o.label.startsWith('fix <'))?.needsArg).toBe(true)
  })

  test('reply text: the address on every reply, the viewed count at implement and review only, pane elsewhere, an argument substituted for <ids>', () => {
    const [approve, , fixIds] = parseMarker(MARKER).options
    const to = (gate: string, round = 1) => ({ id: 'REQ-042', gate, round })
    expect(replyFor(approve!, null, 3, { n: 1, m: 2 }, to('implement'))).toBe('approve\n\n[flightdeck] REQ-042 · implement gate · round 1 · viewed 1/2 files')
    expect(replyFor(approve!, null, 2, { n: 1, m: 2 }, to('architect'))).toBe('approve\n\n[flightdeck] REQ-042 · architect gate · round 1 · pane')
    expect(replyFor(approve!, null, 4, { n: 0, m: 0 }, to('verify'))).toBe('approve\n\n[flightdeck] REQ-042 · verify gate · round 1 · pane')
    const sent = replyFor(fixIds!, 'C1,M1', 4, { n: 4, m: 7 }, to('verify', 2))
    expect(sent).toBe('fix C1,M1\n\n[flightdeck] REQ-042 · verify gate · round 2 · viewed 4/7 files')
    expect(replyOf(sent, parseMarker(MARKER).options)).toEqual({ decision: 'fix', note: 'C1,M1', viewed: '4/7' })
    expect(addressIn(sent)).toEqual(to('verify', 2))
  })

  test('pane at a gate: an option button submits as the user, once', async ($, on) => {
    atGate(on)
    const sent: { text: string; asUser: boolean }[] = []
    on('prompt.submit', async ($, e) => { sent.push({ text: e.text, asUser: e.origin.kind === 'plugin' && e.origin.asUser === true }); return { text: e.text } })
    const ui = await mountPane($, 'terminal')
    expect((await ui.find({ key: 'opt-approve' }))?.props.hotkey).toBe('a') // 0.8.1: a letter, never a digit
    expect(await ui.find({ type: 'Text', text: /1 of 2 changed files not viewed/ })).toBeDefined()
    await ui.press({ key: 'opt-approve' })
    await settle(() => sent.length > 0)
    expect(sent).toEqual([{ text: 'approve\n\n[flightdeck] REQ-042 · implement gate · round 1 · viewed 1/2 files', asUser: true }])
    // One press, one reply: the gate now reads sent, and its options are gone until the next gate.
    expect(await ui.find({ type: 'Text', text: /Sent to Claude/ })).toBeDefined()
    expect(await ui.find({ key: 'opt-approve' })).toBeUndefined()
    expect(sent.length).toBe(1)
    await ui.unmount()
  })

  test('the dialog is left alone: an AskUserQuestion call passes through untouched', async ($, on) => {
    atGate(on)
    let seen: unknown = null
    on('tool.call', async ($, e) => { seen = e; return { result: { questions: [], answers: { 'Gate 3?': 'approve' } } } as never })
    const questions = [{ question: 'Gate 3?', header: 'Gate', multiSelect: false, options: [{ label: 'approve', description: 'moves on to review' }, { label: 'revise', description: 'say what' }] }]
    const ran = await $.tool.call({ tool: 'AskUserQuestion', questions } as never) as { result?: { response?: string; answers?: Record<string, string> } }
    expect(ran.result?.response).toBeUndefined()
    expect(ran.result?.answers).toEqual({ 'Gate 3?': 'approve' })
    expect((seen as { questions: typeof questions }).questions[0]?.options[0]?.description).toBe('moves on to review')
  })

  test('compact first: drawn with the context fill; suggest dims it below the threshold; never hides it', async ($, on) => {
    let mode: Record<string, unknown> = { ...settings }
    atGate(on, { settings: undefined })
    on('state.get', { plugin: 'adlc-flightdeck', key: 'settings' } as never, async () => ({ value: { value: mode, version: 1 } }) as never)
    on('session.usage', async () => ({ value: { startedAt: 0, context: { window: 200_000, tokens: 150_000, percent: 75 }, rateLimits: [] } }) as never)
    const look = async () => {
      const ui = await mountPane($, 'terminal')
      const out = { first: await ui.find({ key: 'compact-first' }), pct: await ui.find({ type: 'Text', text: /context 75%/ }) }
      await ui.unmount()
      return out
    }
    const button = await look()
    expect(button.first).toBeDefined()
    expect(button.first?.props.dimColor).toBe(false)
    expect(button.pct).toBeDefined()
    mode = { ...settings, compact: 'suggest', compactAt: 70 }
    expect((await look()).first?.props.dimColor).toBe(false) // past the threshold: lit
    mode = { ...settings, compact: 'suggest', compactAt: 80 }
    expect((await look()).first?.props.dimColor).toBe(true)
    mode = { ...settings, compact: 'never' }
    expect((await look()).first).toBeUndefined()
  })

  test('compact first, then an option: compacts, then sends; a skipped or rejected compact still sends, with a toast', async ($, on) => {
    atGate(on, { layout: { height: 'max', narrow: false, compactFirst: true } })
    let answer: 'skip' | 'reject' | 'ok' = 'skip'
    let compacted = 0
    const sent: string[] = []
    const toasts: string[] = []
    on('session.usage', async () => ({ value: { startedAt: 0, context: { window: 200_000, percent: 40 }, rateLimits: [] } }) as never)
    on('session.compact', async ($, e) => {
      if (answer === 'reject') throw new Error('turn running')
      if (answer === 'skip') return { skip: 'vetoed' }
      compacted += 1
      expect(e.instructions ?? '').toMatch(/ADLC gate compaction\. Resuming REQ-042/)
      return { messages: [{ role: 'user', text: 'summary', toolUses: [] }] }
    })
    on('ui.toast', async ($, e) => { toasts.push(e.text); return { value: undefined } as never })
    on('prompt.submit', async ($, e) => { sent.push(e.text); return { text: e.text } })
    on('turn.complete', async () => ({ text: '' }))
    for (const a of ['skip', 'reject', 'ok'] as const) {
      answer = a
      const before = sent.length
      const ui = await mountPane($, 'terminal')
      await ui.press({ key: 'opt-approve' })
      await settle(() => sent.length > before)
      await ui.unmount()
      await $.turn.complete({ turnId: 't1', usage: {}, reason: 'end', isAborted: false, answer: '' } as never) // the turn ends: the pending reply clears
      expect(sent.length).toBe(before + 1) // never lost: the reply goes out whatever compaction did
    }
    expect(compacted).toBe(1)
    expect(toasts.filter(t => /^not compacted — sent as is/.test(t)).length).toBe(2)
    expect(toasts[0]).toBe('not compacted — sent as is (vetoed)') // a rejection's reason is the engine's wording
  })
})

// ---------- 0.9.0: auto compact on an approve, pressed or typed ----------

const AUTO_MARKER = [
  'Phase: implement', 'REQ: REQ-042-payment-retries', 'Gate: 3/5', 'Awaiting: review the code.', 'Ask: 7/7 tasks landed. Run the commits?',
  'Options:', '  - approve — run the commits, then /review', '  - revise — I change the code, re-check, ask again', '  - fix all — fix every finding',
  '  - abort — discards the uncommitted code', 'Recommended: approve',
].join('\n')
const typedAt = (text: string) => ({ text, wait: false, origin: { kind: 'composer' } }) as never // a prompt as the person types it

describe('0.12.2: the address', () => {
  const r = buildReq('REQ-sf-033-gate-turn', { currentPhase: 4, gateState: 'awaiting' }, true, 0, 0)

  test('the trailer: an old one reads as before, a new one gives its address; words after it are not a trailer', () => {
    expect(addressIn('approve\n\n[flightdeck] viewed 4/7 files')).toBeNull()
    expect(addressIn('approve\n\n[flightdeck] pane')).toBeNull()
    expect(addressIn('approve')).toBeNull()
    expect(addressIn('approve\n\n[flightdeck] BUG-7 · ship gate · round 3 · pane')).toEqual({ id: 'BUG-7', gate: 'ship', round: 3 })
    expect(addressIn('approve\n\n[flightdeck] BUG-7 · ship gate · round 3 · pane\nand more')).toBeNull()
    expect(replyOf('revise: tighten AC2\n\n[flightdeck] BUG-7 · verify gate · round 1 · viewed 1/1 file', [])).toEqual({ decision: 'revise', note: 'tighten AC2', viewed: '1/1' })
    expect(isApproveLike('approve\n\n[flightdeck] BUG-7 · plan gate · round 1 · pane', 'typed')).toBe(true)
  })

  test('the gate is the marker\'s, then pipeline-state\'s while it is open, then the phase\'s', () => {
    expect(addressFor(r, parseMarker('Phase: verify'), null, [])).toEqual({ id: 'REQ-sf-033', gate: 'verify', round: 1 })
    expect(addressFor(r, parseMarker('Ask: x'), { currentPhaseGate: 'verify', gateState: 'awaiting' }, [])).toEqual({ id: 'REQ-sf-033', gate: 'verify', round: 1 })
    expect(addressFor(r, undefined, { currentPhaseGate: 'implement', gateState: 'cleared' }, [])).toEqual({ id: 'REQ-sf-033', gate: 'review', round: 1 })
    expect(addressFor(r, parseMarker('Phase: 4 — verify'), null, []).gate).toBe('review') // never a name the trailer cannot hold
  })

  test('the round: the answered rounds plus one; asks and an open round do not count', () => {
    expect(openRound([])).toBe(1)
    expect(openRound([{ decision: 'predict' }, { decision: 'fix all' }, { decision: 'summary' }, { decision: '' }, {}])).toBe(2)
  })

  test('sprint: pressing approve on one member names that member, its gate and its round, not the one this session flies', async ($, on) => {
    const deck: FlightDeck = { vault: 'D:/repo/.adlc', scannedAt: 0, reqs: [buildReq('REQ-042-payment-retries', { currentPhase: 3, gateState: 'awaiting' }, true, 0, 0), r] }
    atGate(on, {
      deck, focus: undefined, view: { req: 'REQ-sf-033', tab: 4, sub: { kind: 'page' }, home: false },
      strip: stripOf(deck.reqs, [{ id: 'REQ-042', sprint: 'S1' }, { id: 'REQ-sf-033', sprint: 'S1' }], () => null),
      trail: { 'REQ-sf-033': { review: { rounds: [{ at: 0, decision: 'fix all', note: '' }], runs: [], card: null } } },
      gate: { 'REQ-042': parseMarker(IMPLEMENT_MARKER), 'REQ-sf-033': parseMarker('Phase: verify\nREQ: REQ-sf-033-gate-turn\nAsk: ok?\nOptions:\n  - approve — on to wrapup') },
    })
    const sent: string[] = []
    on('prompt.submit', async ($, e) => { sent.push(e.text); return { text: e.text } })
    const ui = await mountPane($, 'terminal')
    expect(await ui.find({ type: 'Text', text: /awaiting — review · round 2/ })).toBeDefined()
    await ui.press({ key: 'opt-approve' })
    await settle(() => sent.length > 0)
    expect(sent).toEqual(['approve\n\n[flightdeck] REQ-sf-033 · verify gate · round 2 · pane'])
    await ui.unmount()
  })

  test('a finished reply from the box is recorded for the item it names, not for one its words mention or the one flown', async ($, on) => {
    const deck: FlightDeck = { vault: 'D:/repo/.adlc', scannedAt: 0, reqs: [buildReq('REQ-042-payment-retries', { currentPhase: 3, gateState: 'awaiting' }, true, 0, 0), r] }
    atGate(on, { deck, focus: undefined, trail: undefined }) // focus is real state: the reply moves it, and a stub's version never moves
    const trails: FlightTrail[] = []
    on('state.set', async ($, e, next) => { const { key, value } = e as { key: string; value: unknown }; if (key === 'trail') trails.push(value as FlightTrail); return next(e) })
    on('prompt.submit', async ($, e) => ({ text: e.text }))
    await $.prompt.submit(typedAt('where is REQ-042 at?')) // this session flies REQ-042; names no option, so no round
    await $.prompt.submit(typedAt('revise do it as REQ-042 does\n\n[flightdeck] REQ-sf-033 · verify gate · round 1 · pane'))
    await settle(() => trails.length > 0)
    expect(trails.at(-1)?.['REQ-sf-033']?.review?.rounds.map(x => `${x.decision}:${x.note}:${x.via}`)).toEqual(['revise:do it as REQ-042 does:pane'])
    expect(trails.at(-1)?.['REQ-042']).toBeUndefined()
    const n = trails.length
    await $.prompt.submit(typedAt('approve\n\n[flightdeck] REQ-999 · spec gate · round 1 · pane')) // no such gate here: no one else's round
    await settle(() => false)
    expect(trails.length).toBe(n)
  })
})

describe('auto compact', () => {
  /** A gate with auto compact on: records every call the flow makes, in order. */
  const autoGate = ($: Parameters<TestBody>[0], on: On, auto: 'off' | 'approve' | 'past' = 'approve', pct = 40, extra: Partial<Record<Key, unknown>> = {}) => {
    atGate(on, { settings: { ...settings, autoCompact: auto }, gate: { 'REQ-042': parseMarker(AUTO_MARKER) }, trail: undefined, ...extra })
    const log: string[] = []
    const fills: string[] = []
    const sent: string[] = [] // the mod's own sends, whole
    const toasts: string[] = []
    const trails: unknown[] = []
    const layouts: { compactFirst?: boolean }[] = []
    let compact: 'ok' | 'skip' | 'reject' = 'ok'
    let beforeCompact = async () => {}
    let failSend = false
    let refuseTimeout = false
    let beforeSend = async () => {}
    on('turn.start', async () => ({ turnId: 't1' }))
    on('turn.complete', async () => ({ text: '' }))
    // A timer fires as soon as asked; the compaction timeout only when the test says so.
    const timeouts: (() => void)[] = []
    on('clock.after', async ($, e) => {
      if (refuseTimeout && (e as { ms: number }).ms >= COMPACT_TIMEOUT_MS) throw new Error('timer refused')
      if ((e as { ms: number }).ms >= COMPACT_TIMEOUT_MS) await new Promise<void>(r => { timeouts.push(r) })
      return { value: undefined } as never
    })
    on('session.usage', async () => ({ value: { startedAt: 0, context: { window: 200_000, percent: pct }, rateLimits: [] } }) as never)
    on('session.compact', async () => {
      log.push('compact')
      await beforeCompact()
      if (compact === 'reject') throw new Error('turn running')
      if (compact === 'skip') return { skip: 'vetoed' }
      return { messages: [{ role: 'user', text: 'summary', toolUses: [] }] }
    })
    on('prompt.submit', async ($, e) => {
      if (failSend && e.origin.kind === 'plugin') throw new Error('engine refused')
      if (e.origin.kind === 'plugin') { await beforeSend(); sent.push(e.text) }
      log.push(`submit:${e.origin.kind === 'plugin' && e.origin.asUser === true ? 'plugin' : e.origin.kind}:${e.text.split('\n')[0]}`)
      return { text: e.text }
    })
    on('prompt.fill', async ($, e) => { fills.push(e.text); return { isFilled: true } as never })
    on('ui.toast', async ($, e) => { toasts.push(e.text); return { value: undefined } as never })
    on('state.set', async ($, e, next) => {
      const { key, value } = e as { key: string; value: unknown }
      if (key === 'trail') trails.push(value)
      if (key === 'layout') layouts.push(value as { compactFirst?: boolean })
      return next(e)
    })
    const rounds = () => ((trails.at(-1) as FlightTrail | undefined)?.['REQ-042']?.['implement']?.rounds ?? []).map(r => `${r.decision}:${r.via}`)
    return {
      log, fills, sent, toasts, rounds, layouts,
      setCompact: (c: typeof compact) => { compact = c },
      setFailSend: (f: boolean) => { failSend = f },
      refuseTimeout: () => { refuseTimeout = true },
      onSend: (f: () => Promise<void>) => { beforeSend = f }, // runs as the engine takes the mod's own send
      // The main loop's turn ends: clears `busy` and the pending reply (the real state; sendReply writes it).
      endTurn: () => $.turn.complete({ turnId: 't1', usage: {}, reason: 'end', isAborted: false, answer: '' } as never),
      onCompact: (f: () => Promise<void>) => { beforeCompact = f },
      // The compaction timeout runs out (once its timer was asked for).
      timeOut: async () => { await settle(() => timeouts.length > 0); timeouts.splice(0).forEach(f => f()) },
    }
  }

  test('pressed approve: compacts, then sends; revise and fix all never compact', async ($, on) => {
    const g = autoGate($, on)
    for (const key of ['opt-revise', 'opt-fix all', 'opt-approve']) {
      const before = g.log.length
      const ui = await mountPane($, 'terminal')
      await ui.press({ key })
      await settle(() => g.log.slice(before).some(l => l.startsWith('submit')))
      await ui.unmount()
      await g.endTurn()
    }
    expect(g.log).toEqual(['submit:plugin:revise', 'submit:plugin:fix all', 'compact', 'submit:plugin:approve'])
  })

  test('pressed approve: a vetoed or rejected compaction still sends, with a toast', async ($, on) => {
    const g = autoGate($, on)
    for (const c of ['skip', 'reject'] as const) {
      g.setCompact(c)
      const before = g.log.length
      const ui = await mountPane($, 'terminal')
      await ui.press({ key: 'opt-approve' })
      await settle(() => g.log.slice(before).some(l => l.startsWith('submit')))
      await ui.unmount()
      await g.endTurn()
    }
    expect(g.log).toEqual(['compact', 'submit:plugin:approve', 'compact', 'submit:plugin:approve'])
    expect(g.toasts.filter(t => /^not compacted — sent as is/.test(t)).length).toBe(2)
  })

  test('typed approve: held once, compacted, resent as the user by the mod; one round recorded', async ($, on) => {
    const g = autoGate($, on)
    const res = await $.prompt.submit(typedAt('approve')) as { drop?: string }
    expect(res.drop).toBe('compacting first — your reply follows')
    await settle(() => g.log.some(l => l.startsWith('submit')))
    expect(g.log).toEqual(['compact', 'submit:plugin:approve'])
    await settle(() => g.rounds().length > 0)
    expect(g.rounds()).toEqual(['approve:typed']) // typed, though the mod resent it
    expect(g.sent).toEqual(['approve\n\n[flightdeck] REQ-042 · implement gate · round 1 · viewed 1/2 files']) // the address, as every reply the mod sends
  })

  test('typed revise and fix all: no hold, no compaction, recorded as typed', async ($, on) => {
    const g = autoGate($, on)
    expect((await $.prompt.submit(typedAt('revise keep the default')) as { drop?: string }).drop).toBeUndefined()
    expect((await $.prompt.submit(typedAt('fix all')) as { drop?: string }).drop).toBeUndefined()
    expect(g.log).toEqual(['submit:composer:revise keep the default', 'submit:composer:fix all'])
    await settle(() => g.rounds().length > 1)
    expect(g.rounds()).toEqual(['revise:typed', 'fix all:typed'])
  })

  test('typed approve: a vetoed compaction still sends, with a toast', async ($, on) => {
    const g = autoGate($, on)
    g.setCompact('skip')
    await $.prompt.submit(typedAt('approve'))
    await settle(() => g.log.some(l => l.startsWith('submit')))
    expect(g.log).toEqual(['compact', 'submit:plugin:approve'])
    expect(g.toasts.some(t => /^not compacted — sent as is \(vetoed\)/.test(t))).toBe(true)
  })

  test('typed approve: sendReply failing → the text back in the box, with a toast', async ($, on) => {
    const g = autoGate($, on)
    g.setFailSend(true) // the engine refuses the resend: sendReply answers false
    await $.prompt.submit(typedAt('approve'))
    await settle(() => g.fills.length > 0)
    expect(g.fills).toEqual(['approve'])
    expect(g.toasts.filter(t => t === 'not sent — your reply is back in the box').length).toBe(1) // one toast, not two
    expect(g.log.filter(l => l.startsWith('submit'))).toEqual([])
  })

  test('pressed answer, no compaction: a failed send puts the reply back in the box, with one toast', async ($, on) => {
    const g = autoGate($, on)
    g.setFailSend(true)
    const ui = await mountPane($, 'terminal')
    await ui.press({ key: 'opt-revise' })
    await settle(() => g.fills.length > 0)
    await ui.unmount()
    expect(g.log).toEqual([]) // never compacted, never sent
    expect(g.fills.length).toBe(1)
    expect(g.fills[0]).toMatch(/^revise/)
    expect(g.toasts.filter(t => t === 'not sent — your reply is back in the box').length).toBe(1)
  })

  test('typed approve with a bracketed note: not held, not compacted', async ($, on) => {
    const g = autoGate($, on)
    expect((await $.prompt.submit(typedAt('approve <but rename X first>')) as { drop?: string }).drop).toBeUndefined()
    expect(g.log).toEqual(['submit:composer:approve <but rename X first>'])
  })

  test('typed approve mid-turn or with a reply pending: passes through, not held', async ($, on) => {
    const g = autoGate($, on)
    await $.turn.start({ text: 'x', turnId: 't1' } as never)
    expect((await $.prompt.submit(typedAt('approve')) as { drop?: string }).drop).toBeUndefined()
    await g.endTurn()
    // A reply sent from the pane is pending until its turn ends.
    const ui = await mountPane($, 'terminal')
    await ui.press({ key: 'opt-revise' })
    await settle(() => g.log.length > 1)
    await ui.unmount()
    expect((await $.prompt.submit(typedAt('approve')) as { drop?: string }).drop).toBeUndefined()
    expect(g.log).toEqual(['submit:composer:approve', 'submit:plugin:revise', 'submit:composer:approve'])
  })

  test('a second typed reply while compacting: dropped and filled back; the held approve is sent once', async ($, on) => {
    const g = autoGate($, on)
    let release = () => {}
    const gate = new Promise<void>(r => { release = r })
    g.onCompact(() => gate)
    expect((await $.prompt.submit(typedAt('approve')) as { drop?: string }).drop).toBe('compacting first — your reply follows')
    await settle(() => g.log.includes('compact'))
    const second = await $.prompt.submit(typedAt('revise tighten AC2')) as { drop?: string }
    expect(second.drop).toBe('still compacting — your reply is back in the box')
    await settle(() => g.fills.length > 0)
    expect(g.fills).toEqual(['revise tighten AC2'])
    release()
    await settle(() => g.log.some(l => l.startsWith('submit')))
    expect(g.log.filter(l => l.startsWith('submit'))).toEqual(['submit:plugin:approve'])
  })

  test('typed approve with a note: not held, not compacted', async ($, on) => {
    const g = autoGate($, on)
    expect((await $.prompt.submit(typedAt('approve, but rename X first')) as { drop?: string }).drop).toBeUndefined()
    expect(g.log).toEqual(['submit:composer:approve, but rename X first'])
  })

  test('held typed approve: a pressed answer and the ring are refused with a toast; the approve is sent once', async ($, on) => {
    const g = autoGate($, on)
    let release = () => {}
    const gate = new Promise<void>(r => { release = r })
    g.onCompact(() => gate)
    await $.prompt.submit(typedAt('approve'))
    await settle(() => g.log.includes('compact'))
    const ui = await mountPane($, 'terminal')
    await ui.press({ key: 'opt-revise' })
    await ui.press({ key: 'ring' })
    await settle(() => g.toasts.length > 1)
    expect(g.toasts).toEqual(['still compacting — your held reply goes first', 'still compacting — try again when it ends'])
    release()
    await settle(() => g.log.some(l => l.startsWith('submit')))
    await ui.unmount()
    expect(g.log).toEqual(['compact', 'submit:plugin:approve'])
  })

  test('a compaction that never settles: given up after the timeout, the approve back in the box and never sent', async ($, on) => {
    const g = autoGate($, on)
    let release = () => {}
    const gate = new Promise<void>(r => { release = r })
    g.onCompact(() => gate)
    await $.prompt.submit(typedAt('approve'))
    await settle(() => g.log.includes('compact'))
    await g.timeOut()
    await settle(() => g.fills.length > 0)
    expect(g.fills).toEqual(['approve'])
    expect(g.toasts).toContain('compaction is taking too long (it may still finish) — your reply is back in the box')
    // The deck is free again: a typed reply is no longer dropped as "still compacting".
    expect((await $.prompt.submit(typedAt('revise tighten AC2')) as { drop?: string }).drop).toBeUndefined()
    release() // the late compaction settles: the reply it held is not sent behind the person's back
    await settle(() => false)
    expect(g.log.filter(l => l.startsWith('submit'))).toEqual(['submit:composer:revise tighten AC2'])
  })

  test('after the give-up the compaction still runs: no second one starts; its late settle still clears compact first', async ($, on) => {
    const g = autoGate($, on, 'approve', 40, { layout: { height: 'max', narrow: false, compactFirst: true } })
    let release = () => {}
    const gate = new Promise<void>(r => { release = r })
    g.onCompact(() => gate)
    const ui = await mountPane($, 'terminal')
    await ui.press({ key: 'opt-approve' })
    await settle(() => g.log.includes('compact'))
    await g.timeOut()
    await settle(() => g.fills.length > 0)
    expect(g.fills[0]).toMatch(/^approve/)
    // The engine is still compacting: a pressed approve, the ring and a typed approve are all refused.
    await ui.press({ key: 'opt-approve' })
    await ui.press({ key: 'ring' })
    await settle(() => g.toasts.filter(t => t === 'still compacting — try again when it ends').length > 1)
    expect((await $.prompt.submit(typedAt('approve')) as { drop?: string }).drop).toBe('still compacting — your reply is back in the box')
    expect(g.log).toEqual(['compact'])
    release() // the late compaction settles: nothing is sent, and compact first is used up as on the normal path
    await settle(() => g.layouts.some(l => l.compactFirst === false))
    await ui.unmount()
    expect(g.layouts.at(-1)?.compactFirst).toBe(false)
    expect(g.log).toEqual(['compact'])
  })

  test('a clock that refuses the give-up timer: the approve still goes out, nothing stays stuck, later presses work', async ($, on) => {
    const g = autoGate($, on)
    g.refuseTimeout()
    const ui = await mountPane($, 'terminal')
    await ui.press({ key: 'opt-approve' })
    await settle(() => g.log.some(l => l.startsWith('submit')))
    expect(g.log).toEqual(['compact', 'submit:plugin:approve'])
    await g.endTurn()
    // Both flags cleared: the ring compacts again, with no "still compacting" refusal.
    await ui.press({ key: 'ring' })
    await settle(() => g.log.length > 2)
    await ui.unmount()
    expect(g.log).toEqual(['compact', 'submit:plugin:approve', 'compact'])
    expect(g.toasts.filter(t => /still compacting/.test(t))).toEqual([])
  })

  test('a second typed approve while the held one is being sent: refused and filled back, never compacted again', async ($, on) => {
    const g = autoGate($, on)
    let sending = false
    let release = () => {}
    const gate = new Promise<void>(r => { release = r })
    // The engine is still taking the held approve (compaction settled, send under way) when the person types approve again.
    g.onSend(async () => { sending = true; await gate })
    expect((await $.prompt.submit(typedAt('approve')) as { drop?: string }).drop).toBe('compacting first — your reply follows')
    await settle(() => sending)
    const second = await $.prompt.submit(typedAt('approve')) as { drop?: string }
    expect(second.drop).toBe('still compacting — your reply is back in the box')
    release()
    await settle(() => g.log.some(l => l.startsWith('submit')) && g.fills.length > 0)
    expect(g.fills).toEqual(['approve'])
    expect(g.log).toEqual(['compact', 'submit:plugin:approve'])
  })

  test('past compact at: below the threshold an approve goes as is, pressed or typed', async ($, on) => {
    const g = autoGate($, on, 'past', 40) // compact at 70
    expect((await $.prompt.submit(typedAt('approve')) as { drop?: string }).drop).toBeUndefined()
    const ui = await mountPane($, 'terminal')
    await ui.press({ key: 'opt-approve' })
    await settle(() => g.log.length > 1)
    await ui.unmount()
    expect(g.log).toEqual(['submit:composer:approve', 'submit:plugin:approve'])
  })

  test('past compact at: at or above the threshold an approve compacts first, typed', async ($, on) => {
    const g = autoGate($, on, 'past', 70)
    expect((await $.prompt.submit(typedAt('approve')) as { drop?: string }).drop).toBe('compacting first — your reply follows')
    await settle(() => g.log.some(l => l.startsWith('submit')))
    expect(g.log).toEqual(['compact', 'submit:plugin:approve'])
  })

  test('past compact at: at or above the threshold an approve compacts first, pressed', async ($, on) => {
    const g = autoGate($, on, 'past', 85)
    const ui = await mountPane($, 'terminal')
    await ui.press({ key: 'opt-approve' })
    await settle(() => g.log.some(l => l.startsWith('submit')))
    await ui.unmount()
    expect(g.log).toEqual(['compact', 'submit:plugin:approve'])
  })

  test('auto off: typed approve passes; pressed approve sends without compacting; the toggle still compacts', async ($, on) => {
    const g = autoGate($, on, 'off')
    expect((await $.prompt.submit(typedAt('approve')) as { drop?: string }).drop).toBeUndefined()
    const ui = await mountPane($, 'terminal')
    await ui.press({ key: 'opt-approve' })
    await settle(() => g.log.length > 1)
    await ui.unmount()
    expect(g.log).toEqual(['submit:composer:approve', 'submit:plugin:approve'])
  })
})

// ---------- 0.7.0: one band above the prompt, three heights; in flight means in flight ----------

const twoReqs = (): FlightDeck => ({ vault: 'D:/repo/.adlc', scannedAt: 0, reqs: [
  buildReq('REQ-042-payment-retries', { currentPhase: 3 }, false, null, 900),
  buildReq('REQ-sf-033-gate-turn', { currentPhase: 4, gateState: 'awaiting' }, true, 100, 100),
] })
const bandAt = (cols: number, rows = 24) => ({
  component: 'AbovePrompt' as const,
  props: { hasSurvey: false, isWorking: false, maxRows: rows, bodyColumns: cols, scroll: { offset: 0, bodyRows: rows - 1 }, view: {} },
})

describe('0.7.0', () => {
  test('in flight: started and not yet at the last phase, or waiting at its gate — phase 0 and an unmarked ship are history', () => {
    const at = (name: string, st: Parameters<typeof buildReq>[1], waiting = false) => buildReq(name, st, waiting, waiting ? 1 : null, 0)
    const reqs = [
      at('REQ-sf-001-unstarted', { currentPhase: 0 }),
      at('REQ-sf-002-spec', { currentPhase: 1 }),
      at('REQ-sf-003-architect-gate', { currentPhase: 2, gateState: 'awaiting' }, true),
      at('REQ-sf-004-review', { currentPhase: 4 }),
      at('REQ-sf-005-ship', { currentPhase: 5 }),
      at('REQ-sf-006-review-cleared', { currentPhase: 4, gateState: 'cleared' }), // cleared review → ship
      at('BUG-sf-7-fix', { currentPhase: 2 }),
      at('REQ-sf-008-ship-gate', { currentPhase: 5, gateState: 'awaiting' }, true), // 0.8.1: the ship gate is still a gate to answer
    ]
    expect(inFlight(reqs).map(r => r.id)).toEqual(['REQ-sf-002', 'REQ-sf-003', 'REQ-sf-004', 'BUG-sf-7', 'REQ-sf-008'])
  })

  test('chips never shrink: thirty REQs in 120 columns show the ones that fit, the selected one among them, then +n', async ($, on) => {
    const many = Array.from({ length: 30 }, (_, i) => buildReq(`REQ-sf-0${10 + i}-x`, { currentPhase: 2 + (i % 3) }, i % 4 === 0, i % 4 === 0 ? 1 : null, i))
    // REQ-005: the chips ride only the full-width head of history and settings (both panes list the REQs vertically).
    atGate(on, { deck: { vault: 'D:/repo/.adlc', scannedAt: 0, reqs: many }, strip: stripOf(many, [], () => null), view: { req: 'REQ-sf-034', tab: 'history', sub: { kind: 'page' } }, gate: {} })
    for (const cols of [120, 80]) {
      const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(cols, 400) })
      const chips = (await ui.findAll({ type: 'Button' })).filter(b => /^strip-REQ/.test(b.key ?? ''))
      const width = chips.reduce((w, c) => w + (c.text ?? '').length + 3, 0)
      expect(chips.length).toBeLessThan(30)
      expect(width).toBeLessThanOrEqual(cols)
      expect(chips.some(c => c.key === 'strip-REQ-sf-034')).toBe(true)
      expect((await ui.find({ key: 'strip-more' }))?.text).toBe(`+${30 - chips.length}${cols < 84 ? '' : ' more'} ▾`)
      const ids = chips.map(c => (c.key ?? '').slice(6))
      expect(ids).toEqual(ids.slice().sort(idOrder)) // by ID number
      await ui.unmount()
    }
  })

  test('no letter key on any header control: the terminal would draw it as `k: label`', async ($, on) => {
    atGate(on)
    for (const cols of [120, 80]) {
      const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(cols, 400) })
      for (const k of ['ring', 'tab-history', 'tab-settings', 'size', 'collapse', 'home', 'band-open', 'expand']) {
        expect((await ui.find({ key: k }))?.props.hotkey).toBeUndefined()
      }
      const letters = (await ui.findAll({ type: 'Button' })).filter(b => typeof b.props.hotkey === 'string' && /^[a-z]$/.test(b.props.hotkey as string))
      expect(letters.map(b => b.key).filter(k => !/^(compose|mermaid-src|opt-.*)$/.test(k ?? ''))).toEqual([]) // 0.8.1: the gate's options are lettered
      await ui.unmount()
    }
  })

  test('strip: a sprint member that finished here rides along done, after the ones flying', () => {
    const members = sprintMembers(JSON.stringify({ sprint: 'S1', status: 'running', reqs: [{ id: 'REQ-sf-032', status: 'merged' }, { id: 'REQ-sf-033', status: 'running' }] }))
    expect(members.map(m => m.id)).toEqual(['REQ-sf-032', 'REQ-sf-033']) // finished members stay members while the sprint runs
    const strip = stripOf(twoReqs().reqs, members, id => (id === 'REQ-sf-032' ? 'merged' : null))
    expect(strip.map(s => [s.id, s.ended ?? ''])).toEqual([['REQ-sf-033', ''], ['REQ-042', ''], ['REQ-sf-032', 'merged']])
  })

  test('band: one row — REQ · phase · gate: ask · n in flight · k at gate, ⤢ (the engine draws [-]), no key hints', async ($, on) => {
    on('clock.now', async () => ({ value: 5000 }))
    const deck2 = twoReqs()
    state(on, 'deck', deck2)
    state(on, 'focus', null)
    state(on, 'lanes', [])
    state(on, 'strip', stripOf(deck2.reqs, [], () => null))
    state(on, 'gate', { 'REQ-sf-033': { ...parseMarker(IMPLEMENT_MARKER), ask: 'fix all?' } })
    const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(120) })
    expect((await ui.find({ key: 'band-open' }))?.text).toMatch(/✈ REQ-sf-033 · review · gate: approve\? · 2 in flight · 1 at gate/) // the recommended option, asked
    expect(await ui.find({ key: 'expand' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /×/ })).toBeUndefined() // 0.8.1: the dead `×` is gone; the engine's own [-] collapses the band
    expect(await ui.find({ type: 'Text', text: /\bp\b.*cockpit|esc →|j \/ k/ })).toBeUndefined()
    await ui.unmount()
  })

  test('heights: ⤢ opens the summary, ⤢ again the evidence too, × back to the band; nothing is cut, no pane is opened', async ($, on) => {
    on('clock.now', async () => ({ value: 5000 }))
    const deck2 = twoReqs()
    state(on, 'deck', deck2)
    state(on, 'focus', 'REQ-042')
    state(on, 'lanes', [])
    state(on, 'items', items)
    state(on, 'trail', {})
    state(on, 'settings', settings)
    state(on, 'strip', stripOf(deck2.reqs, [], () => null))
    let opened = 0
    on('ui.open', async () => { opened += 1; return { value: { isPlaced: true } } })
    const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(detailsAt(120), 30) }) // the details 118 wide: FILES fits unfolded in 30 rows
    await ui.press({ key: 'expand' })
    await settle(() => false)
    const props = ((await ui.drawn()) as unknown as { props: Record<string, unknown> }).props
    expect(props.height).toBeUndefined() // a tree taller than the band scrolls in the engine's window
    expect(props.overflow).toBeUndefined()
    expect((await navOf(ui))?.sel).toEqual({ req: 'REQ-042', tab: 3 }) // REQ-005: the navigator beside the page
    expect(await ui.find({ type: 'Text', text: /in progress — implement/ })).toBeDefined()
    expect((await ui.find({ key: 'evidence' }))?.text).toMatch(/⤢ FILES/) // the summary says what ⤢ adds
    expect(await ui.find({ type: 'Text', text: /asking git/ })).toBeUndefined() // …and draws none of it
    expect((await ui.find({ key: 'size' }))?.text).toBe('⤢')
    await ui.press({ key: 'size' })
    await settle(() => false)
    expect(await ui.find({ type: 'Text', text: /asking git/ })).toBeDefined() // FILES, waiting on git
    expect(await ui.find({ key: 'evidence' })).toBeUndefined()
    expect((await ui.find({ key: 'size' }))?.text).toBe('⤡')
    await ui.press({ key: 'collapse' })
    await settle(() => false)
    expect(await ui.find({ key: 'band-open' })).toBeDefined()
    expect(await ui.find({ type: 'Client' })).toBeUndefined()
    expect(opened).toBe(0)
    await ui.unmount()
  })

  test('/flight opens the cockpit in the band, never a pane; close, max and toggle change its height', async ($, on) => {
    on('clock.now', async () => ({ value: 5000 }))
    const deck2 = twoReqs()
    state(on, 'deck', deck2)
    state(on, 'focus', 'REQ-042')
    state(on, 'lanes', [])
    state(on, 'items', items)
    state(on, 'trail', {})
    state(on, 'settings', settings)
    let opened = 0
    on('ui.open', async () => { opened += 1; return { value: { isPlaced: true } } })
    const run = async (args = '') => ((await $.command.run({ command: 'flight', args } as never)) as { text?: string }).text ?? ''
    expect(await run()).toMatch(/open above the prompt/)
    const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(120, 30) })
    expect((await navOf(ui))?.sel.tab).toBe(3) // the band is open: the REQ's live phase
    expect(await run('close')).toMatch(/collapsed to its one row/)
    await settle(() => false)
    expect(await ui.find({ key: 'band-open' })).toBeDefined()
    expect(await run('max')).toMatch(/full height/)
    await settle(() => false)
    expect((await ui.find({ key: 'size' }))?.text).toBe('⤡')
    expect(await run('toggle')).toMatch(/collapsed/)
    expect(opened).toBe(0)
    await ui.unmount()
  })

  test('wide (REQ-005): the controls row — ✈ ‹ REQ › ‹ phase ›, history · settings · ⤢ · × — then the navigator and the page; results at every width', async ($, on) => {
    atGate(on)
    const wide = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(120, 400) })
    expect(await wide.find({ key: 'strip-REQ-042' })).toBeUndefined() // no chips, no tabs: the navigator lists both
    expect(await wide.find({ key: 'tab-3' })).toBeUndefined()
    expect((await wide.find({ key: 'tab-history' }))?.text).toBe('history')
    expect((await wide.find({ key: 'step-req-prev' }))?.text).toBe('‹')
    expect((await wide.find({ key: 'step-phase-next' }))?.text).toBe('›')
    expect(await wide.find({ type: 'Text', text: /^3 implement$/, in: 'nav' })).toBeDefined()
    expect(await wide.find({ type: 'Text', text: /^ +viewed 1\/2 · waiting$/, in: 'nav' })).toBeDefined() // implement's result, under it, wrapped —
    expect(await wide.find({ type: 'Text', text: /^ +0:05$/, in: 'nav' })).toBeDefined() // never cut with `…`
    expect(await wide.find({ key: 'home' })).toBeUndefined() // no ‹ back (TASK-007: in neither pane)
    // 0.11.0: no `debrief ›` link on the GATE line; no ‹ back. (At 64 columns FILES draws folded, its head ending ›.)
    expect((await wide.findAll({ type: 'Text', text: /debrief ›|‹ back/ })).map(t => t.text)).toEqual([])
    await wide.unmount()
    const mid = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(100, 400) })
    expect(await mid.find({ type: 'Text', text: /waiting/, in: 'nav' })).toBeDefined() // the result at every width, not only from 110
    expect(await mid.find({ type: 'Text', text: /…/, in: 'nav' })).toBeUndefined()
    await mid.unmount()
  })

  // REQ-005 TASK-007: one stacked layout wherever the columns don't fit — below narrowAt, with the details under 36
  // wide (narrowAt 72 at 77 columns), and off the terminal. (After a navigator fault too: the kit has no ui.fault, G16;
  // the fault only clears the same `wide` flag these three cases clear.)
  const stackedCases = [
    { name: 'below narrowAt (80)', cols: 80, surface: 'terminal' as const, narrowAt: 84 },
    { name: 'details under 36 wide (narrowAt 72 at 77)', cols: 77, surface: 'terminal' as const, narrowAt: 72 },
    { name: 'the desktop at 120', cols: 120, surface: 'desktop' as const, narrowAt: 84 },
  ]
  for (const s of stackedCases) test(`stacked, ${s.name}: the REQ list, the phases, then the details, top to bottom; no chips, no ‹ back; each part presses`, async ($, on) => {
    atGate(on, { view: undefined, settings: { ...settings, narrowAt: s.narrowAt } })
    const submits: string[] = []
    on('prompt.submit', async ($$, e) => { submits.push((e as { text: string }).text); return { text: (e as { text: string }).text } as never })
    const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: s.surface, ...bandAt(s.cols, 400) })
    expect(await ui.find({ type: 'Client' })).toBeUndefined()
    // The controls row and no horizontal chip row, no tabs, no list home and no back.
    expect((await ui.find({ key: 'step-req-prev' }))?.text).toBe('‹')
    expect((await ui.findAll({ type: 'Button' })).filter(b => /^(strip-|tab-\d)/.test(b.key ?? '')).map(b => b.key)).toEqual([])
    expect(await ui.find({ key: 'home' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /‹ back/ })).toBeUndefined()
    expect((await ui.find({ key: 'reqs-REQ-042' }))?.text).toMatch(/^▸ /) // the one shown, marked
    // The REQ list presses: its row opens that REQ on its live phase, the gate, whose details show below.
    await ui.press({ key: 'reqs-REQ-042' })
    await settle(() => false)
    expect(await ui.find({ key: 'opt-approve' })).toBeDefined()
    // Top to bottom: the controls, the REQ list, the phases, the details (the GATE line, then the options).
    const seq = order(await ui.drawn())
    const rank = [/^#step-req-prev$/, /^#reqs-REQ-042$/, /^#home-1$/, /^#home-5$/, /^#details$/, /^GATE /, /^#opt-approve$/].map(re => at(seq, re))
    expect(rank.filter(i => i < 0)).toEqual([])
    expect(rank).toEqual(rank.slice().sort((a, b) => a - b))
    // The phases press: a row opens that phase's details below; the gate's options live on the gate's own phase.
    await ui.press({ key: 'home-2' })
    await settle(() => false)
    expect((await ui.find({ key: 'home-2' }))?.props.dimColor).toBe(false)
    expect(await ui.find({ key: 'opt-approve' })).toBeUndefined()
    await ui.press({ key: 'home-3' })
    await settle(() => false)
    // The details press: a gate option answers.
    await ui.press({ key: 'opt-approve' })
    await settle(() => submits.length > 0)
    expect(submits[0]).toMatch(/^approve/)
    await ui.unmount()
  })

  test('stacked: the REQ list is capped round the one shown, `+n more` opens the whole list', async ($, on) => {
    const many = Array.from({ length: 12 }, (_, i) => buildReq(`REQ-sf-0${40 - i}-x`, { currentPhase: 2 + (i % 3) }, false, null, i))
    atGate(on, { deck: { vault: 'D:/repo/.adlc', scannedAt: 0, reqs: many }, strip: stripOf(many, [], () => null), focus: 'REQ-sf-035', view: undefined, gate: {} })
    on('ui.scroll', async () => ({ value: {} }) as never)
    const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(80, 400) })
    await ui.press({ key: 'fly' }) // the REQ this session flies
    const rows = async () => (await ui.findAll({ type: 'Button' })).filter(b => /^reqs-REQ/.test(b.key ?? '')).map(b => (b.key ?? '').slice(5))
    expect(await rows()).toEqual(['REQ-sf-033', 'REQ-sf-034', 'REQ-sf-035', 'REQ-sf-036', 'REQ-sf-037']) // five, the one shown in the middle
    expect((await ui.find({ key: 'reqs-more' }))?.text).toBe('+7 more')
    await ui.press({ key: 'reqs-more' })
    await settle(() => false)
    expect((await rows()).length).toBe(12) // the `reqs` tab: every REQ in flight
    expect(await ui.find({ key: 'reqs-more' })).toBeUndefined()
    await ui.unmount()
  })

  test('strip: the one at a gate is selected; a member with nothing here opens nothing; a pick opens its live phase', async ($, on) => {
    const reqs = twoReqs().reqs
    const members = sprintMembers(JSON.stringify({ sprint: 'SPRINT-2026-10-24-0900', status: 'running', reqs: [{ id: 'REQ-sf-033-gate-turn', status: 'running' }, { id: 'REQ-sf-040-elsewhere', status: 'running' }] }))
    expect(sprintMembers(JSON.stringify({ status: 'complete', reqs: [{ id: 'REQ-1-x' }] }))).toEqual([])
    const strip = stripOf(reqs, members, () => false)
    expect(strip.map(s => s.id)).toEqual(['REQ-sf-033', 'REQ-042', 'REQ-sf-040'])
    atGate(on, { deck: { vault: 'D:/repo/.adlc', scannedAt: 0, reqs }, strip, view: undefined, gate: {} })
    const ui = await mountPane($, 'terminal') // REQ-005: the wide pane's navigator holds the strip
    expect((await navOf(ui))?.sel.req).toBe('REQ-sf-033') // the one at a gate is selected
    expect((await navOf(ui))?.reqs.map(r => [r.id, r.here])).toEqual([['REQ-sf-033', true], ['REQ-sf-040', false], ['REQ-042', true]]) // by ID number: 33, 40, 42
    expect(await ui.find({ type: 'Text', text: /not on this machine/, in: 'nav' })).toBeDefined()
    await ui.post({ kind: 'pick', req: 'REQ-sf-040' }, { in: 'nav' }) // nothing here to open: refused
    expect((await navOf(ui))?.sel.req).toBe('REQ-sf-033')
    await ui.post({ kind: 'pick', req: 'REQ-042' }, { in: 'nav' })
    await settle(() => false)
    expect((await navOf(ui))?.sel.req).toBe('REQ-042')
    expect(await ui.find({ type: 'Text', text: /in progress — implement/ })).toBeDefined() // its live phase: implement
    await ui.unmount()
  })
})

// ---------- 0.8.0: ✈ goes to what is flying; +n opens the list; everything by ID ----------

describe('0.8.0', () => {
  test('order by ID number: REQs before BUGs, the number, not the text', () => {
    expect(['REQ-sf-026', 'BUG-3', 'REQ-sf-011', 'REQ-sf-100', 'REQ-sf-020'].sort(idOrder)).toEqual(['REQ-sf-011', 'REQ-sf-020', 'REQ-sf-026', 'REQ-sf-100', 'BUG-3'])
  })

  test('✈ target: a running sprint\'s first member in flight, else the REQ being flown, else a gate', () => {
    const e = (id: string, x: Partial<{ waiting: boolean; sprint: string | null; here: boolean; ended: 'merged' }> = {}) =>
      ({ id, phase: 2, phaseName: 'architect', waiting: false, sprint: null, here: true, ...x })
    expect(flyingTarget([e('REQ-9'), e('REQ-7', { sprint: 'S' }), e('REQ-5', { sprint: 'S', ended: 'merged' }), e('REQ-6', { sprint: 'S', here: false })], 'REQ-9')).toBe('REQ-7')
    expect(flyingTarget([e('REQ-9'), e('REQ-4', { waiting: true })], 'REQ-9')).toBe('REQ-9')
    expect(flyingTarget([e('REQ-9'), e('REQ-4', { waiting: true })], 'REQ-1')).toBe('REQ-4')
    expect(flyingTarget([e('REQ-9'), e('REQ-8')], null)).toBe('REQ-8')
    expect(flyingTarget([], null)).toBe(null)
  })

  test('+n more opens every REQ in flight by ID; a row opens its phases; ✈ goes back to the one flying', async ($, on) => {
    const many = Array.from({ length: 12 }, (_, i) => buildReq(`REQ-sf-0${40 - i}-x`, { currentPhase: 2 + (i % 3) }, false, null, i))
    atGate(on, { deck: { vault: 'D:/repo/.adlc', scannedAt: 0, reqs: many }, strip: stripOf(many, [], () => null), focus: 'REQ-sf-035', view: undefined, gate: {} })
    on('ui.scroll', async () => ({ value: {} }) as never)
    const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(80, 400) }) // REQ-005: the stacked pane's REQ list
    await ui.press({ key: 'fly' }) // nothing chosen yet: ✈ lands on the REQ this session flies
    expect((await ui.find({ key: 'reqs-REQ-sf-035' }))?.props.dimColor).toBe(false)
    await ui.press({ key: 'reqs-more' })
    const rows = (await ui.findAll({ type: 'Button' })).filter(b => /^reqs-REQ/.test(b.key ?? '')).map(b => (b.key ?? '').slice(5))
    expect(rows.length).toBe(12)
    expect(rows).toEqual(rows.slice().sort(idOrder))
    expect((await ui.find({ key: 'reqs-REQ-sf-035' }))?.text).toMatch(/▸/) // the one shown, marked
    await ui.press({ key: 'reqs-REQ-sf-030' })
    expect(await ui.find({ key: 'home-2' })).toBeDefined() // its phases
    expect((await ui.find({ key: 'reqs-REQ-sf-030' }))?.props.dimColor).toBe(false)
    await ui.press({ key: 'fly' })
    expect((await ui.find({ key: 'reqs-REQ-sf-035' }))?.props.dimColor).toBe(false)
    await ui.unmount()
  })

  test('history: by ID number, every row opens that REQ, the one shown is marked', async ($, on) => {
    on('clock.now', async () => ({ value: 5000 }))
    state(on, 'deck', vaultDeck)
    state(on, 'focus', 'REQ-042')
    state(on, 'items', items)
    state(on, 'trail', {})
    state(on, 'settings', settings)
    state(on, 'layout', { height: 'max', narrow: true })
    state(on, 'view', { req: 'REQ-042', tab: 'history', sub: { kind: 'page' } })
    const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'desktop', ...bandAt(70, 400) }) // narrow: the rows still press
    const rows = (await ui.findAll({ type: 'Button' })).filter(b => /^hist-[A-Z]+-[\w-]+$/.test(b.key ?? '') && !/-(first|last)$/.test(b.key ?? '')).map(b => (b.key ?? '').slice(5))
    expect(rows).toEqual(['REQ-007', 'REQ-042', 'BUG-016'])
    expect((await ui.find({ key: 'hist-REQ-042' }))?.text).toMatch(/▸/)
    await ui.unmount()
  })
})

// ---------- 0.8.1: make the record true ----------

/** Every value the drawing reads, counted; registered before the stubs so it sees each read. */
const countReads = (on: On) => {
  const reads: Record<string, number> = {}
  on('state.get', async ($, e, next) => { const k = String((e as { key: string }).key); reads[k] = (reads[k] ?? 0) + 1; return next(e) })
  return reads
}
/** Every child process a hook ran: its argv after `git --no-optional-locks`, answered with `stdout`. */
const countRuns = (on: On, stdout = '') => {
  const runs: string[][] = []
  on('process.run', async ($, e) => {
    runs.push([...(e as { argv: readonly string[] }).argv])
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } as never
  })
  return runs
}
const DIFF = 'diff --git a/src/pay/Startup.cs b/src/pay/Startup.cs\n--- a/src/pay/Startup.cs\n+++ b/src/pay/Startup.cs\n@@ -1,1 +1,2 @@\n line\n+services.AddRetry();\n'

describe('0.8.1', () => {
  // A write made while drawing is refused, and the `update` helper reads its value again before it writes: so a
  // drawing that tried one shows as a second read of that value. Each value is read once — settings, deck and
  // layout twice (the band's hook, then the cockpit) — and no child process runs.
  const pure = [
    { name: 'narrow while layout says wide', cols: 80, extra: { view: { req: 'REQ-042', tab: 3, sub: { kind: 'page' }, home: false } } },
    { name: 'no git facts yet for the REQ shown', cols: 120, extra: { git: {} } },
    { name: 'a diff open', cols: 120, extra: { view: { req: 'REQ-042', tab: 3, sub: { kind: 'diff', path: 'src/pay/Startup.cs' }, home: false } } },
    { name: 'a view 0.10.0 stored on its debrief sub-view, narrow (falls through to the phase page)', cols: 80, extra: { view: { req: 'REQ-042', tab: 3, sub: { kind: 'debrief' }, home: false } } },
  ]
  for (const v of pure) test(`a render only reads, no write and no git: ${v.name}`, async ($, on) => {
    {
      const reads = countReads(on)
      const runs = countRuns(on)
      atGate(on, v.extra as never)
      const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(v.cols, 400) })
      await settle(() => false)
      for (const [k, n] of Object.entries(reads)) expect(`${k} ×${n}`).toBe(`${k} ×${['settings', 'deck', 'layout'].includes(k) ? Math.min(n, 2) : 1}`)
      expect(runs).toEqual([])
      if ((v.extra as { view?: { sub: { kind: string } } }).view?.sub.kind === 'diff') expect(await ui.find({ type: 'Text', text: /reading the diff/ })).toBeDefined()
      await ui.unmount()
    }
  })

  test('opening a diff: git is asked and the viewed mark lands from the press, not the draw', async ($, on) => {
    const runs = countRuns(on, DIFF)
    const sets: { key: string; value: unknown }[] = []
    on('state.set', async ($, e, next) => { sets.push({ key: String((e as { key: string }).key), value: (e as { value: unknown }).value }); return next(e) })
    atGate(on, { view: undefined, viewed: undefined }) // view and viewed left to the real state, so the press's writes land
    const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(detailsAt(120), 400) })
    await tabPost(ui, 3)
    expect(sets.filter(x => x.key === 'viewed')).toEqual([])
    expect(runs).toEqual([])
    await ui.press({ key: 'diff-src/pay/startup.cs' })
    expect(runs.map(r => r.slice(2, 3))).toEqual([['diff']])
    expect(sets.filter(x => x.key === 'viewed').map(x => x.value)).toEqual([{ 'REQ-042': { 'src/pay/startup.cs': 'h2' } }])
    expect(await ui.find({ type: 'Text', text: /◉ viewed/ })).toBeDefined()
    expect(await ui.find({ type: 'Code' })).toBeDefined()
    expect(runs.length).toBe(1) // the redraws after it ask nothing
    await ui.unmount()
  })

  test('a REQ waiting at the ship gate stays in flight: on the band, with its gate', async ($, on) => {
    on('clock.now', async () => ({ value: 5000 }))
    const shipping: FlightDeck = { vault: 'D:/repo/.adlc', scannedAt: 0, reqs: [buildReq('REQ-sf-005-ship', { currentPhase: 5, gateState: 'awaiting' }, true, 100, 100)] }
    expect(inFlight(shipping.reqs).map(r => r.id)).toEqual(['REQ-sf-005'])
    state(on, 'deck', shipping)
    state(on, 'focus', 'REQ-sf-005')
    state(on, 'lanes', [])
    state(on, 'strip', stripOf(inFlight(shipping.reqs), [], () => null))
    on('ui.render', { component: 'AbovePrompt' }, async ($, e) => { const { Text } = $.ui.resolve(e); return <Text>engine</Text> })
    const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(120) })
    expect((await ui.find({ key: 'band-open' }))?.text).toMatch(/✈ REQ-sf-005 · ship · gate: .* · 1 in flight · 1 at gate/)
    await ui.unmount()
  })

  const reviewDeck: FlightDeck = { vault: 'D:/repo/.adlc', scannedAt: 0, reqs: [buildReq('REQ-042-payment-retries', { currentPhase: 4, gateState: 'awaiting' }, true, 0, 0)] }
  const keyViews: { name: string; cols: number; extra: Partial<Record<Key, unknown>> }[] = [
    { name: 'the implement gate, wide', cols: 120, extra: {} },
    // REQ-005 TASK-007: a view stored with `home: true` no longer hides the page: the stacked pane shows the details, options lettered.
    { name: 'stacked, a view stored with home: true', cols: 80, extra: { view: { req: 'REQ-042', tab: 3, sub: { kind: 'page' }, home: true } } },
    { name: 'narrow, on the gate\'s page', cols: 80, extra: { view: { req: 'REQ-042', tab: 3, sub: { kind: 'page' }, home: false } } },
    // review: the details 118 wide (detailsAt(120)), so FINDINGS and its compose row are unfolded.
    { name: 'review: five options and compose', cols: 180, extra: { deck: reviewDeck, gate: { 'REQ-042': parseMarker(MARKER) }, picks: { 'REQ-042': { C1: 'fix' } }, view: { req: 'REQ-042', tab: 4, sub: { kind: 'page' }, home: false } } },
  ]
  for (const v of keyViews) test(`no digit on any band Button; the gate's options take letters, never twice in a view: ${v.name}`, async ($, on) => {
    {
      atGate(on, v.extra)
      const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(v.cols, 400) })
      const keyed = (await ui.findAll({ type: 'Button' })).filter(b => typeof b.props.hotkey === 'string')
      const hotkeys = keyed.map(b => b.props.hotkey as string)
      expect(hotkeys.filter(h => /^\d$/.test(h))).toEqual([])
      expect(new Set(hotkeys).size).toBe(hotkeys.length)
      const opts = keyed.filter(b => /^opt-/.test(b.key ?? ''))
      expect(opts.length).toBeGreaterThan(0)
      expect(opts.map(b => b.props.hotkey)).toEqual(['a', 'b', 'd', 'e', 'f', 'g', 'i', 'j'].slice(0, opts.length))
      if (v.extra.deck === reviewDeck) {
        expect(opts.length).toBe(5)
        expect((await ui.find({ key: 'compose' }))?.props.hotkey).toBe('c')
      }
      expect((await ui.findAll({ type: 'Button' })).filter(b => /^home-/.test(b.key ?? '') && b.props.hotkey !== undefined)).toEqual([])
      await ui.unmount()
    }
  })

  test('heartbeat: 4 Hz only while an agent lane runs; gates alone move the clock at most once a minute', async ($, on) => {
    const clock = mock.clock(on, { now: 10_000_000 })
    mock.store(on)
    on('command.register', async () => ({ value: { command: 'flight' } }) as never)
    on('session.start', async ($, e) => ({ cwd: e.cwd }) as never)
    let lanes: FlightLane[] = []
    const ticks: number[] = []
    on('state.set', async ($, e, next) => { if ((e as { key: string }).key === 'now') ticks.push(clock.now()); return next(e) })
    on('state.get', { plugin: 'adlc-flightdeck', key: 'lanes' } as never, async () => ({ value: { value: lanes, version: 1 } }) as never)
    // Two gates waiting, one of them for weeks: neither makes the band tick fast.
    state(on, 'deck', { vault: 'D:/repo/.adlc', scannedAt: 0, reqs: [
      buildReq('REQ-042-payment-retries', { currentPhase: 3, gateState: 'awaiting' }, true, 9_000_000, 0),
      buildReq('REQ-sf-002-old', { currentPhase: 2, gateState: 'awaiting' }, true, 10_000_000 - 21 * 86_400_000, 0),
    ] })
    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as never)
    await clock.advance(180_000)
    await clock.settle()
    expect(ticks.length).toBeGreaterThanOrEqual(1)
    expect(ticks.length).toBeLessThanOrEqual(4) // 3 minutes of gates: about one tick a minute, never 720
    ticks.length = 0
    lanes = [{ ...lane, startedAt: clock.now() }] // an agent flying
    await clock.advance(10_000)
    await clock.settle()
    expect(ticks.length).toBeGreaterThanOrEqual(30) // 4 Hz while it runs
  })

  for (const height of ['band', 'max'] as const) test(`band keys unique, and the band keeps what other plugins draw beneath it: ${height}`, async ($, on) => {
    on('ui.render', { component: 'AbovePrompt' }, async ($, e) => { const { Text } = $.ui.resolve(e); return <Text>another mod</Text> })
    {
      atGate(on, { layout: { height } })
      for (const surface of ['terminal', 'desktop'] as const) {
        const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface, ...bandAt(120, 400) })
        expect(await ui.find({ type: 'Text', text: /another mod/ })).toBeDefined()
        expect(await ui.find({ key: height === 'band' ? 'band-open' : 'size' })).toBeDefined()
        const keys = (await ui.findAll({ type: 'Button' })).map(b => b.key)
        expect(keys.filter(k => !k)).toEqual([])
        expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([])
        await ui.unmount()
      }
    }
  })
})

// ---------- 0.9.0: the context ring in the header ----------

describe('context ring', () => {
  const usage = (on: On, pct: () => number) =>
    on('session.usage', async () => ({ value: { startedAt: 0, context: { window: 200_000, percent: pct() }, rateLimits: [] } }) as never)
  /** Button keys in drawn order. */
  const order = async (ui: { findAll: (q: { type: 'Button' }) => Promise<{ key?: string | null }[]> }) => (await ui.findAll({ type: 'Button' })).map(b => b.key ?? '')

  for (const [name, height, cols, next] of [
    ['band', 'band', 120, 'expand'], ['open', 'open', 120, 'tab-history'], ['max', 'max', 120, 'tab-history'], ['narrow', 'max', 80, 'tab-history'],
  ] as const) test(`ring and whole percent sit just before ${next === 'expand' ? '⤢ (the band has no history)' : 'history'}: ${name}`, async ($, on) => {
    atGate(on, { layout: { height, narrow: false } })
    usage(on, () => 30.4)
    const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(cols, 400) })
    expect((await ui.find({ key: 'ring' }))?.text).toBe('◔ 30%')
    const keys = await order(ui)
    const at = keys.indexOf('ring')
    expect(at).toBeGreaterThanOrEqual(0)
    expect(keys.slice(at + 1).find(k => k === next || k === 'tab-history' || k === 'expand')).toBe(next) // the next header control after the ring
    expect((await ui.find({ key: 'ring' }))?.props.hotkey).toBeUndefined() // plain: no key, no digit
    await ui.unmount()
  })

  test('no percent known: no ring', async ($, on) => {
    atGate(on)
    const ui = await mountPane($, 'terminal')
    expect(await ui.find({ key: 'ring' })).toBeUndefined()
    expect(await ui.find({ key: 'tab-history' })).toBeDefined()
    await ui.unmount()
  })

  test('amber at or above compact at, normal below; still shown with compact: never', async ($, on) => {
    let mode: Record<string, unknown> = { ...settings, compactAt: 70 }
    atGate(on, { settings: undefined })
    on('state.get', { plugin: 'adlc-flightdeck', key: 'settings' } as never, async () => ({ value: { value: mode, version: 1 } }) as never)
    usage(on, () => 70)
    const look = async () => {
      const ui = await mountPane($, 'terminal')
      const t = await ui.find({ type: 'Text', text: /^◕ 70%$/ })
      await ui.unmount()
      return t
    }
    expect((await look())?.props.color).toBe('warning') // at the threshold
    mode = { ...settings, compactAt: 80 }
    expect((await look())?.props.color).toBeUndefined()
    mode = { ...settings, compact: 'never' }
    expect(await look()).toBeDefined() // pressing it is always your own call
  })

  test('pressed idle: compacts with the REQ brief, and the percent is asked again at once', async ($, on) => {
    atGate(on)
    let pct = 75
    let briefs: string[] = []
    usage(on, () => pct)
    on('session.compact', async ($, e) => {
      briefs = [...briefs, e.instructions ?? '']
      pct = 10
      return { messages: [{ role: 'user', text: 'summary', toolUses: [] }] }
    })
    const ui = await mountPane($, 'terminal')
    expect((await ui.find({ key: 'ring' }))?.text).toBe('◕ 75%')
    await ui.press({ key: 'ring' })
    await settle(() => briefs.length > 0)
    await ui.unmount()
    expect(briefs.length).toBe(1)
    expect(briefs[0]).toMatch(/ADLC gate compaction\. Resuming REQ-042/)
    const again = await mountPane($, 'terminal') // same clock: only the reset cache lets the new percent through
    expect((await again.find({ key: 'ring' }))?.text).toBe('○ 10%')
    await again.unmount()
  })

  test('pressed mid-turn: a toast, no compaction; a vetoed compaction says so', async ($, on) => {
    atGate(on)
    usage(on, () => 50)
    let compacted = 0
    let veto = false
    const toasts: string[] = []
    on('turn.start', async () => ({ turnId: 't1' }))
    on('turn.complete', async () => ({ text: '' }))
    on('session.compact', async () => { compacted += 1; return veto ? { skip: 'vetoed' } : { messages: [{ role: 'user', text: 'summary', toolUses: [] }] } })
    on('ui.toast', async ($, e) => { toasts.push(e.text); return { value: undefined } as never })
    await $.turn.start({ text: 'x', turnId: 't1' } as never)
    const ui = await mountPane($, 'terminal')
    await ui.press({ key: 'ring' })
    await settle(() => toasts.length > 0)
    expect(toasts).toEqual(['Claude is working — compact when the turn ends'])
    expect(compacted).toBe(0)
    await $.turn.complete({ turnId: 't1', usage: {}, reason: 'end', isAborted: false, answer: '' } as never)
    veto = true
    await ui.press({ key: 'ring' })
    await settle(() => toasts.length > 1)
    await ui.unmount()
    expect(compacted).toBe(1)
    expect(toasts[1]).toBe('not compacted (vetoed)')
  })

  test('band: pressed, compacts with the brief of the REQ the band shows', async ($, on) => {
    atGate(on, { layout: { height: 'band' } })
    usage(on, () => 30)
    let brief = ''
    on('session.compact', async ($, e) => { brief = e.instructions ?? 'none'; return { messages: [{ role: 'user', text: 'summary', toolUses: [] }] } })
    const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(120, 400) })
    await ui.press({ key: 'ring' })
    await settle(() => brief !== '')
    await ui.unmount()
    expect(brief).toMatch(/Resuming REQ-042/)
  })
})

// ---------- 0.11.0: the story at the gate — debrief.md is the gate page's body, folded to fit, options last ----------

const SHIP_MARKER = [
  'Phase: ship', 'REQ: REQ-042-payment-retries', 'Gate: 5/5', 'Awaiting: ship it.', 'Ask: Ship REQ-042?', 'Options:',
  '  - approve — run the merge checklist', '  - revise <what> — adjust the PR draft or vault', '  - merged — after you merge; finalize state',
  '  - abort — halts without merging', 'Recommended: approve',
].join('\n')
const FOLDER = 'D:/repo/.adlc/specs/REQ-042-payment-retries'
const MOD = 'core/extras/claude/mods/adlc-flightdeck'
const shipDeck: FlightDeck = { vault: 'D:/repo/.adlc', scannedAt: 0, reqs: [buildReq('REQ-042-payment-retries', { currentPhase: 5, gateState: 'awaiting' }, true, 0, 0)] }
const shipGit: Record<string, FlightGit> = {
  'REQ-042': {
    ...(gitFacts['REQ-042'] as FlightGit),
    touched: [
      { path: `${MOD}/hooks/register.tsx`, status: 'M', add: 88, del: 12 },
      { path: `${MOD}/hooks/model.ts`, status: 'M', add: 24, del: 3 },
      { path: 'README.md', status: 'M', add: 9, del: 1 },
    ],
    hashes: {},
  },
}
// The worked example of architecture.md (ADV-005): it names register, so 1 of 3; model.ts and README.md are not mentioned.
const SUMMARY = 'compaction in register, ring in the band'
const shipTrail = (rounds: { decision: string; note: string }[] = [{ decision: 'summary', note: SUMMARY }, { decision: 'debrief', note: 'lead · why not a dialog' }]): FlightTrail => ({
  'REQ-042': { ship: { rounds: rounds.map((r, i) => ({ at: i, ...r })), runs: [], card: null } },
})
/**
 * Files the mod reads, by path; anything else falls through (and reads as missing). Matched by suffix: the host
 * resolves `D:/…` against the test's folder on a POSIX machine. A fresh mtime per call, so the mtime cache never
 * serves an older test's text.
 */
let fsEpoch = 0
const files = (on: On, map: Record<string, string>) => {
  const mtimeMs = ++fsEpoch
  const at = (path: string) => Object.entries(map).find(([k]) => path === k || path.endsWith(`/${k}`))?.[1]
  on('fs.stat', async ($, e, next) => {
    const t = at((e as { path: string }).path)
    return t === undefined ? next(e) : ({ value: { kind: 'file', size: t.length, mtimeMs, isLink: false } } as never)
  })
  on('fs.read', async ($, e, next) => {
    const t = at((e as { path: string }).path)
    return t === undefined ? next(e) : ({ value: t } as never)
  })
}
const shipView = { req: 'REQ-042', tab: 5, sub: { kind: 'page' }, home: false }
/** The ship gate with a story on disk, drawn at one width and height: the one helper whose width spans all three regimes (L-REQ-001-4). */
const debriefAt = async (
  $: Parameters<TestBody>[0], on: On, cols: number,
  { md = DEBRIEF as string | null, rows = 400, ...extra }: Partial<Record<Key, unknown>> & { md?: string | null; rows?: number } = {},
) => {
  atGate(on, { deck: shipDeck, git: shipGit, trail: shipTrail(), gate: { 'REQ-042': parseMarker(SHIP_MARKER) }, view: shipView, ...extra })
  files(on, md === null ? {} : { [`${FOLDER}/debrief.md`]: md })
  return $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(detailsAt(cols), rows) })
}
type Mounted = Awaited<ReturnType<typeof debriefAt>>
/** The story never uses the mod's accent: the only autoAccept Texts are level 1's (✈, the chip), the selected tab and the recommended option. */
const accentOutsideChrome = async (ui: Mounted) =>
  (await ui.findAll({ type: 'Text' })).filter(t => t.props.color === 'autoAccept').map(t => t.text)
    .filter(t => !/^(✈|REQ-042|042| ship|\d \w+|▸ | payment retries)$/.test(t) && !/\(recommended\)/.test(t)) // ▸ and the title: the stacked pane's REQ row (TASK-007)
/** A story written at `gate` (the fixture with `gate:` in its head). */
const storyAt = (gate: string, md = DEBRIEF) => md.replace(' · for: lead', ` · gate: ${gate} · for: lead`)
/** A deck at phase `n`, waiting at its gate. */
const deckAt = (n: number): FlightDeck => ({ vault: 'D:/repo/.adlc', scannedAt: 0, reqs: [buildReq('REQ-042-payment-retries', { currentPhase: n, gateState: 'awaiting' }, true, 0, 0)] })

type Node = { type?: string; key?: string; props?: Record<string, unknown>; children?: unknown[] }
const kidsOf = (x: Node) => ((x.children ?? (x.props?.children as unknown[] | undefined) ?? []) as unknown[]).flat()
/** The drawn tree's height, counted as a terminal lays it out: a column sums, a row takes its tallest, a Code its lines. */
const treeRows = (n: unknown): number => {
  if (!n || typeof n !== 'object') return 0
  const x = n as Node
  const p = x.props ?? {}
  if (p.display === 'none' || p.position === 'absolute') return 0
  const m = Number(p.marginTop ?? 0) + Number(p.marginBottom ?? 0)
  if (x.type === 'Text' || x.type === 'Button' || x.type === 'Link') return 1 + m
  if (x.type === 'Code') return String(p.source ?? '').split('\n').length + m
  if (x.type === 'Markdown') return 999
  const rows = kidsOf(x).map(treeRows)
  return m + (p.flexDirection === 'row' ? Math.max(0, ...rows) : rows.reduce((a, b) => a + b, 0))
}
/** The keyed node, depth first. */
const byKey = (n: unknown, key: string): Node | null => {
  if (!n || typeof n !== 'object') return null
  const x = n as Node
  if (x.props?.key === key) return x
  for (const c of kidsOf(x)) { const f = byKey(c, key); if (f) return f }
  return null
}
/**
 * The rows the page is folded to fit: the whole tree in the wide pane; in the stacked pane (REQ-005 TASK-007) the
 * controls row and the details, since the REQ list and phases above them scroll away (they are not in the budget).
 */
const pageRows = (tree: unknown): number => { const d = byKey(tree, 'details'); return d ? 1 + treeRows(d) : treeRows(tree) }
/** What the tree draws, top to bottom: each Text's and Button's own words, and every key. */
const textOf = (n: unknown): string => {
  if (typeof n === 'string' || typeof n === 'number') return String(n)
  if (!n || typeof n !== 'object') return ''
  const x = n as Node
  return [typeof x.props?.label === 'string' ? x.props.label : '', ...kidsOf(x).map(textOf)].join('')
}
const order = (n: unknown, out: string[] = []): string[] => {
  if (!n || typeof n !== 'object') return out
  const x = n as Node
  if (x.props?.key) out.push(`#${String(x.props.key)}`)
  if (x.type === 'Text' || x.type === 'Button' || x.type === 'Link') { out.push(textOf(x)); return out }
  for (const c of kidsOf(x)) order(c, out)
  return out
}
const at = (seq: string[], re: RegExp) => seq.findIndex(s => re.test(s))

describe('0.11.0 story: model', () => {
  test('head: `gate:` optional before `for:` — with it, without it (0.10.0), CRLF', () => {
    const withGate = parseDebrief(storyAt('architect'))
    expect(withGate.head?.gate).toBe('architect')
    expect(withGate.head?.forWho).toBe('lead')
    expect(withGate.head?.reader).toBe('cold')
    expect(withGate.head?.sha).toBe('9fa7fc2')
    expect(parseDebrief(DEBRIEF).head?.gate).toBe(null)
    expect(parseDebrief(storyAt('ship').replace(/\n/g, '\r\n'))).toEqual(parseDebrief(storyAt('ship')))
    expect(parseDebrief(DEBRIEF.replace(' · for: lead', ' · gate: deploy · for: lead')).head).toBe(null) // not one of the five
    expect(gateNumber('spec')).toBe(1)
    expect(gateNumber('ship')).toBe(5)
    expect(gateNumber('deploy')).toBe(null)
  })

  test('blocks: prose, a pipe table (header case kept), a fence, the file rows — in source order', () => {
    const d = parseDebrief([
      'WHAT CHANGED', 'I changed the gate page.', '', '| T | What | files |', '|---|---|---|', '| T1 | the parser | hooks/model.ts |', '| T2 | a \\| pipe | x.ts |',
      '', '| A | B |', '|---|---|', '| 1 | 2 |', '```mermaid', 'flowchart LR', '  A --> B', '', '| not | a table |', '```',
      '◆ hooks/model.ts:12 — blocks — D9', '◇ README.md — docs — the list grew (unplanned)', 'And one more line.',
    ].join('\n'))
    const blocks = d.sections[0]?.blocks ?? []
    expect(blocks.map(b => b.kind)).toEqual(['text', 'table', 'table', 'fence', 'files', 'text'])
    expect(blocks[1]).toEqual({ kind: 'table', header: ['T', 'What', 'files'], rows: [['T1', 'the parser', 'hooks/model.ts'], ['T2', 'a | pipe', 'x.ts']] })
    expect(blocks[2]).toEqual({ kind: 'table', header: ['A', 'B'], rows: [['1', '2']] }) // a blank line apart: two tables, never one
    expect(blocks[3]).toEqual({ kind: 'fence', lang: 'mermaid', src: 'flowchart LR\n  A --> B\n\n| not | a table |' }) // a pipe line inside a fence is code
    expect(blocks[4]?.kind === 'files' ? blocks[4].rows.map(f => [f.planned, f.path, f.line]) : null).toEqual([[true, 'hooks/model.ts', 12], [false, 'README.md', undefined]])
    expect(d.files.length).toBe(2)
    // ◆ outside WHAT CHANGED is prose; one pipe line is not a table.
    expect(parseDebrief('WHY\n◆ a — b — c\n| lonely |').sections[0]?.blocks).toEqual([{ kind: 'text', lines: ['◆ a — b — c', '| lonely |'] }])
    // The 0.10.0 fixture: the fence and the files of WHAT CHANGED.
    expect(parseDebrief(DEBRIEF).sections[2]?.blocks.map(b => b.kind)).toEqual(['fence', 'files'])
    // The lower-casing parseTable the evidence pages use is unchanged.
    expect(parseTable('| Path | Why |\n|---|---|\n| a.ts | x |')?.header).toEqual(['path', 'why'])
  })

  test('tense by gate: spec and architect draw WHAT WILL CHANGE and WHAT WILL BE CHECKED; implement on, the labels as written', () => {
    for (const g of ['spec', 'architect', 1, 2] as const) {
      expect(displayLabel('WHAT CHANGED', g)).toBe('WHAT WILL CHANGE')
      expect(displayLabel('WHAT WAS CHECKED', g)).toBe('WHAT WILL BE CHECKED')
      expect(shortLabel('WHAT WAS CHECKED', g)).toBe('TO CHECK')
      expect(displayLabel('HOW', g)).toBe('HOW')
    }
    for (const g of ['implement', 'review', 'ship', 5, null] as const) {
      expect(displayLabel('WHAT CHANGED', g)).toBe('WHAT CHANGED')
      expect(shortLabel('WHAT WAS CHECKED', g)).toBe('CHECKED')
    }
    expect(shortLabel('SAY IT TO YOUR LEAD', 'spec')).toBe('SAY IT')
  })

  test('nodeCount: flowchart ids (shapes, edge labels, &), sequence participants; an unknown kind counts high', () => {
    expect(nodeCount('flowchart LR\n  A --> B')).toBe(2)
    expect(nodeCount('graph TD\n  A[gate reply] -->|typed| B{compact?}\n  B -- yes --> C((Claude))\n  B & C --> D[(store)]')).toBe(4)
    expect(nodeCount('flowchart LR\n  subgraph x\n  A --> B --> C --> D --> E --> F\n  end\n  classDef hot fill:#f00\n  %% a comment\n')).toBe(6)
    expect(nodeCount('sequenceDiagram\n  participant U\n  U->>C: approve\n  C-->>S: compact\n  S-->>C: done')).toBe(3)
    expect(nodeCount('pie\n  "a" : 1')).toBeGreaterThan(5)
    expect(nodeCount('')).toBe(0)
  })

  test('tablePlan: numbers right, paths clipped from the left, the rightmost columns dropped when even their minimums do not fit', () => {
    const t = { header: ['file', 'what', 'n', 'why it changed'], rows: [['core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx', 'the page', '88', 'D6 — the story is the gate body'], ['README.md', 'docs', '9', 'D13']] }
    const wide = tablePlan(t, 100)
    expect(wide.dropped).toEqual([])
    expect(wide.cols.map(c => c.right)).toEqual([false, false, true, false])
    expect(wide.cols[0]?.path).toBe(true)
    expect(wide.cols.reduce((a, c) => a + c.w, 0) + 2 * 3).toBe(100)
    expect(fitCell('core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx', { i: 0, w: 14, right: false, path: true })).toBe('…/register.tsx')
    expect(fitCell('9', { i: 2, w: 3, right: true, path: false })).toBe('  9')
    expect(tablePlan(t, 30).dropped).toEqual(['why it changed'])
    const narrow = tablePlan(t, 26)
    expect(narrow.dropped).toEqual(['n', 'why it changed'])
    expect(narrow.cols.map(c => c.i)).toEqual([0, 1])
    expect(tablePlan({ header: ['only'], rows: [['x']] }, 12).cols[0]?.w).toBe(12)
  })

  test('storyLines: rows by construction — prose wrapped, a table head and rows, a ≤5-node mermaid as its drawing or its source (one note for a missing binary), files skipped where the page has its own grid', () => {
    const blocks = parseDebrief(['WHAT CHANGED', 'one two three four five six seven', '| a | b |', '|---|---|', '| 1 | 2 |',
      '```mermaid', 'flowchart LR', '  A --> B', '```', '```mermaid', 'flowchart LR', '  A-->B-->C-->D-->E-->F', '```', '◆ x.ts — y — z'].join('\n')).sections[0]?.blocks ?? []
    const plain = storyLines(blocks, 12)
    expect(plain.map(r => r.kind)).toEqual(['text', 'text', 'text', 'text', 'thead', 'trow', 'code', 'code', 'fhead', 'file'])
    expect(rowCount(plain)).toBe(4 + 2 + 2 + 2 + 2) // the two code blocks count their lines
    const drawn = storyLines(blocks, 40, { art: src => (src.includes('A --> B') ? ['┌─┐', '└─┘'] : undefined), skipFiles: true })
    expect(drawn.map(r => r.kind)).toEqual(['text', 'thead', 'trow', 'art', 'art', 'code'])
    const noted = { done: false }
    const missing = storyLines([...blocks, ...blocks], 40, { art: () => 'missing', noted, narrow: true, foldAt: 110 })
    expect(missing.filter(r => r.kind === 'note').map(r => (r as { text: string }).text)).toEqual(['mermaid-ascii not found — showing source', 'what · why dropped below 110 cols', 'what · why dropped below 110 cols'])
    expect(storyGist(blocks)).toBe('1 file · ◆ 1 planned ◇ 0')
    expect(storyGist(parseDebrief('HOW\n| T | what |\n|---|---|\n| T1 | x |').sections[0]?.blocks ?? [])).toBe('1 row · T · what')
  })

  test('fitStory: everything open when it fits; folds the lowest keep first, bottom-up among equals', () => {
    const secs = [
      { key: 'IN ONE BREATH', rows: 3, keep: 90, gist: 'the ask' }, { key: 'WHY', rows: 4, keep: 80, gist: 'why' },
      { key: 'HOW', rows: 5, keep: 50, gist: 'how' }, { key: 'WHAT TO WATCH', rows: 3, keep: 50, gist: 'watch' },
      { key: 'block:FILES', rows: 6, keep: 95, gist: '3 files' }, { key: 'block:DIFFSTAT', rows: 4, keep: 30, gist: '3 files · +9' },
    ]
    expect(fitStory(secs, 25, 120).folded).toEqual([])
    expect(fitStory(secs, 25, 120).rows).toBe(25)
    const p = fitStory(secs, 20, 120)
    expect(p.folded).toEqual(['WHAT TO WATCH', 'block:DIFFSTAT']) // page order; DIFFSTAT folded first: 25 → 22 → 20
    expect(p.rows).toBe(20)
    expect(p.fits).toBe(true)
    expect(fitStory(secs, 16, 120).folded).toEqual(['HOW', 'WHAT TO WATCH', 'block:DIFFSTAT']) // the interactive grid and the head of the story last
    expect(fitStory(secs, 15, 120).folded).toEqual(['WHY', 'HOW', 'WHAT TO WATCH', 'block:DIFFSTAT'])
    const floor = fitStory(secs, 3, 120)
    expect(floor.open).toEqual([])
    expect(floor.fits).toBe(false) // six rows folded do not fit three: the page scrolls and says so
  })

  test('fitStory: the reader\'s unfold folds the others first; the newest is cut, never folded, while three rows are left for it', () => {
    const secs = [
      { key: 'IN ONE BREATH', rows: 3, keep: 90, gist: 'x' }, { key: 'WHAT CHANGED', rows: 12, keep: 50, gist: 'y' }, { key: 'HOW', rows: 4, keep: 50, gist: 'z' },
    ]
    const p = fitStory(secs, 10, 120, ['WHAT CHANGED'])
    expect(p.folded).toEqual(['IN ONE BREATH', 'HOW'])
    expect(p.cut).toEqual({ 'WHAT CHANGED': 8 }) // 10 less the two folded rows
    expect(p.rows).toBe(10)
    expect(fitStory(secs, 4, 120, ['WHAT CHANGED']).folded).toEqual(['IN ONE BREATH', 'WHAT CHANGED', 'HOW']) // two rows left for it: folded too
    // Solo (below 110): only the unfolded one opens; an older unfold yields to the newer.
    const solo = fitStory(secs, 30, 120, ['IN ONE BREATH'], { solo: true })
    expect(solo.open).toEqual(['IN ONE BREATH'])
    expect(solo.rows).toBe(3 + 1 + 1)
    expect(fitStory(secs, 30, 40, [], { solo: true }).open).toEqual([])
    expect(fitStory([{ key: 'A', rows: 2, keep: 1, gist: 'a very long gist that will not fit' }], 5, 30, [], { headW: 14 }).gists.A).toBe('a very long g…') // 30 − 14 − 2
  })

  test('optionRows: greedy like the wrapping row, never fewer than ⌈Σ/W⌉', () => {
    expect(optionRows(['approve (recommended)', 'revise <what>', 'abort'], 116)).toBe(1)
    expect(optionRows(['a'.repeat(30), 'b'.repeat(30), 'c'.repeat(30)], 50)).toBe(3)
    expect(optionRows([], 50)).toBe(0)
  })

  test('optionRows: a Button with a hotkey draws `k: label` — three columns more per option, so a wrapping row can need one more row (REVIEW-2 #7)', () => {
    const labels = ['a'.repeat(10), 'b'.repeat(10), 'c'.repeat(10)]
    expect(optionRows(labels, 36)).toBe(1) // 3 × (10 + 2) = 36: one row
    expect(optionRows(labels, 36, true)).toBe(2) // 3 × (10 + 5) = 45: the third option wraps
    const gate = ['approve (recommended)', 'revise <what>', 'abort']
    expect(optionRows(gate, 50)).toBe(1) // 23 + 15 + 7 = 45
    expect(optionRows(gate, 50, true)).toBe(2) // 26 + 18 = 44, + 10 = 54 > 50: `abort` wraps
  })

  test('nodeCount: `--o` / `--x` edges are edges, not node ids (REVIEW-2 #8)', () => {
    expect(nodeCount('graph TD\nA --o B\nC --o D')).toBe(4)
    expect(nodeCount('graph TD\nA --x B\nB --> C')).toBe(3)
  })

  test('blocks: two tables with no blank line between them stay two tables — a separator after body rows starts the next (REVIEW-2 #9)', () => {
    const blocks = parseDebrief('HOW\n| a | b |\n|---|---|\n| 1 | 2 |\n| x | y |\n|---|---|\n| 3 | 4 |').sections[0]?.blocks ?? []
    expect(blocks).toEqual([
      { kind: 'table', header: ['a', 'b'], rows: [['1', '2']] },
      { kind: 'table', header: ['x', 'y'], rows: [['3', '4']] },
    ])
  })

  test('parseQa: `Q … → answer (pointer)` into question, answer and the raw pointer; any other line is not one', () => {
    expect(parseQa('Q why not a dialog? → a dialog ends the turn (core/skills/debrief.md:77)')).toEqual({ q: 'why not a dialog?', a: 'a dialog ends the turn', ptr: 'core/skills/debrief.md:77' })
    expect(parseQa('Q why not a dialog? → ADR-003')).toEqual({ q: 'why not a dialog?', a: 'ADR-003', ptr: null })
    expect(parseQa('Quite a line → not a question')).toBeNull()
  })

  test('phaseLine: an old predict round is neither counted nor named; an old summary round is', () => {
    expect(phaseLine({ n: 2, state: 'done', rounds: [{ decision: 'predict', note: 'unsure' }, { decision: 'approve', note: '' }] })).toBe('approve · 1 round')
    expect(phaseLine({ n: 2, state: 'done', rounds: [{ decision: 'predict', note: 'RetryPolicy.cs' }] })).toBe('cleared')
    expect(phaseLine({ n: 5, state: 'done', rounds: [{ decision: 'summary', note: 'skip' }] })).toBe('summary skipped')
    expect(phaseLine({ n: 5, state: 'done', rounds: [{ decision: 'summary', note: 'I changed it' }] })).toBe('summary answered')
  })

  test('a debrief round is not a gate round: not counted on the GATE line, not in the phase line', () => {
    expect(phaseLine({ n: 5, state: 'done', rounds: [{ decision: 'approve', note: '' }, { decision: 'debrief', note: 'lead · skip' }] })).toBe('approve · 1 round')
    expect(phaseLine({ n: 5, state: 'gate', rounds: [{ decision: 'debrief', note: 'skip' }] })).toBe('at the gate')
  })
})

describe('0.11.0 story: the gate page', () => {
  const regimes: { cols: 120 | 100 | 80; name: string }[] = [
    { cols: 120, name: '≥110: the Debrief board' }, { cols: 100, name: '84–109: the section list' }, { cols: 80, name: '<84: the section list, columns dropped' },
  ]
  for (const r of regimes) test(`the ship tab, ${r.name}: the story's head and reader, then the evidence, the options last with letters`, async ($, on) => {
    const ui = await debriefAt($, on, r.cols)
    expect((await ui.find({ type: 'Text', text: /^STORY$/ }))?.props.color).toBe('permission')
    expect((await ui.find({ type: 'Text', text: /^cold$/ }))?.props.color).toBe('warning') // read from the head, never recomputed
    expect(await ui.find({ type: 'Text', text: /reader → full story/ })).toBeDefined()
    expect((await ui.findAll({ type: 'Button' })).filter(b => b.text === '‹ back').length).toBe(0) // REQ-005 TASK-007: no back control at any width
    expect(await ui.find({ key: 'gate-debrief' })).toBeUndefined()
    expect(await ui.find({ key: 'ship-debrief' })).toBeUndefined()
    expect((await ui.find({ key: 'opt-approve' }))?.props.hotkey).toBe('a')
    expect(await ui.find({ type: 'Text', text: /awaiting — ship · round 1/ })).toBeDefined() // summary and debrief are asks, not rounds
    // Headers and section heads click-only; no digit anywhere; only the gate's options take letters.
    const keyed = (await ui.findAll({ type: 'Button' })).filter(b => typeof b.props.hotkey === 'string')
    expect(keyed.every(b => /^opt-/.test(b.key ?? '') && /^[a-z]$/.test(b.props.hotkey as string))).toBe(true)
    expect(await accentOutsideChrome(ui)).toEqual([])
    expect((await ui.findAll({ type: 'Text' })).map(t => t.props.color).filter(c => typeof c === 'string' && c.startsWith('#'))).toEqual([]) // theme keys, never hex
    const seq = order(await ui.drawn())
    expect(at(seq, /^GATE /)).toBeLessThan(at(seq, /^STORY/))
    expect(at(seq, /^STORY/)).toBeLessThan(at(seq, /DIFFSTAT/))
    expect(at(seq, /DIFFSTAT/)).toBeLessThan(at(seq, /^#opt-approve$/))
    expect(at(seq, /^#opt-abort$/)).toBeGreaterThan(at(seq, /WHAT APPROVING SETS IN MOTION/)) // the options last
    if (r.cols === 120) {
      expect((await ui.find({ type: 'Text', text: /^ │ $/ }))?.props.color).toBe('inactive') // SAY IT │ YOUR SUMMARY
      expect(await ui.find({ type: 'Text', text: /^why$/ })).toBeDefined() // the files grid keeps why
      expect(await ui.find({ type: 'Text', text: /^QUESTIONS YOU MAY GET$/ })).toBeDefined()
      expect((await ui.find({ type: 'Text', text: /^SAY IT TO YOUR LEAD$/ }))?.props.color).toBe('subtle')
      expect((await ui.find({ type: 'Text', text: /^◇$/ }))?.props.color).toBe('warning')
      expect((await ui.find({ type: 'Code' }))?.props.wrap).toBe('truncate-end') // the mermaid fence, source until scan() draws it
      expect((await ui.find({ type: 'Code' }))?.props.language).toBe('mermaid')
      expect((await ui.findAll({ type: 'Button' })).filter(b => /^story-/.test(b.key ?? ''))).toEqual([]) // nothing folded at 400 rows; heads are not buttons
      expect(await ui.find({ type: 'Text', text: /^not mentioned: model\.ts, README\.md$/ })).toBeDefined()
    } else {
      for (const k of ['in-one-breath', 'why', 'what-changed', 'how', 'what-was-checked', 'what-to-watch', 'say-it-to-your-lead', 'questions-you-may-get']) expect(await ui.find({ key: `story-${k}` })).toBeDefined()
      expect((await ui.find({ key: 'story-in-one-breath' }))?.text).toMatch(/×$/) // the first section unfolded at first
      expect((await ui.find({ key: 'story-what-changed' }))?.text).toMatch(/^WHAT CHANGED +3 files · ◆ 2 planned ◇ 1 +›$/)
      expect((await ui.find({ key: 'story-say-it-to-your-lead' }))?.text).toMatch(/^SAY IT +1 line for your lead · yours names 1\/3 +›$/)
      expect(await ui.find({ type: 'Text', text: /^ │ $/ })).toBeUndefined()
      expect(await ui.find({ type: 'Text', text: /^The pane tells the story of a REQ\.$/ })).toBeDefined()
      expect((await ui.findAll({ type: 'Button' })).filter(b => /^opt-/.test(b.key ?? '')).map(b => b.text)).toEqual([ // stacked, each with its consequence
        'approve (recommended)  → run the merge checklist', 'revise <what>  → adjust the PR draft or vault', 'merged  → after you merge; finalize state', 'abort  → halts without merging',
      ])
    }
    await ui.unmount()
  })

  for (const cols of [100, 80]) test(`<110 (${cols}): WHAT CHANGED unfolded is \`mark · path · +/-\`, what and why dropped with a note; +/- opens the diff`, async ($, on) => {
    {
      const ui = await debriefAt($, on, cols, { view: { ...shipView, story: { key: 'REQ-042:ship', open: ['WHAT CHANGED'] } } })
      expect((await ui.find({ key: 'story-what-changed' }))?.text).toMatch(/×$/)
      expect((await ui.find({ key: 'story-in-one-breath' }))?.text).toMatch(/›$/)
      expect(await ui.find({ type: 'Text', text: /^\+\/-$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^what · why dropped below 110 cols$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^why$/ })).toBeUndefined()
      expect(await ui.find({ key: 'story-diff-readme.md' })).toBeDefined()
      expect(await ui.find({ type: 'Code' })).toBeDefined() // the fence, drawn at every width now
      await ui.unmount()
    }
  })

  test('<110: a press unfolds one section and folds the other; pressing it again folds it (/flight debrief: max, first section unfolded)', async ($, on) => {
    const ui = await debriefAt($, on, 80, { view: undefined, layout: undefined }) // left to the real state, so the presses land
    const run = async (args: string) => ((await $.command.run({ command: 'flight', args } as never)) as { text?: string }).text ?? ''
    expect(await run('debrief')).toMatch(/story open/)
    await settle(() => false)
    expect((await ui.find({ key: 'size' }))?.text).toBe('⤡') // at max
    expect((await ui.find({ key: 'story-in-one-breath' }))?.text).toMatch(/×$/)
    await ui.press({ key: 'story-how' })
    expect((await ui.find({ key: 'story-how' }))?.text).toMatch(/×$/)
    expect((await ui.find({ key: 'story-in-one-breath' }))?.text).toMatch(/›$/)
    expect(await ui.find({ type: 'Text', text: /^T1,T2 → T3 · 3 agents — ADR-003$/ })).toBeDefined()
    await ui.press({ key: 'story-how' })
    expect((await ui.find({ key: 'story-how' }))?.text).toMatch(/›$/)
    expect(await ui.find({ type: 'Text', text: /^T1,T2 → T3 · 3 agents — ADR-003$/ })).toBeUndefined() // the gist row is padded; the unfolded line is not
    await ui.unmount()
  })

  test('YOUR SUMMARY: the worked example names 1 of 3 files; model.ts and README.md are not mentioned (ADV-005)', async ($, on) => {
    const rows = planVsActual([], [], shipGit['REQ-042']?.touched ?? [])
    expect(summaryGaps(SUMMARY, rows)).toEqual({ mentioned: [`${MOD}/hooks/register.tsx`], missed: [`${MOD}/hooks/model.ts`, 'README.md'] })
    const ui = await debriefAt($, on, 100, { view: { ...shipView, story: { key: 'REQ-042:ship', open: ['SAY IT TO YOUR LEAD'] } } })
    expect(await ui.find({ type: 'Text', text: /^YOUR SUMMARY$/ })).toBeDefined() // under SAY IT, not beside it
    expect(await ui.find({ type: 'Text', text: /^names 1 of 3 files$/ })).toBeDefined()
    expect((await ui.find({ type: 'Text', text: /^not mentioned: model\.ts, README\.md$/ }))?.props.color).toBe('warning')
    await ui.unmount()
  })

  // 24 files: the wide pane's one-row head (REQ-005) leaves 20 rows of them room at 40 rows; 24 still do not fit.
  const many = DEBRIEF.replace(/◆ core\/skills.*\n/, Array.from({ length: 24 },(_, i) => `◆ src/f${i}.ts — what ${i} — why ${i}\n`).join(''))
    .replace(/◆ hooks\/model.*\n/, '').replace(/◇ README.*\n/, '')
  for (const [cols, rows] of [[120, 12], [120, 24], [120, 40], [100, 12], [100, 24], [100, 40], [80, 12], [80, 24], [80, 40]] as const) {
    test(`fold to fit at ${cols}×${rows}: options in the tree, nothing open past the band unless the GATE line says it scrolls`, async ($, on) => {
      const ui = await debriefAt($, on, cols, { md: many, rows, view: { ...shipView, story: { key: 'REQ-042:ship', open: ['WHAT CHANGED'] } } })
      for (const k of ['opt-approve', 'opt-revise', 'opt-merged', 'opt-abort']) expect(await ui.find({ key: k })).toBeDefined()
      const tree = await ui.drawn()
      const scrolls = !!(await ui.find({ type: 'Text', text: /taller than the band — it scrolls/ }))
      if (!scrolls) expect(pageRows(tree)).toBeLessThanOrEqual(rows - 1)
      // 8 sections and 2 blocks folded, the chrome and the options are more than 11 rows: before it scrolls, the story
      // collapses to one `STORY · 8 sections ›` row (REVIEW-2 #6); only if even that does not fit, it scrolls and says so.
      const collapsed = await ui.find({ key: 'story-collapsed' })
      if (rows === 12) {
        expect(collapsed?.text).toMatch(/^STORY · 8 sections ›$/)
        expect(await ui.find({ key: 'story-in-one-breath' })).toBeUndefined()
        if (cols === 120) expect(scrolls).toBe(false) // at 120 the collapsed story, the options and the chrome fit: nothing below the fold
      } else expect(collapsed).toBeUndefined()
      if (rows === 40) expect(scrolls).toBe(false)
      if (rows >= 24) { // WHAT CHANGED, the reader's unfold, wins: cut to fit with a `… n more` row, the rest folded
        expect(await ui.find({ type: 'Text', text: /^… \d+ more rows? — / })).toBeDefined()
        expect(await ui.find({ key: 'fold-diffstat' })).toBeDefined()
      }
      const seq = order(tree)
      expect(at(seq, /^#opt-abort$/)).toBeGreaterThan(at(seq, /^STORY/)) // the story above the options, at every size
      await ui.unmount()
    })
  }

  test('the collapsed story opens on a press — then the page scrolls, and the GATE line says so', async ($, on) => {
    const ui = await debriefAt($, on, 120, { md: many, rows: 12, view: undefined, layout: { height: 'max' } })
    await tabPost(ui, 5)
    await ui.press({ key: 'story-collapsed' })
    expect(await ui.find({ key: 'story-collapsed' })).toBeUndefined()
    expect(order(await ui.drawn()).some(s => /^STORY · for: lead/.test(s))).toBe(true)
    expect(await ui.find({ type: 'Text', text: /taller than the band — it scrolls/ })).toBeDefined()
    for (const k of ['opt-approve', 'opt-abort']) expect(await ui.find({ key: k })).toBeDefined()
    await ui.unmount()
  })

  for (const key of ['REQ-099:ship', 'REQ-042:review']) test(`a stale view.story (key ${key}: another REQ or gate) reads as none — the defaults`, async ($, on) => {
    const ui = await debriefAt($, on, 80, { view: { ...shipView, story: { key, open: ['HOW'] } } })
    expect((await ui.find({ key: 'story-in-one-breath' }))?.text).toMatch(/×$/) // narrow's default: the first section unfolded
    expect((await ui.find({ key: 'story-how' }))?.text).toMatch(/›$/) // the stale pin is not honoured
    await ui.unmount()
  })

  test('open height, narrow: IN ONE BREATH is drawn unfolded with no × (folding it would do nothing)', async ($, on) => {
    const ui = await debriefAt($, on, 80, { rows: 24, layout: { height: 'open' } })
    expect(await ui.find({ key: 'story-in-one-breath' })).toBeUndefined()
    const head = (await ui.findAll({ type: 'Text' })).find(t => /^IN ONE BREATH/.test(t.text))
    expect(head?.text).not.toMatch(/×/)
    expect(await ui.find({ type: 'Text', text: /^The pane tells the story of a REQ\.$/ })).toBeDefined()
    await ui.unmount()
  })

  for (const cols of [120, 80]) test(`QUESTIONS at ${cols}: wide, \`Q … → answer (pointer)\` as question · answer with the pointer a link; a trailing (path:line) in prose is a link too`, async ($, on) => {
    const md = DEBRIEF.replace('Q why not a dialog? → ADR-003', 'Q why not a dialog? → a dialog ends the turn (core/skills/debrief.md:77)\nQ and the hook? → it reads the trail')
      .replace('T1,T2 → T3 · 3 agents — ADR-003', 'T1,T2 → T3 · 3 agents (hooks/model.ts:42)')
    {
      const ui = await debriefAt($, on, cols, { md, view: { ...shipView, story: { key: 'REQ-042:ship', open: ['QUESTIONS YOU MAY GET', 'HOW'] } } })
      const qLink = await ui.find({ type: 'Link', text: /core\/skills\/debrief\.md:77$/ }) // a Link's text carries its href first
      if (cols === 120) {
        expect(qLink?.props.href).toMatch(/core\/skills\/debrief\.md:77:1$/)
        expect(await ui.find({ type: 'Text', text: /^Q why not a dialog\?$/ })).toBeDefined()
        expect(await ui.find({ type: 'Text', text: /^a dialog ends the turn$/ })).toBeDefined()
        expect(await ui.find({ type: 'Text', text: /^Q and the hook\?$/ })).toBeDefined() // no pointer: the answer alone
        expect(await ui.find({ type: 'Text', text: /^it reads the trail$/ })).toBeDefined()
      } else expect(await ui.find({ type: 'Text', text: /^Q why not a dialog\?$/ })).toBeUndefined() // narrow: the unfolded line as prose, not two cells (its trailing pointer is still a link)
      expect((await ui.find({ type: 'Link', text: /hooks\/model\.ts:42$/ }))?.props.href).toMatch(/hooks\/model\.ts:42:1$/)
      await ui.unmount()
    }
  })

  test('/flight debrief opens the tab of the gate the story was written for, not the live phase\'s', async ($, on) => {
    const ui = await debriefAt($, on, 120, { md: storyAt('architect'), deck: deckAt(3), gate: {}, view: undefined, layout: undefined })
    await $.command.run({ command: 'flight', args: 'debrief' } as never)
    await settle(() => false)
    expect(order(await ui.drawn()).some(s => /^STORY · for: lead/.test(s))).toBe(true) // the story itself, not `story written at architect — tab 2`
    expect(await ui.find({ key: 'story-tab' })).toBeUndefined()
    await ui.unmount()
  })

  test('a folded evidence block opens on a press and keeps its place', async ($, on) => {
    const ui = await debriefAt($, on, 120, { rows: 30, view: undefined, layout: { height: 'max' } })
    await tabPost(ui, 5)
    expect(await ui.find({ key: 'fold-diffstat' })).toBeDefined()
    await ui.press({ key: 'fold-diffstat' })
    expect(await ui.find({ key: 'fold-diffstat' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /^DIFFSTAT$/ })).toBeDefined()
    await ui.unmount()
  })

  test('open height: GATE, the story head and IN ONE BREATH, ⤢ for the rest, the options last', async ($, on) => {
    const ui = await debriefAt($, on, 120, { rows: 24, layout: { height: 'open' } })
    const seq = order(await ui.drawn())
    expect(at(seq, /^GATE /)).toBeLessThan(at(seq, /^STORY/))
    expect(at(seq, /^IN ONE BREATH/)).toBeGreaterThan(at(seq, /^STORY/))
    expect(at(seq, /^#evidence$/)).toBeGreaterThan(at(seq, /^IN ONE BREATH/))
    expect(at(seq, /^#opt-approve$/)).toBeGreaterThan(at(seq, /^#evidence$/))
    expect((await ui.find({ key: 'evidence' }))?.text).toMatch(/^⤢ the story · WHAT APPROVING SETS IN MOTION · DIFFSTAT$/)
    expect(await ui.find({ type: 'Text', text: /^HOW$/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /^DIFFSTAT/ })).toBeUndefined()
    await ui.unmount()
  })

  const pages = [
    { n: 1, gate: 'spec', block: /^ACCEPTANCE CRITERIA/, tense: true },
    { n: 2, gate: 'architect', block: /^TASKS/, tense: true },
    { n: 3, gate: 'implement', block: /^FILES/, tense: false },
    { n: 4, gate: 'review', block: /^FINDINGS/, tense: false },
    { n: 5, gate: 'ship', block: /^DIFFSTAT/, tense: false },
  ]
  for (const p of pages) test(`phase ${p.n} (${p.gate}): GATE → the story → the evidence → the options, last; the tense of its gate`, async ($, on) => {
    const ui = await debriefAt($, on, 120, { md: storyAt(p.gate), deck: deckAt(p.n), view: { ...shipView, tab: p.n }, gate: {} })
    const seq = order(await ui.drawn())
    const g = at(seq, /^GATE ● awaiting/), s = at(seq, /^STORY/), b = at(seq, p.block), o = at(seq, /^#opt-/)
    expect(g).toBeGreaterThanOrEqual(0)
    expect(s).toBeGreaterThan(g)
    expect(b).toBeGreaterThan(s)
    expect(o).toBeGreaterThan(b)
    expect(seq.slice(o).some(x => /^STORY|^IN ONE BREATH|^HOW$/.test(x))).toBe(false) // nothing of the story after the options
    expect(!!(await ui.find({ type: 'Text', text: /^WHAT WILL CHANGE$/ }))).toBe(p.tense)
    expect(!!(await ui.find({ type: 'Text', text: /^WHAT WILL BE CHECKED$/ }))).toBe(p.tense)
    expect(!!(await ui.find({ type: 'Text', text: /^WHAT CHANGED$/ }))).toBe(!p.tense)
    // At implement and review the page's own grid is the files table: the story does not repeat it.
    expect(!!(await ui.find({ type: 'Text', text: /^why$/ }))).toBe(p.n !== 3 && p.n !== 4)
    await ui.unmount()
  })

  for (const tab of [3, 4, 5]) test(`the story only on the tab of its gate (review), tab ${tab}: elsewhere one faint line naming it`, async ($, on) => {
    const ui = await debriefAt($, on, 120, { md: storyAt('review'), view: { ...shipView, tab } })
    expect(!!(await ui.find({ type: 'Text', text: /^STORY$/ }))).toBe(tab === 4)
    if (tab !== 4) expect((await ui.find({ key: 'story-tab' }))?.text).toMatch(/^story written at review — tab 4$/)
    if (tab !== 4) expect((await ui.find({ type: 'Text', text: /^story written at review — tab 4$/ }))?.props.color).toBe('inactive')
    await ui.unmount()
  })
  for (const tab of [3, 5]) test(`a head without \`gate:\` (0.10.0) is the ship's story, tab ${tab}`, async ($, on) => {
    const ui = await debriefAt($, on, 120, { view: { ...shipView, tab } })
    expect(!!(await ui.find({ type: 'Text', text: /^STORY$/ }))).toBe(tab === 5)
    if (tab === 3) expect((await ui.find({ key: 'story-tab' }))?.text).toMatch(/^story written at ship — tab 5$/)
    await ui.unmount()
  })

  for (const x of [{ reader: 'warm', tone: 'success', depth: 'the delta' }, { reader: 'handover', tone: 'permission', depth: 'files first' }] as const) {
    for (const cols of [120, 100, 80] as const) test(`a ${x.reader} reader at ${cols} columns: its tone and depth from the head`, async ($, on) => {
      const ui = await debriefAt($, on, cols, { md: DEBRIEF.replace('reader: cold', `reader: ${x.reader}`) })
      expect((await ui.find({ type: 'Text', text: new RegExp(`^${x.reader}$`) }))?.props.color).toBe(x.tone)
      expect(await ui.find({ type: 'Text', text: new RegExp(`reader → ${x.depth}`) })).toBeDefined()
      expect(await ui.find({ key: 'opt-approve' })).toBeDefined()
      await ui.unmount()
    })
  }

  test('no debrief.md: the live gate\'s page says so and how to make one; the options still follow', async ($, on) => {
    const ui = await debriefAt($, on, 120, { md: null })
    expect(await ui.find({ type: 'Text', text: /^no story here yet — each gate writes debrief\.md \(the working set is local to whoever ran the pipeline\)$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^STORY$/ })).toBeUndefined()
    expect(await ui.find({ key: 'opt-approve' })).toBeDefined()
    await ui.unmount()
  })

  test('a partial story: the sections present, a run /debrief hint, and how to name who it is for', async ($, on) => {
    const ui = await debriefAt($, on, 120, { md: 'IN ONE BREATH\nit tells the story\nWHY\nbecause\nHOW\nT1 → T2' })
    expect(await ui.find({ type: 'Text', text: /^3 of 8 sections · run \/debrief to write the rest$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /debrief\.md has no opening line saying who it is for — run \/debrief$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^WHAT CHANGED$/ })).toBeUndefined()
    await ui.unmount()
  })

  test('a story table draws as a grid (header as written, numbers right), never as Markdown', async ($, on) => {
    const md = storyAt('architect', DEBRIEF).replace('HOW\nT1,T2 → T3 · 3 agents — ADR-003', 'HOW\nI split it in three.\n| T | what | files | tier |\n|---|---|---|---|\n| T1 | the parser | hooks/model.ts | 1 |\n| T2 | the page | hooks/register.tsx | 12 |')
    const ui = await debriefAt($, on, 120, { md, deck: deckAt(2), view: { ...shipView, tab: 2 }, gate: {} })
    expect(await ui.find({ type: 'Text', text: /^tier$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^ +12$/ })).toBeDefined() // right-aligned
    expect((await ui.find({ type: 'Link', text: /hooks\/register\.tsx$/ }))?.props.href).toMatch(/^vscode:\/\/file\/.*hooks\/register\.tsx:1:1$/) // a path column: a link to the editor
    expect(await ui.find({ type: 'Markdown' })).toBeUndefined()
    await ui.unmount()
  })

  test('a render only reads, no write and no child process: the ship tab with a story and a mermaid fence', async ($, on) => {
    const reads = countReads(on)
    const runs = countRuns(on)
    const ui = await debriefAt($, on, 120)
    await settle(() => false)
    for (const [k, n] of Object.entries(reads)) expect(`${k} ×${n}`).toBe(`${k} ×${['settings', 'deck', 'layout'].includes(k) ? Math.min(n, 2) : 1}`)
    expect(runs).toEqual([])
    expect(await ui.find({ type: 'Code' })).toBeDefined() // nothing drawn yet: the source
    await ui.unmount()
  })

  for (const cols of [120, 100, 80]) test(`architect at ${cols}: CLAUDE FOUND alone, no YOU SAID, whatever an old predict round says`, async ($, on) => {
    const t: FlightTrail = { 'REQ-042': { architect: { rounds: [{ at: 0, decision: 'predict', note: 'RetryPolicy.cs and Startup.cs' }, { at: 1, decision: 'approve', note: '' }], runs: [], card: null } } }
    const ui = await debriefAt($, on, cols, { md: null, trail: t, view: { ...shipView, tab: 2 } })
    const text = order(await ui.drawn()).join('\n')
    expect(text).toMatch(/CLAUDE FOUND/)
    expect(text).not.toMatch(/YOU SAID|RetryPolicy\.cs and Startup\.cs|nothing captured|predict/)
    await ui.unmount()
  })

  for (const cols of [120, 100] as const) test(`ship at ${cols}, no old summary round: SAY IT TO YOUR LEAD is a section like the others, nothing asks for a summary`, async ($, on) => {
    const ui = await debriefAt($, on, cols, { trail: {}, view: { ...shipView, story: { key: 'REQ-042:ship', open: ['SAY IT TO YOUR LEAD'] } } })
    const text = order(await ui.drawn()).join('\n')
    expect(text).toMatch(cols === 120 ? /SAY IT TO YOUR LEAD/ : /SAY IT/)
    expect(await ui.find({ type: 'Text', text: /^"I added a debrief\."$/ })).toBeDefined()
    expect(text).not.toMatch(/YOUR SUMMARY|no summary|not mentioned|names \d+ of/)
    if (cols === 120) expect(await ui.find({ type: 'Text', text: /^ │ $/ })).toBeUndefined() // no second column
    await ui.unmount()
  })

  test('ship below 110, no old summary round: the folded SAY IT row counts its lines and says nothing about yours', async ($, on) => {
    const ui = await debriefAt($, on, 100, { trail: {} })
    expect((await ui.find({ key: 'story-say-it-to-your-lead' }))?.text).toMatch(/^SAY IT +1 line for your lead +›$/)
    await ui.unmount()
  })
})

describe('0.11.0 story: mermaid and the vault trail, from scan()', () => {
  /**
   * A real scan over a stubbed vault (one REQ folder) and this test's child-process answer; the atoms scan writes
   * are left real. `session.start` scans once; the heartbeat (every 15 s on the mock clock) scans again.
   */
  const scanned = (on: On, o: { st: object; md: string | null; run: (argv: readonly string[]) => object; layout?: object | null; extra?: Record<string, string>; view?: object | null }) => {
    const clock = mock.clock(on, { now: 10_000_000 })
    mock.store(on)
    on('command.register', async () => ({ value: { command: 'flight' } }) as never)
    on('session.start', async ($, e) => ({ cwd: e.cwd }) as never)
    on('session.cwd', async () => ({ value: 'D:/repo' }) as never)
    on('fs.exists', async ($, e) => ({ value: (e as { path: string }).path.endsWith('D:/repo/.adlc') }) as never)
    on('fs.list', async ($, e) => ({ value: (e as { path: string }).path.endsWith('D:/repo/.adlc/specs') ? [{ kind: 'dir', name: 'REQ-042-payment-retries' }] : [] }) as never)
    files(on, { [`${FOLDER}/pipeline-state.json`]: JSON.stringify(o.st), ...(o.md === null ? {} : { [`${FOLDER}/debrief.md`]: o.md }), ...(o.extra ?? {}) })
    const runs: string[][] = []
    on('process.run', async ($, e) => { const argv = (e as { argv: readonly string[] }).argv; runs.push([...argv]); return { value: o.run(argv) } as never })
    state(on, 'settings', settings)
    if (o.layout !== null) state(on, 'layout', o.layout ?? { height: 'max' }) // null: the real state, so the mod's writes land
    if (o.view !== null) state(on, 'view', o.view)
    state(on, 'trail', {})
    state(on, 'lanes', [])
    return { runs, clock }
  }
  const ok = (stdout: string) => ({ exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false })
  const no = { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
  const WIDTH = String(118 - 18) // the story column: the details' 118 (detailsAt(120)) less the 18-column gutter
  /** session.start's scan, a draw at 120 (the width scan() draws for next), then the heartbeat's scan. */
  const scanDrawScan = async ($: Parameters<TestBody>[0], clock: ReturnType<typeof mock.clock>) => {
    await $.session.start({ cwd: 'D:/repo', surface: 'terminal', isInteractive: true } as never)
    await clock.settle()
    const first = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(detailsAt(120), 400) }) // REQ-005: the details 118 wide
    await first.unmount()
    await clock.advance(16_000)
    await clock.settle()
  }

  test('mermaid: drawn by mermaid-ascii in scan() at the width the last draw used, cached, then drawn as its lines', async ($, on) => {
    const md = storyAt('ship', DEBRIEF.replace('  A --> B', '  Scan1 --> Drawn1'))
    const { runs, clock } = scanned(on, {
      st: { currentPhase: 5, gateState: 'awaiting' }, md, view: shipView,
      run: argv => (argv[0] === 'mermaid-ascii' ? ok('┌───────┐\n│ Scan1 │\n└───────┘\n') : no),
    })
    await scanDrawScan($, clock)
    expect(runs.filter(r => r[0] === 'mermaid-ascii' && r[2] === WIDTH)).toEqual([['mermaid-ascii', '--max-width', WIDTH]]) // once: cached by width and source
    const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(detailsAt(120), 400) })
    expect(await ui.find({ type: 'Text', text: /^│ Scan1 │$/ })).toBeDefined()
    expect(await ui.find({ type: 'Code' })).toBeUndefined()
    await ui.unmount()
  })

  test('mermaid: a draw of history or settings between the page and the scan leaves the page\'s width (CORR-003)', async ($, on) => {
    const md = storyAt('ship', DEBRIEF.replace('  A --> B', '  Keep1 --> Width1'))
    const { runs, clock } = scanned(on, {
      st: { currentPhase: 5, gateState: 'awaiting' }, md, view: null,
      run: argv => (argv[0] === 'mermaid-ascii' ? ok('┌───────┐\n│ Keep1 │\n└───────┘\n') : no),
    })
    let view: object = shipView // what the next draw reads: the ship page, then history, then settings
    on('state.get', { plugin: 'adlc-flightdeck', key: 'view' } as never, async () => ({ value: { value: view, version: 1 } }) as never)
    await $.session.start({ cwd: 'D:/repo', surface: 'terminal', isInteractive: true } as never)
    await clock.settle()
    const band = bandAt(detailsAt(120), 400)
    for (const v of [shipView, { ...shipView, tab: 'history' }, { ...shipView, tab: 'settings' }]) {
      view = v
      await (await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...band })).unmount()
    }
    await clock.advance(16_000)
    await clock.settle()
    const widths = runs.filter(r => r[0] === 'mermaid-ascii').map(r => r[2])
    expect(widths).toEqual([WIDTH]) // drawn at the page's width, never the full-width history or settings draw's
    view = shipView
    const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...band })
    expect(await ui.find({ type: 'Text', text: /^│ Keep1 │$/ })).toBeDefined() // back on the page: the drawing, not the source
    await ui.unmount()
  })

  test('mermaid: the binary missing — the source, with a one-time note; more than five nodes — the source, never run', async ($, on) => {
    const md = storyAt('ship', DEBRIEF.replace('  A --> B', '  Gone1 --> Gone2').replace('HOW\n', 'HOW\n```mermaid\nflowchart LR\n  P-->Q-->R-->S-->T-->U\n```\n'))
    const { runs, clock } = scanned(on, {
      st: { currentPhase: 5, gateState: 'awaiting' }, md, view: shipView,
      run: argv => { if (argv[0] === 'mermaid-ascii') throw new Error('ENOENT'); return no },
    })
    await scanDrawScan($, clock)
    expect(runs.filter(r => r[0] === 'mermaid-ascii' && r[2] === WIDTH).length).toBe(1) // the six-node fence is never sent
    const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(detailsAt(120), 400) })
    const codes = await ui.findAll({ type: 'Code' })
    expect(codes.length).toBe(2)
    expect(codes.every(c => c.props.language === 'mermaid' && c.props.wrap === 'truncate-end')).toBe(true)
    const notes = await ui.findAll({ type: 'Text', text: /^mermaid-ascii not found — showing source$/ })
    expect(notes.length).toBe(1)
    expect(notes[0]?.props.color).toBe('inactive') // faint (D9)
    await ui.unmount()
  })

  test('the round comes from the vault trail: asks and the open round the hook wrote do not count; the GATE line and the reply agree', async ($, on) => {
    const { clock } = scanned(on, {
      st: { currentPhase: 4, currentPhaseGate: 'verify', gateState: 'awaiting', phases: { 4: { gates: [
        { at: '2026-11-08T10:00Z', decision: 'fix all', note: '' }, { at: '2026-11-08T10:01Z', decision: 'debrief', note: 'skip' }, { at: '2026-11-08T10:05Z' },
      ] } } },
      md: null, view: { ...shipView, tab: 4 }, run: () => no, extra: { [`${FOLDER}/.awaiting-approval`]: 'Phase: verify\nREQ: REQ-042-payment-retries\nAsk: Fix?\nOptions:\n  - fix all — I fix them\n  - approve — on to wrapup' },
    })
    const sent: string[] = []
    on('prompt.submit', async ($, e) => { sent.push(e.text); return { text: e.text } })
    await $.session.start({ cwd: 'D:/repo', surface: 'terminal', isInteractive: true } as never)
    await clock.settle()
    const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(120, 400) })
    expect(await ui.find({ type: 'Text', text: /awaiting — review · round 2/ })).toBeDefined()
    await ui.press({ key: 'opt-approve' })
    await clock.settle()
    expect(sent).toEqual(['approve\n\n[flightdeck] REQ-042 · verify gate · round 2 · pane'])
    await ui.unmount()
  })
  test('a gate with a story opens the band at max, once per gate round: the reader\'s shrink to open then holds (REVIEW-2 #3)', async ($, on) => {
    const { clock } = scanned(on, {
      st: { currentPhase: 5, gateState: 'awaiting' }, md: storyAt('ship'), view: null, run: () => no, layout: null,
      extra: { [`${FOLDER}/.awaiting-approval`]: SHIP_MARKER },
    })
    await $.session.start({ cwd: 'D:/repo', surface: 'terminal', isInteractive: true } as never)
    await clock.settle()
    const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...bandAt(120, 400) })
    expect((await ui.find({ key: 'size' }))).toBeUndefined() // the band's one row: a collapsed band is left alone
    await $.command.run({ command: 'flight', args: 'REQ-042' } as never) // opens it — at `open`, then the scan finds the gate with its story
    await clock.advance(200)
    await clock.settle()
    await settle(() => false)
    expect((await ui.find({ key: 'size' }))?.text).toBe('⤡') // at max
    await ui.press({ key: 'size' }) // the reader shrinks it
    expect((await ui.find({ key: 'size' }))?.text).toBe('⤢')
    await clock.advance(16_000) // the heartbeat's scan: the same gate round
    await clock.settle()
    await settle(() => false)
    expect((await ui.find({ key: 'size' }))?.text).toBe('⤢') // not forced again
    await ui.unmount()
  })

  test('a refused rescan timer never stops the rescans: the next trigger scans again (AC13)', async ($, on) => {
    // The scanned() world with a clock of the test's own: a timer fires when asked, unless refused.
    // mock.clock cannot refuse one, and a second on('clock.after') does not load.
    let refuse = 0
    let now = 10_000_000
    on('clock.now', async () => ({ value: now }) as never)
    on('clock.after', async () => {
      if (refuse > 0) { refuse -= 1; throw new Error('timer refused') }
      return { value: undefined } as never
    })
    on('clock.every', async () => { throw new Error('no heartbeat here') }) // a refused period ends the interval
    mock.store(on)
    on('command.register', async () => ({ value: { command: 'flight' } }) as never)
    on('session.start', async ($, e) => ({ cwd: e.cwd }) as never)
    on('session.cwd', async () => ({ value: 'D:/repo' }) as never)
    on('fs.exists', async ($, e) => ({ value: (e as { path: string }).path.endsWith('D:/repo/.adlc') }) as never)
    let scans = 0 // each scan lists the specs folder once
    on('fs.list', async ($, e) => {
      const isSpecs = (e as { path: string }).path.endsWith('D:/repo/.adlc/specs')
      if (isSpecs) scans += 1
      return { value: isSpecs ? [{ kind: 'dir', name: 'REQ-042-payment-retries' }] : [] } as never
    })
    files(on, { [`${FOLDER}/pipeline-state.json`]: JSON.stringify({ currentPhase: 3, gateState: 'awaiting' }) })
    on('process.run', async () => ({ value: no }) as never)
    state(on, 'settings', settings)
    state(on, 'trail', {})
    state(on, 'lanes', [])
    on('turn.complete', async () => ({ text: '' }))
    const turnEnds = () => $.turn.complete({ turnId: 't1', usage: {}, reason: 'end', isAborted: false, answer: '' } as never) // → queueScan
    await $.session.start({ cwd: 'D:/repo', surface: 'terminal', isInteractive: true } as never)
    const first = scans
    expect(first).toBeGreaterThan(0) // session.start scanned
    refuse = 1
    await turnEnds()
    await settle(() => false)
    expect(scans).toBe(first) // the timer was refused: no scan
    now += 6_000 // past SCAN_LOST_MS: the refused queue counts as lost
    await turnEnds()
    await settle(() => scans > first)
    expect(scans).toBeGreaterThan(first) // the next trigger queued again and scanned
  })
})

describe('the rescan queue (model.ts scanQueue)', () => {
  /**
   * A clock whose answers the test hands out one by one (an Error rejects that one), and a timer the test fires,
   * refuses or makes throw. `clockThrows`: `now()` throws at once. `ms`: every wait the queue asked for.
   */
  const rig = () => {
    const answers: ((n: number | Error) => void)[] = []
    const timers: (() => void)[] = []
    const w = { throwNext: 0, runs: 0, asked: 0, clockThrows: false, ms: [] as number[] }
    const c = {
      now: () => {
        if (w.clockThrows) throw new Error('no clock')
        return new Promise<number>((r, j) => { answers.push(n => (n instanceof Error ? j(n) : r(n))) })
      },
      after: (ms: number, fn: () => void) => {
        w.asked += 1
        w.ms.push(ms)
        if (w.throwNext > 0) { w.throwNext -= 1; throw new Error('a non-negative number of milliseconds') }
        timers.push(fn)
      },
      run: () => { w.runs += 1 },
    }
    return { c, w, answers, timers }
  }
  const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }

  test('a burst of triggers is one scan', async () => {
    const q = scanQueue(5_000)
    const { c, w, answers, timers } = rig()
    q.trigger(c, 150)
    answers.shift()?.(1_000)
    q.trigger(c, 150)
    q.trigger(c, 150)
    for (const a of answers.splice(0)) a(1_100)
    await flush()
    expect(w.asked).toBe(1)
    timers.shift()?.()
    expect(w.runs).toBe(1)
    expect(q.isQueued()).toBe(false)
  })

  test('$.clock.after throwing at once clears the queue, and the next trigger scans (QUAL-003)', async () => {
    const q = scanQueue(5_000)
    const { c, w, answers, timers } = rig()
    w.throwNext = 1
    q.trigger(c, 150)
    expect(q.isQueued()).toBe(false) // cleared there and then, not left to the lost-queue rule
    for (const a of answers.splice(0)) a(1_000)
    await flush()
    q.trigger(c, 150) // the same clock: only the catch lets this one queue
    for (const a of answers.splice(0)) a(1_000)
    await flush()
    expect(w.asked).toBe(2)
    timers.shift()?.()
    expect(w.runs).toBe(1)
  })

  test('a late clock answer from an earlier queue does not stamp a newer one', async () => {
    const q = scanQueue(5_000)
    const { c, w, answers } = rig()
    w.throwNext = 1
    q.trigger(c, 150) // queue 1: its timer throws, its clock answer still out
    const late = answers.shift()
    q.trigger(c, 150) // queue 2: held
    answers.shift()?.(10_000)
    await flush()
    late?.(0) // queue 1's answer arrives last
    await flush()
    q.trigger(c, 150) // a trigger 1 s into queue 2: not lost
    answers.shift()?.(11_000)
    await flush()
    expect(w.asked).toBe(2) // no third timer: queue 2 kept its own stamp
    expect(q.isQueued()).toBe(true)
  })

  test('a queue older than the limit is lost: the next trigger queues again', async () => {
    const q = scanQueue(5_000)
    const { c, w, answers } = rig()
    q.trigger(c, 150) // refused: its timer never fires
    answers.shift()?.(10_000)
    await flush()
    q.trigger(c, 150)
    answers.shift()?.(16_000)
    await flush()
    expect(w.asked).toBe(2)
    expect(w.ms).toEqual([150, 150]) // the wait the caller named, the requeue's too
  })

  test('a trigger answered before the queue\'s own clock answer never counts the queue as lost (QUAL-005)', async () => {
    const q = scanQueue(5_000)
    const { c, w, answers } = rig()
    q.trigger(c, 150) // its clock answer still out
    q.trigger(c, 150) // held
    answers[1]?.(16_000) // the held trigger's answer comes first
    await flush()
    expect(w.asked).toBe(1)
    expect(q.isQueued()).toBe(true)
    answers[0]?.(15_000)
    await flush()
    expect(w.asked).toBe(1)
  })

  test('the queue\'s clock rejecting: the next trigger whose clock answers counts the queue as lost (QUAL-005)', async () => {
    const q = scanQueue(5_000)
    const { c, w, answers } = rig()
    q.trigger(c, 150) // refused: its timer never fires
    answers.shift()?.(new Error('no clock'))
    await flush()
    q.trigger(c, 150)
    answers.shift()?.(1)
    await flush()
    expect(w.asked).toBe(2)
    expect(q.isQueued()).toBe(true)
  })

  test('a late rejection from an earlier queue does not mark a newer one lost (QUAL-005)', async () => {
    const q = scanQueue(5_000)
    const { c, w, answers } = rig()
    w.throwNext = 1
    q.trigger(c, 150) // queue 1: its timer throws, its clock answer still out
    const late = answers.shift()
    q.trigger(c, 150) // queue 2
    answers.shift()?.(10_000)
    await flush()
    late?.(new Error('no clock')) // queue 1's clock rejects last
    await flush()
    q.trigger(c, 150) // 1 s into queue 2: not lost
    answers.shift()?.(11_000)
    await flush()
    expect(w.asked).toBe(2)
  })

  test('a clock that rejects for the queue and for the next trigger: no age can be told, the queue is lost (QUAL-005)', async () => {
    const q = scanQueue(5_000)
    const { c, w, answers, timers } = rig()
    q.trigger(c, 150) // refused: its timer never fires
    answers.shift()?.(new Error('no clock'))
    await flush()
    q.trigger(c, 150)
    answers.shift()?.(new Error('no clock'))
    await flush()
    expect(w.asked).toBe(2)
    expect(w.ms).toEqual([150, 150])
    timers.pop()?.()
    expect(w.runs).toBe(1)
    expect(q.isQueued()).toBe(false)
  })

  test('a held trigger whose clock rejects, the queue\'s clock having answered: still one scan, nothing thrown', async () => {
    const q = scanQueue(5_000)
    const { c, w, answers, timers } = rig()
    q.trigger(c, 150)
    answers.shift()?.(1_000)
    await flush()
    q.trigger(c, 150)
    answers.shift()?.(new Error('no clock'))
    await flush()
    expect(w.asked).toBe(1)
    timers.shift()?.()
    expect(w.runs).toBe(1)
  })

  test('a clock that throws at once never wedges the queue (CORR-006)', async () => {
    const q = scanQueue(5_000)
    const { c, w, timers } = rig()
    w.clockThrows = true
    q.trigger(c, 150) // does not throw; the timer is still asked for
    expect(w.asked).toBe(1)
    expect(q.isQueued()).toBe(true)
    await flush()
    timers.shift()?.()
    expect(w.runs).toBe(1)
    q.trigger(c, 150) // refused this time
    await flush()
    q.trigger(c, 150) // the clock failed for the queue and fails again: lost, queued again
    await flush()
    expect(w.asked).toBe(3)
    expect(w.ms).toEqual([150, 150, 150])
  })

  test('a clock that never answers does not hold the scan back: the timer still fires', async () => {
    const q = scanQueue(5_000)
    const { c, w, timers } = rig()
    q.trigger(c, 150) // no answer ever handed out
    q.trigger(c, 150)
    await flush()
    expect(w.asked).toBe(1)
    timers.shift()?.()
    expect(w.runs).toBe(1)
    expect(q.isQueued()).toBe(false)
  })
})

describe('gate reply lock', () => {
  test('a reply holds while an agent works for it: the turn ending does not offer the gate again; an aborted turn lets go', async ($, on) => {
    atGate(on, { lanes: [{ ...lane, endedAt: null }] }) // a fixer the reply's turn sent to the background, still flying
    const sent: string[] = []
    on('prompt.submit', async ($, e) => { sent.push(e.text); return { text: e.text } })
    on('turn.start', async () => ({ turnId: 't1' }))
    on('turn.complete', async () => ({ text: '' }))
    const end = (isAborted: boolean) => $.turn.complete({ turnId: 't1', usage: {}, reason: isAborted ? 'aborted' : 'answer', isAborted, answer: '' } as never)
    let ui = await mountPane($, 'terminal')
    await ui.press({ key: 'opt-approve' })
    await settle(() => sent.length > 0)
    await ui.unmount()
    await end(false) // Claude ends its turn; the marker is unchanged and the fixer still flies
    ui = await mountPane($, 'terminal')
    expect(await ui.find({ type: 'Text', text: /sent.* — round 1 working/ })).toBeDefined()
    expect(await ui.find({ key: 'opt-approve' })).toBeUndefined() // the held reply withholds the options
    await settle(() => false)
    expect(sent.length).toBe(1) // one click, one reply: the gate is not offered again
    await ui.unmount()
    await end(true) // a stopped run never leaves the card locked
    ui = await mountPane($, 'terminal')
    expect(await ui.find({ type: 'Text', text: /awaiting — implement/ })).toBeDefined()
    await ui.unmount()
  })
})
