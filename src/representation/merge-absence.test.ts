import assert from 'node:assert/strict'
import test from 'node:test'
import type { StructuralTypeId } from '../identity/ids.js'
import type { StructuralShape } from '../semantics/model/structural-types.js'
import { createUnionDeriver } from './union.js'
import { contributesOnlyAbsence, isDeadMergeContribution, type Representation } from './model.js'

const ref: Representation = { kind: 'native-record-ref', native: null, shapeId: 'node', ownership: 'shared-refcount' }

test('an optional native record contributes only its tagged absence to the falsy logical arm', () => {
  const source: Representation = { kind: 'optional', payload: ref, absence: 'undefined' }
  assert.equal(isDeadMergeContribution(source), true)
  assert.equal(contributesOnlyAbsence(source), true)
  assert.equal(isDeadMergeContribution(ref), false)
  assert.equal(contributesOnlyAbsence(ref), true)
})

test('tagged native object arms cannot supply a falsy payload while primitive arms remain live', () => {
  const sum = (values: Representation[]): Representation => ({
    kind: 'tagged-union',
    arms: values.map((value, index) => ({
      tag: String(index),
      value,
      semanticType: String(index) as never,
      runtimeDiscriminator: { kind: 'carrier' }
    }))
  })
  const record: Representation = { kind: 'record', shapeId: 'record', fields: [], accessors: [], ownership: 'shared-refcount' }
  const indexed: Representation = { kind: 'record-with-index', shapeId: 'indexed', fields: [], indexes: [], ownership: 'shared-refcount' }
  for (const payload of [ref, record, indexed]) {
    assert.equal(isDeadMergeContribution({ kind: 'optional', payload, absence: 'undefined' }), true)
    assert.equal(isDeadMergeContribution(payload), false)
  }
  assert.equal(isDeadMergeContribution(sum([ref, { kind: 'undefined' }])), false)
  assert.equal(contributesOnlyAbsence(sum([ref, { kind: 'undefined' }])), false)
  assert.equal(contributesOnlyAbsence({ kind: 'optional', payload: { kind: 'string' }, absence: 'undefined' }), false)
})

test('void and undefined contribute one arm when null is also present', () => {
  const values = ['void', 'null', 'undefined', 'string'] as const
  const types = values.map((value) => value as StructuralTypeId)
  const shapes = new Map<StructuralTypeId, StructuralShape>(
    values.map((primitive, index) => [types[index]!, { kind: 'primitive', primitive }])
  )
  const derive = createUnionDeriver({
    shapeOf: (id) => shapes.get(id) ?? null,
    isNeverType: () => false,
    derive: (id) => ({ kind: values[types.indexOf(id)]! })
  })
  for (const members of [types.slice(0, 3), types]) {
    const result = derive({ kind: 'union', members })
    assert.equal(result.kind, 'tagged-union')
    assert.deepEqual(
      result.arms.map(({ tag }) => tag),
      members.length === 3 ? ['undefined', 'null'] : ['undefined', 'null', 'present']
    )
    assert.equal(result.arms[0]?.semanticType, types[2])
  }
})
