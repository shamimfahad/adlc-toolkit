import type { ElementTable, On } from 'claude-code'
import { describe, expect, test, type TestBody } from 'claude-code/testing'

import type { FlightDeck, FlightItem } from '../types'
import { buildReq, navFault, navPost, paneLayout, paneWidths, windowOf, type FlightNav } from '../hooks/model'
import { fitAround } from '../hooks/fit'
import { navHit, navIndex, navInput, navLines, navProps, navResolve, openOf, type NavLine, type NavState } from '../hooks/navigator'
import { parseMarker, inFlight, stripOf } from '../hooks/vault'

// The pane's navigator (REQ-005, ADR-006), under the mod test kit.
//
// TASK-001 spike, what the kit does with a `Client` in the band (the probe and its output: the task's Notes):
//   - the mod's own band hook drawing <Client key="nav" module="./navigator.tsx"> mounts it inside the AbovePrompt
//     tree; `drawn({ in: 'nav' })` shows what the module drew; `ui.key({ in: 'nav' })` reaches its `onKey`; its
//     `surface.post` reaches the mod's own `ui.message` hook (terminal and desktop alike);
//   - a test's `on('ui.message')` never sees a post: only the mod's hooks do, so a test reads a post by its effect;
//   - a Client drawn by a test's own `ui.render` hook is refused, below: the test's hooks are a plugin of their own
//     with no surface module. So the navigator is tested through the mod's real band (TASK-003), never a stand-in.

const BAND = {
  plugin: 'adlc-flightdeck', component: 'AbovePrompt' as const,
  props: { hasSurvey: false, isWorking: false, maxRows: 24, bodyColumns: 120, scroll: { offset: 0, bodyRows: 23 }, view: {} },
}

describe('navigator: the test kit and a Client in the band', () => {
  for (const surface of ['terminal', 'desktop'] as const) test(`${surface}: a Client a test's own hook draws is refused; only the mod's band can draw it`, async ($, on) => {
    on('ui.render', { component: 'AbovePrompt' }, async ($, e) => {
      const { Box, Client } = $.ui.resolve(e) as ElementTable<'terminal'>
      return (<Box flexDirection="row"><Client key="nav" module="../hooks/navigator.tsx" props={{}} /></Box>) as never
    })
    await expect($.ui.mount({ ...BAND, surface })).rejects.toThrow(/loaded no surface module/)
  })
})

// ---------- pure: the widths, the posts, the drawn lines ----------

const textOf = (l: NavLine) => l.parts.map(p => p.t).join('')
const NAV: FlightNav = {
  reqs: [
    { id: 'REQ-sf-034', glyph: '●', color: 'warning', title: 'payment retries with backoff', here: true },
    { id: 'REQ-sf-035', glyph: '○', color: 'suggestion', title: 'dark mode', here: true },
    { id: 'REQ-sf-036', glyph: '○', color: 'inactive', title: 'elsewhere', here: false },
  ],
  total: 3,
  history: 12,
  phases: [
    { n: 1, name: 'spec', glyph: '✓', color: 'success', result: 'approve · 1 round' },
    { n: 2, name: 'architect', glyph: '✓', color: 'success', result: 'approve · 2 rounds' },
    { n: 3, name: 'implement', glyph: '●', color: 'warning', result: 'last: revise · viewed 4/9 · waiting 2h 14m since the last reply' },
    { n: 4, name: 'review', glyph: '○', color: 'inactive', result: 'opens after implement' },
    { n: 5, name: 'ship', glyph: '○', color: 'inactive', result: 'not started' },
  ],
  sel: { req: 'REQ-sf-034', tab: 3 },
  col: 'reqs',
  widths: { rw: 18, pw: 20 },
  rows: 40,
}

describe('navigator: widths and posts (model.ts)', () => {
  test('the columns at 84, 100, 110 and 120: REQs, phases, a gap after each, the details the rest', () => {
    expect(paneWidths(84, 84)).toEqual({ W: 82, rw: 18, pw: 20, dw: 42, fits: true })
    expect(paneWidths(100, 84)).toEqual({ W: 98, rw: 20, pw: 24, dw: 52, fits: true })
    expect(paneWidths(110, 84)).toEqual({ W: 108, rw: 22, pw: 26, dw: 58, fits: true })
    expect(paneWidths(120, 84)).toEqual({ W: 118, rw: 24, pw: 28, dw: 64, fits: true })
    expect(paneWidths(83, 84).fits).toBe(false) // below narrowAt
    expect(paneWidths(78, 72)).toMatchObject({ dw: 36, fits: true }) // the floor itself fits
    expect(paneWidths(77, 72)).toMatchObject({ dw: 35, fits: false }) // under 36 wide: stacked
  })

  test('paneLayout: wide only when the columns fit, on the terminal, with a Client, and the navigator never faulted', () => {
    const base = { bodyColumns: 120, narrowAt: 84, surface: 'terminal', navFailed: false, hasClient: true }
    expect(paneLayout(base)).toBe('wide')
    for (const [why, change] of [
      ['below narrowAt', { bodyColumns: 83 }],
      ['narrowAt raised past the band', { narrowAt: 130 }],
      ['the details under DETAILS_MIN', { bodyColumns: 77, narrowAt: 72 }],
      ['on the desktop', { surface: 'desktop' }],
      ['on the phone', { surface: 'mobile' }],
      ['the navigator faulted', { navFailed: true }],
      ['no Client element', { hasClient: false }],
    ] as const) expect([why, paneLayout({ ...base, ...change })]).toEqual([why, 'stacked'])
    expect(paneLayout({ ...base, bodyColumns: 78, narrowAt: 72 })).toBe('wide') // the floor itself fits
  })

  test('a post is taken only from the nav Client of this module, a REQ on the deck or a tab 1..5, nothing extra', () => {
    const ids = ['REQ-042', 'BUG-016']
    const nav = (data: unknown) => ({ element: 'nav', module: 'hooks/navigator.tsx', data })
    expect(navPost(nav({ kind: 'pick', req: 'BUG-016' }), ids)).toEqual({ kind: 'pick', req: 'BUG-016' })
    expect(navPost(nav({ kind: 'tab', tab: 5 }), ids)).toEqual({ kind: 'tab', tab: 5 })
    for (const forged of [
      { kind: 'pick', req: 'REQ-999' }, { kind: 'pick', req: 42 }, { kind: 'pick' }, { kind: 'pick', req: 'REQ-042', tab: 1 },
      { kind: 'tab', tab: 9 }, { kind: 'tab', tab: 0 }, { kind: 'tab', tab: 2.5 }, { kind: 'tab', tab: '3' }, { kind: 'tab', tab: 3, req: 'REQ-042' },
      { kind: 'open', tab: 3 }, { kind: 'ping', key: 'down' }, null, 'tab', [1], {},
      JSON.parse('{"kind":"tab","tab":3,"__proto__":{"x":1}}'),
    ]) expect(navPost(nav(forged), ids)).toBe(null)
    expect(navPost({ element: 'other', module: 'hooks/navigator.tsx', data: { kind: 'tab', tab: 3 } }, ids)).toBe(null)
    expect(navPost({ element: 'nav', module: './navigator.tsx', data: { kind: 'tab', tab: 3 } }, ids)).toBe(null) // the engine's path, never the literal
    expect(navPost({ element: 'nav', module: 'hooks/other.tsx', data: { kind: 'tab', tab: 3 } }, ids)).toBe(null)
  })

  test('a fault stacks the pane only when it is the navigator\'s own', () => {
    expect(navFault({ element: 'nav', module: 'hooks/navigator.tsx' })).toBe(true)
    expect(navFault({ element: 'board', module: 'hooks/navigator.tsx' })).toBe(false)
    expect(navFault({ element: 'nav', module: 'hooks/other.tsx' })).toBe(false)
  })
})

describe('navigator: the two columns as drawn (navigator.tsx)', () => {
  for (const [rw, pw] of [[18, 20], [18, 30], [24, 28]] as const) test(`rw ${rw}, pw ${pw}: every line fits its column; ids, titles and results wrap with no …`, () => {
    const p = { ...NAV, widths: { rw, pw } }
    const d = navLines(p, { col: 'reqs', i: 0 }, false)
    for (const l of d.reqs) expect(textOf(l).length).toBeLessThanOrEqual(rw)
    for (const l of d.phases) expect(textOf(l).length).toBeLessThanOrEqual(pw)
    expect([...d.reqs, ...d.phases].some(l => textOf(l).includes('…'))).toBe(false)
    expect(textOf(d.reqs[1]!)).toBe('▸ REQ-sf-034 ●') // the id whole, on its own row with the glyph
    // The result, word for word, on the rows under its phase, 4 in.
    const at = d.phases.findIndex(l => textOf(l).includes('3 implement'))
    const rest = d.phases.slice(at + 1)
    const end = rest.findIndex(l => !/^ {4}\S/.test(textOf(l)))
    const result = rest.slice(0, end < 0 ? rest.length : end)
    expect(result.length).toBeGreaterThan(1) // it takes several rows at these widths
    expect(result.map(l => textOf(l).trim()).join(' ')).toBe(NAV.phases[2]!.result) // every word, in order
    for (const l of result) expect(textOf(l).length).toBeLessThanOrEqual(pw)
  })

  test('a title takes at most two dim rows under its id; a REQ not here says so and opens nothing', () => {
    const d = navLines(NAV, { col: 'reqs', i: 0 }, false)
    const rows = d.reqs.map(textOf)
    expect(rows).toEqual(['IN FLIGHT · 3', '▸ REQ-sf-034 ●', '  payment retries', '  with backoff', '  REQ-sf-035 ○', '  dark mode', '  REQ-sf-036 ○', '  elsewhere · not', '  on this machine', 'history · 12'])
    // A title past two rows: the second ends in a deliberate clip (Approach 7), so the row count stays known.
    const long = navLines({ ...NAV, reqs: [{ ...NAV.reqs[0]!, title: 'payment retries with backoff and jitter' }] }, { col: 'reqs', i: 0 }, false)
    expect(long.reqs.map(textOf).slice(2, 4)).toEqual(['  payment retries', '  with backoff an…'])
    expect(d.reqs.filter(l => l.open?.kind === 'pick' && l.open.req === 'REQ-sf-036')).toEqual([])
    expect(d.reqs[1]!.parts[1]).toMatchObject({ t: 'REQ-sf-034', bold: true }) // the REQ shown
    expect(d.reqs[2]!.parts[0]!.color).toBe('subtle') // titles dim
  })

  test('the list is capped to `rows` with +n more, the highlighted REQ always among the shown', () => {
    const reqs = Array.from({ length: 30 }, (_, i) => ({ id: `REQ-sf-${100 + i}`, glyph: '○', color: 'inactive', title: 'short', here: true }))
    const p = { ...NAV, reqs, rows: 10, sel: { req: 'REQ-sf-100', tab: 3 } }
    const top = navLines(p, { col: 'reqs', i: 0 }, false).reqs.map(textOf)
    expect(top.length).toBeLessThanOrEqual(10)
    expect(top).toContain('+27 more')
    expect(top.at(-1)).toBe('history · 12')
    const far = navLines(p, { col: 'reqs', i: 25 }, true).reqs.map(textOf)
    expect(far.length).toBeLessThanOrEqual(10)
    expect(far.some(t => t.includes('REQ-sf-125'))).toBe(true)
  })

  test('nothing in flight and a REQ with no phases draw without errors', () => {
    const empty = navProps({ ...NAV, reqs: [], total: 0, phases: [], sel: { req: null, tab: 0 } })
    const d = navLines(empty, { col: 'reqs', i: 0 }, true)
    expect(d.reqs.map(textOf)).toEqual(['IN FLIGHT · 0', 'nothing in flight', 'history · 12'])
    expect(d.phases.map(textOf)).toEqual(['PHASES', 'no phases', 'click: ↑↓ ←→ ⏎'])
    expect(navProps(null).reqs).toEqual([]) // malformed props draw as empty
    expect(navProps({ reqs: 'x', phases: [{}, {}, {}, {}, {}, {}, {}] }).phases.length).toBe(5)
  })

  test('a click is hit-tested against the drawn rows: any row of a wrapped REQ or result opens that one', () => {
    const d = navLines(NAV, { col: 'reqs', i: 0 }, false)
    expect(navHit(NAV, d, 3, 0)?.line.open).toBeUndefined() // the head
    expect(navHit(NAV, d, 3, 3)?.line.open).toEqual({ kind: 'pick', req: 'REQ-sf-034' }) // its title's second row
    expect(navHit(NAV, d, 3, 5)?.line.open).toEqual({ kind: 'pick', req: 'REQ-sf-035' })
    expect(navHit(NAV, d, 3, 7)?.line.open).toBeUndefined() // not on this machine
    expect(navHit(NAV, d, 18, 3)).toBe(null) // the gap
    const res = d.phases.findIndex(l => textOf(l).includes('3 implement')) + 2 // a wrapped result row
    expect(textOf(d.phases[res]!)).toMatch(/^ {4}\S/)
    expect(navHit(NAV, d, 25, res)?.line.open).toEqual({ kind: 'tab', tab: 3 })
    expect(navHit(NAV, d, 38, res)?.col).toBe('phases') // its last column (rw 18, the gap, pw 20)
    expect(navHit(NAV, d, 39, res)).toBe(null) // past it: the details
    expect(navHit(NAV, d, 3, 99)).toBe(null)
  })
})

describe('navigator: the highlight is a REQ or a phase, not a row (CORR-001, CORR-002)', () => {
  const AT = 'REQ-sf-034|3'
  test('the list reorders under the same selection: the highlight stays on the REQ, not the row', () => {
    const lit: NavState = { col: 'reqs', id: 'REQ-sf-035', at: AT } // ↓ from REQ-sf-034: row 1
    expect(navIndex(NAV, navResolve(NAV, lit))).toEqual({ col: 'reqs', i: 1 })
    const moved = { ...NAV, reqs: [NAV.reqs[1]!, NAV.reqs[0]!, NAV.reqs[2]!] } // REQ-sf-035 now first
    expect(navIndex(moved, navResolve(moved, lit))).toEqual({ col: 'reqs', i: 0 })
    const drawn = navLines(moved, navIndex(moved, navResolve(moved, lit)), true).reqs
    expect(drawn.find(l => l.parts.some(x => x.underline))?.parts[1]?.t).toBe('REQ-sf-035')
    // The REQ gone from the list: back on the selection's row.
    const gone = { ...NAV, reqs: [NAV.reqs[0]!, NAV.reqs[2]!] }
    expect(navIndex(gone, navResolve(gone, lit))).toEqual({ col: 'reqs', i: 0 })
    // A phase by its n.
    expect(navIndex(NAV, { col: 'phases', id: 5, at: AT })).toEqual({ col: 'phases', i: 4 })
  })

  test('a new selection resets it; the old selection again does not revive it', () => {
    const lit: NavState = { col: 'reqs', id: 'REQ-sf-035', at: AT }
    const away = navResolve({ ...NAV, sel: { req: 'REQ-sf-034', tab: 4 } }, lit)
    expect(away).toEqual({ col: 'reqs', id: 'REQ-sf-034', at: 'REQ-sf-034|4' })
    expect(navResolve(NAV, away)).toEqual({ col: 'reqs', id: 'REQ-sf-034', at: AT })
  })

  test('two keys before a redraw: ↓ then return opens the row ↓ reached; ↓↓ moves two rows', () => {
    const posts: unknown[] = []
    const states: NavState[] = []
    const start = navResolve(NAV, undefined)
    const input = navInput(NAV, start, { setState: s => { states.push(s) }, post: o => { posts.push(o) } })
    input.key({ key: 'down' } as never)
    input.key({ key: 'return' } as never) // same draw, no redraw between
    expect(posts).toEqual([{ kind: 'pick', req: 'REQ-sf-035' }])
    const twice = navInput(NAV, start, { setState: s => { states.push(s) }, post: o => { posts.push(o) } })
    twice.key({ key: 'down' } as never)
    twice.key({ key: 'down' } as never)
    expect(states.at(-1)).toEqual({ col: 'reqs', id: 'REQ-sf-036', at: AT })
    twice.key({ key: 'right' } as never) // a column switch, then a move, in the same frame
    twice.key({ key: 'up' } as never)
    expect(states.at(-1)).toEqual({ col: 'phases', id: 2, at: AT })
  })

  test('one post per row: what a click and return open is the same', () => {
    const d = navLines(NAV, { col: 'reqs', i: 0 }, false)
    expect(openOf(NAV, 'reqs', 0)).toEqual({ kind: 'pick', req: 'REQ-sf-034' })
    expect(openOf(NAV, 'reqs', 2)).toBeUndefined() // not on this machine
    expect(openOf(NAV, 'phases', 2)).toEqual({ kind: 'tab', tab: 3 })
    expect(d.reqs[1]!.open).toEqual(openOf(NAV, 'reqs', 0))
  })

  test('the shared window: as many as fit, the chosen one among them, the first always taken', () => {
    expect(fitAround([3, 3, 3, 3], 7, 0)).toEqual({ from: 0, to: 2 })
    expect(fitAround([3, 3, 3, 3], 7, 3)).toEqual({ from: 2, to: 4 })
    expect(fitAround([3, 3, 3], 6, 0)).toEqual({ from: 0, to: 2 }) // filling the room exactly still fits
    expect(fitAround([9, 1], 4, 0)).toEqual({ from: 0, to: 1 }) // bigger than the room: still shown
    expect(fitAround([], 4, 0)).toEqual({ from: 0, to: 0 })
  })
})

// ---------- through the mod's own band: keys, clicks, posts, the controls row, the fallbacks ----------

type Key = 'deck' | 'focus' | 'lanes' | 'items' | 'trail' | 'settings' | 'git' | 'viewed' | 'picks' | 'gate' | 'strip' | 'layout'
const state = (on: On, key: Key, value: unknown) =>
  on('state.get', { plugin: 'adlc-flightdeck', key } as never, async () => ({ value: { value, version: 1 } }) as never)
const settings = { openOnStart: false, band: true, cards: true, narrowAt: 84, showAll: false, history: 'all' as const, editorUri: 'vscode://file/{path}:{line}:{col}', compact: 'button' as const, compactAt: 70, autoCompact: 'off' as const }
const items: FlightItem[] = [
  { id: 'REQ-042', title: 'payment retries with backoff', kind: 'req', state: 'gate', phase: 3, phaseName: 'implement', author: 'sf', month: '2026-10', touchedAt: 1000, folder: 'D:/repo/.adlc/specs/REQ-042-payment-retries', record: null },
  { id: 'BUG-016', title: 'old thing', kind: 'bug', state: 'flying', phase: 4, phaseName: 'verify', author: 'jd', month: '2026-09', touchedAt: 500, folder: 'D:/repo/.adlc/bugs/BUG-016-old-thing', record: null },
  { id: 'REQ-077', title: 'tiny fix', kind: 'req', state: 'flying', phase: 1, phaseName: 'spec', author: 'sf', month: '2026-12', touchedAt: 800, folder: 'D:/repo/.adlc/specs/REQ-077-tiny-fix', record: null },
]
const MARKER = ['Phase: implement', 'REQ: REQ-042-payment-retries', 'Gate: 3/5', 'Ask: 7/7 tasks landed. Run the commits?', 'Options:',
  '  - approve — run the commits', '  - revise <what> — I change the code', '  - abort — discards the code', 'Recommended: approve'].join('\n')
const DECK: FlightDeck = { vault: 'D:/repo/.adlc', scannedAt: 0, reqs: [
  buildReq('REQ-042-payment-retries', { currentPhase: 3, gateState: 'awaiting', taskStatus: { 'TASK-001': 'complete' } }, true, 0, 0),
  buildReq('BUG-016-old-thing', { currentPhase: 4 }, false, null, 0),
  buildReq('REQ-077-tiny-fix', { currentPhase: 1 }, false, null, 0),
] }
/** REQ-042 at the implement gate, BUG-016 and REQ-077 flying; `view` left to the real state, so a post that writes it lands (G17). */
const world = (on: On, o: { settings?: unknown } = {}) => {
  on('clock.now', async () => ({ value: 5000 }))
  const fixed: Record<Key, unknown> = {
    deck: DECK, focus: 'REQ-042', lanes: [], items, trail: {}, settings: o.settings ?? settings, git: {}, viewed: {}, picks: {},
    gate: { 'REQ-042': parseMarker(MARKER) }, strip: stripOf(inFlight(DECK.reqs), [], () => null), layout: { height: 'max' },
  }
  for (const [k, v] of Object.entries(fixed)) state(on, k as Key, v)
  on('session.usage', async () => ({ value: { startedAt: 0, context: { window: 200_000, percent: 42 }, rateLimits: [] } }) as never)
  const w = { submits: [] as string[] }
  on('prompt.submit', async ($, e) => { w.submits.push((e as { text: string }).text); return { text: (e as { text: string }).text } as never })
  return w
}
const at = (cols: number, surface: 'terminal' | 'desktop' = 'terminal') => ({
  plugin: 'adlc-flightdeck', surface, component: 'AbovePrompt' as const,
  props: { hasSurvey: false, isWorking: false, maxRows: 400, bodyColumns: cols, scroll: { offset: 0, bodyRows: 399 }, view: {} },
})
const tick = (globalThis as unknown as { setTimeout: (f: () => void, ms: number) => unknown }).setTimeout
const settle = async (until: () => boolean | Promise<boolean>) => { for (let i = 0; i < 40 && !(await until()); i++) await new Promise<void>(r => { tick(() => r(), 5) }) }
type Ui = { find: (q: { type?: string; key?: string; text?: string | RegExp; in?: string }) => Promise<{ props: Record<string, unknown>; text?: string } | undefined> }
/** What the pane shows, read off the navigator's props (the hooks module's view). */
const sel = async (ui: Ui) => ((await ui.find({ type: 'Client' }))?.props.props as FlightNav | undefined)?.sel
const shows = (ui: Ui, req: string, tab: number) => async () => { const s = await sel(ui); return s?.req === req && s.tab === tab }
/** The wide pane mounted and REQ-042 opened on its gate (tab 3) by the navigator's own post. */
const gateOpen = async ($: Parameters<TestBody>[0], cols: number) => {
  const ui = await $.ui.mount(at(cols))
  await ui.post({ kind: 'pick', req: 'REQ-042' }, { in: 'nav' })
  await settle(shows(ui, 'REQ-042', 3))
  return ui
}

describe('navigator: the wide pane through the mod', () => {
  for (const cols of [84, 100, 120]) test(`${cols} columns: the controls row, then the navigator and the details side by side`, async ($, on) => {
    world(on)
    const ui = await gateOpen($, cols)
    const w = paneWidths(cols, 84)
    const client = await ui.find({ type: 'Client' })
    expect(client?.props).toMatchObject({ key: 'nav', module: 'hooks/navigator.tsx', width: w.rw + 1 + w.pw })
    expect((client?.props.props as FlightNav).widths).toEqual({ rw: w.rw, pw: w.pw })
    expect(await ui.find({ type: 'Text', text: /awaiting — implement/ })).toBeDefined() // the details, beside it
    // ADV-009: what the navigator drew, read inside it.
    expect(await ui.find({ type: 'Text', text: /^IN FLIGHT · 3$/, in: 'nav' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^PHASES$/, in: 'nav' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^REQ-042$/, in: 'nav' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^3 implement$/, in: 'nav' })).toBeDefined()
    // ADV-005: no chip and no tab in the wide pane; ✈ and the step Buttons instead.
    for (const k of ['strip-REQ-042', 'strip-more', 'tab-1', 'tab-3', 'home-3']) expect(await ui.find({ key: k })).toBeUndefined()
    for (const k of ['fly', 'step-req-prev', 'step-req-next', 'step-phase-prev', 'step-phase-next', 'tab-history', 'tab-settings', 'size', 'collapse']) expect(await ui.find({ key: k })).toBeDefined()
    await ui.unmount()
  })

  test('keys: ↓ then return opens the next REQ; → and tab switch column; ↑↓ and return open a phase', async ($, on) => {
    world(on)
    const ui = await gateOpen($, 120)
    expect(await sel(ui)).toEqual({ req: 'REQ-042', tab: 3 })
    await ui.key({ key: 'down', in: 'nav' })
    expect(await sel(ui)).toEqual({ req: 'REQ-042', tab: 3 }) // a move opens nothing
    await ui.key({ key: 'return', in: 'nav' })
    await settle(shows(ui, 'REQ-077', 1))
    expect(await sel(ui)).toEqual({ req: 'REQ-077', tab: 1 }) // by ID (idOrder): REQ-042, REQ-077, BUG-016
    await ui.key({ key: 'right', in: 'nav' })
    await ui.key({ key: 'down', in: 'nav' })
    await ui.key({ key: 'down', in: 'nav' })
    await ui.key({ key: 'return', in: 'nav' })
    await settle(shows(ui, 'REQ-077', 3))
    expect(await sel(ui)).toEqual({ req: 'REQ-077', tab: 3 })
    await ui.key({ key: 'up', in: 'nav' })
    await ui.key({ key: 'return', in: 'nav' })
    await settle(shows(ui, 'REQ-077', 2))
    expect(await sel(ui)).toEqual({ req: 'REQ-077', tab: 2 })
    await ui.key({ key: 'tab', in: 'nav' }) // back to the REQ column, on the one shown
    await ui.key({ key: 'up', in: 'nav' })
    await ui.key({ key: 'return', in: 'nav' })
    await settle(shows(ui, 'REQ-042', 3))
    expect(await sel(ui)).toEqual({ req: 'REQ-042', tab: 3 })
    await ui.key({ key: 'tab', in: 'nav' })
    await ui.key({ key: 'down', in: 'nav' })
    await ui.key({ key: 'left', in: 'nav' }) // left: the REQ column again, nothing opened
    await ui.key({ key: 'a', in: 'nav' }) // a letter is never forwarded: no gate answered
    await ui.key({ key: 'return', in: 'nav' }) // opens the REQ shown: no change
    expect(await sel(ui)).toEqual({ req: 'REQ-042', tab: 3 })
    await ui.unmount()
  })

  test('the highlight is drawn after a key; the selection from the hooks module wins on the next draw', async ($, on) => {
    world(on)
    const ui = await gateOpen($, 120)
    expect((await ui.find({ type: 'Text', text: /^REQ-042$/, in: 'nav' }))?.props.underline).toBeFalsy() // no cursor before a key
    await ui.key({ key: 'down', in: 'nav' })
    expect((await ui.find({ type: 'Text', text: /^REQ-077$/, in: 'nav' }))?.props.underline).toBe(true)
    await ui.post({ kind: 'tab', tab: 2 }, { in: 'nav' }) // a new selection: the highlight returns to it
    await settle(shows(ui, 'REQ-042', 2))
    expect((await ui.find({ type: 'Text', text: /^REQ-042$/, in: 'nav' }))?.props.underline).toBe(true)
    expect((await ui.find({ type: 'Text', text: /^REQ-077$/, in: 'nav' }))?.props.underline).toBeFalsy()
    await ui.unmount()
  })

  test('› then ‹ back to the same REQ and phase: the old highlight does not come back (CORR-001)', async ($, on) => {
    world(on)
    const ui = await gateOpen($, 120)
    await ui.key({ key: 'down', in: 'nav' })
    expect((await ui.find({ type: 'Text', text: /^REQ-077$/, in: 'nav' }))?.props.underline).toBe(true)
    await ui.press({ key: 'step-phase-next' })
    await settle(shows(ui, 'REQ-042', 4))
    await ui.press({ key: 'step-phase-prev' })
    await settle(shows(ui, 'REQ-042', 3))
    expect((await ui.find({ type: 'Text', text: /^REQ-042$/, in: 'nav' }))?.props.underline).toBe(true)
    expect((await ui.find({ type: 'Text', text: /^REQ-077$/, in: 'nav' }))?.props.underline).toBeFalsy()
    await ui.key({ key: 'return', in: 'nav' }) // opens the REQ shown: no change
    expect(await sel(ui)).toEqual({ req: 'REQ-042', tab: 3 })
    await ui.unmount()
  })

  test('a click on any row of a wrapped REQ or phase opens it', async ($, on) => {
    world(on)
    const ui = await $.ui.mount(at(84)) // rw 18: "payment retries with backoff" wraps under REQ-042
    const nav = (await ui.find({ type: 'Client' }))?.props.props as FlightNav
    const d = navLines(navProps(nav), { col: 'reqs', i: 0 }, false)
    const y77 = d.reqs.findIndex(l => l.open?.kind === 'pick' && l.open.req === 'REQ-077' && textOf(l).includes('tiny'))
    expect(y77).toBeGreaterThan(0)
    await ui.pointer({ type: 'down', x: 4, y: y77, button: 'left', in: 'nav' })
    await settle(shows(ui, 'REQ-077', 1))
    expect(await sel(ui)).toEqual({ req: 'REQ-077', tab: 1 })
    await ui.pointer({ type: 'down', x: 4, y: 0, button: 'left', in: 'nav' }) // the head: nothing
    await ui.pointer({ type: 'down', x: 4, y: y77 - 2, button: 'right', in: 'nav' }) // not the left button: nothing
    const nav2 = (await ui.find({ type: 'Client' }))?.props.props as FlightNav
    const p = navLines(navProps(nav2), { col: 'reqs', i: 0 }, false).phases
    const y4 = p.findIndex(l => l.open?.kind === 'tab' && l.open.tab === 4 && /^ {4}/.test(textOf(l)))
    expect(y4).toBeGreaterThan(0) // a result row
    await ui.pointer({ type: 'down', x: 19 + 3, y: y4, button: 'left', in: 'nav' })
    await settle(shows(ui, 'REQ-077', 4))
    expect(await sel(ui)).toEqual({ req: 'REQ-077', tab: 4 })
    await ui.unmount()
  })

  test('forged posts change nothing: an unknown REQ, tab 9, extra keys, a wrong kind', async ($, on) => {
    world(on)
    const ui = await gateOpen($, 120)
    for (const forged of [{ kind: 'pick', req: 'REQ-999' }, { kind: 'tab', tab: 9 }, { kind: 'tab', tab: 2, req: 'BUG-016' }, { kind: 'pick', req: 'BUG-016', x: 1 }, { kind: 'open', tab: 2 }, { tab: 2 }, 'tab']) {
      await ui.post(forged as never, { in: 'nav' })
      expect(await sel(ui)).toEqual({ req: 'REQ-042', tab: 3 })
    }
    await ui.post({ kind: 'pick', req: 'BUG-016' }, { in: 'nav' }) // and a good one lands
    await settle(shows(ui, 'BUG-016', 4))
    expect(await sel(ui)).toEqual({ req: 'BUG-016', tab: 4 })
    await ui.unmount()
  })

  test('the controls row: ✈ back to the REQ flown, ‹ REQ › and ‹ phase › step and stop at the ends', async ($, on) => {
    world(on)
    const ui = await gateOpen($, 120)
    await ui.press({ key: 'step-phase-next' })
    await settle(shows(ui, 'REQ-042', 4))
    await ui.press({ key: 'step-phase-next' })
    await settle(shows(ui, 'REQ-042', 5))
    await ui.press({ key: 'step-phase-next' }) // the end
    expect(await sel(ui)).toEqual({ req: 'REQ-042', tab: 5 })
    await ui.press({ key: 'step-phase-prev' })
    await settle(shows(ui, 'REQ-042', 4))
    await ui.press({ key: 'step-req-next' })
    await settle(async () => (await sel(ui))?.req !== 'REQ-042')
    const second = (await sel(ui))?.req
    expect(second).not.toBe('REQ-042')
    await ui.press({ key: 'step-req-prev' })
    await settle(shows(ui, 'REQ-042', 3))
    expect(await sel(ui)).toEqual({ req: 'REQ-042', tab: 3 })
    await ui.press({ key: 'step-req-prev' }) // the first: stays
    expect((await sel(ui))?.req).toBe('REQ-042')
    await ui.post({ kind: 'pick', req: 'BUG-016' }, { in: 'nav' })
    await settle(shows(ui, 'BUG-016', 4))
    await ui.press({ key: 'fly' })
    await settle(async () => (await sel(ui))?.req === 'REQ-042')
    expect((await sel(ui))?.req).toBe('REQ-042')
    await ui.unmount()
  })

  test('the gate options still press from the details column', async ($, on) => {
    const w = world(on)
    const ui = await gateOpen($, 120)
    await ui.press({ key: 'opt-approve' })
    await settle(() => w.submits.length > 0)
    expect(w.submits[0]).toMatch(/^approve/)
    await ui.unmount()
  })
})

describe('navigator: when the pane stacks instead', () => {
  test('below narrowAt: no navigator, the stacked pane', async ($, on) => {
    world(on)
    const narrow = await $.ui.mount(at(80))
    expect(await narrow.find({ type: 'Client' })).toBeUndefined()
    await settle(async () => (await narrow.find({ key: 'home-3' })) !== undefined)
    expect(await narrow.find({ key: 'home-3' })).toBeDefined()
    await narrow.unmount()
  })

  test('narrowAt 72 at 77 columns: the details would be 35 wide, so it stacks; at 78 (36 wide) it has columns', async ($, on) => {
    world(on, { settings: { ...settings, narrowAt: 72 } })
    const tight = await $.ui.mount(at(77))
    expect(await tight.find({ type: 'Client' })).toBeUndefined()
    expect(await tight.find({ key: 'home-3' })).toBeDefined()
    await tight.unmount()
    const fits = await $.ui.mount(at(78))
    expect(await fits.find({ type: 'Client' })).toBeDefined()
    expect(await fits.find({ key: 'home-3' })).toBeUndefined()
    await fits.unmount()
  })

  test('on the desktop (posts there are not proven live, ADV-006): no navigator, the stacked pane', async ($, on) => {
    world(on)
    const ui = await $.ui.mount(at(120, 'desktop'))
    expect(await ui.find({ type: 'Client' })).toBeUndefined()
    expect(await ui.find({ key: 'home-3' })).toBeDefined()
    expect(await ui.find({ key: 'reqs-REQ-042' })).toBeDefined() // TASK-007: the REQ list, vertical; the controls row, no chips
    expect(await ui.find({ key: 'step-req-next' })).toBeDefined()
    expect(await ui.find({ key: 'strip-REQ-042' })).toBeUndefined()
    await ui.unmount()
  })

  // A fault can't be driven here: the kit's `$` has no ui.fault (G16), and valid props can't make the navigator throw.
  // The guard that decides it is pure (navFault, above); the stacked pane it leads to is the same `wide` flag the
  // desktop and the narrow cases above prove.
})

describe('navigator: a long REQ list', () => {
  test('700 REQs with long titles: the props stay under the engine\'s bound, the one shown rides along, the count is whole', async ($, on) => {
    // Unbounded, these props serialize past 100,000 characters and the engine refuses the whole band tree (the pane vanishes).
    const many = Array.from({ length: 700 }, (_, i) => ({ id: `REQ-${1000 + i}`, phase: 2, phaseName: 'architect', waiting: false, sprint: null, here: true }))
    on('clock.now', async () => ({ value: 5000 }))
    const big: Partial<Record<Key, unknown>> = {
      deck: { ...DECK, reqs: [...DECK.reqs, ...many.map(m => buildReq(`${m.id}-more`, { currentPhase: 2 }, false, null, 0))] },
      focus: 'REQ-042', lanes: [], trail: {}, settings, git: {}, viewed: {}, picks: {}, gate: {}, layout: { height: 'max' },
      strip: [...stripOf(inFlight(DECK.reqs), [], () => null), ...many],
      items: [...items, ...many.map(m => ({ ...items[2]!, id: m.id, title: 'x'.repeat(200) }))],
    }
    for (const [k, v] of Object.entries(big)) state(on, k as Key, v)
    const ui = await $.ui.mount(at(120))
    const nav = (await ui.find({ type: 'Client' }))?.props.props as FlightNav
    expect(JSON.stringify(nav).length).toBeLessThan(100_000)
    expect(nav.reqs.length).toBe(100)
    expect(nav.total).toBe(703)
    expect(nav.reqs.some(r => r.id === 'REQ-042')).toBe(true)
    expect(await ui.find({ type: 'Text', text: /^IN FLIGHT · 703$/, in: 'nav' })).toBeDefined()
    await ui.post({ kind: 'pick', req: 'REQ-1650' }, { in: 'nav' }) // far down the list: the window follows it
    await settle(async () => ((await ui.find({ type: 'Client' }))?.props.props as FlightNav).sel.req === 'REQ-1650')
    expect(((await ui.find({ type: 'Client' }))?.props.props as FlightNav).reqs.some(r => r.id === 'REQ-1650')).toBe(true)
    await ui.unmount()
  })

  test('the window: up to the max, the one at `at` among them', () => {
    expect(windowOf(3, 1, 100)).toEqual({ from: 0, to: 3 })
    expect(windowOf(700, 0, 100)).toEqual({ from: 0, to: 100 })
    expect(windowOf(700, 350, 100)).toEqual({ from: 300, to: 400 })
    expect(windowOf(700, 699, 100)).toEqual({ from: 600, to: 700 })
    expect(windowOf(700, -1, 100)).toEqual({ from: 0, to: 100 }) // none shown: the top
  })
})
