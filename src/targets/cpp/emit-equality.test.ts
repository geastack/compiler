import assert from 'node:assert/strict'
import test from 'node:test'
import type { Representation } from '../../representation/model.js'
import { strictEqualityText } from './emit-equality.js'
import { typeofAnswersFor } from './emit-typeof.js'

const number: Representation = { kind: 'scalar', domain: 'number' }
const callable = (receiver: Representation | null): Representation => ({
  kind: 'function-value-dispatch',
  abi: { receiver, parameters: [{ value: number, ownership: 'owned', passing: 'by-value' }], result: number, restFrom: null }
})
const first = callable({ kind: 'class-ref', declaration: 'First' as never, shapeId: 'first', ownership: 'shared-refcount', ancestors: [] })
const second = callable({
  kind: 'class-ref',
  declaration: 'Second' as never,
  shapeId: 'second',
  ownership: 'shared-refcount',
  ancestors: []
})
const callback = callable(null)
const sum = (values: Representation[]): Representation => ({
  kind: 'tagged-union',
  arms: values.map((value, index) => ({
    tag: String(index),
    value,
    semanticType: `type-${index}` as never,
    runtimeDiscriminator: { kind: 'carrier' }
  }))
})
const union = sum([first, second])

test('reordered nested sums compare native record and array references by origin', () => {
  const record: Representation = { kind: 'record', shapeId: 'data', fields: [], accessors: [], ownership: 'shared-refcount' }
  const array: Representation = { kind: 'array-object', element: number, extension: null, ownership: 'shared-refcount' }
  const nil: Representation = { kind: 'null' }
  const missing: Representation = { kind: 'undefined' }
  const left = { text: 'left', representation: sum([nil, missing, sum([record, array, number])]) }
  const right = { text: 'right', representation: sum([missing, nil, sum([number, array, record])]) }
  const comparison = strictEqualityText('===', left, right)
  assert.ok(comparison)
  assert.ok(comparison.includes('left.get<2>().get<0>() == right.get<2>().get<1>()'))
  assert.ok(comparison.includes('left.get<2>().get<1>() == right.get<2>().get<2>()'))
  assert.ok(!comparison.includes('gea::Value'))
})

test('a nested union compares the same native object across its dynamic and native arms', () => {
  const record: Representation = { kind: 'record', shapeId: 'data', fields: [], accessors: [], ownership: 'shared-refcount' }
  const dynamic: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
  const representation = sum([{ kind: 'null' }, { kind: 'undefined' }, sum([dynamic, record, { kind: 'string' }])])
  const output = strictEqualityText('!==', { text: 'left', representation }, { text: 'right', representation })
  assert.ok(output)
  assert.ok(output.startsWith('!('))
  assert.ok(output.includes('gea::Value::strictEqualsNativeReference(left.get<2>().get<0>(), right.get<2>().get<1>())'))
  assert.ok(output.includes('gea::Value::strictEqualsNativeReference(right.get<2>().get<0>(), left.get<2>().get<1>())'))
  assert.ok(output.includes('gea::Value::strictEquals(left.get<2>().get<0>(), right.get<2>().get<0>())'))
  assert.ok(output.includes('gea::strictEqualString'))
  assert.ok(!output.includes('::box'))
})

test('callable union compares preserved identity against a different receiver ABI in either operand order', () => {
  for (const [left, right] of [
    [
      { text: 'methods', representation: union },
      { text: 'callback', representation: callback }
    ],
    [
      { text: 'callback', representation: callback },
      { text: 'methods', representation: union }
    ]
  ]) {
    const output = strictEqualityText('===', left!, right!)
    assert.ok(output)
    assert.ok(output.includes('methods.is<0>()'))
    assert.ok(output.includes('methods.is<1>()'))
    assert.ok(output.includes('functionObject'))
    assert.ok(output.includes('callback'))
    assert.notEqual(output, 'false')
  }
})

test('a matching callable ABI does not hide another union arm with the same function identity', () => {
  const output = strictEqualityText('!==', { text: 'methods', representation: union }, { text: 'callback', representation: first })
  assert.ok(output)
  assert.ok(output.includes('methods.is<0>()'))
  assert.ok(output.includes('methods.is<1>()'))
  assert.ok(output.startsWith('!('))
})

test('two callable unions compare identity within and across different ABI arms', () => {
  const output = strictEqualityText('===', { text: 'left', representation: union }, { text: 'right', representation: union })
  assert.ok(output)
  for (const left of [0, 1]) for (const right of [0, 1]) assert.ok(output.includes(`left.is<${left}>() && right.is<${right}>()`))
  assert.ok(output.includes('functionObject'))
})

test('function and primitive union arms remain distinct JavaScript types', () => {
  assert.equal(strictEqualityText('===', { text: 'methods', representation: union }, { text: 'number', representation: number }), 'false')
})

test('native references keep both possible typeof answers without poisoning disjoint primitive union comparisons', () => {
  const ref: Representation = {
    kind: 'class-ref',
    declaration: 'Box' as never,
    shapeId: 'box',
    ownership: 'shared-refcount',
    ancestors: []
  }
  const string: Representation = { kind: 'string' }
  assert.deepEqual(typeofAnswersFor(ref), ['undefined', 'object'])
  assert.equal(
    strictEqualityText('===', { text: 'ref', representation: ref }, { text: 'absent', representation: { kind: 'undefined' } }),
    'ref.isUndefined()'
  )
  const values: Representation = { kind: 'optional', payload: sum([string, number, ref]), absence: 'undefined' }
  const keys = sum([string, number])
  for (const [left, right] of [
    [values, keys],
    [keys, values]
  ]) {
    const output = strictEqualityText('===', { text: 'left', representation: left! }, { text: 'right', representation: right! })
    assert.ok(output)
    assert.ok(output.includes('has_value()'))
    assert.ok(output.includes('get<0>()'))
    assert.ok(output.includes('get<1>()'))
  }
  assert.equal(typeofAnswersFor({ kind: 'dynamic', reason: 'declared-any-never-narrowed' }), null)
})

test('a shared record and differently shaped native view compare their certified origin without a conversion', () => {
  const record: Representation = {
    kind: 'record',
    shapeId: 'original',
    ownership: 'shared-refcount',
    accessors: [],
    fields: [{ key: 'shown', value: { kind: 'string' }, required: true }]
  }
  const view: Representation = { kind: 'native-record-ref', shapeId: 'wider-view', native: null, ownership: 'shared-refcount' }
  const convert = (): never => {
    throw new Error('object identity must not recast or box either allocation')
  }
  assert.equal(
    strictEqualityText('===', { text: 'original()', representation: record }, { text: 'view()', representation: view }, convert),
    'original() == view()'
  )
  const union = sum([record, view])
  const againstView = strictEqualityText('===', { text: 'left', representation: union }, { text: 'right', representation: view }, convert)
  assert.ok(againstView?.includes('left.get<0>() == right'))
  assert.ok(againstView?.includes('left.get<1>() == right'))
  const output = strictEqualityText('===', { text: 'left', representation: union }, { text: 'right', representation: union }, convert)
  assert.ok(output?.includes('left.is<0>() && right.is<1>()'))
  assert.ok(output?.includes('left.is<1>() && right.is<0>()'))
  assert.equal(
    strictEqualityText(
      '===',
      { text: 'owned', representation: { ...record, ownership: 'owned' } },
      { text: 'view', representation: view },
      convert
    ),
    null
  )
})

const hostHandle = (native: string, referenceIdentity = true): Representation => ({
  kind: 'native-handle',
  protocol: 'TestHost',
  version: 1,
  native,
  referenceIdentity,
  bases: [],
  call: null,
  construct: null
})

test('declared native owner identity compares across wrapper types without boxing', () => {
  const left = { text: 'left', representation: hostHandle('OwnedHandle') }
  const right = { text: 'right', representation: hostHandle('OwnedHandle') }
  const identity = 'gea::weakCollectionIdentity(left) == gea::weakCollectionIdentity(right)'
  assert.equal(strictEqualityText('===', left, right), identity)
  assert.equal(strictEqualityText('!==', left, right), `!(${identity})`)
  assert.equal(strictEqualityText('===', left, { ...right, representation: hostHandle('OwnedHandle', false) }), null)
  const other = { ...hostHandle('OtherHandle'), protocol: 'OtherHost' }
  assert.equal(strictEqualityText('===', left, { ...right, representation: hostHandle('OtherHandle') }), null)
  assert.equal(strictEqualityText('===', left, { ...right, representation: other }), identity)
  assert.equal(strictEqualityText('==', left, right), null)
})

test('optional and union native owners keep identity checks inside presence and tag tests', () => {
  const value = hostHandle('OwnedHandle')
  const optional: Representation = { kind: 'optional', payload: value, absence: 'null' }
  const right = { text: 'right', representation: value }
  const maybe = strictEqualityText('===', { text: 'maybe', representation: optional }, right)
  assert.ok(maybe?.includes('(maybe).has_value()'))
  assert.ok(maybe?.includes('gea::weakCollectionIdentity((*maybe))'))
  const choice = strictEqualityText('===', { text: 'choice', representation: sum([value, number]) }, right)
  assert.ok(choice?.includes('choice.is<0>()'))
  assert.ok(choice?.includes('gea::weakCollectionIdentity(choice.get<0>())'))
})

test('a dynamic operand compares the live host owner inside a native sum without boxing', () => {
  const native = hostHandle('OwnedHandle')
  const source = sum([{ kind: 'null' }, sum([native, { kind: 'string' }])])
  const dynamic: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
  const compared = strictEqualityText('!==', { text: 'source', representation: source }, { text: 'candidate', representation: dynamic })
  assert.ok(compared)
  assert.ok(compared.includes('gea::Value::strictEqualsNativeOwner(candidate, source.get<1>().get<0>())'))
  assert.ok(compared.includes('(candidate).tag() == gea::Value::Tag::Null'))
  assert.ok(compared.includes('gea::strictEqualString'))
  assert.ok(!compared.includes('::box'))
})

test('loose equality with a definite string preserves the optional presence check', () => {
  const string = { text: 's', representation: { kind: 'string' } } as const
  for (const absence of ['undefined', 'null'] as const) {
    const maybe = { text: 'v', representation: { kind: 'optional', payload: string.representation, absence } } as const
    assert.ok(strictEqualityText('!=', maybe, string)?.includes('has_value'))
    assert.equal(strictEqualityText('==', string, maybe), strictEqualityText('===', string, maybe))
    assert.equal(strictEqualityText('==', maybe, { text: 'n', representation: number }), null)
    assert.equal(strictEqualityText('==', maybe, maybe), null)
  }
})
