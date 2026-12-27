import assert from 'node:assert/strict'
import test from 'node:test'
import type { DeclarationId, StructuralTypeId } from '../identity/ids.js'
import type { Representation } from '../representation/model.js'
import { defaultRecordLayoutPolicy } from '../representation/policies.js'
import { createCppConversionRegistry } from '../targets/cpp/conversions.js'
import { emptyCaptureIndex } from '../targets/cpp/emit-context.js'
import { recipeText, type ConversionSite } from '../targets/cpp/emit-narrowing.js'
import type { ConversionNode } from './algebra.js'
import { createConversionNodes } from './nodes.js'
import { recipeClosureOf } from './recipe-closure.js'

const item: Representation = {
  kind: 'class-ref',
  declaration: 'item' as DeclarationId,
  shapeId: 'item',
  ancestors: [],
  ownership: 'shared-refcount'
}
const context: Representation = { ...item, declaration: 'context' as DeclarationId, shapeId: 'context' }
const args: Representation = { kind: 'array-object', element: item, ownership: 'shared-refcount', extension: null }
const callback = (value: Representation, result: Representation): Extract<Representation, { kind: 'function-value-dispatch' }> => ({
  kind: 'function-value-dispatch',
  abi: {
    parameters: [{ value, passing: 'by-value', ownership: value.kind === 'undefined' ? 'owned' : 'shared-refcount' }],
    receiver: null,
    restFrom: null,
    result
  }
})
const held = callback(context, item)
const positional = callback(args, { kind: 'optional', payload: item, absence: 'undefined' })
const unionOf = (...values: Representation[]): Representation => ({
  kind: 'tagged-union',
  arms: values.map((value, index) => ({
    value,
    tag: String(index),
    semanticType: String(index) as StructuralTypeId,
    runtimeDiscriminator: { kind: value.kind === 'function-value-dispatch' ? 'unverifiable-callable' : 'carrier' }
  }))
})

test('a checked callback union recovers only the exact ignored-argument adapter and cites its new frame', () => {
  const conversions = createConversionNodes({ registry: createCppConversionRegistry(), nodes: new Map() })
  assert.equal(conversions.nodeFor(held, positional).capability.kind, 'never')
  const node = conversions.assertedUnionFor(unionOf(held, positional), positional, false)
  assert.ok(node?.capability.kind === 'static')
  const recovery = node.capability.materializer.assertedCallbacks
  assert.equal(recovery?.length, 1)
  const plan = recovery?.[0]
  assert.ok(plan)
  assert.equal(plan.index, 0)
  const closure = recipeClosureOf([node], conversions.nodeById)
  assert.ok(closure.has(plan.store.id))
  assert.ok(closure.has(plan.read.id))
  assert.equal(plan.read.source, plan.store.source)
  assert.equal(plan.read.target, positional)
  assert.ok(plan.read.source.kind === 'function-value-dispatch')
  assert.equal(plan.read.source.abi.parameters.length, 0)
  const site: ConversionSite = {
    conversions,
    layouts: defaultRecordLayoutPolicy,
    classes: new Map(),
    captures: emptyCaptureIndex,
    functionFacts: new Map(),
    printerDrift: [],
    owner: 'asserted-callback',
    conversionIsCertified: (id) => closure.has(id)
  }
  const rendered = recipeText(site, node, 'get_callback()')
  assert.equal(rendered?.split('get_callback()').length, 2)
  assert.ok(rendered?.includes('::recorded<&Held::dropArguments>()'))
  assert.ok(rendered?.includes('unhomedUnionArm'))
  assert.equal(rendered?.includes('.length'), false)
  assert.equal(recipeText({ ...site, conversionIsCertified: (id) => id !== plan.store.id }, node, 'value'), null)
  assert.equal(conversions.nodeFor(held, positional).capability.kind, 'never')
})

test('an unchecked receiver, rest slot or incompatible result cannot inherit a zero-argument conversion', () => {
  const conversions = createConversionNodes({ registry: createCppConversionRegistry(), nodes: new Map() })
  for (const other of [
    { ...held, abi: { ...held.abi, receiver: context } },
    { ...held, abi: { ...held.abi, restFrom: 0 } },
    { ...held, abi: { ...held.abi, argumentsFrame: 'actual' as const, restFrom: 0 } },
    { ...held, abi: { ...held.abi, result: context } }
  ]) {
    const node = conversions.assertedUnionFor(unionOf(other, positional), positional, false)
    assert.ok(node?.capability.kind === 'static')
    assert.equal(node.capability.materializer.assertedCallbacks, undefined)
  }
})

test('a direct binding or property read cannot identify a callback by its requested frame', () => {
  const conversions = createConversionNodes({ registry: createCppConversionRegistry(), nodes: new Map() })
  const source = unionOf(held, positional, callback({ kind: 'undefined' }, item))
  const expected = conversions.assertedUnionFor(source, positional, false)
  assert.ok(expected?.capability.kind === 'static')
  const render = (node: ConversionNode): string | null => {
    const closure = recipeClosureOf([node], conversions.nodeById)
    const site: ConversionSite = {
      conversions,
      layouts: defaultRecordLayoutPolicy,
      classes: new Map(),
      captures: emptyCaptureIndex,
      functionFacts: new Map(),
      printerDrift: [],
      owner: 'inline-callback',
      conversionIsCertified: (id) => closure.has(id)
    }
    return recipeText(site, node, 'get_callback()')
  }
  for (const node of [conversions.nodeFor(source, positional), conversions.fieldReadFor(source, positional)]) {
    assert.deepEqual(node.capability, expected.capability)
    const rendered = render(node)
    assert.ok(rendered?.includes('::recorded<&Held::dropArguments>()'))
    assert.ok(rendered?.includes('.is<2>()'))
    assert.equal(rendered?.split('get_callback()').length, 2)
  }
  // Even the underlying narrowing operation must not read the last
  // candidate unconditionally when a live arm has no valid conversion.
  const nested = render(conversions.nodeFor(unionOf({ kind: 'null' }, source), positional))
  assert.ok(nested?.includes('.is<2>()'))
  assert.ok(nested?.includes('unhomedUnionArm'))
})
