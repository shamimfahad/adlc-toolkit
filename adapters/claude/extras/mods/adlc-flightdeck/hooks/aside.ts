// The aside rules: what of a model-written `<REQ>/ui/aside.json` may be drawn at the open gate,
// and why. A pure copy of the checks `scripts/adlc-ui.mjs` makes when it writes the file
// (checkSurface, pathProblem, gateOf), re-applied at read time because the file sits on disk
// where anything can edit it. The mod may be stricter than the CLI, never looser:
// tests/hooks/flightdeck-aside-parity.test.mjs (repo root) runs both over one corpus.
//
// NO IMPORTS, not even `import type`: Node 24 imports this file for the parity test by
// stripping its types, and it cannot resolve the mod's extensionless sibling imports
// (REQ-004 ADV-002). So `normPath` (evidence.ts) and the `{"@path"}` lookup are private
// copies here; tests/aside.test.tsx holds `normPath` equal to evidence.ts's.

// ---------- the rule book (the parity test compares these with the catalog) ----------

/** The catalog this mod draws; an aside naming another is refused. */
export const CATALOG_ID = 'https://github.com/shamimfahad/adlc-toolkit/blob/main/core/ui/adlc-catalog.v1.json'
/** Surface id prefix of an aside (catalog adlc_ownership.model `aside:*`). */
export const ASIDE_PREFIX = 'aside:'
/** Catalog metadata.extensions.adlc_budgets. */
export const BUDGETS = { asideComponentsMax: 12, asideBytesMax: 4096 } as const
/** The one function an aside may call (fixed in adlc-ui.mjs, not in the catalog). */
export const ASIDE_FUNCTION = 'openFile'

type Kind = 'string' | 'line' | 'path' | 'value' | 'tone' | 'children' | 'action'
type Spec = { props: Record<string, Kind>; required: string[] }

/**
 * The components marked `adlc_modelAllowed: true` in the catalog, with their props and required
 * lists. Values are narrower than the catalog's: a literal or a `{"@path"}` binding, never a
 * `{"@call"}`; children a plain id list, never a template; an action only `openFile`.
 */
export const ALLOWED: Record<string, Spec> = {
  FileLink: { props: { path: 'path', line: 'line', label: 'string', action: 'action' }, required: ['path'] },
  DiagramBlock: { props: { mermaid: 'string', caption: 'string' }, required: ['mermaid'] },
  KeyValue: { props: { pairs: 'value' }, required: ['pairs'] },
  Callout: { props: { tone: 'tone', text: 'string', children: 'children' }, required: ['text', 'children'] },
  Note: { props: { text: 'string' }, required: ['text'] },
}
const TONES = ['info', 'warn', 'risk']
/** A2UI ComponentCommon props every component may carry (the mapper ignores them). */
const ENVELOPE = ['id', 'component', '@catalogId', '@accessibility', '@metadata']

// ---------- types ----------

/** What the scan stores per REQ: the file's text, or only its size when it was over budget. */
export type AsideAtom = { text: string; mtime: number } | { oversize: number; mtime: number }
export type AsideComponent = { id: string; component: string; [prop: string]: unknown }
/** A surface that passed: every binding resolved to a checked literal, every child present. */
export type AsideSurface = {
  id: string
  catalogId: string
  root: 'root'
  components: Record<string, AsideComponent>
  data: Record<string, unknown>
}
export type AsideReason =
  | 'none' | 'ok' | 'oversize' | 'stale' | 'parse' | 'shape' | 'surface' | 'catalog' | 'gate' | 'budget' | 'root' | 'cycle'
export type AsideResult = { surface: AsideSurface | null; notice: string | null; dropped: number; reason: AsideReason }
export type AsideContext = {
  reqId: string
  /** The open marker's raw text (null when there is none). */
  marker: string | null
  /** The marker's mtime, ms since the epoch. */
  markerAt: number
  catalogId?: string
}

// ---------- helpers ----------

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)
const has = (o: unknown, k: string) => o !== null && typeof o === 'object' && Object.hasOwn(o as object, k)
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Copy of evidence.ts `normPath` — the normalisation the opener applies before it opens a path. */
export const normPath = (p: string) => p.replace(/`/g, '').trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '').trim()

/** UTF-8 byte length (a lone surrogate counts as U+FFFD, 3 bytes, as the encoder writes it). */
export function utf8Bytes(s: string): number {
  let n = 0
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4
  }
  return n
}

/** The open gate from the marker's raw text — adlc-ui.mjs `gateOf`'s rule: the first `Phase:` line, case-sensitive. */
export function gateOf(marker: string | null | undefined): string | null {
  if (typeof marker !== 'string') return null
  const m = /^\s*Phase:\s*(\S.*?)\s*$/m.exec(marker)
  return m?.[1] ?? null
}

/** A JSON pointer read that only walks own properties (`__proto__` and `constructor` are just keys). */
function getPath(data: unknown, path: string): unknown {
  const keys = path === '' || path === '/' ? [] : path.replace(/^\//, '').split('/').map(p => p.replace(/~1/g, '/').replace(/~0/g, '~'))
  let cur: unknown = data
  for (const key of keys) {
    if (!has(cur, key)) return undefined
    cur = (cur as Record<string, unknown>)[key]
  }
  return cur
}

const isBinding = (v: unknown): v is { '@path': string } =>
  isObj(v) && Object.keys(v).length === 1 && typeof v['@path'] === 'string'
/** Any key that looks like an A2UI directive (`@call`, `@path`, ...) anywhere inside a value. */
function hasDirective(v: unknown, depth = 0): boolean {
  if (depth > 32) return true
  if (Array.isArray(v)) return v.some(x => hasDirective(x, depth + 1))
  if (isObj(v)) return Object.keys(v).some(k => k.startsWith('@') || hasDirective(v[k], depth + 1))
  return false
}

const BAD = Symbol('bad')
/** A literal stays as it is; a `{"@path"}` binding becomes the data it points at; anything else with an `@` key is BAD. */
function resolve(v: unknown, data: unknown): unknown {
  if (isBinding(v)) return getPath(data, v['@path'])
  if (hasDirective(v)) return BAD
  return v
}

// ---------- paths ----------

/** Copy of adlc-ui.mjs `pathProblem` (366-380): why a path is not repo-relative, or null. */
export function pathProblem(p: unknown): string | null {
  if (typeof p !== 'string' || !p) return 'not a file path'
  if (p !== p.trim()) return 'starts or ends with whitespace'
  if (/\p{Cc}/u.test(p)) return 'holds a control character'
  if (/\p{Cf}/u.test(p)) return 'holds an invisible format or text-direction character'
  if (p.includes('%')) return 'holds a %, which may hide an encoded character'
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(p)) return 'has a scheme or drive letter'
  if (p.startsWith('/') || p.startsWith('\\') || p.startsWith('~')) return 'is absolute'
  if (p.split(/[\\/]/).some(seg => seg.trim() === '..')) return 'climbs out with ".."'
  return null
}

/**
 * The mod's path rule, stricter than the CLI's (ADV-001): any backtick is refused, then the raw
 * string is checked, then the string the opener would actually use (normPath strips backticks,
 * so "`..`/`..`/etc/hosts" passes a raw-only check and opens outside the repo).
 */
export function asidePathProblem(p: unknown): string | null {
  if (typeof p === 'string' && p.includes('`')) return 'holds a backtick'
  const raw = pathProblem(p)
  if (raw) return raw
  const norm = normPath(p as string)
  if (norm === '' || norm === '.') return 'names no file'
  const again = pathProblem(norm)
  return again ? `${again} once normalised` : null
}

// ---------- components ----------

/** One component checked and cleaned: bindings resolved, every value checked. Null means drop it. */
function cleanComponent(comp: Record<string, unknown>, data: unknown): AsideComponent | null {
  const name = comp.component
  const spec = typeof name === 'string' && has(ALLOWED, name) ? ALLOWED[name] : undefined
  if (typeof name !== 'string' || !spec) return null
  for (const r of spec.required) if (!has(comp, r)) return null
  const out: AsideComponent = { id: comp.id as string, component: name }
  for (const key of Object.keys(comp)) {
    if (ENVELOPE.includes(key)) continue
    const kind = has(spec.props, key) ? spec.props[key] : undefined
    if (!kind) return null
    const value = checkValue(kind, comp[key], data)
    if (value === BAD) return null
    out[key] = value
  }
  // An openFile action must open the file the link names, not some other one.
  if (name === 'FileLink' && has(out, 'action')) {
    const args = (out.action as { functionCall: { args: Record<string, unknown> } }).functionCall.args
    if (normPath(args.path as string) !== normPath(out.path as string)) return null
  }
  return out
}

function checkValue(kind: Kind, raw: unknown, data: unknown): unknown {
  if (kind === 'children') return Array.isArray(raw) && raw.every(x => typeof x === 'string' && x !== '') ? [...raw] : BAD
  if (kind === 'tone') return typeof raw === 'string' && TONES.includes(raw) ? raw : BAD
  if (kind === 'action') return checkAction(raw, data)
  const v = resolve(raw, data)
  if (v === BAD) return BAD
  switch (kind) {
    case 'string': return typeof v === 'string' ? v : BAD
    // A line number reaches `code -g path:line` and the editor link: a whole number from 1, safe (1e300 prints as
    // `1e+300`). The CLI takes any finite number; the mod may be stricter.
    case 'line': return Number.isSafeInteger(v) && (v as number) >= 1 ? v : BAD
    case 'path': return asidePathProblem(v) ? BAD : v
    case 'value': return v === null || v === undefined || hasDirective(v) ? BAD : v
  }
  return BAD
}

/** Exactly `{ functionCall: { "@call": "openFile", args: { path, line? } } }`, path checked. */
function checkAction(raw: unknown, data: unknown): unknown {
  if (!isObj(raw) || Object.keys(raw).length !== 1 || !isObj(raw.functionCall)) return BAD
  const fc = raw.functionCall
  if (Object.keys(fc).some(k => k !== '@call' && k !== 'args') || fc['@call'] !== ASIDE_FUNCTION) return BAD
  const args = fc.args
  if (!isObj(args) || !has(args, 'path') || Object.keys(args).some(k => k !== 'path' && k !== 'line')) return BAD
  const path = checkValue('path', args.path, data)
  if (path === BAD) return BAD
  const clean: Record<string, unknown> = { path }
  if (has(args, 'line')) {
    const line = checkValue('line', args.line, data)
    if (line === BAD) return BAD
    clean.line = line
  }
  return { functionCall: { '@call': ASIDE_FUNCTION, args: clean } }
}

// ---------- the check ----------

/**
 * What may be drawn of one aside at the open gate. Order: size before parse; parse; one v1.0
 * createSurface; surface `aside:<reqId>`; catalog; `adlc_gate` equals the marker's `Phase:`;
 * `adlc_writtenAt` not older than the marker; ≤ 12 components (else a one-line notice); then
 * per component: allowed, props valid, paths repo-relative, actions `openFile` only (dropped and
 * counted); a Callout keeps only with a FileLink child; a missing root or a cycle draws nothing.
 */
export function checkAside(atom: AsideAtom | null | undefined, ctx: AsideContext): AsideResult {
  const none = (reason: AsideReason, notice: string | null = null, dropped = 0): AsideResult => ({ surface: null, notice, dropped, reason })
  if (!isObj(atom)) return none('none')
  const a = atom as Record<string, unknown>
  const markerAt = ctx.markerAt
  const gate = gateOf(ctx.marker)
  if (!gate || !Number.isFinite(markerAt)) return none('gate')
  const fresh = typeof a.mtime === 'number' && a.mtime >= Math.floor(markerAt)
  const text = typeof a.text === 'string' ? a.text : null
  const bytes = text !== null ? utf8Bytes(text) : typeof a.oversize === 'number' ? a.oversize : NaN
  if (!Number.isFinite(bytes)) return none('shape')
  if (text === null || bytes > BUDGETS.asideBytesMax) {
    if (!fresh) return none('stale')
    return none('oversize', `Claude's note is ${bytes} bytes, over the limit of ${BUDGETS.asideBytesMax}, so it is not shown.`)
  }

  let msg: unknown
  try { msg = JSON.parse(text) } catch { return none('parse') }
  if (!isObj(msg) || Object.keys(msg).length !== 2 || msg.version !== '1.0' || !isObj(msg.createSurface)) return none('shape')
  const body = msg.createSurface
  if (body.surfaceId !== `${ASIDE_PREFIX}${ctx.reqId}`) return none('surface')
  if (body.catalogId !== (ctx.catalogId ?? CATALOG_ID)) return none('catalog')
  const ext = isObj(body.metadata) && isObj(body.metadata.extensions) ? body.metadata.extensions : {}
  if (ext.adlc_gate !== gate) return none('gate')
  const writtenAt = typeof ext.adlc_writtenAt === 'string' ? Date.parse(ext.adlc_writtenAt) : NaN
  if (!Number.isFinite(writtenAt) || writtenAt < Math.floor(markerAt)) return none('stale')
  if (!Array.isArray(body.components)) return none('shape')
  const data = isObj(body.dataModel) ? body.dataModel : {}

  // Prototype-free, last id wins (as the CLI's fold upserts).
  const all: Record<string, Record<string, unknown>> = Object.create(null)
  for (const c of body.components) {
    if (!isObj(c) || typeof c.id !== 'string' || !c.id) return none('shape')
    all[c.id] = c
  }
  const total = Object.keys(all).length
  if (total > BUDGETS.asideComponentsMax) {
    return none('budget', `Claude's note has ${plural(total, 'component')}, over the limit of ${BUDGETS.asideComponentsMax}, so it is not shown.`)
  }

  const kept: Record<string, AsideComponent> = Object.create(null)
  for (const [id, comp] of Object.entries(all)) {
    const clean = cleanComponent(comp, data)
    if (clean) kept[id] = clean
  }
  // Children: one naming an undefined id drops its parent (the CLI flags the parent);
  // one we dropped is pruned. A Callout left with no FileLink child is dropped. Repeat until stable.
  for (let changed = true; changed;) {
    changed = false
    for (const [id, comp] of Object.entries(kept)) {
      if (!Array.isArray(comp.children)) continue
      const kids = comp.children as string[]
      const dangling = kids.some(k => !has(all, k))
      const live = kids.filter(k => has(kept, k))
      if (dangling || (comp.component === 'Callout' && !live.some(k => kept[k]?.component === 'FileLink'))) {
        delete kept[id]
        changed = true
      } else if (live.length !== kids.length) {
        kept[id] = { ...comp, children: live }
        changed = true
      }
    }
  }
  const dropped = total - Object.keys(kept).length
  if (!has(kept, 'root')) return none('root', null, dropped)

  // A child loop would draw forever; refuse the whole note.
  const seen = new Set<string>()
  const cyclic = (id: string, path: Set<string>): boolean => {
    if (path.has(id)) return true
    if (seen.has(id)) return false
    seen.add(id)
    const kids = Array.isArray(kept[id]?.children) ? (kept[id].children as string[]) : []
    const next = new Set(path).add(id)
    return kids.some(k => cyclic(k, next))
  }
  if (cyclic('root', new Set())) return none('cycle', null, dropped)

  return {
    surface: { id: body.surfaceId as string, catalogId: body.catalogId as string, root: 'root', components: kept, data },
    notice: null,
    dropped,
    reason: 'ok',
  }
}
