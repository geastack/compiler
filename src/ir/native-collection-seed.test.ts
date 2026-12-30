import assert from 'node:assert/strict'
import test from 'node:test'
import { createConversionNodes } from '../conversion/nodes.js'
import { declarationId } from '../identity/ids.js'
import type { Representation } from '../representation/model.js'
import { createCppConversionRegistry } from '../targets/cpp/conversions.js'
import type { ConstructOperation } from './model.js'
import { nativeCollectionSeedOf } from './native-collection-seed.js'

const number: Representation = { kind: 'scalar', domain: 'number' }
const dynamic: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
const classRef = (index: number, shapeId: string): Representation => ({
  kind: 'class-ref',
  declaration: declarationId('native-collection-seed', index),
  shapeId,
  ancestors: [],
  ownership: 'shared-refcount'
})
const item = classRef(0, 'item')
const other = classRef(1, 'other')
const arrayOf = (element: Representation): Representation => ({
  kind: 'array-object',
  element,
  ownership: 'shared-refcount',
  extension: null
})
const maybe = (payload: Representation): Representation => ({ kind: 'optional', payload, absence: 'undefined' })
type Family = 'map' | 'set' | 'weak-map' | 'weak-set'
const collection = (family: Family, key: Representation, value: Representation | null = null): Representation => ({
  kind: 'keyed-collection',
  family,
  key,
  value,
  ownership: 'shared-refcount'
})
const cursor = (source: 'generator' | 'sequence'): Representation => ({
  kind: 'iterator',
  element: item,
  resume: { kind: 'undefined' },
  completion: { kind: 'undefined' },
  source
})
const handle = { kind: 'native-handle', protocol: 'SetConstructor', construct: null } as unknown as Representation

const proved = (
  result: Representation,
  sources: readonly Representation[],
  shape: { readonly callee?: Representation; readonly newTarget?: string } = {}
): boolean => {
  const operation = {
    kind: 'construct',
    callee: { value: 'callee', representation: shape.callee ?? handle },
    newTarget: { value: shape.newTarget ?? 'callee', representation: handle },
    arguments: sources.map((representation, index) => ({ value: `argument-${index}`, representation })),
    result: { id: 'result', representation: result }
  } as unknown as ConstructOperation
  // Every edge a refused seed would run is published, so a refusal is about
  // what the edge does and never about its absence.
  const conversions = createConversionNodes({ registry: createCppConversionRegistry(), nodes: new Map() })
  for (const target of [dynamic, maybe(item), other]) conversions.nodeFor(item, target)
  return nativeCollectionSeedOf(operation, conversions)
}

test('a collection filled from typed storage is proved from its walk, not from the ambient Iterable formal', () => {
  const set = collection('set', item)
  const map = collection('map', number, item)
  assert.ok(proved(set, [arrayOf(item)]))
  assert.ok(proved(set, [set]))
  assert.ok(proved(set, [cursor('sequence')]))
  assert.ok(proved(set, [maybe(arrayOf(item))]))
  assert.ok(proved(collection('set', maybe(item)), [arrayOf(item)]))
  assert.ok(proved(map, [map]))
  assert.ok(proved(collection('map', item, item), [arrayOf(arrayOf(item))]))
  assert.ok(proved(collection('weak-set', item), [arrayOf(item)]))
  assert.ok(proved(collection('weak-map', item, item), [collection('map', item, item)]))
})

test('a boxed element, an unnamed source or a source that runs program code stays open', () => {
  const set = collection('set', item)
  assert.equal(proved(collection('set', dynamic), [arrayOf(item)]), false)
  assert.equal(proved(collection('weak-set', dynamic), [arrayOf(item)]), false)
  assert.equal(proved(collection('weak-map', dynamic, number), [collection('map', item, number)]), false)
  assert.equal(proved(collection('map', number, dynamic), [collection('map', number, item)]), false)
  assert.equal(proved(set, [cursor('generator')]), false)
  assert.equal(proved(set, [dynamic]), false)
  assert.equal(proved(set, [item]), false)
  assert.equal(proved(set, [collection('map', item, item)]), false)
  assert.equal(proved(set, []), false)
  assert.equal(proved(set, [arrayOf(item), number]), false)
  assert.equal(proved(set, [arrayOf(item)], { newTarget: 'elsewhere' }), false)
  assert.equal(proved(set, [arrayOf(item)], { callee: dynamic }), false)
  assert.equal(proved(arrayOf(item), [arrayOf(item)]), false)
})
