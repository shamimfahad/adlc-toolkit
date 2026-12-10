// P15/P16: a minimal A2UI v1.0 message processor, the shape plan v1.17 §4
// proposes (one pure `apply(state, message) → state`, no engine calls), so
// the probes measure the real path: tail a JSONL file, apply, map, draw.
// Probe-only: covers createSurface, updateComponents, updateDataModel,
// deleteSurface and `{ "@path" }` bindings; no functions, no templates.

export type A2Component = { id: string; component: string } & Record<string, unknown>
export type A2Surface = {
  id: string
  catalogId: string | null
  components: Record<string, A2Component>
  data: Record<string, unknown>
  /** Bumped on every change, so a reader can tell a no-op message from a change. */
  rev: number
}
export type A2State = Record<string, A2Surface>
export type A2Applied = { state: A2State; changed: boolean; error: string | null }

const pointer = (path: string) =>
  path === '' || path === '/' ? [] : path.replace(/^\//, '').split('/').map(p => p.replace(/~1/g, '/').replace(/~0/g, '~'))

export function getPath(data: unknown, path: string): unknown {
  let cur: unknown = data
  for (const key of pointer(path)) {
    if (cur === null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[key]
  }
  return cur
}

function setPath(data: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
  const keys = pointer(path)
  if (keys.length === 0) return value !== null && typeof value === 'object' ? { ...(value as Record<string, unknown>) } : {}
  const root: Record<string, unknown> = { ...data }
  let cur = root
  keys.forEach((key, i) => {
    if (i === keys.length - 1) {
      if (value === null) delete cur[key]
      else cur[key] = value
      return
    }
    const next = cur[key]
    const copy = next !== null && typeof next === 'object' ? { ...(next as Record<string, unknown>) } : {}
    cur[key] = copy
    cur = copy
  })
  return root
}

/** A DynamicString/Number/Boolean/Value: a literal, or `{ "@path": "/x" }` read from the surface's data. */
export function resolveValue(value: unknown, data: Record<string, unknown>): unknown {
  if (value !== null && typeof value === 'object' && '@path' in (value as object)) {
    return getPath(data, String((value as { '@path': unknown })['@path']))
  }
  return value
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export function apply(state: A2State, msg: unknown): A2Applied {
  if (msg === null || typeof msg !== 'object') return { state, changed: false, error: 'not an object' }
  const m = msg as Record<string, Record<string, unknown> | string>
  if (m.version !== '1.0') return { state, changed: false, error: `version ${String(m.version)}` }

  if (typeof m.createSurface === 'object') {
    const c = m.createSurface
    const id = String(c.surfaceId)
    if (state[id]) return { state, changed: false, error: `createSurface ${id}: exists (spec: delete first)` }
    const components: Record<string, A2Component> = {}
    for (const comp of (c.components as A2Component[] | undefined) ?? []) components[comp.id] = comp
    const surface: A2Surface = { id, catalogId: (c.catalogId as string) ?? null, components, data: (c.dataModel as Record<string, unknown>) ?? {}, rev: 1 }
    return { state: { ...state, [id]: surface }, changed: true, error: null }
  }
  if (typeof m.updateComponents === 'object') {
    const u = m.updateComponents
    const id = String(u.surfaceId)
    const s = state[id]
    if (!s) return { state, changed: false, error: `updateComponents ${id}: no such surface` }
    let changed = false
    const components = { ...s.components }
    for (const comp of (u.components as A2Component[]) ?? []) {
      if (!same(components[comp.id], comp)) {
        components[comp.id] = comp
        changed = true
      }
    }
    if (!changed) return { state, changed: false, error: null }
    return { state: { ...state, [id]: { ...s, components, rev: s.rev + 1 } }, changed: true, error: null }
  }
  if (typeof m.updateDataModel === 'object') {
    const u = m.updateDataModel
    const id = String(u.surfaceId)
    const s = state[id]
    if (!s) return { state, changed: false, error: `updateDataModel ${id}: no such surface` }
    const path = typeof u.path === 'string' ? u.path : '/'
    if (same(getPath(s.data, path), u.value)) return { state, changed: false, error: null }
    return { state: { ...state, [id]: { ...s, data: setPath(s.data, path, u.value), rev: s.rev + 1 } }, changed: true, error: null }
  }
  if (typeof m.deleteSurface === 'object') {
    const id = String(m.deleteSurface.surfaceId)
    if (!state[id]) return { state, changed: false, error: `deleteSurface ${id}: no such surface` }
    const next = { ...state }
    delete next[id]
    return { state: next, changed: true, error: null }
  }
  return { state, changed: false, error: 'unknown message' }
}

/**
 * New complete lines of a JSONL text from a character offset. A text shorter
 * than the offset was truncated or compacted: the caller starts over.
 */
export function newLines(text: string, offset: number): { lines: string[]; next: number; restarted: boolean } {
  const restarted = text.length < offset
  const from = restarted ? 0 : offset
  const end = text.lastIndexOf('\n') + 1
  if (end <= from) return { lines: [], next: from, restarted }
  return { lines: text.slice(from, end).split('\n').filter(l => l.trim() !== ''), next: end, restarted }
}

/**
 * Ownership, as the ADLC catalog's `adlc_ownership` / `adlc_modelAllowed`
 * extensions declare it. A2UI renderers ignore extension keys, so this check
 * is ours to make; P16 shows what it stops.
 */
export const MODEL_ALLOWED = new Set(['Callout', 'Note', 'FileLink', 'DiagramBlock', 'KeyValue'])
export const isAllowedOn = (surfaceId: string, component: string) => !surfaceId.startsWith('aside:') || MODEL_ALLOWED.has(component)
