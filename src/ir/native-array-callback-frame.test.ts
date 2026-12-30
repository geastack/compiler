import assert from 'node:assert/strict'
import test from 'node:test'
import { createConversionNodes } from '../conversion/nodes.js'
import { declarationId } from '../identity/ids.js'
import type { Representation } from '../representation/model.js'
import { createCppConversionRegistry } from '../targets/cpp/conversions.js'
import type { CallOperation, IrOperation } from './model.js'
import { nativeArrayCallbackFrameOf } from './native-array-callback-frame.js'

const string: Representation = { kind: 'string' }
const number: Representation = { kind: 'scalar', domain: 'number' }
const boolean: Representation = { kind: 'scalar', domain: 'boolean' }
const dynamic: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
const classRef = (index: number, shapeId: string): Representation => ({
  kind: 'class-ref',
  declaration: declarationId('native-array-callback', index),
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
const callback = (
  parameters: readonly Representation[],
  result: Representation,
  receiver: Representation | null = null
): Representation => ({
  kind: 'function-value-dispatch',
  abi: { receiver, parameters: parameters.map((value) => ({ value, passing: 'by-value', ownership: 'owned' })), restFrom: null, result }
})

interface Shape {
  readonly receiver?: Representation
  readonly member?: string
  readonly arguments?: readonly Representation[]
  readonly result?: Representation | null
  readonly key?: 'constant' | 'computed'
}

const proved = (shape: Shape): boolean => {
  // The ambient predicate answers `unknown`, which no written predicate does.
  const callee = callback([callback([item, number, arrayOf(item)], dynamic), dynamic], dynamic)
  const result = shape.result === undefined ? boolean : shape.result
  const operation = {
    kind: 'call',
    lineage: 'call',
    callee: { value: 'callee', representation: callee },
    receiver: null,
    arguments: (shape.arguments ?? [callback([item], boolean)]).map((representation, index) => ({
      value: `argument-${index}`,
      representation
    })),
    argumentsAreSpread: false,
    result: result === null ? null : { id: 'result', representation: result }
  } as unknown as CallOperation
  const definitions = new Map<unknown, IrOperation>([
    [
      'callee',
      {
        kind: 'get',
        lineage: 'read',
        receiver: { value: 'receiver', representation: shape.receiver ?? arrayOf(item) },
        key: { value: 'key', representation: string },
        result: { id: 'callee', representation: callee }
      } as unknown as IrOperation
    ]
  ])
  if (shape.key !== 'computed')
    definitions.set('key', {
      kind: 'constant',
      lineage: 'key',
      literal: 'string',
      text: shape.member ?? 'some',
      result: { id: 'key', representation: string }
    } as unknown as IrOperation)
  const conversions = createConversionNodes({ registry: createCppConversionRegistry(), nodes: new Map() })
  conversions.nodeFor(item, dynamic)
  return nativeArrayCallbackFrameOf(operation, (value) => definitions.get(value) ?? null, new Map(), null, conversions)
}

test('a predicate over a typed array is proved from its template, not from its ambient unknown answer', () => {
  assert.ok(proved({}))
  assert.ok(proved({ member: 'every' }))
  assert.ok(proved({ member: 'filter', result: arrayOf(item) }))
  assert.ok(proved({ member: 'find', result: maybe(item) }))
  assert.ok(proved({ member: 'findIndex', result: number }))
  assert.ok(proved({ member: 'flatMap', arguments: [callback([item], arrayOf(other))], result: arrayOf(other) }))
  assert.ok(proved({ receiver: maybe(arrayOf(item)) }))
  assert.ok(proved({ result: null }))
  assert.ok(proved({ arguments: [callback([], boolean)] }))
  assert.ok(proved({ arguments: [callback([item, number, arrayOf(item)], boolean)] }))
  assert.ok(proved({ arguments: [callback([item], maybe(other))] }), 'any answer is read only through ToBoolean')
})

test('an element that reaches a box or a frame the template does not print stays open', () => {
  assert.equal(proved({ arguments: [callback([dynamic], boolean)] }), false, 'an any parameter takes a boxed element')
  assert.equal(proved({ receiver: arrayOf(dynamic) }), false, 'the elements are boxed already')
  assert.equal(proved({ member: 'find', result: dynamic }), false, 'the answer is boxed')
  assert.equal(proved({ member: 'filter', result: arrayOf(dynamic) }), false, 'the kept elements are boxed')
  assert.equal(proved({ member: 'filter', result: arrayOf(other) }), false, 'no conversion is published')
  assert.equal(proved({ member: 'flatMap', arguments: [callback([item], arrayOf(other))], result: arrayOf(dynamic) }), false)
  assert.equal(proved({ arguments: [callback([other], boolean)] }), false, 'no conversion is published')
  assert.equal(proved({ arguments: [callback([item, dynamic], boolean)] }), false, 'a boxed index')
  assert.equal(proved({ arguments: [callback([item, number, dynamic], boolean)] }), false, 'a boxed receiver')
  assert.equal(proved({ arguments: [callback([item], boolean, dynamic)] }), false, 'a callback with its own receiver')
  assert.equal(proved({ arguments: [callback([item], boolean), item] }), false, 'a thisArg')
  assert.equal(proved({ arguments: [dynamic] }), false, 'an unknown callback')
  assert.equal(proved({ key: 'computed' }), false, 'a member chosen at run time')
  assert.equal(proved({ member: 'forEach' }), false, 'the declared convention answers this one')
  assert.equal(
    proved({
      receiver: { kind: 'tagged-union', arms: [arrayOf(item), arrayOf(other)].map((value) => ({ value })) } as unknown as Representation
    }),
    false,
    'a union receiver'
  )
})
