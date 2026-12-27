import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { compile } from '../compiler.js'
import { callableBuiltinResolution, callableMutationFactsOf, callableWriteTargetsOf } from './callable-origins.js'

const entry = resolve('test/runtime/object-assign-literal-target-merges-optional-options.runtime.ts')
const compileSource = (source?: string) =>
  compile({
    rootFileNames: [entry],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    closedScriptScope: true,
    includeIr: true,
    ...(source === undefined ? {} : { sourceOverlay: new Map([[entry, source]]) })
  })

test('native bulk writers retain the actual source slot and source argument order', () => {
  const result = compileSource()
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  const operation = [...result.graph.operations.values()].find(
    (operation) => operation.family === 'invocation' && operation.intrinsicMutation === 'object-assign'
  )
  assert.ok(operation?.family === 'invocation')
  assert.ok(operation.nativeOwnAssignment)
  assert.deepEqual(
    operation.nativeOwnAssignment.sources.map((source) => source.ordinal),
    [1, 2]
  )
  assert.equal(operation.nativeOwnAssignment.targets.length, 1)
  for (const resultId of [
    ...operation.nativeOwnAssignment.targets,
    ...operation.nativeOwnAssignment.sources.flatMap((source) => source.roots.map((root) => root.allocation))
  ]) {
    const origin = result.graph.operations.get(result.graph.results.get(resultId)!)
    assert.equal(origin?.family, 'allocation', 'storage names the allocation, rather than its final initialization result')
    assert.equal(origin?.family === 'allocation' && origin.allocated, 'object-literal')
  }
  const targetOperand = operation.operands.find((operand) => operand.role === 'argument' && operand.ordinal === 0)
  assert.notEqual(
    targetOperand?.source.kind === 'result' ? targetOperand.source.result : null,
    operation.nativeOwnAssignment.targets[0],
    'the executable target operand still waits for initialization'
  )
  const depth = callableWriteTargetsOf(result.graph).filter((writer) => writer.operation === operation && writer.key === 'depth')
  assert.equal(depth.length, 1)
  assert.equal(depth[0]!.value, null, 'copying a source slot does not evaluate its initializer again')
  assert.equal(depth[0]!.copiedSlot?.ordinal, 2)
  assert.equal(
    depth[0]!.copiedSlot?.values.some(
      (value) => value.source.kind === 'constant' && value.source.literal === 'number' && value.source.text === '1'
    ),
    true
  )
  assert.equal(depth[0]!.resultContract, 'receiver')
})

test('an opaque bulk source remains an unknown-key mutation rather than a partial typed inventory', () => {
  const result = compileSource(`
    export {};
    declare const source: Record<string, number>;
    const target = { label: 'before' };
    Object.assign(target, source);
  `)
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  const operation = [...result.graph.operations.values()].find(
    (operation) => operation.family === 'invocation' && operation.intrinsicMutation === 'object-assign'
  )
  assert.ok(operation?.family === 'invocation')
  assert.equal(operation.nativeOwnAssignment === undefined, true)
  const writers = callableWriteTargetsOf(result.graph).filter((writer) => writer.operation === operation)
  assert.equal(writers.length, 1)
  assert.equal(writers[0]!.key, null)
  assert.equal(writers[0]!.copiedSlot, undefined)
})

test('native slot reads and bulk copies publish detached constant witnesses without a checker site', () => {
  const result = compileSource(`
    const target = Object.assign({}, { slot: [1, 2].length });
    console.log(target.slot);
  `)
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  const operations = [...result.graph.operations.values()]
  const copy = operations.find((operation) => operation.family === 'invocation' && operation.nativeOwnAssignment)
  const read = operations.find((operation) => operation.family === 'property' && operation.nativeOwnSlot?.key === 'slot')
  const expected = { kind: 'constant', text: '2', literal: 'number' }
  assert.deepEqual(copy?.family === 'invocation' && copy.nativeOwnAssignment?.sources[0]?.roots[0]?.slots[0]?.values[0]?.source, expected)
  assert.deepEqual(read?.family === 'property' && read.nativeOwnSlot?.roots[0]?.values[0]?.source, expected)
})

const assignmentFactsOf = (donors: string) => {
  const result = compileSource(`
    export {}
    class Panel {
      value = 7
      read() { return this.value }
    }
    function attach(target: () => number, source: { settings: number }) {
      const settings = 1
      return Object.assign(target, ${donors})
    }
    const panel = new Panel()
    console.log(panel.read.bind(panel)(), Panel.prototype.read.call(panel))
    console.log(attach(() => 3, { settings: 2 })())
  `)
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  const facts = callableMutationFactsOf(result.graph, result.representations.plan)
  return { facts, result }
}

test('spelled data donors on a callable parameter leave unrelated invocation methods intact', () => {
  const { facts, result } = assignmentFactsOf('{ settings }, { suspend: () => false }')
  assert.deepEqual(facts.anonymousProperties, new Set(['settings', 'suspend']))
  assert.equal(callableBuiltinResolution(facts, null, 'bind'), 'builtin')
  assert.equal(callableBuiltinResolution(facts, null, 'call'), 'builtin')
  assert.ok(result.certificate && result.source, JSON.stringify(result.refusals))
})

test('an immediate donor that names an invocation method still invalidates that method', () => {
  for (const name of ['bind', 'call', 'apply'] as const) {
    const { facts } = assignmentFactsOf(`{ ${name}: () => 4 }`)
    assert.equal(callableBuiltinResolution(facts, null, name), 'ordinary-property')
    assert.ok(facts.anonymousProperties.has(name))
  }
})

test('unproven or hidden donor keys still prevent builtin invocation rewrites', () => {
  for (const donor of ['source', '{ settings }, source', '{ ...source }', '{ settings, bind: () => 4 } as { settings: number }']) {
    const { facts } = assignmentFactsOf(donor)
    assert.equal(callableBuiltinResolution(facts, null, 'bind'), 'ordinary-property', donor)
  }
})

const getterAssignment = (donor: string, before = '', setup = '') => {
  const result = compileSource(`
    export {}
    ${before}
    function make(enabled: boolean) {
      if (!enabled) return null
      return { update: (time: number) => time, settings: () => true, suspend: () => false }
    }
    function attach(state: ReturnType<typeof make>) {
      if (!state) return null
      ${setup}
      return Object.assign(state.update, ${donor})
    }
    class Panel {
      state = make(true)
      get handle() { return attach(this.state) }
      read() { return 7 }
    }
    const panel = new Panel()
    console.log(panel.read.bind(panel)(), panel.handle?.(3))
  `)
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  const facts = callableMutationFactsOf(result.graph, result.representations.plan)
  return { facts, result }
}

test('a getter can publish the assigned function without exposing its immediate donor', () => {
  const { facts, result } = getterAssignment('{ settings: state.settings, suspend: state.suspend }')
  assert.deepEqual(facts.anonymousProperties, new Set(['settings', 'suspend']))
  assert.equal(callableBuiltinResolution(facts, null, 'bind'), 'builtin')
  assert.ok(result.certificate && result.source, JSON.stringify(result.refusals))
})

test('publishing a copied function does not excuse a hidden name, an aliased donor or a prototype mutation', () => {
  const cases = [
    getterAssignment('{ settings: state.settings, bind: () => 4 } as { settings: () => boolean }'),
    getterAssignment('donor', '', 'const donor = { settings: state.settings }'),
    getterAssignment('{ settings: state.settings }', "Object.defineProperty(Object.prototype, 'settings', { value: 1, writable: true })")
  ]
  for (const { facts } of cases) assert.equal(callableBuiltinResolution(facts, null, 'bind'), 'ordinary-property')
})
