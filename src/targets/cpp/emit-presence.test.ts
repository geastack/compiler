import assert from 'node:assert/strict'
import test from 'node:test'
import type { Representation } from '../../representation/model.js'
import { absenceComparisonText, booleanTestText, definedTestText, presenceTestText } from './emit-presence.js'
import { strictEqualityText } from './emit-equality.js'

const reference: Representation = {
  kind: 'class-ref',
  declaration: 'native-presence' as never,
  shapeId: 'native-presence',
  ownership: 'shared-refcount',
  ancestors: []
}
const wrapped: Representation = { kind: 'optional', payload: reference, absence: 'undefined' }
const union: Representation = {
  kind: 'tagged-union',
  arms: [wrapped, { kind: 'string' } as Representation].map((value, index) => ({
    tag: String(index),
    value,
    semanticType: `presence-${index}` as never,
    runtimeDiscriminator: { kind: 'carrier' }
  }))
}

test('optional invocation inspects the entry of a bare CallableObject before dispatch', () => {
  const callback: Representation = {
    kind: 'function-value-dispatch',
    abi: { receiver: null, parameters: [], result: { kind: 'void' }, restFrom: null }
  }
  const present = '((handler).invoke != nullptr)'
  assert.equal(presenceTestText('handler', callback), present)
  assert.equal(booleanTestText('handler', callback), present)
  assert.equal(definedTestText('handler', callback), present)
  const wrapped = presenceTestText('handler', { kind: 'optional', payload: callback, absence: 'undefined' })
  assert.ok(wrapped.includes('has_value()') && wrapped.includes('.invoke != nullptr'))
  const value = { text: 'handler', representation: callback }
  assert.equal(absenceComparisonText('===', value, { text: 'undefined', representation: { kind: 'undefined' } }), `!(${present})`)
  assert.equal(absenceComparisonText('===', value, { text: 'nullptr', representation: { kind: 'null' } }), 'false')
})

test('host truthiness reads only carriers that can encode null', () => {
  const nullable: Extract<Representation, { kind: 'native-handle' }> = {
    kind: 'native-handle',
    native: 'HostHandle',
    protocol: 'host',
    version: 1,
    bases: [],
    call: null,
    construct: null
  }
  const value: Representation = { ...nullable, nonNullableCarrier: true }
  assert.equal(presenceTestText('receiver', value), 'true')
  assert.equal(booleanTestText('receiver', value), 'true')
  assert.equal(booleanTestText('receiver', nullable), 'static_cast<bool>(receiver)')
  assert.equal(booleanTestText('receiver', { kind: 'optional', payload: value, absence: 'null' }), '((receiver).has_value() && true)')
})

test('definedness and nullish presence recurse into optional native references in union arms', () => {
  const defined = definedTestText('value', union)
  assert.ok(defined.includes('is<0>()'))
  assert.ok(defined.includes('has_value()'))
  assert.ok(defined.includes('isUndefined()'))
  const present = presenceTestText('value', union)
  assert.ok(present.includes('is<0>()'))
  assert.ok(present.includes('has_value()'))
  assert.ok(present.includes('static_cast<bool>'))
})

test('strict comparisons distinguish a native null payload from undefined inside a union optional', () => {
  const value = { text: 'value', representation: union }
  const isNull = absenceComparisonText('===', value, { text: 'nullptr', representation: { kind: 'null' } })
  const isUndefined = absenceComparisonText('===', value, { text: 'undefined', representation: { kind: 'undefined' } })
  assert.ok(isNull?.includes('== nullptr'))
  assert.ok(isUndefined?.includes('isUndefined()'))
  assert.ok(isNull?.includes('has_value()'))
  assert.ok(isUndefined?.includes('has_value()'))
})

test('two optional carriers compare payload absence with outer absence in both directions', () => {
  const equality = strictEqualityText('===', { text: 'left', representation: wrapped }, { text: 'right', representation: wrapped })
  assert.ok(equality)
  assert.ok(equality.includes('(*left).isUndefined()'))
  assert.ok(equality.includes('(*right).isUndefined()'))
})
