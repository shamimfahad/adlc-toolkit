// The mapper (REQ-004, ADR-005): one adapter per catalog component, drawing a surface the processor folded with the
// engine's elements. The JSX here is 0.11.0's, moved unchanged (keys, colours, `height={1}`), so the golden trees still
// match. Components carry data and action names only; the closures that act come from `ctx`, built by register.tsx
// where they always were. Chrome no catalog component names belongs to the component it sits in (ADR-005): the Band
// draws `resume`, ⤢, history · settings · size · × and the rule, from the surface's bound data; the FindingsGrid draws
// the review's compose row; the GateCard draws the GATE line, the summary, the consequence row, the standard-options
// note and the compact-first row, and each GateOption is today's option Button, its press ctx.choose (TASK-008). The phase page's adapters (Section … DiagramBlock) read what the builder laid out at
// `/v/<component id>` and draw only lines; every path they link goes through ctx.ref, 0.11.0's ref() unchanged.
import type { Hook } from 'claude-code'

import type { FlightTouched } from '../types'
import type { A2Component, A2Surface } from './a2ui'
import { resolveValue } from './a2ui'
import { pathKey, plainMd, pointerSpans } from './evidence'
import { clip, clipLeft, markSpans, ringGlyph, wrapTo, type TableCol } from './model'
import { C, DEBRIEF_GUTTER } from './theme'
import type { CardDraw, CheckRow, Chip, FileRow, FindingRow, GateLineView, LaneCard, Line, MdRow, PhaseTab, PlanCell, Seen, StatRow, TaskRow } from './surfaces'

type Els = ReturnType<Parameters<Hook<'session.start'>>[0]['ui']['resolve']>

/** The mockup's palette (theme.ts holds it: the builder picks tones as data, the mapper draws them). */
export { C }

/** A phase's or a chip's glyph and its colour. */
export const glyphOf = (state: string) =>
  state === 'done' ? { g: '✓', c: C.ok } : state === 'gate' ? { g: '●', c: C.amber } : state === 'now' ? { g: '○', c: C.link } : state === 'abort' ? { g: '×', c: C.red } : { g: '○', c: C.faint }

/** What a press does, by the control: the cockpit's own functions, unchanged. Absent means that form never draws it. */
export type MapCtx = {
  /** `band-open` and ⤢ on the one row. */
  open?: () => void
  /** The row's `resume`: runs the command whose text the surface carries (`/proceed REQ-042`). */
  resume?: () => void
  /** ContextMeter with `showCompact`: the ring, pressed (pressRing: compact with the REQ's brief). */
  pressRing?: () => void
  /** ReqStrip's `req.pick`: a chip pressed. */
  pick?: (id: string) => void
  /** ✈: to the REQ in flight. */
  fly?: () => void
  /** `+n more` / `all`: the in-flight list, or back from it. */
  more?: () => void
  /** history and settings: open the tab, or back to the phases when it is open. */
  nav?: (tab: 'history' | 'settings') => void
  /** ⤢/⤡ between open and max. */
  size?: () => void
  /** × back to the one row. */
  collapse?: () => void
  /** PhaseStrip's `phase.go`: a tab, or a list-home row, pressed. */
  go?: (n: number) => void
  /** The wide pane's controls row (REQ-005): `‹ REQ ›` / `‹ phase ›`, the previous (-1) or next (1) one. */
  step?: (what: 'req' | 'phase', by: -1 | 1) => void
  /**
   * FileLink, and every path the evidence links: 0.11.0's `ref()` exactly (owner: parity) — on a terminal a Link to the
   * editorUri, elsewhere a `ref-<key>` Button that runs `code -g`; no viewed mark. Returns the element.
   */
  ref?: (key: string, path: string, line?: number, label?: string) => unknown
  /** A diff cell or a DIFFSTAT bar: the file's diff (which marks it viewed). */
  openDiff?: (path: string) => void
  /** A viewed mark: ◉ unmarks, ~ and ○ mark the file viewed at its blob. */
  toggleSeen?: (path: string, seen: boolean) => void
  /** A task in TASKS: its file, opened from the page. */
  openDoc?: (path: string, title: string) => void
  /** A finding's `[pick ▾]`: fix → accept → defer → fix. */
  setPick?: (id: string, cur: string | undefined) => void
  /** FindingsGrid's compose row: send the picks as the reply, or fill the prompt with them (ADR-005). */
  compose?: (reply: string) => void
  composeEdit?: (reply: string) => void
  /** A folded Section's row (a story label, or `block:<key>`), pressed; and a pinned head, pressed again. */
  unfold?: (key: string) => void
  fold?: (key: string) => void
  /** Keys the story's pointer links apart across one page (a desktop Button needs one; a pointer may be cited twice). */
  seq?: { n: number }
  /** GateOption's `gate.choose`: the option at `index`, pressed (0.11.0's choose, its guards unchanged). */
  choose?: (index: number) => void
  /** `[ ⟳ compact first ]`, pressed: the toggle flips. */
  toggleCompactFirst?: () => void
  /**
   * The page's own rows around the evidence (register.tsx): `top` the story's head (or the collapsed STORY row), `open` the `⤢ …`
   * row at open, `aside` the model's note mapped from its own surface (REQ-004 TASK-009), drawn under the GateCard's label.
   */
  chrome?: (slot: 'top' | 'open' | 'aside') => unknown
}

/** What an adapter is handed: the elements, the closures, the surface, and a way to draw a child by id. */
type Api = {
  els: Els
  ctx: MapCtx
  surface: A2Surface
  /** A prop's value, a `{ "@path" }` binding read from the surface's data. */
  get: (v: unknown) => unknown
  /** A data-model value by its top-level key. */
  data: (key: string) => unknown
  /** A child component, drawn; null when it is not on the surface. */
  draw: (id: string) => unknown
  /** The ids of a component's children that name this component. */
  kids: (c: A2Component, name: string) => string[]
  /** What the builder laid out for this component: the data at `/v/<its id>` (the phase page's components). */
  view: (c: A2Component) => Record<string, unknown>
}
type Adapter = (c: A2Component, api: Api) => unknown

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown) => (typeof v === 'string' ? v : '')

/** One cell of a row, fixed width, never shrunk. */
const Cell = (els: Els) => ({ w, children }: { w: number; children?: unknown }) => { const { Box } = els; return <Box width={w} flexShrink={0}>{children as never}</Box> }
const ruleOf = (els: Els, w: number) => { const { Text } = els; return <Text color={C.faint}>{'─'.repeat(w)}</Text> }
const faintOf = (els: Els, s: string) => { const { Text } = els; return <Text color={C.faint}>{s}</Text> }

/**
 * Band: the bar above the prompt. On the one row it holds the StatusLine (as `band-open`) and the ring, then `resume`
 * when the surface carries a command, then ⤢. Opened, it is the head of the cockpit: the ReqStrip and the right-hand
 * controls on one row, then the PhaseStrip, or a rule when there is none; in the wide pane's `controls` form (REQ-005),
 * ✈ and the step Buttons in place of the chips, and that one row alone; in the stacked pane's `list` form, that row
 * and then the PhaseStrip's list. Returns that head as a list of rows.
 */
const Band: Adapter = (c, a) => {
  const { Box, Text, Button } = a.els
  const meter = a.kids(c, 'ContextMeter')[0]
  const pct = num(a.data('pct'))
  if (a.data('height') === 'band') {
    const status = a.kids(c, 'StatusLine')[0]
    const resume = str(a.data('resume'))
    const req = a.data('req') as { id?: unknown } | null
    const open = () => a.ctx.open?.()
    return (
      <Box flexDirection="row" justifyContent="space-between" paddingX={1} height={1} overflow="hidden">
        <Box flexDirection="row" flexShrink={1} overflow="hidden">
          <Button key="band-open" plain onPress={open}>
            {(status ? a.draw(status) : null) as never}
          </Button>
        </Box>
        <Box flexDirection="row" flexShrink={0}>
          {pct !== null ? <Text> </Text> : null}
          {(meter ? a.draw(meter) : null) as never}
          {resume ? <Text> </Text> : null}
          {resume ? (
            <Button key={`resume-${str(req?.id)}`} plain label="resume" onPress={() => a.ctx.resume?.()} />
          ) : null}
          <Text> </Text>
          <Button key="expand" plain label="⤢" onPress={open} />
        </Box>
      </Box>
    )
  }
  const strip = a.kids(c, 'ReqStrip')[0]
  const phases = a.kids(c, 'PhaseStrip')[0]
  const narrow = a.data('narrow') === true
  const nav = a.data('nav') as { history?: boolean; settings?: boolean } | null
  const max = a.data('height') === 'max'
  const faint = (s: string) => faintOf(a.els, s)
  // REQ-005: the wide pane's controls row. ✈ and the step Buttons are the keyboard path to another REQ or phase that
  // needs no click into the navigator (Tab walks them); no chips and no rule (ADV-002, ADV-005).
  // TASK-007: the stacked pane's `list` form takes the same row (no chips), then the phase list under it.
  const controls = a.data('phaseForm') === 'controls' || a.data('phaseForm') === 'list'
  const step = (what: 'req' | 'phase', label: string) => (
    <Box flexDirection="row" flexShrink={0} marginRight={1}>
      <Button key={`step-${what}-prev`} plain label="‹" onPress={() => a.ctx.step?.(what, -1)} />
      <Text color={C.dim}> {label} </Text>
      <Button key={`step-${what}-next`} plain label="›" onPress={() => a.ctx.step?.(what, 1)} />
    </Box>
  )
  const left = controls ? (
    <Box flexDirection="row" flexShrink={1} overflow="hidden">
      <Box flexShrink={0} marginRight={1}>
        <Button key="fly" plain onPress={() => a.ctx.fly?.()}><Text color={C.v}>✈</Text></Button>
      </Box>
      {step('req', 'REQ')}
      {step('phase', 'phase')}
    </Box>
  ) : strip ? a.draw(strip) : null
  const row = (
    <Box flexDirection="row" justifyContent="space-between">
      {left as never}
      <Box flexDirection="row" flexShrink={0}>
        {(meter ? a.draw(meter) : null) as never}
        {pct !== null ? faint(' · ') : null}
        <Button key="tab-history" plain label={narrow ? 'h' : 'history'} dimColor={!nav?.history} onPress={() => a.ctx.nav?.('history')} />
        {faint(' · ')}
        <Button key="tab-settings" plain label={narrow ? 's' : 'settings'} dimColor={!nav?.settings} onPress={() => a.ctx.nav?.('settings')} />
        {faint(' · ')}
        <Button key="size" plain label={max ? '⤡' : '⤢'} onPress={() => a.ctx.size?.()} />
        {faint(' · ')}
        <Button key="collapse" plain label="×" onPress={() => a.ctx.collapse?.()} />
      </Box>
    </Box>
  )
  if (controls && !phases) return [row]
  const below = phases ? a.draw(phases) : ruleOf(a.els, num(a.data('width')) ?? 0)
  return [row, ...(Array.isArray(below) ? below : [below])]
}

/** StatusLine: `✈ REQ · phase · step · n in flight · n at gate`, the texts inside the row's `band-open`. */
const StatusLine: Adapter = (c, a) => {
  const { Text } = a.els
  const req = a.data('req') as { id?: unknown } | null
  const warn = c.tone === 'warn'
  const step = str(a.get(c.step))
  const flying = num(a.data('flying')) ?? 0
  const atGate = num(a.data('atGate')) ?? 0
  return [
    <Text color={warn ? 'warning' : C.v} bold>✈ {str(req?.id)}</Text>,
    <Text> · {str(a.get(c.phase))}</Text>,
    step ? <Text color={warn ? 'warning' : undefined} dimColor={!warn}> · {step}</Text> : null,
    <Text dimColor> · {flying} in flight</Text>,
    atGate > 0 ? <Text color="warning"> · {atGate} at gate</Text> : null,
  ]
}

/** ContextMeter: the ring, `◔ 42%`, amber at or above *compact at*; pressed, it compacts (`showCompact`). Nothing while the percent is unknown. */
const ContextMeter: Adapter = (c, a) => {
  const pct = num(a.get(c.pct))
  if (pct === null) return null
  const { Button, Text } = a.els
  const compactAt = num(a.data('compactAt')) ?? 100
  return (
    <Button key="ring" plain onPress={() => { if (a.get(c.showCompact) === true) a.ctx.pressRing?.() }}>
      <Text color={pct >= compactAt ? C.amber : undefined}>{`${ringGlyph(pct)} ${Math.round(pct)}%`}</Text>
    </Button>
  )
}

/** ReqStrip: ✈, the chips that fit (worked out by the builder), `+n more` / `all`, or `nothing in flight`. */
const ReqStrip: Adapter = (c, a) => {
  const { Box, Text, Button } = a.els
  const chips = (Array.isArray(a.get(c.reqs)) ? a.get(c.reqs) : []) as Chip[]
  const narrow = a.data('narrow') === true
  const hidden = num(a.data('hidden')) ?? 0
  const open = a.data('reqsOpen') === true
  return (
    <Box flexDirection="row" flexShrink={1} overflow="hidden">
      <Box flexShrink={0} marginRight={1}>
        <Button key="fly" plain onPress={() => a.ctx.fly?.()}><Text color={C.v}>✈</Text></Button>
      </Box>
      {chips.map(s => {
        const { g: glyph, c: color } = glyphOf(s.state)
        const cur = s.cur
        return (
          <Box flexDirection="row" flexShrink={0} marginRight={1}>
            <Button key={`strip-${s.id}`} plain dimColor={!cur} onPress={() => { if (s.here) a.ctx.pick?.(s.id) }}>
              <Text color={cur ? C.v : undefined} bold={cur}>{s.text}</Text>
              <Text color={color}> {glyph}</Text>
              {s.phase === null ? null : <Text color={cur ? C.v : undefined}> {s.phase}</Text>}
            </Button>
          </Box>
        )
      })}
      {a.data('more') === true ? (
        <Box flexShrink={0}>
          <Button key="strip-more" plain dimColor={!open} onPress={() => a.ctx.more?.()}>
            <Text color={open ? C.v : undefined}>{hidden > 0 ? `+${hidden}${narrow ? '' : ' more'}` : 'all'} {open ? '▴' : '▾'}</Text>
          </Button>
        </Box>
      ) : null}
      {a.data('empty') === true ? <Text dimColor>{'nothing in flight'}</Text> : null}
    </Box>
  )
}

/**
 * PhaseStrip: the five tabs, each with its status line from 110 columns, then a rule; in the stacked pane's `list`
 * form (REQ-005 TASK-007) a rule, then one row per phase with its status under it. Returns its rows as a list.
 */
const PhaseStrip: Adapter = (c, a) => {
  const { Box, Text, Button } = a.els
  const phases = (Array.isArray(a.get(c.phases)) ? a.get(c.phases) : []) as PhaseTab[]
  const tabN = num(a.get(c.current)) ?? 0
  const W = num(a.data('width')) ?? 0
  const go = (n: number) => () => a.ctx.go?.(n)
  if (a.data('phaseForm') === 'list') {
    const Cel = Cell(a.els)
    // REQ-005 TASK-004: the result sits under the name, word-wrapped to W − 4 and indented 4, one row per line, so
    // nothing is cut with `…` and the height is known (wrapTo, as the gate page pre-wraps its rows).
    return [ruleOf(a.els, W), (
      <Box flexDirection="column">
        {phases.map(p => {
          const { g: glyph, c: color } = glyphOf(p.state)
          return (
            <Box flexDirection="column">
              <Box flexDirection="row">
                <Cel w={14}>
                  <Button key={`home-${p.n}`} plain dimColor={p.n !== tabN} {...(p.state === 'gate' ? { autoFocus: true as const } : {})}
                    onPress={go(p.n)}>
                    <Text color={p.n === tabN ? C.v : undefined}>{p.n} {p.name}</Text>
                  </Button>
                </Cel>
                <Cel w={2}><Text color={color}>{glyph}</Text></Cel>
              </Box>
              {wrapTo(p.status, W - 4).map(l => (
                <Box paddingLeft={4}><Text color={C.faint} wrap="truncate-end">{l}</Text></Box>
              ))}
            </Box>
          )
        })}
      </Box>
    )]
  }
  const cellW = Math.floor(W / 5)
  const onPage = a.data('onPage') === true
  return [(
    <Box flexDirection="column">
      <Box flexDirection="row">
        {phases.map(p => {
          const { g: glyph, c: color } = glyphOf(p.state)
          const sel = p.n === tabN && onPage
          return (
            <Box width={cellW} flexShrink={0} paddingRight={2}>
              <Button key={`tab-${p.n}`} plain dimColor={!sel} onPress={go(p.n)}>
                <Text color={sel ? C.v : undefined} underline={sel}>{p.n} {p.name}</Text>
                <Text color={color}> {glyph}</Text>
              </Button>
            </Box>
          )
        })}
      </Box>
      {a.data('statusLines') === true ? (
        <Box flexDirection="row">
          {phases.map(p => (
            <Box width={cellW} flexShrink={0} paddingRight={2}>
              <Text color={p.n === tabN ? C.dim : C.faint} wrap="truncate">{p.status || ' '}</Text>
            </Box>
          ))}
        </Box>
      ) : null}
      {ruleOf(a.els, W)}
    </Box>
  )]
}

// ---------- the phase page's evidence (REQ-004 TASK-007): 0.11.0's phasePage, specPage … shipPage and the story's
// rows, their JSX moved here unchanged. The builder (surfaces.ts) decided every fold, cut and width; these only draw.

/** One row of text the engine never wraps. */
const oneOf = (els: Els, s: unknown, color?: string) => { const { Text } = els; return <Text color={color} wrap="truncate-end">{s as never}</Text> }
/** A titled block: the title bold and dim, its count faint, the body two columns in. */
const secOf = (els: Els, title: string, count: string | null, children: unknown[]) => {
  const { Box, Text } = els
  return (
    <Box flexDirection="column" marginTop={1}>
      <Text wrap="truncate-end"><Text bold color={C.dim}>{title}</Text>{count ? <Text color={C.faint}> · {count}</Text> : null}</Text>
      <Box flexDirection="column" paddingLeft={2}>{children as never}</Box>
    </Box>
  )
}
/** A component's children, drawn and laid end to end (an adapter draws a list of rows). */
const rowsOfKids = (c: A2Component, a: Api) => (Array.isArray(c.children) ? c.children : [])
  .flatMap(id => { const d = typeof id === 'string' ? a.draw(id) : null; return Array.isArray(d) ? d : [d] })
  .filter(x => x !== null && x !== undefined && x !== false && x !== '')
const linesOf = (a: Api, ls: unknown) => (Array.isArray(ls) ? (ls as Line[]) : []).map(l => oneOf(a.els, l.text, l.color))
/** A path as a link: ctx.ref (FileLink's parity with 0.11.0). */
const linkOf = (a: Api, key: string, path: string, line?: number, label?: string) => (a.ctx.ref ? a.ctx.ref(key, path, line, label) : null)
/**
 * A list row's path, clipped to `room`; while the pointer rests on it, a card above shows the whole
 * path. A desktop's button clips its own label, so there the card is drawn for every path.
 */
const pathCellOf = (a: Api, scope: string, path: string, room: number) => {
  const { Box, Text } = a.els
  const shown = clip(path, room)
  return (
    <Box key={`${scope}path-${pathKey(path)}`} flexGrow={1}>
      <Box flexGrow={1} overflow="hidden">{linkOf(a, `${scope}${pathKey(path)}`, path, undefined, shown) as never}</Box>
      {shown === path && a.data('terminal') === true ? null : (
        <Box position="absolute" top={-3} left={0} width={path.length + 4} display="none" hover={{ display: 'flex' }}
          borderStyle="round" borderColor={C.faint} paddingX={1}>
          <Text>{path}</Text>
        </Box>
      )}
    </Box>
  )
}
/** `+12 −3`, `new`, `deleted`; pressed, the file's diff (which marks it viewed). */
const diffCellOf = (a: Api, scope: string, t: FlightTouched | null, path: string) => {
  const { Text, Button } = a.els
  if (!t) return faintOf(a.els, '—')
  const body = t.status === '?' || (t.status === 'A' && !t.add) ? [<Text color={C.ok}>new</Text>]
    : t.status === 'D' ? [<Text color={C.red}>deleted</Text>]
    : [<Text color={C.ok}>+{t.add}</Text>, <Text> </Text>, <Text color={C.red}>−{t.del}</Text>]
  return <Button key={`${scope}diff-${pathKey(path)}`} plain onPress={() => a.ctx.openDiff?.(path)}>{body as never}</Button>
}
/** ◉ viewed (the blob still matches), ~ changed since, ○ not yet; pressed, toggles the mark. */
const viewedMarkOf = (a: Api, scope: string, path: string, state: Seen) => {
  const { Text, Button } = a.els
  const seen = state === 'seen'
  const stale = state === 'stale'
  return (
    <Button key={`${scope}seen-${pathKey(path)}`} plain onPress={() => a.ctx.toggleSeen?.(path, seen)}>
      <Text color={seen ? C.ok : stale ? C.amber : C.faint}>{seen ? '◉' : stale ? '~' : '○'}</Text>
    </Button>
  )
}

// ----- the story's rows: theme keys only, and never the mod's accent inside the story -----
const STORY_TONE = { ok: 'success', warn: 'warning', ask: 'warning', crit: 'error', plain: undefined } as const
const STORY_ID = /\b(?:ADR-\d+|TASK-\d+|[CMm]\d+)\b/g

/** A story line as spans with their theme keys: ✓ success, ⚠ and ? warning, critical error, pointers and ids suggestion. */
export function storySpans(line: string): { text: string; color?: string }[] {
  const out: { text: string; color?: string }[] = []
  for (const m of markSpans(plainMd(line))) {
    if (m.tone !== 'plain') { out.push({ text: m.text, color: STORY_TONE[m.tone] }); continue }
    for (const p of pointerSpans(m.text)) {
      if (p.path !== undefined) { out.push({ text: p.text, color: C.link }); continue }
      let last = 0
      for (const x of p.text.matchAll(STORY_ID)) {
        if ((x.index ?? 0) > last) out.push({ text: p.text.slice(last, x.index) })
        out.push({ text: x[0], color: C.link })
        last = (x.index ?? 0) + x[0].length
      }
      if (last < p.text.length) out.push({ text: p.text.slice(last) })
    }
  }
  return out
}

/** A pointer `path[:line]` as an editor link, or null when it does not read as one. */
const ptrOf = (raw: string) => {
  const sp = pointerSpans(raw.trim())
  const p = sp.length === 1 ? sp[0] : undefined
  return p?.path !== undefined ? { path: p.path, line: p.line, text: raw.trim() } : null
}

/** One story row (or one plain line) as one element of exactly the rows it counts. */
const storyRowOf = (a: Api, r: MdRow, w: number, touched: Record<string, FlightTouched | null> = {}) => {
  const { Box, Text, Code } = a.els
  const Cel = Cell(a.els)
  const W = num(a.data('width')) ?? 0
  const seq = a.ctx.seq ?? { n: 0 }
  const ptrLink = (p: { path: string; line?: number; text: string }) => linkOf(a, `story-ptr-${pathKey(p.path)}-${p.line ?? 0}-${seq.n++}`, p.path, p.line, p.text)
  const spansEl = (t: string) => storySpans(t).map(sp => <Text color={sp.color}>{sp.text}</Text>)
  const touchedOf = (path: string) => touched[pathKey(path)] ?? null
  const pW = Math.min(36, Math.floor(w * 0.34)), wW = Math.floor((w - 2 - pW) * 0.45)
  /** A grid row; a path column's cell is a link (the editor at its line), shown clipped from the left. */
  const cells = (cs: string[], cols: TableCol[], head: boolean, raw?: string[]) => (
    <Box flexDirection="row">
      {cols.map((col, j) => {
        const full = raw?.[col.i]?.replace(/`/g, '').trim() ?? ''
        const at = /^(.*?):(\d+)$/.exec(full)
        return (
          <Box width={col.w + (j < cols.length - 1 ? 2 : 0)} flexShrink={0} overflow="hidden">
            {!head && col.path && full ? linkOf(a, `story-cell-${pathKey(full)}-${j}`, at?.[1] ?? full, at ? Number(at[2]) : undefined, cs[j] ?? '') as never
              : <Text color={head ? C.dim : undefined} wrap="truncate-end">{cs[j] ?? ''}</Text>}
          </Box>
        )
      })}
    </Box>
  )
  switch (r.kind) {
    case 'one': return oneOf(a.els, r.text, r.color)
    case 'text': {
      if (r.tone || r.head) return <Text bold={!!r.head} color={r.tone ?? (r.head ? C.dim : undefined)} wrap="truncate-end">{r.text}</Text>
      // A trailing `(path:line)` is a link to the editor; the rest of the line stays prose.
      const tail = /^(.*\S)\s*\(([^()\s]+)\)\s*$/.exec(r.text)
      const p = tail ? ptrOf(tail[2] ?? '') : null
      if (!tail || !p) return <Text wrap="truncate-end">{spansEl(r.text)}</Text>
      return (
        <Box flexDirection="row">
          <Box flexShrink={1} overflow="hidden"><Text wrap="truncate-end">{spansEl(tail[1] ?? '')}</Text></Box>
          <Box flexShrink={0} flexDirection="row"><Text color={C.faint}> (</Text>{ptrLink(p) as never}<Text color={C.faint}>)</Text></Box>
        </Box>
      )
    }
    case 'qa': {
      const qW = Math.max(10, Math.floor((w - 3) / 2))
      const p = r.ptr ? ptrOf(r.ptr) : null
      return (
        <Box flexDirection="row">
          <Cel w={qW}><Text wrap="truncate-end"><Text color={C.dim}>Q </Text>{r.q}</Text></Cel>
          <Box flexShrink={0}><Text color={C.faint}> → </Text></Box>
          <Box flexGrow={1} flexShrink={1} overflow="hidden"><Text wrap="truncate-end">{spansEl(r.a)}{r.ptr && !p ? <Text color={C.dim}> ({r.ptr})</Text> : null}</Text></Box>
          {p ? <Box flexShrink={0} flexDirection="row"><Text color={C.faint}> (</Text>{ptrLink(p) as never}<Text color={C.faint}>)</Text></Box> : null}
        </Box>
      )
    }
    case 'thead': return cells(r.cells, r.cols, true)
    case 'trow': return cells(r.cells, r.cols, false, r.raw)
    case 'code': return <Code source={r.lines.join('\n')} {...(r.lang ? { language: r.lang } : {})} wrap="truncate-end" />
    case 'art': return <Text wrap="truncate-end">{r.text}</Text>
    case 'note': return <Text color={r.faint ? C.faint : C.dim} wrap="truncate-end">{r.text}</Text>
    case 'fhead': return r.narrow
      ? <Box flexDirection="row"><Cel w={2}><Text> </Text></Cel><Box flexGrow={1}><Text color={C.dim}>file</Text></Box><Cel w={12}><Text color={C.dim}>+/-</Text></Cel></Box>
      : <Box flexDirection="row"><Cel w={2}><Text> </Text></Cel><Cel w={pW}><Text color={C.dim}>file</Text></Cel><Cel w={wW}><Text color={C.dim}>what</Text></Cel><Box flexGrow={1}><Text color={C.dim}>why</Text></Box></Box>
    case 'file': {
      const f = r.file
      const label = f.line ? `${f.path}:${f.line}` : f.path
      const mark = f.planned ? <Text>◆</Text> : <Text color={C.amber}>◇</Text>
      if (r.narrow) {
        const t = touchedOf(f.path)
        return (
          <Box flexDirection="row">
            <Cel w={2}>{mark}</Cel>
            <Box flexGrow={1} flexShrink={1} overflow="hidden">{linkOf(a, `story-n-${pathKey(f.path)}`, f.path, f.line, clipLeft(f.path, w - 16)) as never}</Box>
            <Cel w={12}>{diffCellOf(a, 'story-', t, t?.path ?? f.path)}</Cel>
          </Box>
        )
      }
      return (
        <Box flexDirection="row">
          <Cel w={2}>{mark}</Cel>
          <Cel w={pW}><Box overflow="hidden">{linkOf(a, `story-${pathKey(label)}`, f.path, f.line, clipLeft(label, pW - 1)) as never}</Box></Cel>
          <Cel w={wW}><Text wrap="truncate-end">{plainMd(f.what) || ' '}</Text></Cel>
          <Box flexGrow={1} flexShrink={1}><Text color={C.dim} wrap="truncate-end">{plainMd(f.why) || ' '}</Text></Box>
        </Box>
      )
    }
    case 'pair': {
      const colW = Math.floor((W - 3) / 2)
      const cel = (x: { text: string; tone?: string; head?: boolean }) => <Text bold={!!x.head} color={x.head ? C.dim : x.tone} wrap="truncate-end">{x.text || ' '}</Text>
      return <Box flexDirection="row"><Cel w={colW}>{cel(r.left)}</Cel><Text color={C.faint}> │ </Text><Box flexGrow={1} flexShrink={1}>{cel(r.right)}</Box></Box>
    }
  }
}
const mdRows = (v: Record<string, unknown>) => (Array.isArray(v.rows) ? (v.rows as MdRow[]) : [])

/**
 * Section: one titled block of evidence. `block`: 0.11.0's Sec, or, folded, its one `TITLE  gist ›` row (`fold-<key>`);
 * `story`: a debrief section, its label in the gutter (≥110) or its head row
 * above it, folded to `LABEL  gist ›` (`story-<label>`), its head a fold button once the reader pinned it.
 */
const Section: Adapter = (c, a) => {
  const { Box, Text, Button } = a.els
  const Cel = Cell(a.els)
  const v = a.view(c)
  const folded = a.get(c.folded) === true
  const key = str(v.key)
  if (v.form !== 'story') {
    if (folded) {
      return (
        <Button key={str(v.btn)} plain onPress={() => a.ctx.unfold?.(`block:${key}`)}>
          <Text wrap="truncate-end"><Text bold color={C.dim}>{str(v.title)}</Text><Text color={C.dim}>  {str(v.foldText)} ›</Text></Text>
        </Button>
      )
    }
    return secOf(a.els, str(v.title), typeof v.count === 'string' ? v.count : null, rowsOfKids(c, a))
  }
  const W = num(v.width) ?? 0
  const gist = str(v.gist)
  const btnKey = str(v.btn)
  const shown = str(v.shown), short = str(v.short)
  const unfold = () => a.ctx.unfold?.(key)
  const fold = () => a.ctx.fold?.(key)
  if (folded) {
    return v.wide === true ? (
      <Button key={btnKey} plain onPress={unfold}>
        <Text wrap="truncate-end"><Text bold color={C.dim}>{(shown.length >= DEBRIEF_GUTTER - 1 ? short : shown).padEnd(DEBRIEF_GUTTER)}</Text><Text>{gist}</Text><Text color={C.dim}> ›</Text></Text>
      </Button>
    ) : (
      <Button key={btnKey} plain onPress={unfold}>
        <Text wrap="truncate-end"><Text bold color={C.dim}>{short.padEnd(14)}</Text><Text>{clip(gist, W - 18).padEnd(W - 18)}</Text><Text color={C.dim}> ›</Text></Text>
      </Button>
    )
  }
  const els = rowsOfKids(c, a)
  if (v.wide !== true) {
    const headGist = str(v.headGist) // unfolded, the rows say it; the files keep their count up here
    return (
      <Box flexDirection="column">
        {v.openHeight === true // IN ONE BREATH is the one section at open: folding it would do nothing, so no ×
          ? <Text wrap="truncate-end"><Text bold color={C.dim}>{short.padEnd(14)}</Text><Text>{clip(headGist, W - 18)}</Text></Text>
          : (
            <Button key={btnKey} plain onPress={fold}>
              <Text wrap="truncate-end"><Text bold color={C.dim}>{short.padEnd(14)}</Text><Text>{clip(headGist, W - 18).padEnd(W - 18)}</Text><Text color={C.dim}> ×</Text></Text>
            </Button>
          )}
        <Box flexDirection="column" paddingLeft={2}>{els as never}</Box>
      </Box>
    )
  }
  if (v.pair === true) return <Box flexDirection="column">{els as never}</Box>
  // The label in the gutter: a button only where pressing it does something (it folds a section you unfolded).
  const head = v.pinned === true
    ? <Button key={btnKey} plain onPress={fold}><Text bold color={C.dim}>{shown}</Text></Button>
    : <Text bold color={C.dim}>{shown}</Text>
  if (v.long === true) return <Box flexDirection="column">{head}<Box flexDirection="column" paddingLeft={DEBRIEF_GUTTER}>{els as never}</Box></Box>
  const [first, ...rest] = els
  return (
    <Box flexDirection="column">
      <Box flexDirection="row"><Cel w={DEBRIEF_GUTTER}>{head}</Cel><Box flexDirection="column" flexGrow={1} flexShrink={1}>{(first ?? <Text> </Text>) as never}</Box></Box>
      {rest.length ? <Box flexDirection="column" paddingLeft={DEBRIEF_GUTTER}>{rest as never}</Box> : null}
    </Box>
  )
}

/** Markdown: prose as the builder wrapped it, one element per row (a story section's text, a table, CLAUDE FOUND). */
const Markdown: Adapter = (c, a) => { const v = a.view(c); return mdRows(v).map(r => storyRowOf(a, r, num(v.w) ?? 0)) }

/** DiagramBlock: a story fence as scan()'s cached mermaid-ascii drawing, else its source (`Code`). Never runs mermaid-ascii. */
const DiagramBlock: Adapter = (c, a) => { const v = a.view(c); return mdRows(v).map(r => storyRowOf(a, r, num(v.w) ?? 0)) }

/** Checklist: acceptance criteria, consequences (`check`: glyph · n · text) and TASKS (`tasks`: rail · task · title). */
const Checklist: Adapter = (c, a) => {
  const { Box, Text, Button } = a.els
  const Cel = Cell(a.els)
  const v = a.view(c)
  const note = v.note as Line | null
  const head = note ? [oneOf(a.els, note.text, note.color)] : []
  if (v.form === 'tasks') {
    return [...head, ...(Array.isArray(v.rows) ? (v.rows as TaskRow[]) : []).map(r => (
      <Box flexDirection="row">
        <Cel w={7}>{faintOf(a.els, r.rail)}</Cel>
        <Cel w={10}><Button key={`task-${r.id}`} plain onPress={() => a.ctx.openDoc?.(r.path, r.id)}><Text color={r.tone}>{r.id}</Text></Button></Cel>
        <Box flexGrow={1}><Text wrap="truncate-end">{r.title}</Text></Box>
      </Box>
    ))]
  }
  const glyphs = v.glyphs !== false
  return [...head, ...(Array.isArray(v.rows) ? (v.rows as CheckRow[]) : []).map(r => (
    glyphs ? (
      <Box flexDirection="row">
        <Cel w={2}>{r.glyph ? <Text color={r.glyph.tone}>{r.glyph.g}</Text> : <Text> </Text>}</Cel><Cel w={3}>{r.n === null ? <Text> </Text> : faintOf(a.els, r.n)}</Cel>
        <Box flexGrow={1}>{oneOf(a.els, r.text, r.color)}</Box>
      </Box>
    ) : (
      <Box flexDirection="row"><Cel w={3}>{r.n === null ? <Text> </Text> : faintOf(a.els, r.n)}</Cel><Box flexGrow={1}>{oneOf(a.els, r.text, r.color)}</Box></Box>
    )
  ))]
}

/** KeyValue: field rows, the key in its own column on a field's first line (BEHAVIOUR's today / after); a note's cut one, its `… n more rows` line. */
const KeyValue: Adapter = (c, a) => {
  const { Box, Text } = a.els
  const Cel = Cell(a.els)
  const v = a.view(c)
  const kw = num(v.keyW) ?? 7
  const more = v.more as Line | null | undefined
  return [...(Array.isArray(v.pairs) ? (v.pairs as { key: string; value: string }[]) : []).map(p => (
    <Box flexDirection="row"><Cel w={kw}>{p.key ? faintOf(a.els, p.key) : <Text> </Text>}</Cel><Box flexGrow={1}>{oneOf(a.els, p.value)}</Box></Box>
  )), ...(more ? [oneOf(a.els, more.text, more.color)] : [])]
}

/**
 * DiffStat: files touched. `files` (implement's FILES): ◉ · path · a dot per task · the diff; `stat` (ship's DIFFSTAT):
 * path · changed lines · a +/- bar that opens the diff; `story` (WHAT CHANGED): the debrief's own file rows.
 */
const DiffStat: Adapter = (c, a) => {
  const { Box, Text, Button } = a.els
  const Cel = Cell(a.els)
  const v = a.view(c)
  if (v.form === 'story') return mdRows(v).map(r => storyRowOf(a, r, num(v.w) ?? 0, (v.touched ?? {}) as Record<string, FlightTouched | null>))
  const faint = (s: string) => faintOf(a.els, s)
  if (v.form === 'stat') {
    const barW = num(v.barW) ?? 8
    return [...linesOf(a, v.pre), ...(Array.isArray(v.rows) ? (v.rows as StatRow[]) : []).map(r => (
      <Box flexDirection="row">
        <Box flexGrow={1} overflow="hidden">{linkOf(a, `stat-${pathKey(r.path)}`, r.path, undefined, r.label) as never}</Box>
        <Cel w={6}>{faint(String(r.n))}</Cel>
        <Cel w={barW}><Button key={`bar-${pathKey(r.path)}`} plain onPress={() => a.ctx.openDiff?.(r.path)}><Text><Text color={C.ok}>{'+'.repeat(r.p)}</Text><Text color={C.red}>{'-'.repeat(r.t - r.p)}</Text></Text></Button></Cel>
      </Box>
    ))]
  }
  const cols = (Array.isArray(v.cols) ? v.cols : []) as string[]
  const room = num(v.room) ?? 0
  return [
    ...linesOf(a, v.pre),
    v.header === true ? (
      <Box flexDirection="row">
        <Cel w={3}><Text> </Text></Cel>
        <Box flexGrow={1}>{faint('file')}</Box>
        {cols.map(t => <Cel w={4}>{faint(t)}</Cel>)}
        <Cel w={12}>{faint('diff')}</Cel>
      </Box>
    ) : null,
    ...(Array.isArray(v.rows) ? (v.rows as FileRow[]) : []).map(r => (
      <Box flexDirection="row">
        <Cel w={3}>{viewedMarkOf(a, '', r.path, r.seen)}</Cel>
        {pathCellOf(a, 'files-', r.path, room)}
        {r.on.map(on => <Cel w={4}><Text color={on ? C.link : C.faint}>{on ? '●' : '·'}</Text></Cel>)}
        <Cel w={12}>{diffCellOf(a, '', r.touched, r.path)}</Cel>
      </Box>
    )),
    typeof v.legend === 'string' ? <Text color={C.faint} wrap="truncate-end">{v.legend}</Text> : null,
  ].filter(x => x !== null)
}

/** PlanVsActual: one row per file the plan names or the tree changed — its mark, path, planned / surprise / not touched, diff. */
const PlanVsActual: Adapter = (c, a) => {
  const { Box, Text } = a.els
  const Cel = Cell(a.els)
  const v = a.view(c)
  const faint = (s: string) => faintOf(a.els, s)
  return [
    ...linesOf(a, v.pre),
    v.header === true
      ? <Box flexDirection="row"><Cel w={3}><Text> </Text></Cel><Box flexGrow={1}>{faint('file')}</Box><Cel w={12}>{faint('plan')}</Cel><Cel w={12}>{faint('diff')}</Cel></Box>
      : null,
    ...(Array.isArray(v.rows) ? (v.rows as PlanCell[]) : []).map(r => (
      <Box flexDirection="row">
        <Cel w={3}>{r.seen ? viewedMarkOf(a, 'plan-', r.path, r.seen) : faint(' ')}</Cel>
        {pathCellOf(a, 'plan-', r.path, num(v.room) ?? 0)}
        <Cel w={12}><Text color={r.color}>{r.word}</Text></Cel>
        <Cel w={12}>{diffCellOf(a, 'plan-', r.touched, r.path)}</Cel>
      </Box>
    )),
  ].filter(x => x !== null)
}

/**
 * FindingsGrid: id · severity · where (a link) · the finding and any split · `[pick ▾]`; narrow, the text under its row.
 * Then the compose row from the picks (ADR-005: the grid owns it): `send “…”` and `edit first`.
 */
const FindingsGrid: Adapter = (c, a) => {
  const { Box, Text, Button } = a.els
  const Cel = Cell(a.els)
  const v = a.view(c)
  const faint = (s: string) => faintOf(a.els, s)
  const wW = num(v.wW) ?? 0
  const rowsOut = (f: FindingRow): unknown[] => {
    const where = f.where ? linkOf(a, f.where.key, f.where.path, f.where.line, f.where.label) : faint('—')
    const pickBtn = (
      <Button key={`pick-${f.id}`} plain onPress={() => a.ctx.setPick?.(f.id, f.picked)}>
        <Text color={C.faint}>[</Text><Text color={f.pick.color}>{f.pick.label} ▾</Text><Text color={C.faint}>]</Text>
      </Button>
    )
    const textRow = (x: { t: string; tone?: string }) => oneOf(a.els, x.t, x.tone)
    if (v.narrow === true) {
      return [
        <Box flexDirection="row">
          <Cel w={4}><Text color={f.sevTone}>{f.id}</Text></Cel>
          <Cel w={8}>{faint(f.sev)}</Cel>
          <Box flexGrow={1} overflow="hidden">{where as never}</Box>
          <Cel w={10}>{pickBtn}</Cel>
        </Box>,
        ...f.lines.map(x => <Box paddingLeft={12}>{textRow(x)}</Box>),
      ]
    }
    const [first, ...rest] = f.lines
    return [
      <Box flexDirection="row">
        <Cel w={5}><Text color={f.sevTone}>{f.id}</Text></Cel>
        <Cel w={9}>{faint(f.sev)}</Cel>
        <Cel w={wW}>{where}</Cel>
        <Box flexGrow={1} flexShrink={1} overflow="hidden">{first ? textRow(first) : <Text> </Text>}</Box>
        <Cel w={11}><Box paddingLeft={1}>{pickBtn}</Box></Cel>
      </Box>,
      ...rest.map(x => <Box paddingLeft={5 + 9 + wW}>{textRow(x)}</Box>),
    ]
  }
  const compose = v.compose as { reply: string; label: string; dim: boolean; hotkey: string } | null
  return [
    ...linesOf(a, v.pre),
    v.header === true ? (
      <Box flexDirection="row">
        <Cel w={5}>{faint('id')}</Cel><Cel w={9}>{faint('sev')}</Cel><Cel w={wW}>{faint('where')}</Cel>
        <Box flexGrow={1}>{faint('finding · disagreement')}</Box><Cel w={11}><Box paddingLeft={1}>{faint('pick')}</Box></Cel>
      </Box>
    ) : null,
    ...(Array.isArray(v.rows) ? (v.rows as FindingRow[]) : []).flatMap(rowsOut),
    compose ? (
      <Box flexDirection="row" marginTop={1}>
        <Button key="compose" plain hotkey={compose.hotkey} label={compose.label} dimColor={compose.dim}
          onPress={() => a.ctx.compose?.(compose.reply)} />
        <Text>  </Text>
        <Button key="compose-edit" plain dimColor label="edit first" onPress={() => a.ctx.composeEdit?.(compose.reply)} />
      </Box>
    ) : null,
  ].filter(x => x !== null)
}

/** AgentCard, compact (SO FAR): the spinner, the lane's number, the agent and its task, how long, what it is doing. */
const AgentCard: Adapter = (c, a) => {
  const { Text } = a.els
  const l = a.view(c) as unknown as LaneCard
  const no = l.num
  return (
    <Text wrap="truncate-end"><Text color={C.link}>{l.spin}</Text> {no ? <Text dimColor={no.dropped}>#{no.n} </Text> : null}{l.agent}{l.task ? ` · ${l.task}` : ''} <Text color={C.faint}>· {l.clock} ·</Text> {l.doing}</Text>
  )
}

/** Note (an aside's): the model's text, as the builder wrapped it, one row each. */
const Note: Adapter = (c, a) => linesOf(a, a.view(c).rows)

/** Callout (an aside's): its tone's glyph, its text as wrapped, then its children (a FileLink at least) two columns in. */
const Callout: Adapter = (c, a) => {
  const { Box, Text } = a.els
  const v = a.view(c)
  const glyph = (v.glyph ?? { text: '•' }) as Line
  return [
    <Box flexDirection="row">
      <Box width={2} flexShrink={0}><Text color={glyph.color}>{glyph.text}</Text></Box>
      <Box flexDirection="column" flexGrow={1} flexShrink={1}>{linesOf(a, v.rows) as never}</Box>
    </Box>,
    <Box flexDirection="column" paddingLeft={2}>{rowsOfKids(c, a) as never}</Box>,
  ]
}

/** FileLink: a path that opens the editor at its line, through ctx.ref exactly as 0.11.0 drew one (no viewed mark). */
const FileLink: Adapter = (c, a) => {
  const path = str(a.get(c.path))
  if (!path) return null
  const line = num(a.get(c.line)) ?? undefined
  const label = typeof a.get(c.label) === 'string' ? str(a.get(c.label)) : undefined
  return linkOf(a, c.id, path, line, label)
}

// ---------- the gate (REQ-004 TASK-008): 0.11.0's gateLine, phasePage's frame and gateCard, their JSX moved here unchanged ----------

/** A list of child ids, drawn and laid end to end. */
const drawIds = (a: Api, ids: unknown) => (Array.isArray(ids) ? ids : [])
  .flatMap(id => { const d = typeof id === 'string' ? a.draw(id) : null; return Array.isArray(d) ? d : [d] })
  .filter(x => x !== null && x !== undefined && x !== false && x !== '')

/**
 * GateCard: the phase page. The GATE line first (awaiting, sent, cleared, in progress or not reached; the floor rule's
 * word ends it), then its evidence, then at the open gate the rule and the card: the summary, the options (GateOption),
 * the recommended one's consequence, the standard-options note and `[ ⟳ compact first ]`; or, once a reply is on its
 * way, the line that says so. The story's head rows and the `⤢ …` row stay the page's own (ctx.chrome).
 */
const GateCard: Adapter = (c, a) => {
  const { Box, Text, Button } = a.els
  const v = a.view(c)
  const l = v.line as GateLineView
  const tail = str(v.tail)
  const line = (
    <Text wrap="truncate-end"><Text bold>GATE</Text> <Text color={l.color}>{l.glyph}</Text> <Text color={l.current ? undefined : C.dim}>{l.text}</Text>{tail ? <Text color={C.amber}>{tail}</Text> : null}</Text>
  )
  if (typeof v.note === 'string') {
    return (
      <Box flexDirection="column">
        {line}
        <Box marginTop={1} paddingLeft={2}><Text dimColor>{v.note}</Text></Box>
      </Box>
    )
  }
  const evidence = Array.isArray(c.evidence) ? c.evidence : []
  const topAt = num(v.topAt) ?? 0
  const one = (s: unknown, color?: string) => oneOf(a.els, s, color)
  const card = v.card as CardDraw | null
  const cardEl = (() => {
    if (!card) return null
    const optionEls = drawIds(a, c.options)
    const k = card.compact
    const compactRow = k ? (
      <Box flexDirection="row">
        <Box flexShrink={0}>
          <Button key="compact-first" plain dimColor={k.dim} onPress={() => a.ctx.toggleCompactFirst?.()}>
            <Text color={C.faint}>[</Text><Text color={k.on ? C.v : undefined}>⟳ compact first</Text><Text color={C.faint}>]</Text>
          </Button>
        </Box>
        <Box flexShrink={1} overflow="hidden">
          <Text color={C.dim} wrap="truncate-end">
            {'  '}{k.pct !== null ? <Text>context <Text color={k.hot ? C.amber : undefined}>{Math.round(k.pct)}%</Text> · </Text> : null}
            {k.suggest ? 'compacting first is suggested; ' : ''}compacting keeps the gate decision and open finding IDs{k.busy ? ' · Claude is working' : ''}
          </Text>
        </Box>
      </Box>
    ) : null
    return (
      <Box flexDirection="column" paddingLeft={2}>
        {card.summary.map(r => one(r.text, r.color)) as never}
        {v.empty === true ? one('no options captured — reply in the prompt (approve · revise <what> · abort)', C.dim)
          : card.stacked ? <Box flexDirection="column">{optionEls as never}</Box> : <Box flexDirection="row" flexWrap="wrap">{optionEls as never}</Box>}
        {card.cons ? <Text color={C.dim} wrap="truncate-end"><Text color={C.faint}>{card.cons.key}→</Text> {card.cons.text}</Text> : null}
        {card.standard ? one('the phase’s standard options — this gate’s marker lists none', C.dim) : null}
        {compactRow}
      </Box>
    )
  })()
  // The model's note (REQ-004 TASK-009): after the evidence, before the rule and the options, under a dim label; or,
  // refused for its size, one dim line that says so. Its rows come from its own surface (ctx.chrome('aside')).
  const aside = v.aside && typeof v.aside === 'object' ? (v.aside as { dropped?: unknown; notice?: unknown }) : null
  const dropped = num(aside?.dropped) ?? 0
  const asideEl = !aside ? null : typeof aside.notice === 'string' ? (
    <Box key="aside" marginTop={1}>{one(aside.notice, C.dim)}</Box>
  ) : (
    <Box key="aside" flexDirection="column" marginTop={1}>
      <Text wrap="truncate-end"><Text color={C.dim}>Claude's note</Text>{dropped > 0 ? <Text color={C.dim}>{` · ${dropped} dropped`}</Text> : null}</Text>
      <Box flexDirection="column" paddingLeft={2}>{a.ctx.chrome?.('aside') as never}</Box>
    </Box>
  )
  return (
    <Box flexDirection="column">
      {line}
      {drawIds(a, evidence.slice(0, topAt)) as never}
      {a.ctx.chrome?.('top') as never}
      {drawIds(a, evidence.slice(topAt)) as never}
      {a.ctx.chrome?.('open') as never}
      {asideEl}
      {v.gate === true ? ruleOf(a.els, num(a.data('width')) ?? 0) : null}
      {v.sent === true ? <Box paddingLeft={2}>{one('Sent to Claude. The flightdeck reopens at the next gate for this REQ.', C.dim)}</Box> : cardEl as never}
    </Box>
  )
}

/**
 * GateOption: one of the gate's options, `fix all (recommended)` in the accent; stacked (below 110 columns), its
 * consequence beside it. Its letter is the surface's `hotkey` (OPTION_KEYS, only while the gate's page is on screen);
 * pressed, `gate.choose` with its index: ctx.choose, 0.11.0's choose unchanged. An option that takes an argument fills
 * the prompt with its head instead of sending (choose decides, from the option itself).
 */
const GateOption: Adapter = (c, a) => {
  const { Box, Text, Button } = a.els
  const v = a.view(c)
  const hotkey = typeof c.hotkey === 'string' ? c.hotkey : undefined
  const recommended = c.recommended === true
  const consequence = str(a.get(c.consequence))
  const ev = (c.action as { event?: { name?: unknown; context?: { index?: unknown } } } | undefined)?.event
  const index = num(a.get(ev?.context?.index))
  const press = () => { if (ev?.name === 'gate.choose' && index !== null) a.ctx.choose?.(index) }
  const btn = (
    <Button key={str(v.key)} plain {...(hotkey ? { hotkey } : {})} dimColor={v.dim === true} onPress={press}>
      <Text color={recommended ? C.v : undefined} wrap="truncate-end">{`${str(a.get(c.label))}${recommended ? ' (recommended)' : ''}`}{v.stacked === true && consequence ? <Text color={C.dim}>  → {consequence}</Text> : null}</Text>
    </Button>
  )
  return v.stacked === true ? btn : <Box marginRight={2} flexShrink={0}>{btn}</Box>
}

/** The adapters, by catalog component name. A Map, so no name reaches a prototype (L-REQ-003-7). */
export const ADAPTERS: ReadonlyMap<string, Adapter> = new Map([
  ['Band', Band], ['StatusLine', StatusLine], ['ContextMeter', ContextMeter], ['ReqStrip', ReqStrip], ['PhaseStrip', PhaseStrip],
  ['Section', Section], ['Markdown', Markdown], ['Checklist', Checklist], ['DiffStat', DiffStat], ['FindingsGrid', FindingsGrid],
  ['PlanVsActual', PlanVsActual], ['KeyValue', KeyValue], ['FileLink', FileLink], ['AgentCard', AgentCard], ['DiagramBlock', DiagramBlock],
  ['GateCard', GateCard], ['GateOption', GateOption], ['Note', Note], ['Callout', Callout],
])

/** What mapSurface drew: the root's elements, as a list of rows, and the components it had no adapter for. */
export type Mapped = { nodes: unknown[]; unknown: string[] }

/**
 * Draws a surface from its `root` component, or from `roots` in order (the phase page draws its SO FAR, story and
 * evidence apart, between rows register.tsx still draws). A component this mapper has no adapter for draws nothing and is counted
 * by name in `unknown`, wherever it sits; so is a child id the surface does not hold. A child loop draws nothing past
 * the repeat.
 */
export function mapSurface(surface: A2Surface | undefined, els: Els, ctx: MapCtx, roots: readonly string[] = ['root']): Mapped {
  const unknown: string[] = []
  if (!surface) return { nodes: [], unknown }
  for (const comp of surface.components.values()) if (!ADAPTERS.has(comp.component)) unknown.push(comp.component)
  const drawing = new Set<string>()
  const draw = (id: string): unknown => {
    const comp = surface.components.get(id)
    if (!comp) { unknown.push(id); return null }
    const adapter = ADAPTERS.get(comp.component)
    if (!adapter || drawing.has(id)) return null
    drawing.add(id)
    try { return adapter(comp, api) } finally { drawing.delete(id) }
  }
  const api: Api = {
    els, ctx, surface, draw,
    get: v => resolveValue(v, surface.data),
    data: key => (Object.hasOwn(surface.data, key) ? surface.data[key] : undefined),
    kids: (c, name) => (Array.isArray(c.children) ? c.children : []).filter((id): id is string => typeof id === 'string' && surface.components.get(id)?.component === name),
    view: c => {
      const all = Object.hasOwn(surface.data, 'v') ? surface.data.v : null
      const v = all && typeof all === 'object' && Object.hasOwn(all, c.id) ? (all as Record<string, unknown>)[c.id] : null
      return v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
    },
  }
  const nodes: unknown[] = []
  for (const id of roots) {
    const root = draw(id)
    if (root === null || root === undefined) continue
    if (Array.isArray(root)) nodes.push(...root)
    else nodes.push(root)
  }
  return { nodes, unknown }
}
