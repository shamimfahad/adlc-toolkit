// The pane's navigator (REQ-005, ADR-006): the REQ list and the phase list of the wide pane, drawn as a `Client` region
// inside the band so it can take arrow keys once a click gives it the focus. Runs on the drawing thread with no `$`: it
// reaches the hooks module only through `surface.post`, and the hooks module treats every post as untrusted input
// (navPost, model.ts). Its props are plain data (FlightNav); what the pane shows (`sel`) is the hooks module's, so a
// redraw from there wins over the local highlight.
//
// Keys (once clicked): ↑↓ move the highlight in the active column, ←→ and tab switch column, return opens the row.
// A click on a row opens it. Letters are never forwarded, so a stray key can't answer a gate. Escape never arrives
// here: it hands the focus back to the band.
import type { ClientKeyEvent, ClientModule, ClientPointerEvent } from 'claude-code'

import { fitAround } from './fit'
import { clip, wrapTo, type FlightNav, type NavPost } from './model'
import { C } from './theme'

type Col = 'reqs' | 'phases'
/**
 * The local highlight, and the selection (`req|tab`) it was set under: a new selection from props resets it. Kept by
 * identity (a REQ id, a phase n), never a row number, so a list that reorders keeps the same REQ lit (CORR-001).
 */
export type NavState = { col: Col; id: string | number; at: string }
/** One drawn part of a line: its text and look. */
export type NavPart = { t: string; color?: string; bold?: boolean; underline?: boolean; dim?: boolean }
/** One row of a column, as drawn: its parts (never wider than the column), and what a click on it opens. */
export type NavLine = { parts: NavPart[]; open?: NavPost }
/** Both columns as drawn, line by line: what the draw shows and what a click is hit-tested against (ADV-007). */
export type NavDrawn = { reqs: NavLine[]; phases: NavLine[] }

const TITLE_LINES = 2 // a REQ's title under its id, at most this many dim lines
const HINT = 'click: ↑↓ ←→ ⏎'

const selKey = (p: FlightNav) => `${p.sel.req ?? ''}|${p.sel.tab}`
/** The row a column opens on: the selected REQ, or the tab in view; 0 when neither is in it. */
const selIndex = (p: FlightNav, col: Col) =>
  Math.max(0, col === 'reqs' ? p.reqs.findIndex(r => r.id === p.sel.req) : p.phases.findIndex(x => x.n === p.sel.tab))
const countOf = (p: FlightNav, col: Col) => (col === 'reqs' ? p.reqs.length : p.phases.length)
/** The identity of the selection's row in a column: the REQ shown, or the tab in view. */
const selId = (p: FlightNav, col: Col): string | number => (col === 'reqs' ? (p.sel.req ?? '') : p.sel.tab)
/** The identity of row `i` of a column. */
const idAt = (p: FlightNav, col: Col, i: number): string | number => (col === 'reqs' ? (p.reqs[i]?.id ?? '') : (p.phases[i]?.n ?? 0))

/** What opening row `i` of a column posts: a `pick` of a REQ on this machine, a `tab` 1..5; else nothing. */
export function openOf(p: FlightNav, col: Col, i: number): NavPost | undefined {
  if (col === 'reqs') { const r = p.reqs[i]; return r?.here ? { kind: 'pick', req: r.id } : undefined }
  const x = p.phases[i]
  return x && x.n >= 1 && x.n <= 5 ? { kind: 'tab', tab: x.n as 1 | 2 | 3 | 4 | 5 } : undefined
}

/**
 * The highlight for this draw: the last one set while the selection it was set under still holds, else the
 * selection's row (in the column last used). `prev` is what the previous draw or key left, so a selection that moves
 * away and back (‹ then ›) does not revive an old highlight (CORR-001).
 */
export function navResolve(p: FlightNav, prev: NavState | undefined): NavState {
  const at = selKey(p)
  if (prev && prev.at === at) return prev
  const col = prev?.col ?? p.col
  return { col, id: selId(p, col), at }
}

/** The row the highlight is on now: its id looked up in this draw's list, the selection's row when it has gone. */
export function navIndex(p: FlightNav, s: NavState): { col: Col; i: number } {
  const found = s.col === 'reqs' ? p.reqs.findIndex(r => r.id === s.id) : p.phases.findIndex(x => x.n === s.id)
  const i = found >= 0 ? found : selIndex(p, s.col)
  return { col: s.col, i: Math.min(Math.max(0, i), Math.max(0, countOf(p, s.col) - 1)) }
}

/**
 * The key and pointer handlers of one draw. `cur` is the highlight as the last key left it, written before
 * `setState`, so a second key in the same frame (↓ then return) acts on the first one's result, not the last draw's
 * (CORR-002). `setState` is the caller's: it schedules the redraw and keeps `cur` for the next draw.
 */
export function navInput(p: FlightNav, start: NavState, act: { setState: (s: NavState) => void; post: (o: NavPost) => void }) {
  let cur = start
  const set = (s: NavState) => { cur = s; act.setState(s) }
  const post = (o: NavPost | undefined) => { if (o) act.post(o) }
  const to = (c: Col) => set({ col: c, id: c === cur.col ? cur.id : selId(p, c), at: cur.at })
  return {
    key(k: ClientKeyEvent) {
      if (k.ctrl || k.meta) return
      const hl = navIndex(p, cur)
      if (k.key === 'up' || k.key === 'down') {
        const n = countOf(p, hl.col)
        if (n === 0) return
        set({ col: hl.col, id: idAt(p, hl.col, Math.min(n - 1, Math.max(0, hl.i + (k.key === 'up' ? -1 : 1)))), at: cur.at })
      } else if (k.key === 'left') to('reqs')
      else if (k.key === 'right') to('phases')
      else if (k.key === 'tab') to(hl.col === 'reqs' ? 'phases' : 'reqs')
      else if (k.key === 'return') post(openOf(p, hl.col, hl.i))
    },
    pointer(e: ClientPointerEvent, drawn: NavDrawn) {
      if (e.type !== 'down' || (e.button !== undefined && e.button !== 'left')) return
      const hit = navHit(p, drawn, e.x, e.y)
      if (!hit?.line.open) return
      const o = hit.line.open
      set({ col: hit.col, id: o.kind === 'pick' ? o.req : o.tab, at: cur.at })
      post(o)
    },
  }
}

/** Props as plain data, every list and width checked: a malformed field draws as empty, never throws. */
export function navProps(raw: unknown): FlightNav {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<FlightNav>
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
  const s = (v: unknown) => (typeof v === 'string' ? v : '')
  const reqs = (Array.isArray(o.reqs) ? o.reqs : []).map(r => ({ id: s(r?.id), glyph: s(r?.glyph), color: s(r?.color), title: s(r?.title), here: r?.here === true })).filter(r => r.id)
  return {
    reqs,
    total: Math.max(reqs.length, num(o.total, reqs.length)),
    history: num(o.history, 0),
    phases: (Array.isArray(o.phases) ? o.phases : []).slice(0, 5).map(x => ({ n: num(x?.n, 0), name: s(x?.name), glyph: s(x?.glyph), color: s(x?.color), result: s(x?.result) })),
    sel: { req: typeof o.sel?.req === 'string' ? o.sel.req : null, tab: num(o.sel?.tab, 0) },
    col: o.col === 'phases' ? 'phases' : 'reqs',
    widths: { rw: Math.max(10, num(o.widths?.rw, 18)), pw: Math.max(10, num(o.widths?.pw, 20)) },
    rows: Math.max(4, num(o.rows, 40)),
  }
}

/**
 * Both columns, line by line, at their widths: every line pre-wrapped so it is never wider than its column and each
 * row's height is known. A REQ is `▸ <id> <glyph>` with its title word-wrapped under it (at most two dim lines); the
 * list is capped to `rows` with `+n more`, always holding the highlighted REQ. A phase is `▸ n name glyph`, its result
 * word-wrapped at `pw − 4` on the lines below, nothing cut. `hl` is the highlight; `cursor` draws it (after a key or click).
 */
export function navLines(p: FlightNav, hl: { col: Col; i: number }, cursor: boolean): NavDrawn {
  const { rw, pw } = p.widths
  const head = (t: string): NavLine => ({ parts: [{ t, bold: true, color: C.dim }] })
  const faint = (t: string): NavLine => ({ parts: [{ t, color: C.faint }] })

  // ----- REQs -----
  const blocks: NavLine[][] = p.reqs.map((r, i) => {
    const cur = r.id === p.sel.req
    const lit = cursor && hl.col === 'reqs' && hl.i === i
    const open = openOf(p, 'reqs', i)
    const ids = wrapTo(r.id, rw - 2)
    const last = ids[ids.length - 1] ?? ''
    const glyphOwnLine = last.length + 2 > rw - 2
    const lines: NavLine[] = ids.map((t, j) => ({
      parts: [
        { t: j === 0 ? (cur ? '▸ ' : '  ') : '  ', color: C.v },
        { t, ...(cur ? { color: C.v, bold: true } : {}), ...(lit ? { underline: true } : {}), ...(r.here ? {} : { dim: true }) },
        ...(j === ids.length - 1 && !glyphOwnLine ? [{ t: ` ${r.glyph}`, color: r.color }] : []),
      ],
      ...(open ? { open } : {}),
    }))
    if (glyphOwnLine) lines.push({ parts: [{ t: '  ' }, { t: r.glyph, color: r.color }], ...(open ? { open } : {}) })
    const words = wrapTo(r.here ? r.title : `${r.title ? `${r.title} · ` : ''}not on this machine`, rw - 2)
    const title = words.length > TITLE_LINES ? [...words.slice(0, TITLE_LINES - 1), clip(words.slice(TITLE_LINES - 1).join(' '), rw - 2)] : words
    for (const t of title) lines.push({ parts: [{ t: `  ${t}`, color: C.dim }], ...(open ? { open } : {}) })
    return lines
  })
  const reqs: NavLine[] = [head(`IN FLIGHT · ${Math.max(p.total, p.reqs.length)}`)]
  if (blocks.length === 0) reqs.push(faint('nothing in flight'))
  else {
    // The window: as many whole REQs as fit `rows` (less the head, `+n more` and history), the highlighted one among them.
    const win = fitAround(blocks.map(b => b.length), Math.max(1, p.rows - 3), hl.col === 'reqs' ? hl.i : selIndex(p, 'reqs'))
    const shown = blocks.slice(win.from, win.to)
    for (const b of shown) reqs.push(...b)
    const hidden = Math.max(p.total, blocks.length) - shown.length // the REQs left out of the props count too
    if (hidden > 0) reqs.push(faint(`+${hidden} more`))
  }
  reqs.push(faint(`history · ${p.history}`))

  // ----- phases -----
  const phases: NavLine[] = [head('PHASES')]
  p.phases.forEach((x, i) => {
    const cur = x.n === p.sel.tab
    const lit = cursor && hl.col === 'phases' && hl.i === i
    const open = openOf(p, 'phases', i)
    const name = wrapTo(`${x.n} ${x.name}`, pw - 4)
    name.forEach((t, j) => phases.push({
      parts: [
        { t: j === 0 ? (cur ? '▸ ' : '  ') : '  ', color: C.v },
        { t, ...(cur ? { color: C.v, bold: true } : {}), ...(lit ? { underline: true } : {}) },
        ...(j === name.length - 1 ? [{ t: ` ${x.glyph}`, color: x.color }] : []),
      ],
      ...(open ? { open } : {}),
    }))
    for (const t of wrapTo(x.result, pw - 4)) phases.push({ parts: [{ t: `    ${t}`, color: C.faint }], ...(open ? { open } : {}) })
  })
  if (p.phases.length === 0) phases.push(faint('no phases'))
  phases.push(faint(clip(HINT, pw)))
  return { reqs, phases }
}

/** The line a pointer at (x, y) of the region is over, in the same lines that were drawn: its column and row. */
export function navHit(p: FlightNav, d: NavDrawn, x: number, y: number): { col: Col; line: NavLine } | null {
  const { rw, pw } = p.widths
  const col: Col | null = x >= 0 && x < rw ? 'reqs' : x > rw && x <= rw + pw ? 'phases' : null
  if (!col || y < 0) return null
  const line = d[col][y]
  return line ? { col, line } : null
}

/** Per instance (the engine hands each draw the same `surface`): the highlight the last draw or key left. */
const seen = new WeakMap<object, NavState>()

const Navigator: ClientModule<FlightNav, NavState> = (raw, surface) => {
  const { Box, Text } = surface.elements
  const p = navProps(raw)
  // The highlight: what the last draw or key left (`seen`, else the engine's state) while its selection still holds,
  // else the selection's row. Recorded on every draw, never by `setState` here: a draw that sets state loops.
  const cur = navResolve(p, seen.get(surface) ?? surface.state)
  seen.set(surface, cur)
  const drawn = navLines(p, navIndex(p, cur), surface.state !== undefined)

  // Set on every draw, so the listeners read this draw's props (a later call replaces the earlier one).
  const input = navInput(p, cur, {
    setState: s => { seen.set(surface, s); surface.setState(s) },
    post: o => surface.post(o),
  })
  surface.onKey((k: ClientKeyEvent) => input.key(k))
  surface.onPointer((e: ClientPointerEvent) => input.pointer(e, drawn))

  const lineOf = (l: NavLine) => (
    <Text wrap="truncate-end">{l.parts.map(x => <Text color={x.color} bold={x.bold} underline={x.underline} dimColor={x.dim}>{x.t}</Text>)}</Text>
  )
  return (
    <Box flexDirection="row">
      <Box flexDirection="column" width={p.widths.rw} flexShrink={0}>{drawn.reqs.map(lineOf)}</Box>
      <Box width={1} flexShrink={0} />
      <Box flexDirection="column" width={p.widths.pw} flexShrink={0}>{drawn.phases.map(lineOf)}</Box>
    </Box>
  )
}

export default Navigator
