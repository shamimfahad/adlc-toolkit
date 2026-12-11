import { describe, expect, test } from 'claude-code/testing'

import { apply, emptyState, getPath, resolveValue, setPath, type A2State } from '../hooks/a2ui'

const CAT = 'https://adlc.dev/catalog/v1'
const create = (surfaceId: string, extra: Record<string, unknown> = {}) => ({
  version: '1.0',
  createSurface: { surfaceId, catalogId: CAT, components: [{ id: 'root', component: 'Section', title: 'Story' }], ...extra },
})
const upd = (surfaceId: string, components: unknown) => ({ version: '1.0', updateComponents: { surfaceId, components } })
const data = (surfaceId: string, path: string | undefined, value: unknown) =>
  ({ version: '1.0', updateDataModel: { surfaceId, ...(path === undefined ? {} : { path }), value } })
const del = (surfaceId: string) => ({ version: '1.0', deleteSurface: { surfaceId } })

/** Folds messages in order; throws on the first error (safe outside a test body too). */
const fold = (...msgs: unknown[]): A2State =>
  msgs.reduce<A2State>((s, m) => {
    const r = apply(s, m)
    if (r.error) throw new Error(`fixture message refused: ${r.error}`)
    return r.state
  }, emptyState())

describe('a2ui: one test per message kind', () => {
  test('createSurface keeps catalog, metadata, components in order and data; rev starts at 1', () => {
    const meta = { extensions: { adlc_gate: 'architect', adlc_writtenAt: '2026-12-10T10:00:00Z' } }
    const r = apply(emptyState(), create('gate:REQ-004', {
      metadata: meta,
      components: [{ id: 'b', component: 'Note' }, { id: 'a', component: 'Callout' }],
      dataModel: { title: 'Hi' },
    }))
    expect(r.error).toBeNull()
    expect(r.changed).toBe(true)
    const s = r.state.get('gate:REQ-004')
    expect(s?.catalogId).toBe(CAT)
    expect(s?.metadata).toEqual(meta)
    expect([...(s?.components.keys() ?? [])]).toEqual(['b', 'a'])
    expect(s?.data).toEqual({ title: 'Hi' })
    expect(s?.rev).toBe(1)
  })

  test('createSurface with no components, catalog or data gives empty defaults', () => {
    const r = apply(emptyState(), { version: '1.0', createSurface: { surfaceId: 'band' } })
    const s = r.state.get('band')
    expect(s?.catalogId).toBeNull()
    expect(s?.metadata).toBeNull()
    expect(s?.components.size).toBe(0)
    expect(s?.data).toEqual({})
  })

  test('updateComponents upserts by id, keeps order, bumps rev, and never mutates the old state', () => {
    const before = fold(create('band'))
    const r = apply(before, upd('band', [{ id: 'root', component: 'Section', title: 'Now' }, { id: 'x', component: 'Note' }]))
    expect(r.error).toBeNull()
    expect(r.changed).toBe(true)
    const s = r.state.get('band')
    expect([...(s?.components.keys() ?? [])]).toEqual(['root', 'x'])
    expect(s?.components.get('root')?.title).toBe('Now')
    expect(s?.rev).toBe(2)
    expect(before.get('band')?.components.get('root')?.title).toBe('Story')
    expect(before.get('band')?.rev).toBe(1)
  })

  test('updateDataModel sets, nests, replaces the root and removes on null', () => {
    const before = fold(create('band', { dataModel: { a: { b: 1 } } }))
    const set = apply(before, data('band', '/a/c', 'x'))
    expect(set.state.get('band')?.data).toEqual({ a: { b: 1, c: 'x' } })
    expect(set.state.get('band')?.rev).toBe(2)
    expect(before.get('band')?.data).toEqual({ a: { b: 1 } })
    const gone = apply(set.state, data('band', '/a/b', null))
    expect(gone.state.get('band')?.data).toEqual({ a: { c: 'x' } })
    const root = apply(gone.state, data('band', undefined, { z: true }))
    expect(root.state.get('band')?.data).toEqual({ z: true })
    expect(root.state.get('band')?.rev).toBe(4)
  })

  test('updateDataModel steps into lists by index only', () => {
    const before = fold(create('band', { dataModel: { list: ['a', 'b'] } }))
    expect(apply(before, data('band', '/list/1', 'B')).state.get('band')?.data).toEqual({ list: ['a', 'B'] })
    expect(apply(before, data('band', '/list/2', 'c')).state.get('band')?.data).toEqual({ list: ['a', 'b', 'c'] })
    expect(apply(before, data('band', '/list/0', null)).state.get('band')?.data).toEqual({ list: ['b'] })
    const bad = apply(before, data('band', '/list/__proto__', 'x'))
    expect(bad.error).toMatch(/does not fit/)
    expect(bad.state).toBe(before)
    expect(apply(before, data('band', '/list/9', 'x')).error).toMatch(/does not fit/)
  })

  test('deleteSurface removes only that surface', () => {
    const before = fold(create('band'), create('gate:REQ-004'))
    const r = apply(before, del('band'))
    expect(r.changed).toBe(true)
    expect([...r.state.keys()]).toEqual(['gate:REQ-004'])
    expect(before.has('band')).toBe(true)
  })
})

describe('a2ui: one test per error (state kept, nothing thrown)', () => {
  const s0 = fold(create('band'))
  const refused = (msg: unknown, why: RegExp) => {
    const r = apply(s0, msg)
    expect(r.error).toMatch(why)
    expect(r.changed).toBe(false)
    expect(r.state).toBe(s0)
  }
  test('non-object', () => {
    refused(null, /not an object/)
    refused('{"version":"1.0"}', /not an object/)
    refused([create('x')], /not an object/)
  })
  test('bad version', () => {
    refused({ ...create('x'), version: '0.9' }, /version "0.9"/)
    refused({ createSurface: { surfaceId: 'x' } }, /version missing/)
  })
  test('unknown message', () => {
    refused({ version: '1.0', beginRendering: { surfaceId: 'band' } }, /unknown message/)
    refused({ version: '1.0', createSurface: null }, /unknown message/)
  })
  test('no surfaceId', () => refused({ version: '1.0', createSurface: { surfaceId: '' } }, /no surfaceId/))
  test('duplicate create', () => refused(create('band'), /createSurface band: exists/))
  test('update of a missing surface', () => {
    refused(upd('nope', []), /updateComponents nope: no such surface/)
    refused(data('nope', '/a', 1), /updateDataModel nope: no such surface/)
  })
  test('delete of a missing surface', () => refused(del('nope'), /deleteSurface nope: no such surface/))
  test('a root update that is not an object: refused, the data kept (CORR-002)', () => {
    for (const path of ['', '/', undefined]) for (const value of [5, 'x', true, [1]]) refused(data('band', path, value), /root of the data model must be an object/)
    const held = fold(create('band', { dataModel: { arr: [1], o: { k: 1 } } }))
    const r = apply(held, data('band', '', 5))
    expect(r.error).toMatch(/not number/)
    expect(r.state).toBe(held)
    expect(r.state.get('band')?.data).toEqual({ arr: [1], o: { k: 1 } })
    expect(apply(held, data('band', '', null)).state.get('band')?.data).toEqual({}) // null still empties it
  })
  test('bad components: not a list, no id, no name, a repeated id', () => {
    refused(upd('band', { id: 'x' }), /not a list/)
    refused(upd('band', [{ component: 'Note' }]), /no string id/)
    refused(upd('band', [{ id: 'x' }]), /no component name/)
    refused(upd('band', [{ id: 'x', component: 'Note' }, { id: 'x', component: 'Note' }]), /appears twice/)
  })
})

describe('a2ui: prototype-named ids are just ids (L-REQ-003-7)', () => {
  for (const id of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
    test(`surface id ${id}`, () => {
      expect(apply(emptyState(), upd(id, [])).error).toMatch(/no such surface/)
      expect(apply(emptyState(), del(id)).error).toMatch(/no such surface/)
      const s = fold(create(id))
      expect(s.get(id)?.id).toBe(id)
      expect(apply(s, create(id)).error).toMatch(/exists/)
      expect(apply(s, del(id)).state.size).toBe(0)
    })
    test(`component id ${id}`, () => {
      const s = fold(create('band', { components: [{ id, component: 'Note', text: 'one' }] }))
      expect(s.get('band')?.components.get(id)?.text).toBe('one')
      const r = apply(s, upd('band', [{ id, component: 'Note', text: 'two' }]))
      expect(r.changed).toBe(true)
      expect(r.state.get('band')?.components.get(id)?.text).toBe('two')
    })
  }

  test('a data-model key named __proto__ or constructor stays data, never a prototype', () => {
    const model = JSON.parse('{"__proto__":{"polluted":true}}') as Record<string, unknown>
    const s = fold(create('band', { dataModel: model }), data('band', '/constructor/x', 1), data('band', '/__proto__/y', 2))
    const d = s.get('band')?.data ?? {}
    expect(Object.getPrototypeOf(d)).toBe(Object.prototype)
    expect(Object.hasOwn(d, '__proto__')).toBe(true)
    expect(getPath(d, '/__proto__')).toEqual({ polluted: true, y: 2 })
    expect(getPath(d, '/constructor')).toEqual({ x: 1 })
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(({} as Record<string, unknown>).y).toBeUndefined()
  })

  test('getPath never reads through the prototype', () => {
    expect(getPath({}, '/constructor')).toBeUndefined()
    expect(getPath({ a: {} }, '/a/toString')).toBeUndefined()
    expect(getPath({ a: [1, 2] }, '/a/length')).toBe(2)
  })
})

describe('a2ui: no-op updates', () => {
  const s0 = fold(create('band', { dataModel: { a: 1, list: [1] } }))
  const same = (msg: unknown) => {
    const r = apply(s0, msg)
    expect(r.error).toBeNull()
    expect(r.changed).toBe(false)
    expect(r.state).toBe(s0)
    expect(r.state.get('band')?.rev).toBe(1)
  }
  test('updateComponents with identical or no components', () => {
    same(upd('band', [{ id: 'root', component: 'Section', title: 'Story' }]))
    same(upd('band', []))
    same({ version: '1.0', updateComponents: { surfaceId: 'band' } })
  })
  test('updateDataModel with the same value, or removing a missing key', () => {
    same(data('band', '/a', 1))
    same(data('band', '/list', [1]))
    same(data('band', '/missing', null))
    same(data('band', '/deep/missing', null))
    same(data('band', '/', { a: 1, list: [1] }))
  })
})

describe('a2ui: binding helpers', () => {
  const d = JSON.parse('{"title":"Hi","a/b":{"~x":3},"n":0,"flag":false}') as Record<string, unknown>
  test('getPath: root, escapes, missing steps, scalars on the way', () => {
    expect(getPath(d, '')).toBe(d)
    expect(getPath(d, '/')).toBe(d)
    expect(getPath(d, '/a~1b/~0x')).toBe(3)
    expect(getPath(d, '/title/length')).toBeUndefined()
    expect(getPath(d, '/nope/deeper')).toBeUndefined()
  })
  test('resolveValue: literals pass through, { "@path" } reads the data', () => {
    expect(resolveValue('plain', d)).toBe('plain')
    expect(resolveValue(7, d)).toBe(7)
    expect(resolveValue(null, d)).toBeNull()
    expect(resolveValue({ '@path': '/title' }, d)).toBe('Hi')
    expect(resolveValue({ '@path': '/n' }, d)).toBe(0)
    expect(resolveValue({ '@path': '/flag' }, d)).toBe(false)
    expect(resolveValue({ '@path': '/missing' }, d)).toBeUndefined()
    expect(resolveValue({ literal: 'x' }, d)).toEqual({ literal: 'x' })
    expect(resolveValue(Object.create({ '@path': '/title' }), d)).toEqual({})
  })
  test('setPath never mutates its input', () => {
    const src = { a: { b: [1] } }
    const out = setPath(src, '/a/b/1', 2)
    expect(out).toEqual({ a: { b: [1, 2] } })
    expect(src).toEqual({ a: { b: [1] } })
    expect(setPath(src, '/', 'scalar')).toBeNull()
    expect(setPath(src, '', null)).toEqual({})
  })
})
