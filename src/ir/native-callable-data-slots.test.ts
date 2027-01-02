import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile, type CompilationResult } from '../compiler.js'
import { allOperationsOf, type IrBody, type IrOperation } from './model.js'
import { nativeCallableDataSlotInputOf, nativeCallableDataSlotMatches, nativeCallableDataSlotsOf } from './native-callable-data-slots.js'
import { callableOwnDataWriterAt } from '../semantics/callable-own-data-slots.js'
import { nodeOfOperation, type StructuralTypeId } from '../identity/ids.js'

const entry = resolve('test/runtime/native-function-data-slots.runtime.ts')
const original = readFileSync(entry, 'utf8')
const compileSource = (source = original) =>
  compile({
    rootFileNames: [entry],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    closedScriptScope: true,
    includeIr: true,
    sourceOverlay: new Map([[entry, source]])
  })
const operationsOf = (result: CompilationResult): IrOperation[] =>
  (result.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
const receiptsOf = (result: CompilationResult) =>
  operationsOf(result).flatMap((operation) =>
    (operation.kind === 'get' || operation.kind === 'set' || operation.kind === 'call') && operation.nativeCallableDataSlot
      ? [{ operation, receipt: operation.nativeCallableDataSlot }]
      : []
  )

const primitivesOf = (result: CompilationResult, type: StructuralTypeId): string[] => {
  const shape = result.graph.structuralTypes.get(type)?.shape
  if (shape?.kind === 'primitive' || shape?.kind === 'literal') return [shape.primitive]
  if (shape?.kind === 'union') return [...new Set(shape.members.flatMap((member) => primitivesOf(result, member)))].sort()
  return [shape?.kind ?? 'missing']
}

test('actual native Function data storage retains own descriptors and the installed physical call frame', () => {
  const result = compileSource()
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.notEqual(result.certificate, null, JSON.stringify(result.refusals))
  assert.notEqual(result.source, null, JSON.stringify(result.emissionRefusals))
  const receipts = receiptsOf(result)
  assert.equal(receipts.filter(({ operation }) => operation.kind === 'call').length, 3)
  assert.equal(receipts.filter(({ operation }) => operation.kind === 'get').length, 3)
  assert.match(result.source!, /gea::callableNativeDataSet/)
  assert.match(result.source!, /gea::callableNativeDataGet/)
  assert.ok(!result.source!.includes('gea::callableDynamicSet'))
  const sourceCalls = [...result.graph.operations.values()].filter(
    (operation) => operation.family === 'invocation' && operation.selectedSignature?.sourceFrame?.kind === 'ordinary-own-data'
  )
  assert.equal(sourceCalls.length, 2)
  for (const operation of sourceCalls) {
    assert.equal(operation.family, 'invocation')
    if (operation.family !== 'invocation') continue
    const selected = operation.selectedSignature!
    assert.equal(selected.parameters.length, 2)
    assert.equal(selected.minimumArity, 2)
    assert.deepEqual(result.graph.structuralTypes.get(selected.returnType)?.shape, { kind: 'primitive', primitive: 'string' })
    assert.equal(operation.results.find((value) => value.role === 'value')?.type, selected.returnType)
    assert.equal(operation.resultDivergence.kind, 'ordinary-own-data-call-return')
    assert.deepEqual(
      operation.operands.filter((operand) => operand.role === 'argument').map((operand) => operand.ordinal),
      [0, 1]
    )
  }
  const erasedLabel = receipts.find(({ operation, receipt }) => operation.kind === 'get' && receipt.key === 'label')
  assert.ok(erasedLabel)
  assert.equal(erasedLabel.operation.kind, 'get')
  if (erasedLabel.operation.kind === 'get') {
    assert.equal(erasedLabel.operation.receiver.representation.kind, 'function-value-dispatch')
    assert.equal(erasedLabel.receipt.materialization, null)
  }
  const call = receipts.find(({ receipt }) => receipt.key === 'call')!.receipt
  assert.equal(call.storage.kind, 'function-value-dispatch')
  if (call.storage.kind === 'function-value-dispatch') {
    assert.equal(call.storage.abi.result.kind, 'string')
    assert.equal(call.storage.abi.parameters.length, 2)
  }
})

test('inferred const and complete let writer domains retain the installed result through typeof', () => {
  const entry = resolve('test/runtime/native-function-own-call-inferred-locals.runtime.ts')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    closedScriptScope: true,
    includeIr: true
  })
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.notEqual(result.certificate, null, JSON.stringify(result.refusals))
  assert.notEqual(result.source, null, JSON.stringify(result.emissionRefusals))
  const operations = [...result.graph.operations.values()]
  const nativeResults = result.representations.nativeCallableData.results
  const initialized = operations.filter((operation) => operation.family === 'binding' && operation.action === 'initialize')
  for (const [name, expected] of [
    ['constant', ['string']],
    ['changing', ['number', 'string']],
    ['alias', ['string']]
  ] as const) {
    const binding = initialized.find((operation) => result.textOfNode(nodeOfOperation(operation.id))?.startsWith(`${name} =`))
    assert.ok(binding, name)
    assert.ok(binding.results[0])
    assert.deepEqual(primitivesOf(result, binding.results[0].type), expected, name)
    if (name === 'changing') assert.equal(nativeResults.has(binding.results[0].id), false, 'a first result cannot replace mutable storage')
  }
  const queries = operations.filter((operation) => operation.family === 'computation' && operation.form === 'typeof')
  assert.equal(queries.length, 4)
  for (const query of queries) {
    const name = result.textOfNode(nodeOfOperation(query.id))
    assert.ok(query.operands[0])
    assert.deepEqual(
      primitivesOf(result, query.operands[0].type),
      name === 'typeof changing' ? ['number', 'string'] : ['string'],
      name ?? ''
    )
  }
  assert.ok(!result.source!.includes('gea::callableDynamicSet'))
})

test('mixed callable writers cannot borrow the first installed physical frame', () => {
  const result = compileSource(`
    export {};
    function owner(value: string): number { return value.length }
    function secondOwner(value: string): number { return value.length }
    function installed(first: string, second: string): string { return first + second }
    function changed(first: string, second: string): number { return first.length + second.length }
    Reflect.set(owner, 'call', installed);
    Reflect.set(secondOwner, 'call', changed);
    let selected = owner.call;
    selected = secondOwner.call;
    console.log(typeof selected);
  `)
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  const nativeResults = result.representations.nativeCallableData.results
  const binding = [...result.graph.operations.values()].find(
    (operation) =>
      operation.family === 'binding' &&
      operation.action === 'initialize' &&
      result.textOfNode(nodeOfOperation(operation.id)) === 'selected = owner.call'
  )
  assert.ok(binding?.results[0])
  assert.equal(nativeResults.has(binding.results[0].id), false)
})

test('a void installed body gives its inferred local the actual undefined result', () => {
  const result = compileSource(`
    export {};
    function owner(value: string): number { return value.length }
    function installed(first: string, second: string): void { first.length; second.length; }
    Reflect.set(owner, 'call', installed);
    const observed = owner.call('first', 'second');
    console.log(typeof observed);
  `)
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.notEqual(result.certificate, null, JSON.stringify(result.refusals))
  assert.notEqual(result.source, null, JSON.stringify(result.emissionRefusals))
  const query = [...result.graph.operations.values()].find((operation) => operation.family === 'computation' && operation.form === 'typeof')
  assert.ok(query?.operands[0])
  assert.deepEqual(primitivesOf(result, query.operands[0].type), ['undefined'])
  assert.ok(result.manifest.runtimeHelpers.has('computation:typeof:undefined'))
})

test('a receipt cannot replace the source body, owner allocation, key or actual installation', () => {
  const result = compileSource()
  const row = receiptsOf(result)[0]
  assert.ok(row)
  for (const changed of [
    { ...row.receipt, owner: 'different-function' as never },
    { ...row.receipt, ownerAllocation: 'other-allocation' as never },
    { ...row.receipt, writer: 'other-store' as never },
    { ...row.receipt, key: 'apply' },
    { ...row.receipt, value: { ...row.receipt.value, value: 'other-source' as never } }
  ])
    assert.equal(nativeCallableDataSlotMatches(row.receipt, changed), false)
  const source = callableOwnDataWriterAt(result.representations.nativeCallableData.census, row.receipt.writer)?.value?.callable
  assert.ok(source)
  const bodies = new Map(
    (result.irBodies ?? []).map((body) => [
      body.owner,
      {
        ...body,
        blocks: new Map(
          [...body.blocks].map(([id, block]) => [
            id,
            {
              ...block,
              operations: block.operations.map((operation) =>
                operation.kind === 'allocate-callable' && operation.functionId === source
                  ? { ...operation, functionId: 'substituted-body' as never }
                  : operation
              )
            }
          ])
        )
      }
    ])
  )
  const expected = nativeCallableDataSlotsOf(
    nativeCallableDataSlotInputOf({
      bodies,
      graph: result.graph,
      deriver: result.representations.deriver,
      placements: result.projection.placements,
      classes: result.projection.classes,
      conversions: result.conversionCensus,
      nativeCallableData: result.representations.nativeCallableData,
      programConversions: null
    })
  )
  assert.ok(![...expected.values()].some((receipt) => receipt.writer === row.receipt.writer))
})

test('physical copies of a function resolve their own data installations', () => {
  const result = compileSource()
  const rows = result.irBodies ?? []
  const body = rows.find((candidate) =>
    [...candidate.blocks.values()].some((block) =>
      block.operations.some((operation) => operation.kind === 'get' && operation.nativeCallableDataSlot !== undefined)
    )
  )
  assert.ok(body)
  const owner = `${body.owner}:second-frame` as IrBody['owner']
  const inSecondFrame = <T>(value: T): T => JSON.parse(JSON.stringify(value).replaceAll(body.owner, owner)) as T
  const second: IrBody = {
    ...body,
    owner,
    entry: inSecondFrame(body.entry),
    values: new Map([...body.values].map(([value, carrier]) => [inSecondFrame(value), carrier])),
    blocks: new Map([...body.blocks].map(([id, block]) => [inSecondFrame(id), inSecondFrame(block)]))
  }
  const bodies = new Map([second, ...rows].map((frame) => [frame.owner, frame]))
  const receipts = nativeCallableDataSlotsOf(
    nativeCallableDataSlotInputOf({
      bodies,
      graph: result.graph,
      deriver: result.representations.deriver,
      placements: result.projection.placements,
      classes: result.projection.classes,
      conversions: result.conversionCensus,
      nativeCallableData: result.representations.nativeCallableData,
      programConversions: null
    })
  )
  for (const frame of [body, second]) {
    const reads = [...frame.blocks.values()]
      .flatMap(allOperationsOf)
      .filter((operation) => operation.kind === 'get' && operation.nativeCallableDataSlot)
    assert.ok(reads.length > 0)
    for (const read of reads) assert.ok(receipts.get(read)?.ownerAllocation.startsWith(`ssa|${frame.owner}|`))
  }
})

test('a discarded logical result does not publish an authenticated descriptor target', () => {
  const result = compileSource(`
    export {}
    function owner(): void {}
    Reflect.set(owner, 'label', 'installed')
    const own = Object.getOwnPropertyDescriptor(owner, 'name')
    own && own.configurable && Object.defineProperty(owner, 'name', { value: 'renamed' })
  `)
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.ok(result.source, JSON.stringify(result.emissionRefusals))
  assert.ok(operationsOf(result).some((operation) => operation.kind === 'call' && operation.nativeCallableDataWrite))
})

test('unsupported receiver entry, opaque publication, mutation and explicit Reflect Receiver cannot gain native storage', () => {
  for (const source of [
    original.replace('return `${this.name}:${value}:${extra}`', 'return `${this.call}:${value}:${extra}`'),
    original.replace(
      "Reflect.set(target, 'call', replacement)",
      "Reflect.set(target, 'call', replacement); Reflect.set(target, 'call', independent)"
    ),
    original.replace("Reflect.set(target, 'call', replacement)", "Reflect.set(target, 'call', replacement, target)"),
    original.replace("Reflect.set(target, 'call', replacement)", "console.log(target); Reflect.set(target, 'call', replacement)")
  ]) {
    const result = compileSource(source)
    assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
    const first = [...result.graph.operations.values()].find(
      (operation) => operation.family === 'invocation' && operation.intrinsicMutation === 'reflect-set'
    )
    assert.ok(first)
    assert.equal(result.representations.nativeCallableData.routeAt(first.id), null)
    assert.ok(!receiptsOf(result).some(({ receipt }) => receipt.writer === first.id))
    assert.equal(result.certificate, null, 'an unsupported native receipt cannot restore boxed Function data storage')
    assert.ok(result.refusals.some((refusal) => refusal.key === 'property-access:function:get:native-data-slot'))
  }
})

test('an opaque typed Function owner cannot box a typed stored Function without native storage authority', () => {
  const result = compileSource(`
    export {};
    function installed(value: string): string { return value }
    function install(owner: (value: string) => string) { Reflect.set(owner, 'label', installed) }
    declare function externalOwner(): (value: string) => string;
    install(externalOwner());
  `)
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.equal(result.certificate, null)
  assert.ok(result.refusals.some((refusal) => refusal.key === 'property-access:function:get:native-data-slot'))
})

test('reading a selected native own slot before installation fails its presence proof', () => {
  const result = compileSource(
    original.replace(
      "Reflect.set(target, 'call', replacement)",
      "console.log(target.call('argument', 'payload')); Reflect.set(target, 'call', replacement)"
    )
  )
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.equal(result.certificate, null)
  assert.ok(result.refusals.some((refusal) => refusal.key === 'property-access:function:get:native-data-slot'))
})

test('a closed typed Function slot cannot fall back to boxed storage when inherited descriptor proof is unavailable', () => {
  const result = compileSource(`
    export {};
    function owner(value: string): number { return value.length }
    function replacement(first: string, second: string): string { return first + second }
    declare function arbitrary(value: unknown): void;
    arbitrary('can reach constructor prototypes');
    Reflect.set(owner, 'call', replacement);
    console.log(owner.call('first', 'second'));
  `)
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.equal(result.certificate, null)
  assert.ok(result.refusals.some((refusal) => refusal.key === 'property-access:function:get:native-data-slot'))
})

const returned = readFileSync(resolve('test/runtime/native-function-factory-data.runtime.ts'), 'utf8')

test('a closed factory installs native data and closure fields on each result before it escapes', () => {
  const result = compileSource(returned)
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.notEqual(result.certificate, null, JSON.stringify(result.refusals))
  assert.notEqual(result.source, null, JSON.stringify(result.emissionRefusals))
  const reads = receiptsOf(result).filter(({ operation }) => operation.kind === 'get')
  assert.deepEqual(reads.map(({ receipt }) => receipt.key).sort(), ['enabled', 'pixels', 'pixels', 'reset'])
  for (const { receipt } of reads) {
    // Cross-frame reads must use the live owner table, never another body's SSA operand.
    assert.equal(receipt.presentRead, undefined)
    assert.equal(receipt.optionalRead, undefined)
    assert.equal(receipt.materialization, null)
  }
  assert.match(result.source!, /gea::callableNativeDataGet/)
  assert.doesNotMatch(result.source!, /gea::callableDynamicSet/)
})

test('a conditional factory write cannot prove that every returned Function has the field', () => {
  const result = compileSource(returned.replace('handler.pixels =', 'if (initial > 0) handler.pixels ='))
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.equal(result.certificate, null)
  assert.ok(result.refusals.some((refusal) => refusal.key === 'property-access:function:get:native-data-slot'))
})

test('a factory result published to an earlier reader cannot borrow a later installation', () => {
  const result = compileSource(
    returned.replace('handler.pixels =', 'read(handler); handler.pixels =') +
      `
    function read(input: ReturnType<typeof make>) {
      console.log(input.pixels[0])
    }
  `
  )
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.equal(result.certificate, null)
  assert.ok(result.refusals.some((refusal) => refusal.key === 'property-access:function:get:native-data-slot'))
})

const liftedMethod = readFileSync(resolve('test/runtime/native-function-optional-method-data.runtime.ts'), 'utf8')

test('lifting a receiver-independent closed method preserves both the optional entry and Function identity', () => {
  const result = compileSource(liftedMethod)
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.notEqual(result.certificate, null, JSON.stringify(result.refusals))
  assert.notEqual(result.source, null, JSON.stringify(result.emissionRefusals))
  const reads = receiptsOf(result).filter(({ operation, receipt }) => operation.kind === 'get' && receipt.key === 'join')
  assert.equal(reads.length, 4)
  for (const { receipt } of reads) {
    assert.equal(receipt.storage.kind, 'optional')
    assert.ok(receipt.optionalRead)
    assert.equal(receipt.materialization, null)
  }
})

test('an optional method that depends on its original receiver cannot borrow the receiver-independent write', () => {
  const result = compileSource(
    liftedMethod
      .replace('interface Job {', 'interface Job { amount: number')
      .replace('  join(): void', '  join(this: Job): void')
      .replace('const job = {\n  join() {\n    counter++', 'const job = {\n  amount: 1,\n  join(this: Job) {\n    counter += this.amount')
      .replaceAll('join?.()', 'join?.call(job)')
  )
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.equal(result.certificate, null)
  assert.ok(result.refusals.some((refusal) => refusal.key === 'property-access:function:get:native-data-slot'))
})

test('invoking a closed class-held native function with a scalar does not publish it to an open consumer', () => {
  const result = compileSource(`
    export {}
    function make(initial: number) {
      function handler(by: number): number { return initial += by }
      handler.pixels = new Float32Array([initial, initial + 1])
      handler.settings = () => ({ active: initial > 0 })
      handler.reset = (value: number) => { initial = value }
      return handler
    }
    class User {
      readonly h: ReturnType<typeof make>
      constructor(n: number) { this.h = make(n) }
      run() {
        const h = this.h
        if (h.settings().active) h.reset(h.pixels[0]!)
        return h(1)
      }
    }
    const u = new User(3)
    if (u.run() !== 4) throw Error('value')
  `)
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.notEqual(result.certificate, null, JSON.stringify(result.refusals))
  assert.notEqual(result.source, null, JSON.stringify(result.emissionRefusals))
  assert.deepEqual(
    receiptsOf(result)
      .filter(({ operation }) => operation.kind === 'get')
      .map(({ receipt }) => receipt.key)
      .sort(),
    ['pixels', 'reset', 'settings']
  )
})

const transferred = readFileSync(resolve('test/runtime/native-function-transferred-data.runtime.ts'), 'utf8')

test('a closed native callback retains its own data across storage and optional selection', () => {
  const result = compileSource(transferred)
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.ok(result.source, JSON.stringify(result.emissionRefusals))
  const reads = receiptsOf(result).filter(({ operation, receipt }) => operation.kind === 'get' && receipt.key === 'values')
  assert.equal(reads.length, 4)
  for (const { receipt } of reads) {
    assert.equal(receipt.storage.kind, 'typed-array')
    assert.equal(receipt.materialization, null)
  }
})

test('a stored callback observed by opaque code cannot rely on its original installation', () => {
  const result = compileSource(transferred.replace('runners.run()', 'console.log(runners.steps[0]); runners.run()'))
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.equal(result.certificate, null)
  assert.ok(result.refusals.some((refusal) => refusal.key === 'property-access:function:get:native-data-slot'))
})

test('a guarded native callback read cannot borrow another optional chain’s receiver', () => {
  const result = compileSource(readFileSync(resolve('test/runtime/native-function-guarded-data.runtime.ts'), 'utf8'))
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.ok(result.source, JSON.stringify(result.emissionRefusals))
  const reads = operationsOf(result).filter((op) => op.kind === 'get' && op.nativeCallableDataSlot?.key === 'data')
  assert.equal(reads.length, 2)
  const [first, second] = reads
  assert.ok(first?.kind === 'get' && second?.kind === 'get')
  const changed = { ...first, receiver: second.receiver }
  const bodies = new Map(
    (result.irBodies ?? []).map((body) => [
      body.owner,
      {
        ...body,
        blocks: new Map(
          [...body.blocks].map(([id, block]) => [
            id,
            {
              ...block,
              operations: block.operations.map((op) => (op === first ? changed : op))
            }
          ])
        )
      }
    ])
  )
  const expected = nativeCallableDataSlotsOf(
    nativeCallableDataSlotInputOf({
      bodies,
      graph: result.graph,
      deriver: result.representations.deriver,
      placements: result.projection.placements,
      classes: result.projection.classes,
      conversions: result.conversionCensus,
      nativeCallableData: result.representations.nativeCallableData,
      programConversions: null
    })
  )
  assert.ok(!expected.has(changed))
  assert.ok(expected.has(second))
})

const awaitingCallback = readFileSync(resolve('test/runtime/native-function-awaited-data.runtime.ts'), 'utf8')

test('a direct async result preserves its optional native callback and visible own data', () => {
  const result = compileSource(awaitingCallback)
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.ok(result.source, JSON.stringify(result.emissionRefusals))
  assert.deepEqual(
    receiptsOf(result)
      .filter(({ operation }) => operation.kind === 'get')
      .map(({ receipt }) => receipt.key),
    ['info']
  )
})

test('awaiting cannot authenticate a thenable, an escaped callback or an indirect promise', () => {
  for (const source of [
    awaitingCallback.replace('return run', "Reflect.set(run, 'then', () => 3); return run"),
    awaitingCallback.replace('ready(4)', 'console.log(ready); ready(4)'),
    awaitingCallback.replace('const ready = await prepare(true)', 'const pending = prepare(true); const ready = await pending')
  ]) {
    const result = compileSource(source)
    assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
    assert.equal(result.certificate, null)
    assert.ok(
      result.refusals.some((refusal) => refusal.key === 'property-access:function:get:native-data-slot'),
      JSON.stringify(result.refusals)
    )
  }
})

const guardedMethod = readFileSync(resolve('test/runtime/native-function-guarded-method-data.runtime.ts'), 'utf8')

test('named record literals keep the exact Function identity through registration and the consumer', () => {
  const result = compileSource(readFileSync(resolve('test/runtime/assigned-native-function-named-record.runtime.ts'), 'utf8'))
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.ok(result.source, JSON.stringify(result.emissionRefusals))
  const { callableFlow } = nativeCallableDataSlotInputOf({
    bodies: new Map((result.irBodies ?? []).map((body) => [body.owner, body])),
    graph: result.graph,
    deriver: result.representations.deriver,
    placements: result.projection.placements,
    classes: result.projection.classes,
    conversions: result.conversionCensus,
    nativeCallableData: result.representations.nativeCallableData,
    programConversions: null
  })
  const definitions = [...(callableFlow.closedCallableFieldInstallations ?? [])].filter(
    (op) => op.kind === 'define-own-property' && op.receiver.representation.kind === 'native-record-ref'
  )
  assert.equal(definitions.length, 3)
  const slots = receiptsOf(result).filter(({ receipt }) => receipt.optionalRead)
  assert.deepEqual(slots.map(({ receipt }) => receipt.key).sort(), ['driver', 'helper'])
  assert.equal(slots[0]!.receipt.owner, slots[1]!.receipt.owner)
})

test('open optional receivers require an authenticated unique native installer, including on replay', () => {
  const source = readFileSync(resolve('test/runtime/observed-optional-function-data.runtime.ts'), 'utf8')
  const result = compileSource(source)
  assert.notEqual(result.source, null, JSON.stringify(result.emissionRefusals))
  const reads = receiptsOf(result).filter(({ receipt }) => receipt.optionalRead?.observedDescriptor)
  assert.equal(reads.length, 4)
  for (const { receipt } of reads) {
    const { observedDescriptor: _discarded, ...optionalRead } = receipt.optionalRead!
    const changed = { ...receipt, optionalRead }
    assert.equal(nativeCallableDataSlotMatches(receipt, changed), false)
  }
  const second = compileSource(
    source.replace(
      'tick({ sample: (x, y) => x - y })',
      'const changed: Sample = (x, y) => x - y; changed.above = (x, y) => y > x; tick({ sample: changed })'
    )
  )
  assert.equal(second.certificate, null)
  assert.ok(second.refusals.some((refusal) => refusal.key === 'property-access:function:get:native-data-slot'))
})

test('a nullish alternative without present stores still selects the installed descriptor', () => {
  const source = readFileSync(resolve('test/runtime/optional-function-data-transfer.runtime.ts'), 'utf8')
  const result = compileSource(source.replace('tick({ sample: (x, y) => x - y })', 'tick({ sample: null })'))
  assert.notEqual(result.certificate, null, JSON.stringify(result.refusals))
  assert.notEqual(result.source, null, JSON.stringify(result.emissionRefusals))
})

test('a plain alternative selected by coalescing cannot contribute a second untracked descriptor', () => {
  const source = readFileSync(resolve('test/runtime/optional-function-data-transfer.runtime.ts'), 'utf8')
  const result = compileSource(
    source.replace(
      'tick({ sample: (x, y) => x - y })',
      'const changed: Sample = (x, y) => x - y; changed.above = (x, y) => y > x; tick({ sample: changed })'
    )
  )
  assert.equal(result.certificate, null)
  assert.ok(result.refusals.some((refusal) => refusal.key === 'property-access:function:get:native-data-slot'))
})

test('a lexical receiver stays open if the enclosing class instance is published', () => {
  const source = readFileSync(resolve('test/runtime/assigned-native-function-named-record.runtime.ts'), 'utf8')
  const result = compileSource(source.replace('stage.warm()', 'console.log(stage)\n  stage.warm()'))
  assert.equal(result.certificate, null)
  assert.ok(result.refusals.some((refusal) => refusal.key === 'property-access:function:get:native-data-slot'))
})

test('a reflective getter on a specialized optional member still opens the receiver', () => {
  const source = readFileSync(resolve('test/runtime/assigned-native-function-named-record.runtime.ts'), 'utf8')
  const result = compileSource(
    source.replace('checkDirect({ stage })', "Object.defineProperty(stage, 'extra', { get() { return 1 } })\n  checkDirect({ stage })")
  )
  assert.equal(result.certificate, null)
  assert.ok(result.refusals.some((refusal) => refusal.key === 'property-access:function:get:native-data-slot'))
})

test('reading an optional record member from a constructor does not publish the captured receiver', () => {
  const source = readFileSync(resolve('test/runtime/assigned-native-function-named-record.runtime.ts'), 'utf8')
  const result = compileSource(
    source.replace('enabled = available(this)', 'enabled: boolean\n  constructor() { this.enabled = available(this) }')
  )
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.ok(result.source, JSON.stringify(result.emissionRefusals))
  assert.deepEqual(
    receiptsOf(result)
      .filter(({ receipt }) => receipt.optionalRead)
      .map(({ receipt }) => receipt.key)
      .sort(),
    ['driver', 'helper']
  )
})

const assignedFactory = `
function make(value: number) {
  const task = () => value
  const field = () => value + 1
  return Object.assign(task, { field })
}
const task = make(2)
console.log(task.field())
`

test('a closed factory copies the exact native field and observes it through each callable identity', () => {
  const result = compileSource(assignedFactory)
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.ok(result.source, JSON.stringify(result.emissionRefusals))
  assert.match(result.source, /gea::callableNativeDataSet/)
  assert.match(result.source, /gea::callableNativeDataGet/)
  assert.equal(receiptsOf(result).filter(({ receipt }) => receipt.key === 'field').length, 1)
})

const assignedMultiFieldFactory = `
function make(value: number) {
  const task = () => value
  const field = () => value + 1
  const other = () => value + 2
  return Object.assign(task, { field, other })
}
const task = make(2)
console.log(task.field(), task.other())
`

test('a closed multi-field literal authenticates each native Function data read from its own definition', () => {
  const result = compileSource(assignedMultiFieldFactory)
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.ok(result.source, JSON.stringify(result.emissionRefusals))
  assert.deepEqual(
    receiptsOf(result)
      .filter(({ operation }) => operation.kind === 'get')
      .map(({ receipt }) => receipt.key)
      .sort(),
    ['field', 'other']
  )
  assert.match(result.source, /gea::callableNativeDataSet/)
  assert.match(result.source, /gea::callableNativeDataGet/)
})

test('a multi-field donor cannot lend a native Function receipt after mutation, exposure or an open key', () => {
  for (const donor of [
    'const copy = { field, other }; copy.field = () => value + 4; return Object.assign(task, copy)',
    'const copy = { field, other }; console.log(copy); return Object.assign(task, copy)',
    "const copy = { field, other }; const key: 'field' | 'other' = value > 0 ? 'field' : 'other'; copy[key] = () => value + 4; return Object.assign(task, copy)",
    'return Object.assign(task, { field, get other() { return () => value + 2 } })',
    'return Object.assign(task, { field, other }, { field: () => value + 4 })',
    'return Object.assign(task, { field, other, __proto__: { field: () => value + 4 } })'
  ]) {
    const source = assignedMultiFieldFactory.replace('return Object.assign(task, { field, other })', donor)
    const result = compileSource(source)
    assert.equal(result.certificate, null, donor)
    assert.ok(
      result.refusals.some((refusal) => refusal.key === 'property-access:function:get:native-data-slot'),
      donor
    )
  }
})

test('a copied field cannot borrow a factory proof after unrelated publication or descriptor replacement', () => {
  for (const effect of [
    "Reflect.deleteProperty(task, 'field')",
    "Object.defineProperty(task, 'field', { value: () => 6 })",
    'console.log(task)'
  ]) {
    const result = compileSource(assignedFactory.replace('console.log(task.field())', effect + '\nconsole.log(task.field())'))
    assert.equal(result.certificate, null, effect)
    assert.ok(
      result.refusals.some((refusal) => refusal.key === 'property-access:function:get:native-data-slot'),
      effect
    )
  }
})

test('a guarded native method reads its own data from the same optional receiver', () => {
  const result = compileSource(guardedMethod)
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.ok(result.source, JSON.stringify(result.emissionRefusals))
  const reads = operationsOf(result).filter((op) => op.kind === 'get' && op.nativeCallableDataSlot?.key === 'settings')
  assert.equal(reads.length, 2)
})

test('an optional method guard never hides another exposure of its callable receiver', () => {
  const result = compileSource(guardedMethod + '\nconsole.log(renderer.focus)\n')
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.equal(result.certificate, null)
  assert.ok(result.refusals.some((refusal) => refusal.key === 'property-access:function:get:native-data-slot'))
})

const fieldCallback = readFileSync(resolve('test/runtime/native-function-class-field-data.runtime.ts'), 'utf8')

test('a receiver-free callback stored in a native class field can use its original scalar frame', () => {
  const result = compileSource(fieldCallback)
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.ok(result.certificate, JSON.stringify(result.refusals))
  assert.ok(result.source, JSON.stringify(result.emissionRefusals))
  const writes = operationsOf(result).filter((operation) => operation.kind === 'set' && operation.nativeCallableDataWrite)
  assert.equal(writes.length, 2)
})

test('publishing a class field callback remains observable even after an authentic call', () => {
  const result = compileSource(fieldCallback + '\nconsole.log(renderer.update)\n')
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.equal(result.certificate, null)
  assert.ok(result.refusals.some((refusal) => refusal.key === 'property-access:function:get:native-data-slot'))
})

const cachedCallback = readFileSync(resolve('test/runtime/native-function-map-data.runtime.ts'), 'utf8')

test('a native map retains callback identity and storage across lookup', () => {
  for (const source of [cachedCallback, cachedCallback.replace('new WeakMap', 'new Map')]) {
    const result = compileSource(source)
    assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
    assert.ok(result.certificate, JSON.stringify(result.refusals))
    assert.ok(result.source, JSON.stringify(result.emissionRefusals))
    const reads = receiptsOf(result).filter(({ operation }) => operation.kind === 'get')
    assert.match(result.source, /\(\*gea_data_value\)\.isUndefined\(\)/)
    assert.deepEqual(reads.map(({ receipt }) => receipt.key).sort(), ['active', 'active', 'active', 'initial'])
    for (const { receipt } of reads) assert.equal(receipt.materialization, null)
  }
})

test('publishing a callback cache or obtaining values through opaque code cannot preserve owner proof', () => {
  for (const source of [
    cachedCallback.replace('const cached =', 'console.log(actions); const cached ='),
    cachedCallback.replace('const cached =', 'declare function alternate(): Action; actions.set(first,alternate()); const cached =')
  ]) {
    const result = compileSource(source)
    assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
    assert.equal(result.certificate, null)
    assert.ok(result.refusals.some((refusal) => refusal.key === 'property-access:function:get:native-data-slot'))
  }
})

test('a closure observes the current native Function table across an outer installation', () => {
  const result = compileSource(readFileSync(resolve('test/runtime/native-function-live-data.runtime.ts'), 'utf8'))
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.notEqual(result.certificate, null, JSON.stringify(result.refusals))
  assert.notEqual(result.source, null, JSON.stringify(result.emissionRefusals))
  const live = receiptsOf(result).find(({ receipt }) => receipt.key === 'bar' && receipt.optionalRead)
  assert.ok(live && live.operation.kind === 'get')
  assert.equal(live.receipt.storage.kind, 'string')
  assert.equal(live.operation.result.representation.kind, 'optional')
  assert.equal(live.receipt.materialization, null)
  assert.ok(live.receipt.optionalRead)
  assert.equal(
    nativeCallableDataSlotMatches(live.receipt, {
      ...live.receipt,
      optionalRead: { ...live.receipt.optionalRead, absent: live.receipt.optionalRead.present }
    }),
    false
  )
})

test('a Function data installation in the entry block dominates its iterator body', () => {
  const program = `export {};
    function run(){
      function *foo(s:string){yield s}
      foo.bar="bar";
      for(const s of foo("foo")) return s+foo.bar
    }
    console.log(run())`
  const result = compileSource(program)
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.notEqual(result.certificate, null, JSON.stringify(result.refusals))
  assert.notEqual(result.source, null, JSON.stringify(result.emissionRefusals))
  const read = receiptsOf(result).find(({ operation, receipt }) => operation.kind === 'get' && receipt.key === 'bar')
  assert.ok(read)
  assert.equal(read.receipt.storage.kind, 'string')
  assert.match(result.source!, /callableNativeDataGet/)
  // An installation on just one edge cannot provide the same evidence.
  const conditional = compileSource(
    program
      .replace('function run()', 'function run(install=true)')
      .replace('foo.bar=', 'if(install) foo.bar=')
      .replace('s+foo.bar', 's+(foo as typeof foo).bar')
  )
  assert.equal(conditional.diagnostics.clean, true, JSON.stringify(conditional.diagnostics.diagnostics))
  assert.equal(conditional.certificate, null)
  assert.ok(conditional.refusals.some((r) => r.key === 'property-access:function:get:native-data-slot'))
})
