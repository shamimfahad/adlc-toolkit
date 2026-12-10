// The A2UI v1.0 processor: one pure `apply(state, message)` that folds createSurface,
// updateComponents, updateDataModel and deleteSurface into surfaces, plus the `{ "@path" }`
// binding helpers. No `$`, no engine calls, no imports at all, so Node can load it too.
// Grown from the engine probes' seed (docs/plans/probes/flightdeck-engine-probes/hooks/a2ui.ts).
// Against `fold()` in scripts/adlc-ui.mjs: the same surfaces on valid messages, and stricter on
// four, by design: a repeated id in one message, a component with no name, a root value that is
// not an object (refused here) and an update into a list (kept a list or refused here; fold makes
// it an object). tests/hooks/flightdeck-a2ui-parity.test.mjs (repo root) holds both. Every id
// lives in a Map and every data-model key is read with Object.hasOwn and written with
// defineProperty, so `__proto__` and `constructor` are just ids (L-REQ-003-7).

export type A2Component = { id: string; component: string } & Record<string, unknown>
export type A2Surface = {
  id: string
  catalogId: string | null
  /** createSurface's `metadata` as sent (the aside reads `extensions.adlc_gate` / `adlc_writtenAt`). */
  metadata: Record<string, unknown> | null
  /** In the order the ids first arrived; an update keeps a component's place. */
  components: ReadonlyMap<string, A2Component>
  data: Record<string, unknown>
  /** 1 at create, bumped on every change, so a reader can tell a no-op message from a change. */
  rev: number
}
export type A2State = ReadonlyMap<string, A2Surface>
export type A2Applied = { state: A2State; changed: boolean; error: string | null }

export const KINDS = ['createSurface', 'updateComponents', 'updateDataModel', 'deleteSurface'] as const

export const emptyState = (): A2State => new Map()

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v)
const has = (v: unknown, key: string) => v !== null && typeof v === 'object' && Object.hasOwn(v as object, key)
/** Own-property write that is safe for a `__proto__` key (it stays data, never a prototype). */
const put = (obj: object, key: string, value: unknown) =>
  Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true })
const isIndex = (key: string) => /^(0|[1-9]\d*)$/.test(key)
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** A JSON Pointer as keys: `''` and `'/'` are the root; `~1` is `/` and `~0` is `~`. */
export const pointer = (path: string): string[] =>
  path === '' || path === '/' ? [] : path.replace(/^\//, '').split('/').map(p => p.replace(/~1/g, '/').replace(/~0/g, '~'))

/** The value at a JSON Pointer, reading own properties only; undefined when any step is missing. */
export function getPath(data: unknown, path: string): unknown {
  let cur: unknown = data
  for (const key of pointer(path)) {
    if (!has(cur, key)) return undefined
    cur = (cur as Obj)[key]
  }
  return cur
}

const copyOf = (v: unknown): Obj | unknown[] => (Array.isArray(v) ? v.slice() : { ...(v as Obj) })

/**
 * A copy of `data` with `value` at `path`; `null` (or no value) removes the key. Containers on
 * the way are copied, never mutated; a missing or scalar step becomes `{}`. Inside a list only a
 * whole-number index up to the list's length is a step, so `null` comes back for anything else.
 * At the root, an object replaces the data and `null` empties it; anything else is `null` back.
 */
export function setPath(data: Obj, path: string, value: unknown): Obj | null {
  const keys = pointer(path)
  if (keys.length === 0) return value === null || value === undefined ? {} : isObj(value) ? { ...value } : null
  const root = { ...data }
  let cur: Obj | unknown[] = root
  for (const [i, key] of keys.entries()) {
    if (Array.isArray(cur) && (!isIndex(key) || Number(key) > cur.length)) return null
    if (i === keys.length - 1) {
      if (value === null || value === undefined) {
        if (Array.isArray(cur)) { if (Number(key) < cur.length) cur.splice(Number(key), 1) }
        else if (has(cur, key)) delete cur[key]
      } else put(cur, key, value)
      break
    }
    // Typed by hand: `cur` is reassigned from `copy` below, so inferring these two would be circular (TS7022).
    const next: unknown = has(cur, key) ? (cur as Obj)[key] : undefined
    const copy: Obj | unknown[] = next !== null && typeof next === 'object' ? copyOf(next) : {}
    put(cur, key, copy)
    cur = copy
  }
  return root
}

/** A DynamicString/Number/Boolean/Value: a literal, or `{ "@path": "/x" }` read from the surface's data. */
export function resolveValue(value: unknown, data: Obj): unknown {
  if (isObj(value) && Object.hasOwn(value, '@path')) return getPath(data, String(value['@path']))
  return value
}

/** The components of a message, in order, or the reason they can't be taken. */
function componentsOf(list: unknown, at: string): A2Component[] | string {
  if (list === undefined) return []
  if (!Array.isArray(list)) return `${at}: components is not a list`
  const seen = new Set<string>()
  for (const c of list) {
    if (!isObj(c) || typeof c.id !== 'string' || !c.id) return `${at}: a component has no string id`
    if (typeof c.component !== 'string' || !c.component) return `${at}: component ${c.id} has no component name`
    if (seen.has(c.id)) return `${at}: component ${c.id} appears twice`
    seen.add(c.id)
  }
  return list as A2Component[]
}

const withSurface = (state: A2State, id: string, surface: A2Surface): A2State => new Map(state).set(id, surface)

/**
 * Folds one A2UI v1.0 message into `state` and returns the next state. Never throws and never
 * mutates `state`: a bad message comes back as `error` with the same state, and a message that
 * changes nothing comes back `changed: false` with the same state (so `rev` is kept).
 */
export function apply(state: A2State, msg: unknown): A2Applied {
  const fail = (error: string): A2Applied => ({ state, changed: false, error })
  const ok = (next: A2State): A2Applied => ({ state: next, changed: true, error: null })
  const noop: A2Applied = { state, changed: false, error: null }
  if (!isObj(msg)) return fail('not an object')
  if (msg.version !== '1.0') return fail(`version ${JSON.stringify(msg.version) ?? 'missing'}, expected "1.0"`)
  const kind = KINDS.find(k => isObj(msg[k]))
  if (!kind) return fail('unknown message (not createSurface, updateComponents, updateDataModel or deleteSurface)')
  const body = msg[kind] as Obj
  if (typeof body.surfaceId !== 'string' || !body.surfaceId) return fail(`${kind}: no surfaceId`)
  const id = body.surfaceId
  const at = `${kind} ${id}`
  const s = state.get(id)

  if (kind === 'createSurface') {
    if (state.has(id)) return fail(`${at}: exists (spec: delete first)`)
    const list = componentsOf(body.components, at)
    if (typeof list === 'string') return fail(list)
    const surface: A2Surface = {
      id,
      catalogId: typeof body.catalogId === 'string' ? body.catalogId : null,
      metadata: isObj(body.metadata) ? body.metadata : null,
      components: new Map(list.map(c => [c.id, c])),
      data: isObj(body.dataModel) ? body.dataModel : {},
      rev: 1,
    }
    return ok(withSurface(state, id, surface))
  }
  if (!s) return fail(`${at}: no such surface`)
  if (kind === 'updateComponents') {
    const list = componentsOf(body.components, at)
    if (typeof list === 'string') return fail(list)
    const fresh = list.filter(c => !same(s.components.get(c.id), c))
    if (!fresh.length) return noop
    const components = new Map(s.components)
    for (const c of fresh) components.set(c.id, c)
    return ok(withSurface(state, id, { ...s, components, rev: s.rev + 1 }))
  }
  if (kind === 'updateDataModel') {
    const path = typeof body.path === 'string' ? body.path : '/'
    const value = body.value === undefined ? null : body.value
    const root = pointer(path).length === 0
    // The data model is an object: a root value that is not one would wipe every binding, unsaid.
    if (root && value !== null && !isObj(value)) return fail(`${at}: the root of the data model must be an object, not ${Array.isArray(value) ? 'a list' : typeof value}`)
    const now = getPath(s.data, path)
    const unchanged = root
      ? same(now, value === null ? {} : value)
      : value === null ? now === undefined : same(now, value)
    if (unchanged) return noop
    const data = setPath(s.data, path, value)
    if (!data) return fail(`${at}: path ${path} does not fit the data model`)
    return ok(withSurface(state, id, { ...s, data, rev: s.rev + 1 }))
  }
  const next = new Map(state)
  next.delete(id)
  return ok(next)
}
