import assert from 'node:assert/strict'
import test from 'node:test'
import type { IrValueId, StructuralTypeId } from '../../identity/ids.js'
import { representationKey, type Representation } from '../../representation/model.js'
import type { EmitContext } from './emit-context.js'
import { nativeFieldViewReadForText } from './emit-native-field-view.js'

test('a native field view read honors certified absent Array and primitive members', () => {
  const array: Representation = {
    kind: 'array-object',
    ownership: 'shared-refcount',
    element: { kind: 'scalar', domain: 'number' },
    extension: null
  }
  const record: Representation = { kind: 'record', ownership: 'shared-refcount', shapeId: 'mixed-view', fields: [], accessors: [] }
  const number: Representation = { kind: 'scalar', domain: 'number' }
  const string: Representation = { kind: 'string' }
  const receiver: Representation = {
    kind: 'tagged-union',
    arms: [record, array, number, string, { kind: 'null' } as const].map((value, index) => ({
      tag: String(index),
      value,
      semanticType: String(index) as StructuralTypeId,
      runtimeDiscriminator: { kind: 'carrier' }
    }))
  }
  const value = 'receiver' as IrValueId
  const context = {
    valueNames: new Map([[value, 'receiver']]),
    deferredTexts: new Map(),
    pendingPacks: new Map(),
    hostMemberReads: new Map(),
    hostClassReads: new Map(),
    classObjectReads: new Map(),
    hostNamespaceReads: new Map(),
    hostFunctionReads: new Map(),
    prototypeMethodReads: new Map()
  } as unknown as EmitContext
  const render = (proved: boolean, target: Representation = { kind: 'undefined' }): string =>
    nativeFieldViewReadForText(
      context,
      { value, representation: receiver },
      target,
      { receiver: value, carrier: representationKey(receiver), key: 'type', result: representationKey(target), sources: [] },
      () => null,
      undefined,
      proved ? new Set([array, number, string].map(representationKey)) : undefined
    )
  const admitted = render(true)
  for (const index of [1, 2, 3]) assert.ok(admitted.includes(`is<${index}>()) { return gea::Undefined{}; }`))
  assert.ok(admitted.includes('is<4>()) { gea::host::throwRuntimeError'))
  assert.ok(render(false).includes('is<2>()) { gea::host::throwRuntimeError'))
  assert.ok(admitted.includes('gea::record::readLiveField'))
  assert.ok(!admitted.includes('an Array arm has no certified element route'))
  assert.ok(render(false).includes('an Array arm has no certified element route'))
  assert.throws(
    () => render(true, { kind: 'string' }),
    (error) => error instanceof Error && error.message.includes('the certified absent Array member lost its undefined result carrier')
  )
})
