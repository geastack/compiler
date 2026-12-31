import assert from 'node:assert/strict'
import test from 'node:test'
import type { DeclarationId } from '../identity/ids.js'
import type { CallableAbi, Representation } from '../representation/model.js'
import type { RecordLayoutPolicy } from '../representation/policies.js'
import {
  recordViewResidualReflection,
  recordViewUsesOnlyDirectFields,
  type RecordFieldRead,
  type RecordViewCosts,
  type RecordViewPlan
} from './record-view.js'

const text: Representation = { kind: 'string' }
const numeric: Representation = { kind: 'scalar', domain: 'number' }
const nothing: Representation = { kind: 'void' }
const dynamic: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
const classRef = (name: string): Extract<Representation, { kind: 'class-ref' }> => ({
  kind: 'class-ref',
  declaration: name as DeclarationId,
  shapeId: name,
  ancestors: [],
  ownership: 'shared-refcount'
})
const owner = classRef('owner')
const heir = { ...classRef('heir'), ancestors: [owner.declaration] }
const item = classRef('item')
const other = classRef('other')
const arrayOf = (element: Representation): Representation => ({
  kind: 'array-object',
  element,
  ownership: 'shared-refcount',
  extension: null
})
const frame = (parameters: readonly Representation[], result: Representation, more: Partial<CallableAbi> = {}): CallableAbi => ({
  receiver: null,
  parameters: parameters.map((value) => ({ value, passing: 'by-value', ownership: 'owned' })),
  restFrom: null,
  result,
  ...more
})
const method = (parameters: readonly Representation[], result: Representation, more: Partial<CallableAbi> = {}): CallableAbi =>
  frame(parameters, result, { receiver: owner, ...more })
const callable = (abi: CallableAbi): Representation => ({ kind: 'function-value-dispatch', abi })
const viewOf = (value: Representation, read: RecordFieldRead): RecordViewPlan => {
  const field = { key: 'member', value, required: true }
  return {
    kind: 'fields',
    source: owner,
    target: { kind: 'record', shapeId: 'contract', ownership: 'shared-refcount', accessors: [], fields: [field] },
    indexes: [],
    expando: false,
    fields: [{ field, read }]
  }
}
const empty: RecordLayoutPolicy = { indexesForShape: () => [], accessorsForShape: () => [], forShape: () => null }

/** `'direct'`, the residual carriers, or `'boundary'` where the whole class stays published. */
const costOf = (
  plan: RecordViewPlan,
  layouts: RecordLayoutPolicy | undefined,
  pairResidual?: RecordViewCosts['pairResidual']
): 'direct' | 'boundary' | readonly Representation[] => {
  const costs: RecordViewCosts = { ...(layouts ? { layouts } : {}), ...(pairResidual ? { pairResidual } : {}) }
  return recordViewUsesOnlyDirectFields(plan, undefined, costs)
    ? 'direct'
    : (recordViewResidualReflection(plan, undefined, costs) ?? 'boundary')
}

const methodCost = (member: CallableAbi, own: CallableAbi, overrides: readonly CallableAbi[] = []) =>
  costOf(viewOf(callable(member), { kind: 'bound-method' }), {
    ...empty,
    classMethodAbiFor: () => own,
    classMethodValueSourcesFor: () => [own, ...overrides].map(callable)
  })

test('a method whose frame passes every carrier through costs nothing', () => {
  assert.equal(methodCost(frame([item, numeric], item), method([item, numeric], item)), 'direct')
  assert.equal(methodCost(frame([item, other], nothing), method([item], nothing)), 'direct', 'a dropped argument')
  assert.equal(methodCost(frame([item], nothing), method([item], other)), 'direct', 'a dropped result')
  assert.equal(methodCost(frame([], numeric), method([dynamic], numeric)), 'direct', 'an omitted argument is undefined')
  assert.equal(methodCost(frame([text, item], numeric), method([text, arrayOf(item)], numeric, { restFrom: 1 })), 'direct', 'a packed rest')
})

test('a method whose frame differs costs only what the adapter converts', () => {
  assert.deepEqual(methodCost(frame([item, numeric], nothing), method([other], nothing)), [item, other])
  assert.deepEqual(methodCost(frame([item], dynamic), method([item], other)), [other, dynamic])
  assert.deepEqual(methodCost(frame([item], nothing), method([dynamic], nothing)), [item, dynamic])
  assert.deepEqual(methodCost(frame([text, item], nothing), method([text, arrayOf(dynamic)], nothing, { restFrom: 1 })), [item, dynamic])
  assert.deepEqual(
    methodCost(frame([item], nothing), method([item], nothing), [method([dynamic], nothing, { receiver: heir })]),
    [item, dynamic],
    'the frame of an override'
  )
})

test('a method without a closed list of conversions keeps the class published', () => {
  const own = method([item], nothing)
  assert.equal(methodCost(frame([item], nothing), method([item], nothing, { receiver: dynamic })), 'boundary', 'a dynamic receiver')
  assert.equal(
    methodCost(frame([item, numeric], nothing, { argumentsFrame: 'actual' }), method([item], nothing, { argumentsFrame: 'actual' })),
    'boundary',
    'a body that counts its arguments'
  )
  assert.equal(methodCost(frame([arrayOf(item)], nothing, { restFrom: 0 }), own), 'boundary', 'an unpacked rest')
  const plan = viewOf(callable(frame([item], nothing)), { kind: 'bound-method' })
  assert.equal(costOf(plan, undefined), 'boundary')
  assert.equal(costOf(plan, { ...empty, classMethodAbiFor: () => own }), 'boundary', 'unknown overrides')
  assert.equal(costOf(plan, { ...empty, classMethodAbiFor: () => own, classMethodValueSourcesFor: () => null }), 'boundary')
  assert.equal(
    costOf(plan, { ...empty, classMethodAbiFor: () => own, classMethodValueSourcesFor: () => [callable(own), dynamic] }),
    'boundary',
    'a boxed override'
  )
})

test('an unbound method is judged by its frame, and a dynamic slot keeps the class published', () => {
  const own = method([item], nothing)
  const layouts = { ...empty, classMethodAbiFor: () => own, classMethodValueSourcesFor: () => [callable(own)] }
  assert.equal(costOf(viewOf(callable(own), { kind: 'method-value' }), layouts), 'direct')
  assert.deepEqual(costOf(viewOf(callable(method([other], nothing)), { kind: 'method-value' }), layouts), [other, item])
  assert.equal(costOf(viewOf(dynamic, { kind: 'method-value' }), layouts), 'boundary')
})

test('an accessor costs its answer and what its setter takes, not the instance', () => {
  const accessorCost = (field: Representation, getter: Representation, setter: Representation | null, derived = getter) =>
    costOf(viewOf(field, { kind: 'class-accessor', value: getter }), {
      ...empty,
      classSubtreeOf: () => [owner, heir].map((instance) => ({ declaration: instance.declaration, construct: null, instance })),
      classAccessorFor: (declaration) => (declaration === heir.declaration ? derived : getter),
      classAccessorSetterFor: () => setter
    })
  assert.equal(accessorCost(item, item, null), 'direct')
  assert.equal(accessorCost(item, item, item), 'direct')
  assert.deepEqual(accessorCost(dynamic, item, null), [item, dynamic])
  assert.deepEqual(accessorCost(item, item, dynamic), [item, dynamic])
  assert.equal(accessorCost(item, item, null, other), 'boundary', 'an override answering another carrier')
  assert.equal(costOf(viewOf(item, { kind: 'class-accessor', value: item }), empty), 'boundary', 'a policy that cannot answer')
})

test('a converted arm of a union costs what the registry says its own conversion costs', () => {
  const contract: Extract<Representation, { kind: 'record' }> = {
    kind: 'record',
    shapeId: 'contract',
    ownership: 'shared-refcount',
    accessors: [],
    fields: []
  }
  const arm = (value: Representation) => ({ value, runtimeDiscriminator: { kind: 'carrier' as const } })
  const plan = {
    kind: 'dispatch',
    source: { kind: 'tagged-union', arms: [arm(owner), arm(contract)] },
    target: contract,
    arms: [{ via: 'convert' }, { via: 'exact' }]
  } as unknown as RecordViewPlan
  assert.equal(costOf(plan, empty), 'boundary', 'no registry answer')
  assert.equal(
    costOf(plan, empty, () => null),
    'boundary',
    'an open conversion'
  )
  assert.equal(
    costOf(plan, empty, () => []),
    'direct'
  )
  assert.deepEqual(
    costOf(plan, empty, () => [item]),
    [item]
  )
})
