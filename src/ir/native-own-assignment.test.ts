import { coreHostMembers } from '../targets/cpp/host/host-members.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { regionId, type DeclarationId } from '../identity/ids.js'
import { operandOf, resultOf } from '../semantics/model/operands.js'
import { createIrBodyBuilder } from './build.js'
import { shakeProgram } from './shake.js'
import { compile, type CompilationResult } from '../compiler.js'
import { nativeObjectDataSlotSchemasOf } from '../semantics/native-object-data-slots.js'
import { nativeObjectDataStorageOf } from '../projection/native-object-data.js'
import { allOperationsOf, type CallOperation, type ConvertOperation, type GetOperation } from './model.js'
import { nativeObjectDataSlotAuthorityOf } from './native-object-data-slots.js'
import { operandsOfIrOperation, resultOfIrOperation } from './queries.js'
import { nativeObjectSampleMatches } from './native-object-sample.js'
import {
  nativeOwnAssignmentEffectFreeInterval,
  nativeOwnAssignmentNestedAllocationOf,
  nativeOwnAssignmentRecipeOf,
  nativeOwnAssignmentRecipesMatch,
  nativeOwnAssignmentStoredValueConversionsOf,
  type NativeOwnAssignmentInputs
} from './native-own-assignment.js'

const entry = resolve('test/runtime/object-assign-literal-target-merges-optional-options.runtime.ts')
const compileSource = (source?: string) =>
  compile({
    rootFileNames: [entry],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    closedScriptScope: true,
    includeIr: true,
    ...(source === undefined ? {} : { sourceOverlay: new Map([[entry, source]]) })
  })
const compileJavaScript = (text: string) => {
  const entry = resolve('test/fixtures/binding-composition.js')
  return compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    includeIr: true,
    sourceOverlay: new Map([[entry, `// @ts-nocheck\nexport {};\n${text}`]])
  })
}
const inputOf = (result: CompilationResult): NativeOwnAssignmentInputs => {
  const definitions = new Map(
    (result.irBodies ?? []).flatMap((body) =>
      [...body.blocks.values()].flatMap((block) =>
        allOperationsOf(block).flatMap((operation) => {
          const value = resultOfIrOperation(operation)
          return value === null ? [] : [[value.id, operation] as const]
        })
      )
    )
  )
  const bodies = new Map(
    (result.irBodies ?? []).flatMap((body) =>
      [...body.blocks.values()].flatMap((block) => allOperationsOf(block).map((operation) => [operation, body] as const))
    )
  )
  return {
    graph: result.graph,
    deriver: result.representations.deriver,
    conversions: result.conversionCensus,
    placements: result.projection.placements,
    selected: result.representations.plan.selected,
    calleeRendering: {
      hostMembers: coreHostMembers,
      graph: result.graph,
      deriver: result.representations.deriver,
      placements: result.projection.placements,
      plan: result.representations.plan,
      classes: result.projection.classes,
      hostMethodAliasDeclarations: new Set()
    },
    definitionOf: (value) => definitions.get(value) ?? null,
    bodyOf: (operation) => bodies.get(operation) ?? null,
    bodies: new Map((result.irBodies ?? []).map((body) => [body.owner, body]))
  }
}
const blocksOf = (result: CompilationResult) => (result.irBodies ?? []).flatMap((body) => [...body.blocks.values()])
const details = (result: CompilationResult) =>
  JSON.stringify({ diagnostics: result.diagnostics.diagnostics, refusals: result.refusals, emission: result.emissionRefusals })

test('own membership consults the installed descriptor for a recursive copy extension', () => {
  const result = compileJavaScript(`
    function Queue() { this.baseState = null; }
    function run(queue, patch) {
      var state = queue.baseState;
      for (let i = 0; i < 2; ++i) state = Object.assign({}, state, patch);
      return state;
    }
    const owner = new Queue();
    const record = { n: 7 };
    owner.baseState = { cache: record, step: 0 };
    const present = run(owner, { step: 1 });
    console.log(present.hasOwnProperty('cache'), present.hasOwnProperty('toString'));
    owner.baseState = { cache: null, step: 0 };
    const installedNull = run(owner, { step: 2 });
    console.log(installedNull.hasOwnProperty('cache'));
    owner.baseState = { step: 0 };
    const absent = run(owner, { step: 3 });
    console.log(absent.hasOwnProperty('cache'));
  `)
  assert.ok(result.source, details(result))
  assert.ok(
    blocksOf(result)
      .flatMap(allOperationsOf)
      .some(
        (operation) =>
          operation.kind === 'call' &&
          operation.nativeOwnAssignment?.sources.some(({ fields }) =>
            fields.some(({ key, destination }) => key === 'cache' && destination === 'extension')
          )
      )
  )
  assert.equal(result.source.match(/gea::nativeDynamicHas\([^\n]*?\.get<3>\(\)/g)?.length, 4)
})

for (const fixture of [
  'copy-into-narrower-record-follows-layout-or-keeps-order.runtime.ts',
  'interface-family-copies-keep-undeclared-keys.runtime.ts',
  'intersection-field-reduces-absence-and-subclass.runtime.ts',
  'native-record-expando-recast.ts'
])
  test(`native copying authenticates the actual allocation and stored slots in ${fixture}`, () => {
    const result = compile({
      rootFileNames: [resolve('test/runtime', fixture)],
      projectFileName: resolve('test/runtime/tsconfig.json'),
      closedScriptScope: true,
      includeIr: true
    })
    assert.equal(result.diagnostics.clean, true, details(result))
    assert.notEqual(result.source, null, details(result))
    const copies = blocksOf(result)
      .flatMap(allOperationsOf)
      .filter((one): one is CallOperation => one.kind === 'call' && one.nativeOwnAssignment !== undefined)
    assert.ok(copies.length > 0, 'the typed copy must cite its native owner and complete stored writer family')
    for (const copy of copies) {
      const block = blocksOf(result).find((one) => one.operations.includes(copy))!
      assert.equal(
        nativeOwnAssignmentRecipesMatch(
          nativeOwnAssignmentRecipeOf(copy, allOperationsOf(block), inputOf(result)),
          copy.nativeOwnAssignment
        ),
        true
      )
    }
  })

test('optional bulk options install native source storage before a required options view reads them', () => {
  const result = compileSource()
  assert.equal(result.diagnostics.clean, true, details(result))
  assert.notEqual(result.source, null, details(result))
  const operations = blocksOf(result).flatMap(allOperationsOf)
  const assignment = operations.find(
    (operation): operation is CallOperation => operation.kind === 'call' && operation.nativeOwnAssignment !== undefined
  )
  assert.ok(assignment?.nativeOwnAssignment)
  // The merged target enters `serialize`'s differently typed `options` as a
  // view of the same allocation, not as an owned copy sampled from it: a record
  // seen as another type shares its identity with it (value-records.ts,
  // `entersView`), and the target is the allocation `Object.assign` writes.
  assert.equal(
    operations.some((operation) => operation.kind === 'convert' && operation.nativeObjectSample !== undefined),
    false,
    'the options record is viewed, never sampled'
  )
  const depth = assignment.nativeOwnAssignment.sources.flatMap((source) => source.fields).find((field) => field.key === 'depth')
  assert.equal(depth?.destination, 'extension')
  assert.equal(depth?.storage.kind, 'scalar')
  assert.equal(depth?.copiedPresent, true)
  const legacy = assignment.nativeOwnAssignment.sources
    .find((source) => source.ordinal === 1)
    ?.fields.find((field) => field.key === 'legacy')
  assert.equal(legacy?.storage.kind, 'optional', 'the source reader uses its actual contextual Optional<bool> storage')
  assert.equal(legacy?.held.kind, 'scalar', 'the complete stored bool family licenses the exact destination bool view')
  const legacyConversion = legacy === undefined ? null : result.conversionCensus.nodeById(legacy.conversion)
  assert.equal(legacyConversion?.source.kind, 'optional')
  assert.equal(legacyConversion?.target.kind, 'scalar')
  assert.equal(
    legacy?.storageFits.some((fit) => fit.source.kind === 'scalar' && fit.storage.kind === 'optional'),
    true
  )
  assert.equal(
    operandsOfIrOperation(assignment).some((operand) => operand.value === assignment.nativeOwnAssignment!.owner.value),
    true
  )
  assert.equal(result.slotDrift.length, 0)
  assert.equal(result.printerDrift.length, 0)
  assert.match(result.source!, /nativeObjectDataSet/)
  assert.match(result.source!, /makeLiveViewWithOrigin/, 'serialize reads the assigned allocation through a live view')
  assert.doesNotMatch(result.source!, /gea::Value::box|gea::nativeDynamicSet/)
})

test('a conditional source retains the exactly authenticated target evaluated before the branch', () => {
  const result = compileSource(`
    export {};
    function copy(includeLast: boolean) {
      const target = { fixed: 'kept' };
      const result = Object.assign(target, { depth: 1 }, includeLast ? { last: 'copied' } : null);
      console.log(result.fixed, Object.keys(result).join(','));
    }
    copy(true); copy(false);
  `)
  assert.equal(result.diagnostics.clean, true, details(result))
  assert.notEqual(result.source, null, details(result))
  const block = blocksOf(result).find((block) => block.operations.some((one) => one.kind === 'call' && one.nativeOwnAssignment))!
  const operation = block.operations.find((one): one is CallOperation => one.kind === 'call' && one.nativeOwnAssignment !== undefined)!
  assert.ok(operation?.nativeOwnAssignment)
  assert.equal(operation.nativeOwnAssignment.owner.value, operation.arguments[0]!.value)
  const input = inputOf(result)
  assert.equal(
    nativeOwnAssignmentRecipesMatch(nativeOwnAssignmentRecipeOf(operation, allOperationsOf(block), input), operation.nativeOwnAssignment),
    true
  )
  const { definitionOf: omittedDefinitions, ...localDefinitions } = input
  assert.equal(nativeOwnAssignmentRecipeOf(operation, allOperationsOf(block), localDefinitions), null)
  const { bodyOf: omittedBody, ...withoutOriginal } = input
  assert.equal(nativeOwnAssignmentRecipeOf(operation, allOperationsOf(block), withoutOriginal), null)
  assert.equal(
    nativeOwnAssignmentRecipesMatch(nativeOwnAssignmentRecipeOf(operation, allOperationsOf(block), input), {
      ...operation.nativeOwnAssignment,
      owner: { ...operation.nativeOwnAssignment.owner, value: 'different-evaluated-target' as never }
    }),
    false
  )
  assert.equal(
    nativeOwnAssignmentRecipeOf(
      {
        ...operation,
        arguments: [{ ...operation.arguments[0]!, value: operation.arguments[1]!.value }, ...operation.arguments.slice(1)]
      },
      allOperationsOf(block),
      input
    ),
    null
  )
  const body = input.bodyOf!(operation)!
  assert.equal(
    nativeOwnAssignmentRecipeOf(operation, allOperationsOf(block), {
      ...input,
      bodyOf: () => ({ ...body, blocks: new Map() })
    }),
    null
  )
})

test('a conditional source cannot use the same-body original allocation after an opaque target publication', () => {
  const result = compileSource(`
    export declare function publish(value: unknown): void;
    function copy(includeLast: boolean) {
      const target = { fixed: 'kept' };
      publish(target);
      const result = Object.assign(target, { depth: 1 }, includeLast ? { last: 'copied' } : null);
      console.log(result.fixed);
    }
    copy(true);
  `)
  assert.equal(
    result.diagnostics.diagnostics.some((diagnostic) => diagnostic.id.startsWith('checker/')),
    false,
    details(result)
  )
  assert.equal(result.source, null, details(result))
  assert.equal(
    result.refusals.some((refusal) => refusal.key === 'call-abi:native-own-assignment'),
    true,
    details(result)
  )
  const operations = blocksOf(result).flatMap(allOperationsOf)
  const planned = operations.find(
    (operation): operation is CallOperation => operation.kind === 'call' && operation.hostTemplate === 'object-assign'
  )
  assert.ok(planned, 'source withdrawal must retain the native frame plan')
  assert.ok(planned.arguments.every((argument) => argument.representation.kind !== 'dynamic'))
  const callee = operations.find((operation) => operation.kind === 'get' && operation.result.id === planned.callee.value)
  assert.ok(callee?.kind === 'get')
  assert.equal(callee.nativeHostMethodRead, undefined, 'ambient shape cannot publish an inert Get after source integrity is withdrawn')
})

test('native bulk receipts reject substituted source SSA, store node and original allocation', () => {
  const result = compileSource()
  const block = blocksOf(result).find((block) =>
    block.operations.some((one) => one.kind === 'call' && one.nativeOwnAssignment !== undefined)
  )
  assert.ok(block)
  const operation = block.operations.find((one): one is CallOperation => one.kind === 'call' && one.nativeOwnAssignment !== undefined)
  assert.ok(operation?.nativeOwnAssignment)
  const receipt = operation.nativeOwnAssignment
  const expected = nativeOwnAssignmentRecipeOf(operation, allOperationsOf(block), inputOf(result))
  assert.equal(nativeOwnAssignmentRecipesMatch(expected, receipt), true)
  assert.equal(nativeOwnAssignmentRecipesMatch(expected, { ...receipt, allocation: 'different-allocation' as never }), false)
  assert.equal(
    nativeOwnAssignmentRecipesMatch(expected, {
      ...receipt,
      sources: receipt.sources.map((source) => ({ ...source, receiver: { ...source.receiver, value: receipt.owner.value } }))
    }),
    false
  )
  assert.equal(
    nativeOwnAssignmentRecipesMatch(expected, {
      ...receipt,
      sources: receipt.sources.map((source) => ({
        ...source,
        fields: source.fields.map((field) => ({ ...field, conversion: 'unpublished-copy-leaf' }))
      }))
    }),
    false
  )
  const forged = { ...operation, arguments: operation.arguments.map((argument, ordinal) => (ordinal === 2 ? receipt.owner : argument)) }
  assert.equal(nativeOwnAssignmentRecipeOf(forged, allOperationsOf(block), inputOf(result)), null)
  assert.equal(
    nativeOwnAssignmentRecipesMatch(expected, {
      ...receipt,
      sources: receipt.sources.map((source) => ({
        ...source,
        fields: source.fields.map((field) => ({ ...field, storage: { kind: 'scalar', domain: 'number' } }))
      }))
    }),
    false,
    'an exact native reader cannot borrow a different storage/policy token'
  )
  assert.equal(
    nativeOwnAssignmentRecipesMatch(expected, {
      ...receipt,
      sources: receipt.sources.map((source) => ({
        ...source,
        fields: source.fields.map((field) => ({ ...field, storageFits: [] }))
      }))
    }),
    false,
    'omitting all-writer proof citations cannot retain a native storage receipt'
  )
})

test('owned sampling is not minted where the sampled record is viewed instead', () => {
  // This program's `serialize( value, serializeOptions )` was the owned
  // sample's one producer here. The options record now shares the assigned
  // allocation's identity (a record seen as another type is a view of it), so
  // no convert carries a sample receipt, and none needs one: the receipt
  // checker accepts every convert as it stands, so no sampling conversion was
  // planned and then left without the receipt that authenticates it.
  const result = compileSource()
  assert.equal(result.diagnostics.clean, true, details(result))
  const operations = blocksOf(result).flatMap(allOperationsOf)
  assert.equal(
    operations.some((one) => one.kind === 'convert' && one.nativeObjectSample !== undefined),
    false
  )
  const input = inputOf(result)
  for (const block of blocksOf(result)) {
    const blockOperations = allOperationsOf(block)
    blockOperations.forEach((operation, index) => {
      if (operation.kind !== 'convert') return
      assert.equal(nativeObjectSampleMatches(operation, blockOperations.slice(0, index), input), true)
    })
  }
})

test('complete bulk storage includes a later native parameter-alias writer instead of hiding it behind closure', () => {
  const result = compileSource(`
    export {};
    function update(value: { depth: number | string }) { value.depth = 'later'; }
    const target = { label: 'before' };
    Object.assign(target, { depth: 1 });
    update(target as typeof target & { depth: number });
  `)
  assert.equal(result.diagnostics.clean, true, details(result))
  const census = nativeObjectDataSlotSchemasOf(result.graph)
  const schema = [...census.schemas.values()].map((slots) => slots.get('depth')).find((schema) => schema?.storedValues !== undefined)
  assert.ok(schema?.storedValues)
  assert.equal(
    schema.storedValues.some(
      (value) => value.source.kind === 'constant' && value.source.literal === 'string' && value.source.text === 'later'
    ),
    true
  )
  assert.equal(
    nativeObjectDataStorageOf(schema, result.representations.deriver),
    null,
    'differing actual writers need their own native join; a copied number cannot size this slot alone'
  )
})

test('an actual absent value writer cannot borrow the closed present bool copy proof', () => {
  const result = compileSource(`
    export {};
    function read(value: { legacy: boolean; depth: number }): string { return value.legacy + ':' + value.depth; }
    const target: { legacy?: boolean } = { legacy: false };
    const options: { legacy?: boolean } = { legacy: true };
    options.legacy = undefined;
    const merged = Object.assign(target, options, { depth: 1 });
    console.log(read(merged as { legacy: boolean; depth: number }));
  `)
  assert.equal(result.diagnostics.planClean, true, details(result))
  const assignment = blocksOf(result)
    .flatMap(allOperationsOf)
    .find((operation): operation is CallOperation => operation.kind === 'call' && operation.intrinsicReturnIdentity === 'argument0')
  assert.ok(assignment)
  assert.ok(assignment.nativeOwnAssignment, 'the physical optional slot can truthfully hold the copied undefined value')
  assert.equal(
    blocksOf(result)
      .flatMap(allOperationsOf)
      .some((operation) => operation.kind === 'convert' && operation.nativeObjectSample !== undefined),
    false,
    'a required bool sample must not borrow the optional storage proof'
  )
  assert.equal(result.source, null)
  assert.equal(
    result.refusals.some((refusal) => refusal.key.includes('conversion:')),
    true
  )
})

test('Object.assign evaluates a scalar source without copying fields from its temporary wrapper', () => {
  const result = compileSource(`
    export {};
    function source() { console.log('SCALAR_SOURCE_EFFECT'); return 42; }
    const target = { kept: 1 };
    Object.assign(target, source());
    console.log(Object.keys(target).join(','));
  `)
  assert.equal(result.diagnostics.clean, true, details(result))
  assert.ok(result.source, details(result))
  assert.match(result.source, /SCALAR_SOURCE_EFFECT/)
})

test('actual numeric writers fit fixed optional numeric storage through exact total recipes', () => {
  const result = compileSource(`
    export {};
    const target: { count?: number } = { count: 1 };
    const source = { count: 2 };
    Object.assign(target, source);
    console.log(target.count);
  `)
  assert.equal(result.diagnostics.clean, true, details(result))
  assert.notEqual(result.source, null, details(result))
  const assignment = blocksOf(result)
    .flatMap(allOperationsOf)
    .find((operation): operation is CallOperation => operation.kind === 'call' && operation.nativeOwnAssignment !== undefined)
  assert.ok(assignment?.nativeOwnAssignment)
  const field = assignment.nativeOwnAssignment.sources.flatMap((source) => source.fields).find((field) => field.key === 'count')
  assert.equal(field?.held.kind, 'optional')
  assert.equal(
    field?.storageFits.some((fit) => fit.source.kind === 'scalar' && fit.storage.kind === 'optional'),
    true
  )
  for (const fit of field?.storageFits ?? []) {
    const node = result.conversionCensus.nodeById(fit.conversion)
    assert.equal(node !== null, true)
    assert.equal(result.certificate?.conversionNodeIds.includes(fit.conversion), true)
  }
  const semantic = [...result.graph.operations.values()].find(
    (operation) => operation.family === 'invocation' && operation.nativeOwnAssignment !== undefined
  )
  assert.ok(semantic?.family === 'invocation' && semantic.nativeOwnAssignment)
  const stored = semantic.nativeOwnAssignment.targetSlots.flatMap((root) => root.slots).find((slot) => slot.key === 'count')?.values
  assert.ok(stored?.length && field)
  assert.equal(nativeOwnAssignmentStoredValueConversionsOf(stored, field.held, inputOf(result)) !== null, true)
})

test('a recursive erased copy result keeps its original native carrier in a mixed donor cell', () => {
  const result = compileJavaScript(`
    class Cache { entries = new Map(); n = 0 }
    function Queue() { this.baseState = null }
    function run(queue, patch) {
      var state = queue.baseState;
      for (let i=0; i<2; ++i) state = Object.assign({}, state, patch);
      return state;
    }
    const owner = new Queue();
    owner.baseState = Math.random() > 0.5 ? { cache: new Cache(), step: 0 } : { other: 1 };
    const payload = run(owner, { step: 1 }).cache;
    console.log(payload?.n);
  `)
  assert.notEqual(result.source, null, details(result))
  const assignment = blocksOf(result)
    .flatMap(allOperationsOf)
    .find((operation): operation is CallOperation => operation.kind === 'call' && operation.nativeOwnAssignment !== undefined)
  assert.ok(assignment?.nativeOwnAssignment && assignment.result)
  assert.deepEqual(assignment.result.representation, assignment.arguments[0]!.representation)
  assert.ok(assignment.nativeOwnAssignment.sources[0]?.roots.some((root) => root.allocation === assignment.nativeOwnAssignment?.allocation))
  assert.ok(assignment.nativeOwnAssignment.sources[0]?.fields.some((field) => field.key === 'cache' && field.held.kind === 'class-ref'))
})

test('a guarded conditional donor copies the native values selected from distinct callers', () => {
  const source = `
    var assign = Object.assign;
    function Queue(state) { this.baseState = state; }
    function allocate(state) { return { memoizedState: state, updateQueue: new Queue(state) }; }
    function run(owner, patch) {
      var state = owner.updateQueue.baseState;
      while (Math.random() > 0.5) {
        var donor = Math.random() > 0.25 ? patch : Math.random() > 0.5 ? null : undefined;
        if (donor == null) continue;
        state = assign({}, state, donor);
      }
      owner.memoizedState = state;
      owner.updateQueue.baseState = state;
    }
    const first = { n: 7 };
    const second = { n: 9 };
    const root = allocate({ element: 'start', cache: first });
    const boundary = allocate({ parent: null, cache: second });
    run(root, { element: 'next' });
    run(boundary, { cache: first });
    console.log(root.memoizedState.cache.n, boundary.memoizedState.cache.n);
  `
  const result = compileJavaScript(source)
  assert.notEqual(result.source, null, details(result))
  const assignment = blocksOf(result)
    .flatMap(allOperationsOf)
    .find((operation): operation is CallOperation => operation.kind === 'call' && operation.nativeOwnAssignment !== undefined)
  assert.ok(assignment?.nativeOwnAssignment?.sources[1]?.roots.length)
  assert.notEqual(assignment.arguments[2]?.representation.kind, 'dynamic')

  const open = compileJavaScript(source.replace('? patch :', "? JSON.parse('{}') :"))
  assert.ok(open.source === null)
  assert.ok(
    open.refusals.some(
      ({ stage, key }) => stage === 'certify' && key.startsWith('conversion:dictionary(string,dynamic(') && key.includes('tagged-union')
    ),
    details(open)
  )
})

test('a sealed conditional completion gives a recursive bulk donor its native local storage', () => {
  const file = resolve('test/runtime/__inline_queue_copy.runtime.js')
  const build = (extra: string) => {
    const text = `
    export {};
    var assign = Object.assign;
    function Cell(tag) { this.tag = tag; this.state = null; this.queue = null; }
    function initialize(cell) { cell.queue = { baseState: cell.state, firstUpdate: null }; }
    function createOwner() {
      const owner = new Cell(3);
      owner.state = { element: null, ready: false, cache: { controller: {}, count: 1 } };
      initialize(owner);
      return owner;
    }
    function createOther() {
      const owner = new Cell(0);
      owner.state = { memoizedState: null, baseQueue: null, queue: null, next: null };
      return owner;
    }
    function cloneInto(owner, copy) {
      const queue = owner.queue;
      copy.queue = { baseState: queue.baseState, firstUpdate: queue.firstUpdate };
    }
    function updateOf(payload) { return { tag: 0, payload: payload, next: null }; }
    function apply(owner, patch) {
      const queue = owner.queue;
      var state = queue.baseState;
      var update = updateOf(patch);
      for (let i = 0; i < 2; ++i) {
        var candidate = update.payload;
        switch (update.tag) {
          case 1:
            state = typeof candidate === 'function' ? candidate.call(null, state, patch) : candidate;
            break;
          case 0:
            var value = typeof candidate === 'function' ? candidate.call(null, state, patch) : candidate;
            if (value != null) state = assign({}, state, value);
            break;
        }
      }
      queue.baseState = state;
      owner.state = state;
    }
    const owner = createOwner();
    const other = createOther();
    const copy = new Cell(3);
    cloneInto(owner, copy);
    apply(copy, Math.random() > 0.5 ? { element: 5 } : { cache: { controller: {}, count: 2 } });
    ${extra}
    console.log(copy.queue.baseState.cache?.count, other.state.next);
  `
    return compile({
      rootFileNames: [file],
      projectFileName: 'test/runtime/tsconfig.json',
      closedScriptScope: true,
      sourceOverlay: new Map([[file, text]]),
      includeIr: true
    })
  }
  const nativeCopy = (result: CompilationResult) =>
    blocksOf(result)
      .flatMap(allOperationsOf)
      .find((operation) => operation.kind === 'call' && operation.nativeOwnAssignment)
  const closed = build('')
  assert.notEqual(closed.source, null, details(closed))
  const copy = nativeCopy(closed)
  assert.ok(copy?.kind === 'call' && copy.nativeOwnAssignment?.sources[1]?.roots.length === 2)
  assert.equal(copy.arguments[2]?.representation.kind, 'tagged-union')
  const opaque = build('apply(copy, () => JSON.parse("{\\"cache\\": 3}"));')
  assert.equal(nativeCopy(opaque), undefined)
  assert.equal(opaque.source, null)
})

test('a copied field keeps its descriptor observation through a stored record alias', () => {
  const result = compileJavaScript(`
    function Queue() { this.baseState = null }
    function run(queue, patch) {
      var state = queue.baseState;
      for (let i=0; i<2; ++i) state = Object.assign({}, state, patch);
      return state;
    }
    const owner = new Queue();
    owner.baseState = { cache: {n: 7}, step: 0 };
    const wrapper = { state: run(owner, { step: 1 }) };
    const state = Math.random() > 0.5 ? wrapper.state : JSON.parse('{}');
    console.log(state.cache?.n);
  `)
  assert.notEqual(result.source, null, details(result))
  const assignment = blocksOf(result)
    .flatMap(allOperationsOf)
    .find((operation): operation is CallOperation => operation.kind === 'call' && operation.nativeOwnAssignment !== undefined)
  const allocation = assignment?.nativeOwnAssignment?.allocation
  assert.ok(allocation)
  const slots = nativeObjectDataSlotSchemasOf(result.graph).schemas.get(allocation)
  assert.ok(slots?.get('cache')?.observers.length)
  assert.deepEqual(slots?.get('step')?.observers, [])
  const cache = assignment.nativeOwnAssignment?.sources[0]?.fields.find(({ key }) => key === 'cache')
  assert.ok(cache?.materialization)
  const graph = result.graph
  const copy = graph.operations.get(assignment.nativeOwnAssignment!.operation)
  const readerId =
    copy?.family === 'invocation' && copy.nativeOwnAssignment?.targetSlots[0]?.slots.find(({ key }) => key === 'cache')?.readers?.[0]
  const reader = readerId && graph.operations.get(readerId)
  const owner = operandOf(copy!, 'argument', 0)
  assert.ok(reader && owner)
  const operations = new Map(graph.operations).set(reader.id, {
    ...reader,
    operands: reader.operands.map((operand) => (operand.role === 'receiver' ? { ...operand, type: owner.type } : operand))
  })
  const body = blocksOf(result).find((block) => allOperationsOf(block).includes(assignment))
  assert.ok(body)
  const replay = nativeOwnAssignmentRecipeOf(assignment, allOperationsOf(body), { ...inputOf(result), graph: { ...graph, operations } })
  assert.equal(replay?.sources[0]?.fields.find(({ key }) => key === 'cache')?.materialization, cache.materialization)
})

test('a recursive native copy joins a shared record and null without erasing donor storage', () => {
  const result = compileJavaScript(`
    function Queue() { this.baseState = null }
    function run(queue, patch) {
      var state = queue.baseState;
      for (let i=0; i<2; ++i) state = Object.assign({}, state, patch);
      return state;
    }
    const owner = new Queue();
    owner.baseState = Math.random() > 0.5 ? { cache: {n: 7}, step: 0 } : { cache: null };
    const payload = run(owner, { step: 1 }).cache;
    console.log(payload?.n);
  `)
  assert.notEqual(result.source, null, details(result))
  const assignment = blocksOf(result)
    .flatMap(allOperationsOf)
    .find((operation): operation is CallOperation => operation.kind === 'call' && operation.nativeOwnAssignment !== undefined)
  const copy = assignment?.nativeOwnAssignment
  assert.ok(copy)
  const source = copy.sources.find((one) => one.roots.some((root) => root.allocation === copy.allocation))
  const field = source?.fields.find(({ key }) => key === 'cache')
  assert.ok(field?.held.kind === 'optional' && field.held.absence === 'null')
  assert.equal(field.destination, 'extension')
  assert.ok(field.donorReads?.some(({ source }) => source.kind === 'null'))
  assert.ok(field.donorReads?.some(({ source }) => source.kind === 'record' || source.kind === 'native-record-ref'))
  assert.ok(field.donorReads?.some(({ source }) => source.kind === 'optional' && source.absence === 'null'))
  for (const { conversion } of field.donorReads ?? []) assert.ok(result.certificate?.conversionNodeIds.includes(conversion))
  assert.match(result.source!, /nativeObjectDataSet/)
  const schema = nativeObjectDataSlotSchemasOf(result.graph).schemas.get(copy.allocation)?.get('cache')
  assert.ok(schema)
  const { deriver } = result.representations
  const conservative = nativeObjectDataStorageOf(schema, deriver)
  assert.ok(conservative?.storage.kind === 'optional')
  const originalPayload = conservative.storage.payload
  const writer = schema.writers.find(({ mutation }) => mutation.copiedSlot?.fixedDonorTypes?.length)
  const donor = writer?.mutation.copiedSlot?.fixedDonorTypes?.[0]
  assert.ok(donor)
  const carrier = deriver.deriveStored(donor.owner)
  const layout = carrier.kind === 'native-record-ref' ? deriver.layoutOf(donor.owner) : carrier
  assert.ok(layout.kind === 'record' && layout.ownership === 'shared-refcount')
  const fieldKey = schema.key
  const fixed = layout.fields.find(({ key }) => key === fieldKey)
  assert.ok(fixed)
  const donorEnvelope = {
    kind: 'optional',
    absence: 'undefined',
    payload: {
      kind: 'tagged-union',
      arms: [
        { tag: 'original', value: fixed.value, semanticType: donor.field, runtimeDiscriminator: { kind: 'carrier' } },
        { tag: 'distinct', value: layout, semanticType: donor.owner, runtimeDiscriminator: { kind: 'carrier' } }
      ]
    }
  } as const
  const broadened = nativeObjectDataStorageOf(schema, {
    ...deriver,
    deriveStored: (type) =>
      type === donor.owner
        ? { ...layout, fields: layout.fields.map((field) => (field.key !== fieldKey ? field : { ...field, value: donorEnvelope })) }
        : deriver.deriveStored(type)
  })
  assert.ok(broadened?.storage.kind === 'tagged-union')
  assert.ok(broadened.storage.arms.some(({ value }) => value.kind === 'undefined'))
  assert.ok(broadened.storage.arms.some(({ value }) => value.kind === 'null'))
  const shapes = broadened.storage.arms.map(({ value }) => representationKeyOf(value))
  assert.ok(shapes.includes(representationKeyOf(originalPayload)))
  assert.ok(shapes.includes(representationKeyOf(layout)))
  const conversion = result.conversionCensus.nodeFor(donorEnvelope, broadened.storage)
  assert.ok(conversion.capability.kind === 'atom' && conversion.capability.materializer.nativePayloadTransport === 'preserved')
  assert.equal(conversion.capability.materializer.allocates, false)
  const operations = blocksOf(result).flatMap(allOperationsOf)
  const payloadKeys = new Set(
    operations.flatMap((operation) => (operation.kind === 'constant' && operation.text === 'n' ? [operation.result.id] : []))
  )
  const payloadRead = operations.find(
    (operation): operation is GetOperation => operation.kind === 'get' && payloadKeys.has(operation.key.value)
  )
  assert.ok(payloadRead)
  assert.ok(payloadRead.nativeFieldViewRead?.sources.every(({ source }) => source.kind !== 'dynamic') ?? true)
  assert.equal(payloadRead.conversionRecipes?.some(({ source }) => source.kind === 'dynamic') ?? false, false)
})

test('a named read on the recursive copy retains its typed extension receipt', () => {
  const result = compileJavaScript(`
    function Queue() { this.baseState = null }
    function run(queue, patch, label, expected) {
      var state = queue.baseState;
      for (let i=0; i<2; ++i) state = Object.assign({}, state, patch);
      console.log(label, state.cache === expected, state.step);
    }
    const owner = new Queue();
    const record = { n: 7 };
    owner.baseState = { cache: record, step: 0 };
    run(owner, { step: 1 }, 'present', record);
    owner.baseState = { cache: null, step: 0 };
    run(owner, { step: 2 }, 'null', null);
    owner.baseState = { step: 0 };
    run(owner, { step: 3 }, 'absent', undefined);
  `)
  assert.notEqual(result.source, null, details(result))
  const read = blocksOf(result)
    .flatMap(allOperationsOf)
    .find((operation): operation is GetOperation => operation.kind === 'get' && operation.nativeFieldViewRead?.key === 'cache')
  assert.ok(read?.nativeFieldViewRead)
  assert.ok(read.nativeFieldViewRead.sources.some(({ source }) => source.kind === 'optional' && source.absence === 'null'))
  assert.ok(read.nativeFieldViewRead.sources.every(({ source }) => source.kind !== 'dynamic'))
  assert.doesNotMatch(result.source!, /nativeDynamicGet[^\n]*literalPropertyKey<"cache">/)
})

test('a closed recursive copy distinguishes record, array, number, null and absent values', () => {
  const build = (extra: string) =>
    compileJavaScript(`
    function Queue() { this.baseState = null }
    function run(queue, patch, label, expected) {
      var state = queue.baseState;
      for (let i=0; i<2; ++i) state = Object.assign({}, state, patch);
      console.log(label, state.hasOwnProperty('cache'), state.cache === expected, state.step);
    }
    const owner = new Queue();
    const record = { n: 7 };
    const array = [11, 12];
    owner.baseState = { cache: record, step: 0 };
    run(owner, { step: 1 }, 'present', record);
    owner.baseState = { cache: array, step: 0 };
    run(owner, { step: 4 }, 'array', array);
    owner.baseState = { cache: 9, step: 0 };
    run(owner, { step: 5 }, 'number', 9);
    owner.baseState = { cache: null, step: 0 };
    run(owner, { step: 2 }, 'null', null);
    owner.baseState = { step: 0 };
    run(owner, { step: 3 }, 'absent', undefined);
    ${extra}
  `)
  const result = build('')
  assert.notEqual(result.source, null, details(result))
  const copiesOf = (one: CompilationResult) =>
    blocksOf(one)
      .flatMap(allOperationsOf)
      .flatMap((operation) => (operation.kind === 'call' && operation.nativeOwnAssignment ? [operation.nativeOwnAssignment] : []))
  const [copy] = copiesOf(result)
  assert.ok(copy)
  const donor = copy.sources.find((source) => source.roots.some((root) => root.allocation === copy.allocation))
  const field = donor?.fields.find(({ key }) => key === 'cache')
  assert.ok(field?.held.kind === 'tagged-union')
  assert.equal(field.destination, 'extension')
  assert.deepEqual(new Set(field.held.arms.map(({ value }) => value.kind)), new Set(['array-object', 'null', 'record', 'scalar']))
  assert.deepEqual(
    new Set(field.donorReads?.map(({ source }) => source.kind)),
    new Set(['array-object', 'null', 'record', 'scalar', 'tagged-union'])
  )
  for (const { conversion } of field.donorReads ?? []) assert.ok(result.certificate?.conversionNodeIds.includes(conversion))
  assert.doesNotMatch(result.source!, /nativeDynamicGet[^\n]*literalPropertyKey<"cache">/)

  const open = build(`
    const opaque = JSON.parse('9');
    owner.baseState = { cache: opaque, step: 0 };
    run(owner, { step: 6 }, 'opaque', opaque);
  `)
  assert.equal(copiesOf(open).length, 0)
  assert.ok(open.refusals.length > 0)
})

test('a conditionally installed numeric field does not copy an undefined writer from its guarded prior read', () => {
  const result = compileJavaScript(`
    const root = { original: 1 };
    function update(owner, candidate) {
      const previous = owner.priority;
      owner.priority = previous !== 0 && previous < candidate ? previous : candidate;
    }
    if (Math.random() > 0.5) update(root, 1);
    console.log(Object.assign({}, root).priority);
  `)
  assert.notEqual(result.source, null, details(result))
  const copy = [...result.graph.operations.values()].find((operation) => operation.family === 'invocation' && operation.nativeOwnAssignment)
  assert.ok(copy?.family === 'invocation')
  const field = copy.nativeOwnAssignment?.sources[0]?.roots[0]?.slots.find((slot) => slot.key === 'priority')
  assert.equal(field?.copyPresent, false)
  assert.deepEqual(
    field?.values.map((value) => value.source),
    [{ kind: 'constant', text: '1', literal: 'number' }]
  )
})

test('a native copy finds a shared late writer on each exact donor only', () => {
  const result = compileJavaScript(`
    const root = Math.random() > 0.5 ? { element: 1 } : { other: 2 };
    function wrap() { return { memoizedState: root }; }
    function bump(owner, lane) {
      owner = owner.memoizedState;
      if (null !== owner && null !== owner.dehydrated) owner.retryLane = lane;
    }
    if (Math.random() > 0.5) bump(wrap(), 1);
    const copy = Object.assign({}, { retryLane: 0 }, root);
    const unrelated = { retryLane: 5 };
    console.log(copy.retryLane, unrelated.retryLane);
  `)
  assert.notEqual(result.source, null, details(result))
  const copy = [...result.graph.operations.values()].find((operation) => operation.family === 'invocation' && operation.nativeOwnAssignment)
  assert.ok(copy?.family === 'invocation')
  const donors = copy.nativeOwnAssignment?.sources[1]?.roots ?? []
  assert.equal(donors.length, 2)
  // The writer's standalone receiver may be open even when the copy can
  // identify each original donor. Exercise the copy receipt on its own.
  const operations = new Map(result.graph.operations)
  for (const [id, operation] of operations) {
    if (operation.family !== 'property') continue
    const { nativeOwnSlot: _slot, nativeOwnSlots: _slots, ...withoutPointReceipt } = operation
    operations.set(id, withoutPointReceipt)
  }
  const { schemas } = nativeObjectDataSlotSchemasOf({ ...result.graph, operations })
  const donorIds = donors.map((donor) => result.graph.results.get(donor.allocation))
  const lateWriterIds = donorIds.map((id) =>
    id === undefined
      ? undefined
      : schemas
          .get(id)
          ?.get('retryLane')
          ?.writers.map(({ mutation }) => mutation.operation.id)
  )
  assert.equal(lateWriterIds[0]?.length, 1)
  assert.deepEqual(lateWriterIds[0], lateWriterIds[1])
  const foreign = [...schemas].filter(
    ([id, fields]) =>
      !donorIds.includes(id) && fields.get('retryLane')?.writers.some(({ mutation }) => lateWriterIds[0]?.includes(mutation.operation.id))
  )
  assert.deepEqual(foreign, [])
})

test('a late opaque donor mutator prevents a closed copy writer inventory', () => {
  const result = compileJavaScript(`
    const root = { original: 1 };
    if (Math.random() > 0.5) root.retryLane = 1;
    JSON.parse('null')(root);
    console.log(Object.assign({}, root));
  `)
  const copies = [...result.graph.operations.values()].filter(
    (operation) => operation.family === 'invocation' && operation.intrinsicMutation === 'object-assign'
  )
  assert.equal(copies.length, 1)
  assert.ok(
    copies.every(
      (operation) =>
        operation.family === 'invocation' &&
        !operation.nativeOwnAssignment?.sources.some((source) =>
          source.roots.some((root) => root.slots.some((slot) => slot.writers?.length))
        )
    )
  )
})

test('a native copy donor excludes an unentered callback write from its loop storage', () => {
  const fixture = (payload: string) => `
    class Cache { entries = new Map(); n = 0 }
    function makeQueue() { return { baseState: null, n: 0 }; }
    function cloneQueue(queue) { return { baseState: queue.baseState, n: queue.n }; }
    function run(queue, patch, update) {
      var state = queue.baseState;
      for (let i = 0; i < 2; ++i) {
        switch (update.tag) {
          case 1:
            var value = update.payload;
            if (typeof value === 'function') { state = value.call(null, state, patch); break; }
            state = value;
            break;
          case 0:
            state = Object.assign({}, state, patch);
        }
      }
      queue.baseState = state;
      return state;
    }
    const owner = makeQueue();
    owner.baseState = { cache: new Cache(), step: 0 };
    const queue = cloneQueue(owner);
    const update = Math.random() > 0.5 ? { tag: 0, payload: null } : { tag: 1, payload: ${payload} };
    console.log(run(queue, { step: 1 }, update).cache?.n);
  `
  const plain = compileJavaScript(fixture('{ cache: new Cache(), step: 2 }'))
  assert.notEqual(plain.source, null, details(plain))
  assert.ok(
    blocksOf(plain)
      .flatMap(allOperationsOf)
      .some((operation) => operation.kind === 'call' && operation.nativeOwnAssignment)
  )

  const callable = compileJavaScript(fixture('() => JSON.parse(\'{"step":2}\')'))
  assert.ok(callable.source === null)
  assert.ok(
    callable.refusals.some(
      ({ stage, key }) => stage === 'certify' && key.startsWith('conversion:dictionary(string,dynamic(') && key.includes('tagged-union')
    ),
    details(callable)
  )
})

test('an inferred literal field keeps its native payload through a reused donor binding', () => {
  const result = compileJavaScript(`
    class Cache { entries = new Map(); n = 0 }
    function makeUpdate(tag) { return { tag, payload: null } }
    function install(update, derive) {
      if (typeof derive === "function") update.payload = function () { return derive(); };
    }
    function run(queue, props) {
      const state = queue.baseState;
      const update = queue.pending;
      let selected = update;
      selected = update.payload;
      const payload = typeof selected === 'function' ? selected.call(queue, state, props) : selected;
      if (payload === null || payload === undefined) return state;
      return Object.assign({}, state, payload);
    }
    const update = makeUpdate(0);
    update.payload = Math.random() > 0.5 ? { cache: new Cache() } : { other: 1 };
    install(update, null);
    const result = run({ baseState: { step: 0 }, pending: update }, { step: 1 });
    console.log(result.cache?.n);
  `)
  assert.notEqual(result.source, null, details(result))
  const assignment = blocksOf(result)
    .flatMap(allOperationsOf)
    .find((operation): operation is CallOperation => operation.kind === 'call' && operation.nativeOwnAssignment !== undefined)
  assert.ok(assignment?.nativeOwnAssignment)
  assert.equal(assignment.nativeOwnAssignment.sources[1]?.protocol, 'native-record')
})

test('a genuine declared-any source dictionary copies checked entries into native extension storage', () => {
  const result = compileSource(`
    export {};
    const target: { fixed: string } = { fixed: 'kept' };
    const source: Record<string, any> = { label: 'native', count: 2 };
    const result = Object.assign(target, source);
    console.log(result.fixed, (result as any).label, (result as any).count, Object.keys(result).join(','));
  `)
  assert.equal(result.diagnostics.clean, true, details(result))
  assert.notEqual(result.source, null, details(result))
  const block = blocksOf(result).find((block) =>
    block.operations.some((operation) => operation.kind === 'call' && operation.nativeOwnAssignment !== undefined)
  )!
  assert.ok(block)
  const assignment = block.operations.find(
    (operation): operation is CallOperation => operation.kind === 'call' && operation.nativeOwnAssignment !== undefined
  )!
  assert.ok(assignment.nativeOwnAssignment)
  const source = assignment.nativeOwnAssignment.sources[0]!
  assert.equal(source.protocol, 'dictionary-entry')
  assert.equal(source.receiver.representation.kind, 'dictionary')
  assert.deepEqual(
    source.fields.map((field) => [field.key, field.storage.kind, field.held.kind]),
    [
      ['label', 'dynamic', 'string'],
      ['count', 'dynamic', 'scalar']
    ]
  )
  for (const field of source.fields) {
    const node = result.conversionCensus.nodeById(field.conversion)
    assert.equal(node, result.conversionCensus.dictionaryReadFor(field.storage, field.held))
    assert.equal(node !== null && 'materializer' in node.capability && node.capability.materializer.dictionaryRead !== undefined, true)
    assert.equal(result.certificate?.conversionNodeIds.includes(field.conversion), true)
  }
  assert.equal(
    nativeOwnAssignmentRecipesMatch(
      nativeOwnAssignmentRecipeOf(assignment, allOperationsOf(block), inputOf(result)),
      assignment.nativeOwnAssignment
    ),
    true
  )
  assert.match(result.source!, /gea_assign_source->enumerableKeys\(\)/)
  assert.match(result.source!, /gea_assign_source->read\(gea_assign_key\.text\(\)\)/)
  assert.doesNotMatch(result.source!, /Value::box\(gea::Value::Tag::Object,\s*gea_assign_source/)
  const reads = blocksOf(result)
    .flatMap(allOperationsOf)
    .filter((operation): operation is GetOperation => operation.kind === 'get' && operation.nativeObjectDataSlot !== undefined)
  assert.equal(reads.length, 2)
  for (const read of reads) {
    const semantic = result.graph.operations.get(result.graph.results.get(read.lineage)!)
    assert.equal(semantic?.family === 'property' && semantic.sourceAnyRead, true)
    assert.equal(read.kind === 'get' && ['string', 'scalar'].includes(read.nativeObjectDataSlot!.storage.kind), true)
    if (semantic?.family === 'property') {
      const { sourceAnyRead: removed, ...ordinary } = semantic
      const graph = { ...result.graph, operations: new Map(result.graph.operations).set(semantic.id, ordinary) }
      assert.equal(
        nativeObjectDataSlotAuthorityOf({
          bodies: new Map((result.irBodies ?? []).map((body) => [body.owner, body])),
          placements: result.projection.placements,
          graph,
          deriver: result.representations.deriver,
          conversions: result.conversionCensus
        }).receipts.has(read),
        false,
        'ambient result any alone cannot observe a typed extension as Value'
      )
    }
  }

  const semanticId = result.graph.results.get(assignment.lineage)!
  const semantic = result.graph.operations.get(semanticId)!
  assert.ok(semantic.family === 'invocation' && semantic.nativeOwnAssignment)
  const changed = {
    ...semantic,
    nativeOwnAssignment: {
      ...semantic.nativeOwnAssignment,
      sources: semantic.nativeOwnAssignment.sources.map((source) => ({
        ...source,
        roots: source.roots.map((root) => ({ ...root, slots: root.slots.map((slot) => ({ ...slot, copyPresent: false })) }))
      }))
    }
  }
  const graph = { ...result.graph, operations: new Map(result.graph.operations).set(semanticId, changed) }
  assert.equal(nativeOwnAssignmentRecipeOf(assignment, allOperationsOf(block), { ...inputOf(result), graph }), null)
  assert.equal(
    nativeOwnAssignmentRecipesMatch(nativeOwnAssignmentRecipeOf(assignment, allOperationsOf(block), inputOf(result)), {
      ...assignment.nativeOwnAssignment,
      sources: [{ ...source, protocol: 'native-record' }]
    }),
    false
  )
})

test('a live public view copies hidden and grown keys through its certified original native reader', () => {
  const result = compileSource(`
    export {};
    interface Original { visible: string; hidden: string }
    interface First { visible: string; absent?: string }
    interface Public { visible: string }
    const original: Original = { hidden: 'initial', visible: 'seen' };
    const first: First = original;
    const view: Public = first;
    original.hidden = 'changed';
    (original as Original & { grown: number }).grown = 3;
    const copied = Object.assign({ fixed: 'kept' }, view);
    console.log(JSON.stringify(copied));
  `)
  assert.equal(result.diagnostics.clean, true, details(result))
  assert.notEqual(result.source, null, details(result))
  const block = blocksOf(result).find((block) =>
    block.operations.some((one) => one.kind === 'call' && one.nativeOwnAssignment !== undefined)
  )!
  assert.ok(block)
  const assignment = block.operations.find((one): one is CallOperation => one.kind === 'call' && one.nativeOwnAssignment !== undefined)!
  assert.ok(assignment.nativeOwnAssignment)
  const source = assignment.nativeOwnAssignment.sources[0]!
  assert.equal(source.ordinal, 1)
  assert.equal(source.protocol, 'native-record')
  assert.deepEqual(
    source.fields.map((field) => field.key),
    ['hidden', 'visible', 'grown']
  )
  const root = source.roots[0]!
  assert.equal(source.roots.length, 1)
  const reader = root.readers.find((reader) => reader.conversion !== null)
  assert.ok(reader, 'the narrowed public view must authenticate native origin recovery')
  assert.notEqual(reader.surface, root.carrier)
  const node = result.conversionCensus.nodeById(reader.conversion!)
  assert.ok(node)
  assert.equal(node, result.conversionCensus.nodeFor(root.carrier, reader.surface))
  assert.equal(result.certificate?.conversionNodeIds.includes(reader.conversion!), true)
  assert.equal(
    nativeOwnAssignmentRecipesMatch(
      nativeOwnAssignmentRecipeOf(assignment, allOperationsOf(block), inputOf(result)),
      assignment.nativeOwnAssignment
    ),
    true
  )
  assert.equal(
    nativeOwnAssignmentRecipesMatch(nativeOwnAssignmentRecipeOf(assignment, allOperationsOf(block), inputOf(result)), {
      ...assignment.nativeOwnAssignment,
      sources: [{ ...source, roots: [{ ...root, readers: [] }] }]
    }),
    false,
    'source storage cannot remain certified after its original reader proof is removed'
  )
  assert.equal(
    nativeOwnAssignmentRecipesMatch(nativeOwnAssignmentRecipeOf(assignment, allOperationsOf(block), inputOf(result)), {
      ...assignment.nativeOwnAssignment,
      sources: [{ ...source, roots: [{ ...root, readers: [{ ...reader, conversion: 'unpublished-origin-reader' }] }] }]
    }),
    false
  )
  assert.match(result.source!, /gea::record::viewOrigin\(gea_assign_public\)/)
  assert.match(result.source!, /refPayloadIdentity\(gea_assign_origin\)/)
  assert.match(result.source!, /gea_assign_origin\.template staticCast/)
  assert.match(result.source!, /nativeEnumerableStringKeys\(gea_assign_source\)/)
  assert.doesNotMatch(result.source!, /nativeEnumerableStringKeys\(gea_assign_public\)|Value::box\(gea::Value::Tag::Object,\s*gea_assign/)
})

test('original native source recovery does not close descriptor replacement or opaque publication', () => {
  for (const effect of [
    "Object.defineProperty(original, 'hidden', { get() { return 'observed'; }, enumerable: true });",
    'declare function publish(value: unknown): void; publish(original);'
  ]) {
    const result = compileSource(`
      export {};
      const original = { visible: 'seen', hidden: 'initial' };
      const view: { visible: string } = original;
      ${effect}
      const copied = Object.assign({ fixed: 'kept' }, view);
      console.log(copied.fixed);
    `)
    assert.equal(
      result.diagnostics.diagnostics.some((diagnostic) => diagnostic.id.startsWith('checker/')),
      false,
      details(result)
    )
    assert.equal(result.source, null, details(result))
    assert.equal(
      result.refusals.some((refusal) => refusal.key === 'call-abi:native-own-assignment'),
      true,
      details(result)
    )
  }
})

test('a dictionary source copy still refuses an unproved later-added entry', () => {
  for (const source of ["const source: Record<string, any> = { label: 'initial' }; source.later = 2;"]) {
    const result = compileSource(`
      export {};
      const target: { fixed: string } = { fixed: 'kept' };
      ${source}
      Object.assign(target, source);
      console.log(target.fixed);
    `)
    assert.equal(
      result.diagnostics.diagnostics.some((diagnostic) => diagnostic.id.startsWith('checker/')),
      false,
      details(result)
    )
    assert.equal(result.source, null, details(result))
    assert.equal(
      result.refusals.some((refusal) => refusal.key === 'call-abi:native-own-assignment'),
      true,
      details(result)
    )
  }
})

test('an unbound ambient dictionary fails at its actual name read before the copy can run', () => {
  const result = compileSource(`
    export {};
    declare const source: Record<string, any>;
    const target = { fixed: 'kept' };
    Object.assign(target, source);
    console.log(target.fixed);
  `)
  assert.equal(
    result.diagnostics.diagnostics.some((diagnostic) => diagnostic.id.startsWith('checker/')),
    false,
    details(result)
  )
  assert.notEqual(result.source, null, details(result))
  assert.match(result.source!, /ReferenceError/)
  assert.equal(
    blocksOf(result)
      .flatMap(allOperationsOf)
      .some((operation) => operation.kind === 'call' && operation.nativeOwnAssignment !== undefined),
    false
  )
})

test('a previous installing copy proves only its exact allocation and uninterrupted normal path', () => {
  const result = compileSource(`
    export {};
    function read(value: { depth: number }): number { return value.depth; }
    const second = {};
    const first = {};
    Object.assign(first, { depth: 1 });
    const merged = Object.assign(second, first);
    console.log(read(merged as { depth: number }));
  `)
  assert.equal(result.diagnostics.clean, true, details(result))
  assert.notEqual(result.source, null, details(result))
  const block = blocksOf(result).find((block) =>
    block.operations.some(
      (operation) =>
        operation.kind === 'call' &&
        operation.nativeOwnAssignment?.sources.some((source) => source.fields.some((field) => field.installations.length !== 0))
    )
  )
  assert.ok(block)
  const assignment = block.operations.find(
    (operation): operation is CallOperation =>
      operation.kind === 'call' &&
      operation.nativeOwnAssignment?.sources.some((source) => source.fields.some((field) => field.installations.length !== 0)) === true
  )
  assert.ok(assignment?.nativeOwnAssignment)
  const depth = assignment.nativeOwnAssignment.sources.flatMap((source) => source.fields).find((field) => field.key === 'depth')
  assert.equal(depth?.copiedPresent, true)
  assert.equal(depth?.installations.length, 1)
  const installation = depth!.installations[0]!
  assert.notEqual(installation.allocation, assignment.nativeOwnAssignment.allocation)
  const before = block.operations.filter((operation) => operation.lineage !== installation.assignment)
  assert.equal(nativeOwnAssignmentRecipeOf(assignment, before, inputOf(result))?.sources[0]?.fields[0]?.copiedPresent, false)
  assert.equal(
    nativeOwnAssignmentRecipesMatch(nativeOwnAssignmentRecipeOf(assignment, allOperationsOf(block), inputOf(result)), {
      ...assignment.nativeOwnAssignment,
      sources: assignment.nativeOwnAssignment.sources.map((source) => ({
        ...source,
        fields: source.fields.map((field) => ({
          ...field,
          installations: field.installations.map((entry) => ({ ...entry, allocation: assignment.nativeOwnAssignment!.allocation }))
        }))
      }))
    }),
    false
  )
})

test('effect-free intervals reject calls and nonidentity total conversions', () => {
  const result = compileSource(`export {}; const value: number | undefined = 1; console.log(value);`)
  const input = inputOf(result)
  const call = blocksOf(result)
    .flatMap(allOperationsOf)
    .find((operation) => operation.kind === 'call')
  assert.ok(call)
  assert.equal(nativeOwnAssignmentEffectFreeInterval([call], input), false)
  const conversion = result.conversionCensus.nodeFor(
    { kind: 'scalar', domain: 'number' },
    { kind: 'optional', payload: { kind: 'scalar', domain: 'number' }, absence: 'undefined' }
  )
  const operation: ConvertOperation = {
    kind: 'convert',
    lineage: call.lineage,
    source: { value: 'present-number' as never, representation: conversion.source },
    result: { id: 'optional-number' as never, representation: conversion.target },
    conversionUse: conversion.id
  }
  assert.equal(nativeOwnAssignmentEffectFreeInterval([operation], input), false)
})

const describedSource = `
  export {};
  interface Source { a?: number; flag?: boolean }
  interface Narrow { x: number; a?: number }
  const load = (document: any): Source => document as Source;
  const source = load(JSON.parse('{"flag":true,"a":2}'));
  const target: Narrow = { x: 0 };
  Object.assign(target, source);
  console.log(Object.keys(target).join(','));
`

test('a source no closed family describes is described by its own carrier', () => {
  const result = compileSource(describedSource)
  assert.equal(result.diagnostics.clean, true, details(result))
  assert.notEqual(result.source, null, details(result))
  const fact = [...result.graph.operations.values()].find(
    (operation) => operation.family === 'invocation' && operation.intrinsicMutation === 'object-assign'
  )
  assert.ok(fact?.family === 'invocation' && fact.nativeOwnAssignment)
  assert.deepEqual(fact.nativeOwnAssignment.targets, [], 'the session names no target: the IR identity spine is its proof')
  assert.deepEqual(fact.nativeOwnAssignment.sources[0]?.roots, [])
  assert.deepEqual([...(fact.nativeOwnAssignment.sources[0]?.described?.keys ?? [])].sort(), ['a', 'flag'])
  const block = blocksOf(result).find((one) => one.operations.some((op) => op.kind === 'call' && op.nativeOwnAssignment !== undefined))!
  const operation = block.operations.find((one): one is CallOperation => one.kind === 'call' && one.nativeOwnAssignment !== undefined)!
  const receipt = operation.nativeOwnAssignment!
  assert.equal(
    nativeOwnAssignmentRecipesMatch(nativeOwnAssignmentRecipeOf(operation, allOperationsOf(block), inputOf(result)), receipt),
    true
  )
  const source = receipt.sources[0]!
  assert.equal(source.described, true)
  assert.deepEqual(source.roots, [])
  const flag = source.fields.find((field) => field.key === 'flag')
  assert.equal(flag?.destination, 'extension', 'a typed key the target layout lacks owes native object data')
  assert.equal(representationKeyOf(flag?.held), representationKeyOf(flag?.storage), 'the extension holds the source carrier field')
  assert.notEqual(flag?.materialization, undefined, 'the open table every described copy writes carries its Value materializer')
  assert.notEqual(flag?.documentRead, undefined, 'a Document view entry has its exact live read')
  assert.equal(source.fields.find((field) => field.key === 'a')?.destination, 'held')
  assert.match(result.source!, /nativeObjectDataSet/)
  assert.match(result.source!, /gea::nativeDynamicSet\(/, 'a run-time key outside the layout crosses as the Value it is')
  assert.match(
    result.source!,
    /nativeObjectDataSet<.*?>\(v\d+, gea::PropertyKey::string\("flag"\), gea_assign_stored, \+\[\]\(const gea::Optional<bool>&/,
    'the typed key keeps its native carrier, with a Value materializer only for a dynamic observer'
  )
  // The receipt binds the evaluated source and the target's original allocation.
  assert.equal(
    nativeOwnAssignmentRecipesMatch(nativeOwnAssignmentRecipeOf(operation, allOperationsOf(block), inputOf(result)), {
      ...receipt,
      sources: receipt.sources.map((one) => ({ ...one, receiver: { ...one.receiver, value: receipt.owner.value } }))
    }),
    false
  )
  const forged = {
    ...operation,
    arguments: [{ ...operation.arguments[0]!, value: operation.arguments[1]!.value }, ...operation.arguments.slice(1)]
  }
  assert.equal(nativeOwnAssignmentRecipeOf(forged, allOperationsOf(block), inputOf(result)), null)
})

test('a described source whose typed keys all have a target field keeps the open copy', () => {
  const result = compileSource(
    describedSource.replace('interface Narrow { x: number; a?: number }', 'interface Narrow { x: number; a?: number; flag?: boolean }')
  )
  assert.equal(result.diagnostics.clean, true, details(result))
  assert.notEqual(result.source, null, details(result))
  const copies = blocksOf(result)
    .flatMap(allOperationsOf)
    .filter((one): one is CallOperation => one.kind === 'call' && one.nativeOwnAssignment !== undefined)
  assert.equal(copies.length, 0)
})

const representationKeyOf = (value: unknown): string => JSON.stringify(value)

test('native copy drops a final initializer witness only when its exact nested allocation retires', () => {
  const result = compileSource(`
    export {};
    function copy(includeLast: boolean) {
      const target = { fixed: 'kept' };
      const merged = Object.assign(target, { depth: 1 }, includeLast ? { last: 'copied' } : null);
      const nested = { unrelated: 5 };
      nested.unrelated = 6;
      console.log(merged.fixed, Object.keys(merged).join(','), nested.unrelated);
    }
    copy(true); copy(false);
  `)
  assert.notEqual(result.source, null, details(result))
  const operations = blocksOf(result).flatMap(allOperationsOf)
  const copy = operations.find(
    (operation): operation is CallOperation => operation.kind === 'call' && operation.nativeOwnAssignment !== undefined
  )
  assert.ok(copy?.nativeOwnAssignment)
  const input = inputOf(result)
  const { calleeRendering } = input
  assert.ok(calleeRendering)
  const initializer = [...input.graph.operations.values()].find((operation) => {
    if (operation.family !== 'property' || operation.internalMethod !== 'define-own-property') return false
    const key = operandOf(operation, 'key')
    return key?.source.kind === 'constant' && key.source.text === 'unrelated'
  })
  assert.ok(initializer)
  const payload = resultOf(initializer, 'value')
  assert.ok(payload)
  const candidate = { type: payload.type, source: { kind: 'result', result: payload.id } } as const
  const lineage = nativeOwnAssignmentNestedAllocationOf(input.graph, candidate)
  assert.ok(lineage)
  assert.notEqual(lineage, payload.id)
  const record = input.deriver.derive(payload.type)
  assert.ok((record.kind === 'record' || record.kind === 'native-record-ref') && record.ownership === 'shared-refcount')
  const semanticId = input.graph.results.get(copy.lineage)!
  const semantic = input.graph.operations.get(semanticId)!
  assert.ok(semantic.family === 'invocation' && semantic.nativeOwnAssignment)
  const graph = {
    ...input.graph,
    operations: new Map(input.graph.operations).set(semanticId, {
      ...semantic,
      nativeOwnAssignment: {
        ...semantic.nativeOwnAssignment,
        sources: semantic.nativeOwnAssignment.sources.map((source) => ({
          ...source,
          roots: source.roots.map((root) => ({
            ...root,
            slots: root.slots.map((slot) => (slot.key === 'depth' ? { ...slot, values: [...slot.values, candidate] } : slot))
          }))
        }))
      }
    })
  }
  const shake = (published: boolean) => {
    const owner = regionId('test-nested-copy' as DeclarationId, 'module-body')
    const builder = createIrBodyBuilder('test-nested-copy' as never, owner, null)
    const entry = builder.openBlock()
    const value = builder.allocateRecord(entry, lineage, [], record)
    builder.return(entry, null, published ? { value, representation: record } : null)
    const body = builder.seal()
    return shakeProgram({
      bodies: new Map([[body.owner, body]]),
      placements: new Map(),
      classes: new Map(),
      deriver: input.deriver,
      computedMethodCanFill: () => false,
      trackedRecordAllocations: new Set([lineage])
    })
  }
  const live = shake(true)
  const retired = shake(false)
  assert.equal(live.refused, null)
  assert.equal(retired.refused, null)
  assert.equal(live.retiredRecordAllocations?.has(lineage) ?? false, false)
  assert.equal(retired.retiredRecordAllocations?.get(lineage)?.length, 1)
  const block = blocksOf(result).find((block) => block.operations.includes(copy))!
  const plan = (evidence: typeof retired.retiredRecordAllocations, proofGraph = graph) =>
    nativeOwnAssignmentRecipeOf(copy, allOperationsOf(block), {
      ...input,
      graph: proofGraph,
      calleeRendering: { ...calleeRendering, graph: proofGraph },
      ...(evidence ? { retiredRecordAllocations: evidence } : {})
    })
  assert.equal(plan(live.retiredRecordAllocations), null)
  assert.equal(nativeOwnAssignmentRecipesMatch(plan(retired.retiredRecordAllocations), copy.nativeOwnAssignment), true)

  const withDonor = {
    ...input.graph,
    operations: new Map(input.graph.operations).set(semanticId, {
      ...semantic,
      nativeOwnAssignment: {
        ...semantic.nativeOwnAssignment,
        sources: semantic.nativeOwnAssignment.sources.map((source) =>
          source.ordinal !== 1
            ? source
            : {
                ...source,
                roots: [...source.roots, { allocation: lineage, slots: [{ key: 'depth', values: [candidate], copyPresent: true }] }]
              }
        )
      }
    })
  }
  assert.equal(plan(live.retiredRecordAllocations, withDonor), null)
  assert.equal(nativeOwnAssignmentRecipesMatch(plan(retired.retiredRecordAllocations, withDonor), copy.nativeOwnAssignment), true)

  const originalArgument = copy.arguments[1]!
  const originalSource = operandOf(semantic, 'argument', 1)
  assert.ok(originalSource)
  const widerCopy: CallOperation = {
    ...copy,
    arguments: copy.arguments.map((argument, index) =>
      index !== 1
        ? argument
        : {
            ...argument,
            representation: {
              kind: 'tagged-union',
              arms: [
                {
                  tag: 'live',
                  value: originalArgument.representation,
                  semanticType: originalSource.type,
                  runtimeDiscriminator: { kind: 'carrier' }
                },
                { tag: 'retired', value: record, semanticType: payload.type, runtimeDiscriminator: { kind: 'carrier' } }
              ]
            }
          }
    )
  }
  const withWider = (evidence: typeof retired.retiredRecordAllocations, proofGraph: typeof input.graph = withDonor) => {
    const body = input.bodyOf!(copy)!
    const edited = { ...block, operations: block.operations.map((operation) => (operation === copy ? widerCopy : operation)) }
    return nativeOwnAssignmentRecipeOf(widerCopy, allOperationsOf(edited), {
      ...input,
      graph: proofGraph,
      calleeRendering: { ...calleeRendering, graph: proofGraph },
      bodyOf: () => ({ ...body, blocks: new Map(body.blocks).set(block.id, edited) }),
      ...(evidence ? { retiredRecordAllocations: evidence } : {})
    })
  }
  assert.equal(withWider(live.retiredRecordAllocations), null)
  assert.equal(withWider(retired.retiredRecordAllocations, input.graph), null, 'unlisted retirement cannot cover a fresh physical arm')
  const filtered = withWider(retired.retiredRecordAllocations)
  assert.deepEqual(filtered?.sources[0]?.retiredReaders, [{ surface: record, allocation: lineage, conversion: null }])
})
