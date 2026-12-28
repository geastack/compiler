import assert from 'node:assert/strict'
import test from 'node:test'
import type { DeclarationId, FunctionId } from '../identity/ids.js'
import { classEffectsOf } from './callable-class-effects.js'

const id = (name: string) => name as DeclarationId
const layout = (name: string, base: string | null, ctor = name, prototype = false) => ({
  declaration: id(name),
  base: base === null ? null : id(base),
  constructor: ctor as FunctionId,
  fields: [{ initializer: (ctor + '-field') as FunctionId }],
  ...(prototype ? { prototypeBase: true as const } : {})
})

test('reparenting a class updates both families and construction without disturbing unrelated heaps', () => {
  const scope = {}
  const run = (...items: ReturnType<typeof layout>[]) => {
    const classes = new Map(items.map((item) => [item.declaration, item]))
    const next = classEffectsOf(scope, classes)
    assert.deepEqual(next, classEffectsOf({}, classes))
    return next
  }
  const graph = (base: string, ctor = 'b', proto = false) =>
    run(layout('d', 'c'), layout('a', null), layout('b', null, ctor), layout('c', base, 'c', proto), layout('other', null))
  const first = graph('a')
  assert.deepEqual(first.get(id('a'))!.family, ['d', 'a', 'c'])
  assert.deepEqual(first.get(id('d'))!.ancestors, ['d', 'a', 'c'])
  assert.equal(first, graph('a'))
  const moved = graph('b')
  assert.equal(first.get(id('other')), moved.get(id('other')))
  assert.deepEqual(moved.get(id('a'))!.family, ['a'])
  assert.deepEqual(moved.get(id('b'))!.family, ['d', 'b', 'c'])
  assert.deepEqual(graph('b', 'new').get(id('d'))!.construction, ['d', 'd-field', 'c', 'c-field', 'new', 'new-field'])
  const proto = graph('b', 'new', true)
  assert.deepEqual(proto.get(id('d'))!.construction, ['d', 'd-field', 'c', 'c-field'])
  assert.deepEqual(proto.get(id('d'))!.ancestors, ['d', 'b', 'c'])
  assert.deepEqual(run(layout('d', 'c'), layout('c', 'b')).get(id('d'))!.family, ['d', 'c'])
  assert.deepEqual(run(layout('c', 'd'), layout('d', 'c')).get(id('d'))!.construction, ['d', 'd-field', 'c', 'c-field'])
})
