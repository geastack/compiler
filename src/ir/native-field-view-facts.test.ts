import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '../compiler.js'
import { recipeClosureOf, recipeIsMaterializableWithoutPriorSourceGuard } from '../conversion/recipe-closure.js'
import { nativeFieldViewPlansOf } from '../conversion/native-field-view.js'
import { nativeViewOriginsOf } from '../conversion/native-view-origins.js'
import { nodeOfOperation, operationOfResult, type IrValueId, type SemanticResultId, type StructuralTypeId } from '../identity/ids.js'
import { createConversionNodes } from '../conversion/nodes.js'
import { createCppConversionRegistry } from '../targets/cpp/conversions.js'
import { representationKey, type Representation } from '../representation/model.js'
import { allOperationsOf, type GetOperation, type SetOperation } from './model.js'
import { localDefinitionsOf } from './body-operation-index.js'
import { resultOfIrOperation } from './queries.js'
import { publishNativeFieldViewFacts } from './publish-native-field-view-facts.js'
import { constantPropertyKeyTextOf } from './native-property-key-texts.js'
import { nativeFieldViewDomainsOf, nativeFieldViewForwardedWriteKey } from './native-field-view-domains.js'
import type { ProgramConversionRecipe } from './program-conversions.js'
import {
  nativeFieldViewReadOf,
  nativeOriginalFieldReadAuthorityOf,
  nativeOriginalFieldWriteAuthorityOf,
  nativeFieldViewLivePlansOf,
  nativeFieldViewWriteOf,
  nativeFieldViewReceiptMatches,
  nativeFieldViewReadSelectionOf,
  nativeFieldViewWriteSelectionOf,
  nativeFieldViewOpenWriteOf,
  nativeFieldViewBodyCitationsOf,
  nativeFieldViewTargetsOf,
  nativeFieldViewDocumentTargetSetOf,
  nativeFieldViewOpenDocumentRead
} from './native-field-view-facts.js'

const dictionaryProgram = resolve('test/runtime/dictionary-fixed-key-cell.runtime.ts')
const dictionarySource = readFileSync(dictionaryProgram, 'utf8')
const compileDictionaryProgram = (source: string) =>
  compile({
    rootFileNames: [dictionaryProgram],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    sourceOverlay: new Map([[dictionaryProgram, source]])
  })

test('a literal dictionary key retains its own allocation across aliases and unrelated entry reads and writes', () => {
  for (const prefix of [
    '',
    'const alias = table; alias.more = original',
    "const key = Math.random() < 0.5 ? 'enabled' : 'direction'; console.log(table[key]!.value === true)"
  ]) {
    const result = compileDictionaryProgram(dictionarySource.replace('toggle(table)', prefix + '\ntoggle(table)'))
    assert.ok(result.diagnostics.clean)
    assert.ok(result.certificate)
    assert.ok(result.source)
  }
})

test('open dictionary keys and publication retain the full entry domain', () => {
  for (const source of [
    dictionarySource
      .replace('toggle(table: Table)', 'toggle(table: Table, key: string)')
      .replace('table.enabled!.value = false', 'table[key]!.value = false')
      .replace('toggle(table)', "toggle(table, 'enabled')"),
    dictionarySource.replace(
      'toggle(table)',
      "function save(d: Table, key: string) { d[key] = original } save(table, 'direction'); toggle(table)"
    ),
    dictionarySource.replace(
      'toggle(table)',
      'declare function expose(value: Table): void; const alias = table; expose(alias); toggle(table)'
    )
  ]) {
    const result = compileDictionaryProgram(source)
    assert.ok(result.diagnostics.clean)
    assert.equal(result.certificate, null)
    assert.ok(result.refusals.some((row) => row.key === 'property-access:optional:set:native-field-view'))
  }
})

const text: Representation = { kind: 'string' }
const number: Representation = { kind: 'scalar', domain: 'number' }
const mixed: Representation = {
  kind: 'tagged-union',
  arms: [
    { tag: 'text', semanticType: 'text' as StructuralTypeId, value: text, runtimeDiscriminator: { kind: 'carrier' } },
    { tag: 'number', semanticType: 'number' as StructuralTypeId, value: number, runtimeDiscriminator: { kind: 'carrier' } }
  ]
}
const view: Representation = {
  kind: 'record',
  shapeId: 'view',
  ownership: 'shared-refcount',
  accessors: [],
  fields: [{ key: 'shown', value: text, required: true }]
}
const receiver = 'receiver' as IrValueId
const get: GetOperation = {
  kind: 'get',
  lineage: 'get' as SemanticResultId,
  receiver: { value: receiver, representation: view },
  key: { value: 'key' as IrValueId, representation: text },
  result: { id: 'read' as IrValueId, representation: mixed }
}
const set: SetOperation = {
  kind: 'set',
  lineage: 'set' as SemanticResultId,
  strict: true,
  receiver: get.receiver,
  key: get.key,
  value: { value: 'number' as IrValueId, representation: number },
  result: null
}
const census = () => createConversionNodes({ registry: createCppConversionRegistry(), nodes: new Map() })
const flowOf = (stored: Representation) => ({
  nativeFieldStorageValues: new Map([[receiver, new Map([['shown', [stored]]])]]),
  nativeAccessorStorageValues: new Map(),
  nativeFieldMethodValues: new Map()
})

test('a narrowed record store replays the original named allocation and exact receiver', () => {
  const file = resolve('test/fixtures/native-field-view-original-store.js')
  const compiled = compile({
    rootFileNames: [file],
    projectFileName: null,
    includeIr: true,
    javaScriptSources: true,
    sourceOverlay: new Map([
      [
        file,
        `// @ts-nocheck
      export {};
      function makeHook() { return { memoizedState: null, baseState: null, queue: null }; }
      function mount(initial) {
        const hook = makeHook();
        if ('function' === typeof initial) initial = initial();
        hook.memoizedState = hook.baseState = initial;
        hook.queue = { pending: null, lanes: 0, dispatch: null, lastRenderedState: initial };
        return hook;
      }
      const owner = { applied: 0 };
      function apply(owner, queue, action) { owner.applied++; queue.lanes = 7; }
      const dispatcher = { use: function(initial) {
        initial = mount(initial);
        var queue = initial.queue, bound = apply.bind(null, owner, queue);
        queue.dispatch = bound;
        return bound;
      }};
      const applyState = dispatcher.use(0);
      applyState(7);
      console.log(owner.applied);
    `
      ]
    ])
  })
  assert.ok(compiled.source, JSON.stringify(compiled.refusals))
  const bodies = compiled.irBodies ?? []
  const operations = bodies.flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  const semantic = [...compiled.graph.operations.values()].find(
    (operation) =>
      operation.family === 'property' && operation.nativeOwnSlot?.sealedOrdinaryWrite && operation.nativeOwnSlot.key === 'dispatch'
  )
  assert.ok(semantic?.family === 'property' && semantic.nativeOwnSlot)
  const store = operations.find(
    (operation): operation is SetOperation => operation.kind === 'set' && operationOfResult(operation.lineage) === semantic.id
  )
  assert.ok(store?.receiver.representation.kind === 'record' && store.receiver.representation.ownership === 'shared-refcount')
  const definitions = new Map(
    operations.flatMap((operation) => {
      const result = resultOfIrOperation(operation)
      return result === null ? [] : [[result.id, operation] as const]
    })
  )
  const definitionOf = (id: IrValueId) => definitions.get(id) ?? null
  const input = {
    bodies,
    graph: compiled.graph,
    deriver: compiled.representations.deriver,
    conversions: compiled.conversionCensus
  }
  const prove = nativeOriginalFieldWriteAuthorityOf(input)
  const receipt = prove(store, 'dispatch', definitionOf)
  assert.ok(receipt)
  assert.deepEqual(
    receipt.originalAllocations,
    semantic.nativeOwnSlot.roots.map(({ allocation }) => allocation)
  )
  assert.equal(receipt.targets.length, 1)
  assert.equal(prove(store, 'other', definitionOf), null)
  assert.equal(prove({ ...store, receiver: { ...store.receiver, value: 'foreign' as IrValueId } }, 'dispatch', definitionOf), null)
  assert.equal(prove({ ...store, receiver: { ...store.receiver, representation: view } }, 'dispatch', definitionOf), null)
  assert.equal(nativeFieldViewReceiptMatches(receipt, { ...receipt, originalAllocations: ['foreign' as SemanticResultId] }), false)
  assert.equal(nativeOriginalFieldWriteAuthorityOf({ ...input, bodies: [] })(store, 'dispatch', definitionOf), null)
})

test('a linked module store uses the exact original native next slot', () => {
  const file = resolve('test/fixtures/native-field-view-original-store.js')
  const build = (beforeSecond: string) =>
    compile({
      rootFileNames: [file],
      projectFileName: null,
      includeIr: true,
      javaScriptSources: true,
      sourceOverlay: new Map([
        [
          file,
          `// @ts-nocheck
      export {};
      function Frame() { this.alternate = null; this.memoizedState = null; }
      let current = null, working = null, frame = null;
      function begin(value) { frame = value; current = null; working = null; }
      function update() {
        let next;
        if (current === null) {
          next = frame.alternate;
          next = next === null ? null : next.memoizedState;
        } else next = current.next;
        const existing = working === null ? frame.memoizedState : working.next;
        if (null !== existing) {
          working = existing;
          current = next;
        } else {
          if (null === next) throw Error('missing current');
          current = next;
          next = { memoizedState: current.memoizedState, next: null };
          if (working === null) frame.memoizedState = working = next;
          else working = working.next = next;
        }
        return working;
      }
      const oldFrame = new Frame();
      oldFrame.memoizedState = { memoizedState: 7, next: { memoizedState: 9, next: null } };
      const newFrame = new Frame();
      newFrame.alternate = oldFrame;
      begin(newFrame);
      const first = update();
      ${beforeSecond}
      const second = update();
      console.log(first.memoizedState, first === oldFrame.memoizedState, second === first.next, second.memoizedState);
    `
        ]
      ])
    })
  const result = build('')
  assert.ok(result.source, JSON.stringify(result.refusals))
  const store = (compiled: ReturnType<typeof build>) =>
    (compiled.irBodies ?? [])
      .flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
      .find(
        (op): op is SetOperation =>
          op.kind === 'set' && compiled.textOfNode(nodeOfOperation(operationOfResult(op.lineage))) === 'working.next'
      )
  assert.equal(store(result)?.nativeFieldViewWrite?.originalAllocations?.length, 1)
  const mutated = build("Object.defineProperty(first, 'next', { writable: false });")
  const mutatedStore = store(mutated)
  assert.ok(mutatedStore)
  assert.equal(mutatedStore.nativeFieldViewWrite?.originalAllocations, undefined)
})

test('a late native record read covers exact fixed, copied and absent owners despite other installed views', () => {
  const file = resolve('test/fixtures/native-field-view-original-slot.ts')
  const compiled = compile({
    rootFileNames: [file],
    projectFileName: null,
    includeIr: true,
    statedModuleSet: true,
    sourceOverlay: new Map([
      [
        file,
        `// @ts-nocheck
      export {};
      interface Wire { [key: string]: any }
      interface View { label?: string; cache?: number }
      interface Present { cache: number }
      function narrow(input: Wire, names: readonly string[]): Wire {
        const output: Wire = {};
        for (const key in input) if (names.includes(key)) output[key] = input[key];
        return output;
      }
      let seen: Wire = {};
      function install(options?: View): View {
        const dictionary = narrow(options ?? {}, ['label']);
        seen = dictionary;
        options = dictionary;
        return options!;
      }
      const installed = install({ label: 'wire' });
      console.log(installed.label, seen.label, installed.cache);
      const direct: Present = { cache: 17 };
      const copied = Object.assign({ label: "copied" }, { cache: 22 });
      const absent: View = { label: 'empty' };
      function inspect(value: Present | View) { console.log(value.cache); }
      inspect(direct); inspect(copied); inspect(absent);
    `
      ]
    ])
  })
  assert.ok(compiled.source, JSON.stringify(compiled.refusals))
  const bodies = compiled.irBodies ?? []
  const operations = bodies.flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  const semantic = [...compiled.graph.operations.values()].find(
    (one) => one.family === 'property' && one.nativeOwnSlot?.key === 'cache' && one.nativeOwnSlot.roots.length === 3
  )
  assert.ok(semantic?.family === 'property' && semantic.nativeOwnSlot)
  const get = operations.find(
    (operation): operation is GetOperation => operation.kind === 'get' && operationOfResult(operation.lineage) === semantic.id
  )
  assert.ok(get)
  const definitions = new Map(
    operations.flatMap((operation) => {
      const result = resultOfIrOperation(operation)
      return result === null ? [] : [[result.id, operation] as const]
    })
  )
  const plans = nativeFieldViewLivePlansOf(bodies, compiled.conversionCensus)
  assert.ok(plans.some((plan) => plan.source.kind === 'dictionary'))
  assert.ok(
    operations.some(
      (one) =>
        one.kind === 'call' &&
        one.nativeOwnAssignment?.sources.some(({ fields }) =>
          fields.some(({ key, destination }) => key === 'cache' && destination === 'extension')
        )
    )
  )
  const dictionaryView = operations.find((one) => {
    if (one.kind !== 'convert') return false
    const node = compiled.conversionCensus.nodeById(one.conversionUse)
    return node !== null && nativeFieldViewPlansOf([node]).some((plan) => plan.source.kind === 'dictionary')
  })
  assert.ok(dictionaryView?.kind === 'convert')
  // This reduction has complete physical reachability already. Exercise
  // the late fallback independently with the very same source slot roots.
  const originalRead = (marked: boolean, includesDictionary = false, onlyCopiedExtension = false, includeCopy = true) =>
    nativeOriginalFieldReadAuthorityOf({
      bodies: includeCopy
        ? bodies
        : bodies.map((body) => ({
            ...body,
            blocks: new Map(
              [...body.blocks].map(([id, block]) => [
                id,
                {
                  ...block,
                  operations: block.operations.map((op) => {
                    if (op.kind !== 'call') return op
                    const { nativeOwnAssignment: _copy, ...withoutCopy } = op
                    return withoutCopy
                  })
                }
              ])
            )
          })),
      graph: {
        ...compiled.graph,
        operations: new Map(compiled.graph.operations).set(semantic.id, {
          ...semantic,
          nativeOwnSlot: { ...semantic.nativeOwnSlot!, ...(marked ? { sealedOrdinaryRead: true as const } : {}) }
        })
      },
      deriver: compiled.representations.deriver,
      conversions: compiled.conversionCensus,
      plans,
      flow: {
        ...flowOf(number),
        ...(includesDictionary && { nativeFieldViewOrigins: new Map([[get.receiver.value, [dictionaryView.conversionUse]]]) })
      }
    })(get, 'cache', (id) => definitions.get(id) ?? null, onlyCopiedExtension)
  assert.equal(originalRead(false), null)
  assert.equal(originalRead(true, true), null)
  const receipt = originalRead(true)
  assert.ok(receipt?.originalAbsent)
  assert.ok(receipt.sources.some(({ source }) => source.kind === 'scalar' || source.kind === 'optional'))
  assert.ok(receipt.sources.every(({ source }) => source.kind !== 'dynamic'))
  assert.deepEqual(originalRead(true, false, true), receipt)
  assert.equal(originalRead(true, false, true, false), null)
  assert.equal(originalRead(true, true, true), null)
})

test('a live field read checks each dictionary entry in the selected receiver layout', () => {
  const file = resolve('test/fixtures/native-field-view-callable-entries.ts')
  const compiled = compile({
    rootFileNames: [file],
    projectFileName: null,
    statedModuleSet: true,
    includeIr: true
  })
  assert.ok(compiled.certificate, JSON.stringify(compiled.refusals))
  assert.ok(compiled.source, JSON.stringify(compiled.emissionRefusals))
  const operations = (compiled.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  const read = operations.find(
    (operation): operation is GetOperation => operation.kind === 'get' && operation.nativeFieldViewRead?.key === 'run'
  )
  assert.equal(read?.nativeFieldViewRead?.receiverReads?.length, 2)
})

test('a literal outside the native view layout uses the witnessed extension store', () => {
  const operation: SetOperation = { ...set, value: { value: 'extra-object' as IrValueId, representation: view } }
  const flow = flowOf(text)
  const conversions = census()
  const witnessed = {
    ...flow,
    nativeFieldViewForwardedWrites: new Set([nativeFieldViewForwardedWriteKey(receiver, 'extra')])
  }
  assert.equal(nativeFieldViewWriteOf(operation, 'extra', flow, conversions), null)
  assert.equal(nativeFieldViewWriteOf(operation, 'other', witnessed, conversions), null)
  const receipt = nativeFieldViewWriteOf(operation, 'extra', witnessed, conversions)
  assert.equal(receipt?.openKeys, true)
  assert.deepEqual(receipt.keyDomain, [])
  assert.deepEqual(receipt.open?.carrier, view)
  assert.ok(receipt.targets.some(({ target }) => target === view))
})

test('a typed write can enter genuine document entries only through an installed entry-boundary route', () => {
  const dynamic: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
  const typed: Representation = { kind: 'record', shapeId: 'entry-object', ownership: 'shared-refcount', fields: [], accessors: [] }
  const operation: SetOperation = { ...set, value: { value: 'entry-object' as IrValueId, representation: typed } }
  const ordinary = flowOf(dynamic)
  assert.equal(nativeFieldViewWriteOf(operation, 'shown', ordinary, census()), null)
  const entries = (declaredAnyEntry?: true) => ({
    ...ordinary,
    nativeFieldViewStorageValues: new Map([
      [receiver, new Map([['shown', [{ read: dynamic, write: dynamic, ...(declaredAnyEntry ? { declaredAnyEntry } : {}) }]]])]
    ])
  })
  assert.equal(nativeFieldViewWriteOf(operation, 'shown', entries(), census()), null)
  assert.ok(nativeFieldViewWriteOf(operation, 'shown', entries(true), census()))
})

test('tagged receivers claim only their actual sealed live field plans', () => {
  const compiled = compile({
    rootFileNames: [resolve('test/runtime/method-with-tagged-view-parameter-into-wider-view-union-slot.runtime.ts')],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    closedScriptScope: true,
    includeIr: true
  })
  assert.notEqual(compiled.source, null, JSON.stringify(compiled.refusals))
  const bodies = compiled.irBodies ?? []
  // Publication may preserve the owner and replace a body. Neither the old
  // conversion references nor its local definitions may survive that rewrite.
  const cited = bodies.find((body) => nativeFieldViewBodyCitationsOf(body).length > 0)
  assert.ok(cited)
  const citations = nativeFieldViewBodyCitationsOf(cited)
  const definitions = localDefinitionsOf(cited)
  assert.ok(definitions.size > 0)
  assert.equal(nativeFieldViewBodyCitationsOf(cited), citations)
  assert.equal(localDefinitionsOf(cited), definitions)
  const emptied = { ...cited, blocks: new Map(), blockOrder: [], iteratorCloseRegions: [] }
  assert.deepEqual(nativeFieldViewBodyCitationsOf(emptied), [])
  assert.equal(localDefinitionsOf(emptied).size, 0)
  const nodes = recipeClosureOf(
    bodies.flatMap(nativeFieldViewBodyCitationsOf).flatMap((id) => {
      const node = compiled.conversionCensus.nodeById(id)
      return node === null ? [] : [node]
    }),
    compiled.conversionCensus.nodeById
  )
  const plans = nativeFieldViewPlansOf(nodes.values())
  const actual = new Set(plans.map((plan) => plan.target.shapeId))
  const targets = nativeFieldViewTargetsOf(bodies, compiled.conversionCensus)
  assert.ok(actual.size > 0)
  assert.deepEqual(targets, actual)
  const ordinary = nativeViewOriginsOf(nodes.values(), compiled.conversionCensus.nodeById).filter(
    (origin) => !actual.has(origin.target.shapeId)
  )
  for (const origin of ordinary) assert.equal(targets.has(origin.target.shapeId), false)
  assert.ok(
    bodies.some((body) =>
      [...body.blocks.values()].some((block) =>
        [...allOperationsOf(block)].some(
          (operation) => operation.kind === 'get' && operation.receiver.representation.kind === 'tagged-union'
        )
      )
    )
  )
})

test('an ownership view without the live callback contract cannot claim a native field target', () => {
  const conversions = census()
  const source = { ...view, shapeId: 'ownership-source', fields: [...view.fields, { key: 'extra', value: text, required: true }] }
  const target = { ...view, shapeId: 'ownership-target' }
  const node = conversions.nodeFor(source, target)
  assert.ok('materializer' in node.capability)
  const { nativeFieldViewProtocol: protocol, ...materializer } = node.capability.materializer
  assert.equal(protocol, 'live')
  const ordinary = { ...node, capability: { ...node.capability, materializer } }
  assert.deepEqual(
    nativeViewOriginsOf([ordinary], conversions.nodeById).map((origin) => origin.target.shapeId),
    [target.shapeId]
  )
  assert.deepEqual(nativeFieldViewPlansOf([ordinary]), [])
})

test('only selected canonical program artifacts add field-view targets outside operation bodies', () => {
  const conversions = census()
  const source = { ...view, shapeId: 'program-source', fields: [...view.fields, { key: 'extra', value: text, required: true }] }
  const target = { ...view, shapeId: 'program-target' }
  const conversion = conversions.nodeFor(source, target)
  const recipe: ProgramConversionRecipe = {
    role: 'dynamic-field-write',
    owner: 'selected-record',
    slot: 'shown',
    source,
    target,
    conversion
  }
  assert.deepEqual(nativeFieldViewTargetsOf([], conversions), new Set())
  assert.deepEqual(nativeFieldViewTargetsOf([], conversions, [recipe]), new Set([target.shapeId]))
  assert.deepEqual(nativeFieldViewTargetsOf([], conversions, [{ ...recipe, conversion: { ...conversion } }]), new Set())
  const other = { ...target, shapeId: 'unselected-target' }
  conversions.nodeFor(source, other)
  assert.deepEqual(nativeFieldViewTargetsOf([], conversions, [recipe]), new Set([target.shapeId]))
})

test('a write authenticates the same target conversions across allocation traversal orders', () => {
  const conversions = census()
  const write = (slots: Representation[]) =>
    nativeFieldViewWriteOf(
      set,
      'shown',
      {
        ...flowOf(number),
        nativeFieldStorageValues: new Map([[receiver, new Map([['shown', slots]])]])
      },
      conversions
    )
  const expected = write([number, mixed])
  const actual = write([mixed, number])
  assert.ok(expected && actual)
  assert.equal(actual.targets.length, 2)
  assert.ok(nativeFieldViewReceiptMatches(expected, actual))
  const [first, second] = actual.targets
  assert.ok(first && second)
  assert.equal(nativeFieldViewReceiptMatches(expected, { ...actual, targets: [first, first] }), false)
  assert.equal(nativeFieldViewReceiptMatches(expected, { ...actual, targets: [first] }), false)
  assert.equal(
    nativeFieldViewReceiptMatches(expected, {
      ...actual,
      targets: [{ ...first, conversion: second.conversion }, second]
    }),
    false
  )
})

test('an actual wider native slot licenses the alias writer and retains the whole read carrier', () => {
  const conversions = census()
  const flow = flowOf(mixed)
  const write = nativeFieldViewWriteOf(set, 'shown', flow, conversions)
  assert.ok(write)
  assert.deepEqual(write.targets, [{ target: mixed, conversion: conversions.nodeFor(number, mixed).id }])
  const read = nativeFieldViewReadOf(get, 'shown', flow, conversions)
  assert.ok(read)
  assert.equal(read.sources[0]?.conversion, conversions.nodeFor(mixed, mixed).id)
  assert.equal(representationKey(read.sources[0]!.source), representationKey(mixed))
  assert.equal(nativeFieldViewReceiptMatches(read, { ...read, receiver: 'another-alias' as IrValueId }), false)
})

test('a wider public declaration supplies no permission to write an unchanged narrow source slot', () => {
  const conversions = census()
  assert.equal(nativeFieldViewWriteOf(set, 'shown', flowOf(text), conversions), null)
  assert.equal(nativeFieldViewWriteOf(set, 'shown', flowOf(mixed), conversions)?.targets.length, 1)
})

test('a live view of a recursive slot retains its original carrier for writes', () => {
  const file = resolve('test/fixtures/native-field-view-callable-entries.ts')
  const compiled = compile({
    rootFileNames: [file],
    projectFileName: null,
    includeIr: true,
    sourceOverlay: new Map([
      [
        file,
        `export {};
        interface Chain { next: Chain | null }
        let head: Chain | null = null;
        function push() {
          const next = { next: null, extra: 1 };
          if (head !== null) head.next = next;
          head = next;
          return head;
        }
        const first = push(), second = push();
        console.log(first.next === second, second.next === null);`
      ]
    ])
  })
  assert.equal(compiled.diagnostics.clean, true, JSON.stringify(compiled.diagnostics.diagnostics))
  assert.notEqual(compiled.source, null, JSON.stringify(compiled.refusals))
  const operations = (compiled.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  assert.ok(
    operations.some((operation) => {
      if (operation.kind !== 'set' || operation.nativeFieldViewWrite?.key !== 'next') return false
      const source = operation.value.representation
      if (source.kind !== 'native-record-ref') return false
      return operation.nativeFieldViewWrite.targets.some(({ target, conversion }) => {
        if (
          target?.kind !== 'native-record-ref' ||
          target.ownership !== 'shared-refcount' ||
          target.shapeId !== source.shapeId ||
          conversion === null
        )
          return false
        const recipe = compiled.conversionCensus.nodeById(conversion)
        return (
          recipe !== null &&
          representationKey(recipe.source) === representationKey(source) &&
          representationKey(recipe.target) === representationKey(target)
        )
      })
    })
  )
})

test('getters and setters cite independent physical conventions and stale receipts are rejected', () => {
  const conversions = census()
  const flow = {
    nativeFieldStorageValues: new Map(),
    nativeFieldMethodValues: new Map(),
    nativeAccessorStorageValues: new Map([[receiver, new Map([['shown', [{ read: text, write: number }]]])]])
  }
  const read = nativeFieldViewReadOf({ ...get, result: { ...get.result, representation: text } }, 'shown', flow, conversions)
  const write = nativeFieldViewWriteOf(set, 'shown', flow, conversions)
  assert.ok(read)
  assert.ok(write)
  assert.deepEqual(read.sources, [{ source: text, conversion: conversions.nodeFor(text, text).id }])
  assert.deepEqual(write.targets, [{ target: number, conversion: conversions.nodeFor(number, number).id }])
  assert.equal(nativeFieldViewReceiptMatches(write, { ...write, key: 'stored' }), false)
})

test('a getter-only descriptor retains an exact false Set route without invoking its getter', () => {
  const conversions = census()
  const flow = {
    nativeFieldStorageValues: new Map(),
    nativeFieldMethodValues: new Map(),
    nativeAccessorStorageValues: new Map([[receiver, new Map([['shown', [{ read: text, write: null }]]])]])
  }
  const receipt = nativeFieldViewWriteOf(set, 'shown', flow, conversions)
  assert.ok(receipt)
  assert.deepEqual(receipt.targets, [{ target: null, conversion: null }])
  assert.equal(nativeFieldViewReceiptMatches(receipt, { ...receipt, value: 'another-rhs' as IrValueId }), false)
})

test('a dynamic sidecar writer cannot box a statically typed native object', () => {
  const dynamic: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
  assert.ok(nativeFieldViewWriteOf(set, 'shown', flowOf(dynamic), census()))
  assert.equal(nativeFieldViewWriteOf({ ...set, value: { ...set.value, representation: view } }, 'shown', flowOf(dynamic), census()), null)
})

test('a selected checked view keeps every original primitive route and replays its check on incompatible leaves', () => {
  const conversions = census()
  const dynamic: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
  const record = (shapeId: string, value: Representation): Extract<Representation, { kind: 'record' }> => ({
    kind: 'record',
    shapeId,
    ownership: 'shared-refcount',
    accessors: [],
    fields: [{ key: 'shown', value, required: true }]
  })
  const intermediate = record('intermediate', dynamic)
  const target = record('checked', text)
  const originals = [record('text', text), record('number', number), record('absent', { kind: 'undefined' })]
  const roots = [...originals.map((source) => conversions.nodeFor(source, intermediate)), conversions.nodeFor(intermediate, target)]
  const closure = recipeClosureOf(roots, conversions.nodeById)
  assert.ok(roots.every((node) => node.capability.kind !== 'never'))
  const fields = nativeFieldViewDomainsOf(closure.values(), null, () => null).fieldsOf(target)
  assert.ok(fields)
  const physical = fields.get('shown')!
  assert.ok(physical.some((entry) => entry.read.kind === 'scalar' && entry.checkedRead !== undefined))
  assert.ok(physical.some((entry) => entry.read.kind === 'undefined' && entry.checkedRead !== undefined))
  const operation: GetOperation = {
    ...get,
    receiver: { ...get.receiver, representation: target },
    result: { ...get.result, representation: text }
  }
  const flow = { ...flowOf(text), nativeFieldStorageValues: new Map(), nativeFieldViewStorageValues: new Map([[receiver, fields]]) }
  const receipt = nativeFieldViewReadOf(operation, 'shown', flow, conversions)
  assert.ok(receipt)
  assert.deepEqual(
    new Set(receipt.sources.map((entry) => representationKey(entry.source))),
    new Set([text, number, dynamic, { kind: 'undefined' } as Representation].map(representationKey))
  )
  const mismatch = receipt.sources.find((entry) => entry.source.kind === 'scalar')!
  const node = conversions.nodeById(mismatch.conversion)!
  assert.ok(node.capability.kind === 'static' && node.capability.materializer.checkedNativeFieldRead)
  assert.equal(conversions.nodeFor(number, text).capability.kind, 'never')
  assert.equal(
    nativeFieldViewReceiptMatches(receipt, { ...receipt, sources: receipt.sources.filter((entry) => entry.source.kind !== 'undefined') }),
    false
  )
  const unchecked = new Map([['shown', physical.map(({ read, write }) => ({ read, write }))]])
  assert.equal(
    nativeFieldViewReadOf(operation, 'shown', { ...flow, nativeFieldViewStorageValues: new Map([[receiver, unchecked]]) }, conversions),
    null
  )
})

test('promise iterator results preserve the selected checked value field route at the actual read', () => {
  const compiled = compile({
    rootFileNames: [resolve('test/runtime/iterator-result-literal-into-promise-of-union.runtime.ts')],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    closedScriptScope: true,
    includeIr: true
  })
  assert.notEqual(compiled.source, null, JSON.stringify(compiled.refusals))
  assert.ok(
    (compiled.irBodies ?? []).some((body) =>
      [...body.blocks.values()].some((block) =>
        [...allOperationsOf(block)].some(
          (operation) =>
            operation.kind === 'get' &&
            operation.nativeFieldViewRead?.sources.some((entry) => {
              const node = compiled.conversionCensus.nodeById(entry.conversion)
              return node?.capability.kind === 'static' && node.capability.materializer.checkedNativeFieldRead !== undefined
            })
        )
      )
    )
  )
})

test('finite computed keys require every original slot and retain every distinct native leaf', () => {
  const conversions = census()
  const flow = {
    ...flowOf(text),
    nativeFieldStorageValues: new Map([
      [
        receiver,
        new Map<string, readonly Representation[]>([
          ['shown', [text]],
          ['count', [number]]
        ])
      ]
    ])
  }
  const read = nativeFieldViewReadSelectionOf(get, ['shown', 'count', 'shown'], flow, conversions)
  assert.ok(read)
  assert.deepEqual(read.keyDomain, ['count', 'shown'])
  assert.deepEqual(
    read.sources.map(({ source }) => representationKey(source)),
    [representationKey(number), representationKey(text)]
  )
  assert.equal(nativeFieldViewReceiptMatches(read, { ...read, keyDomain: ['count'] }), false)
  assert.equal(nativeFieldViewReadSelectionOf(get, ['shown', 'missing'], flow, conversions), null)
  assert.equal(nativeFieldViewReadSelectionOf(get, [], flow, conversions), null)

  // A public union-valued slot does not authorize writing a number into the
  // original string field selected by the other possible key.
  assert.equal(nativeFieldViewWriteSelectionOf(set, ['count', 'shown'], flow, conversions), null)
  const admitted = {
    ...flow,
    nativeFieldStorageValues: new Map([
      [
        receiver,
        new Map<string, readonly Representation[]>([
          ['shown', [mixed]],
          ['count', [number]]
        ])
      ]
    ])
  }
  const write = nativeFieldViewWriteSelectionOf(set, ['shown', 'count'], admitted, conversions)
  assert.ok(write)
  assert.deepEqual(write.keyDomain, ['count', 'shown'])
  assert.deepEqual(
    write.targets.map(({ target }) => target && representationKey(target)),
    [representationKey(number), representationKey(mixed)]
  )
})

test('a live record extension retains each typed arm beside an already dynamic value', () => {
  const dynamic: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
  const hold = (value: Representation): Representation => ({
    kind: 'optional',
    absence: 'undefined',
    payload: {
      kind: 'tagged-union',
      arms: [
        { tag: 'dynamic', semanticType: 'dynamic' as StructuralTypeId, value: dynamic, runtimeDiscriminator: { kind: 'carrier' } },
        { tag: 'native', semanticType: 'native' as StructuralTypeId, value, runtimeDiscriminator: { kind: 'carrier' } }
      ]
    }
  })
  const flow = {
    ...flowOf(text),
    nativeFieldViewOpenWriteValues: new Set([receiver]),
    nativeFieldViewStorageValues: new Map([[receiver, new Map()]])
  }
  const conversions = census()
  const write = (value: Representation) =>
    nativeFieldViewOpenWriteOf({ ...set, value: { ...set.value, representation: hold(value) } }, flow, conversions, ['extra'])
  const array: Representation = { kind: 'array-object', element: number, ownership: 'shared-refcount', extension: null }
  const receipt = write(array)
  assert.ok(receipt?.open)
  assert.equal(representationKey(receipt.open.carrier), representationKey(hold(array)))
  assert.ok(receipt.targets.some(({ target }) => target !== null && representationKey(target) === representationKey(hold(array))))
  assert.equal(conversions.nodeById(receipt.open.materializer)?.target.kind, 'dynamic')
  assert.equal(write({ ...view, ownership: 'owned' }), null)
})

test('a source Has edge selects actual ordinary descriptors through reciprocal live views', () => {
  const compiled = compile({
    rootFileNames: [resolve('test/fixtures/owned-record-union.ts')],
    projectFileName: null,
    closedScriptScope: true,
    includeIr: true
  })
  assert.notEqual(compiled.source, null, JSON.stringify(compiled.refusals))
  const operations = (compiled.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap((block) => [...allOperationsOf(block)]))
  const keys = new Map(
    operations.flatMap((operation) =>
      operation.kind === 'constant' && operation.literal === 'string' ? [[operation.result.id, operation.text] as const] : []
    )
  )
  assert.ok(
    operations.some(
      (operation) =>
        operation.kind === 'get' &&
        operation.nativeHostMethodRead?.protocol === 'Console' &&
        operation.nativeHostMethodRead.member === 'log'
    )
  )
  assert.ok(
    operations.some(
      (operation) =>
        operation.kind === 'has-property' &&
        keys.get(operation.key.value) === '$type' &&
        operation.ordinaryObjectPrototypeKeyAbsent === true
    )
  )
  assert.ok(
    operations.some(
      (operation) =>
        operation.kind === 'set' &&
        keys.get(operation.key.value) === '$type' &&
        operation.nativeFieldViewWrite?.targets.some((entry) => entry.target?.kind === 'string')
    )
  )
  assert.ok(
    operations.some(
      (operation) =>
        operation.kind === 'get' &&
        keys.get(operation.key.value) === '$type' &&
        operation.nativeFieldViewRead?.sources.every((entry) => entry.source.kind === 'string')
    )
  )
  assert.match(compiled.source!, /hasPropertyFieldView|nativeDynamicHasProperty/)
})

test('an unsupported host descriptor replacement cannot borrow a deferred lookup receipt to compile', () => {
  const file = resolve('test/fixtures/owned-record-union.ts')
  const compiled = compile({
    rootFileNames: [file],
    projectFileName: null,
    sourceOverlay: new Map([
      [file, `Object.defineProperty(console, 'log', { get() { return function() {} } })\n${readFileSync(file, 'utf8')}`]
    ]),
    closedScriptScope: true,
    includeIr: true
  })
  const operations = (compiled.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  assert.ok(operations.some((operation) => operation.kind === 'get'))
  assert.equal(compiled.source, null)
})

test('a same-shaped application ambient binding cannot claim the standard singleton lookup', () => {
  const file = resolve('test/fixtures/owned-record-union.ts')
  const compiled = compile({
    rootFileNames: [file],
    projectFileName: null,
    sourceOverlay: new Map([[file, `export declare const console: Console\n${readFileSync(file, 'utf8')}`]]),
    closedScriptScope: true,
    includeIr: true
  })
  assert.equal(compiled.diagnostics.clean, true, JSON.stringify(compiled.diagnostics.diagnostics))
  const operations = (compiled.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  const owners = operations.filter(
    (operation) =>
      operation.kind === 'binding-read' &&
      operation.result.representation.kind === 'native-handle' &&
      operation.result.representation.protocol === 'Console'
  )
  assert.ok(owners.length > 0)
  for (const owner of owners) {
    assert.ok(owner.kind === 'binding-read')
    assert.equal(compiled.projection.placements.get(owner.declaration)?.storage.kind, 'external')
  }
  assert.equal(
    operations.some((operation) => operation.kind === 'get' && operation.nativeHostMethodRead?.protocol === 'Console'),
    false
  )
  assert.ok(compiled.source)
  assert.match(compiled.source, /extern gea::NativeHandle<gea_native_protocol_Console_v1> console;/)
})

// `var c = new C()` is a classic script's top-level `var`: a property of the
// global object. A closed script scope closes lexical bindings, not global-object
// properties (`ProgramInput.closedScriptScope`), so code outside the program can
// read `globalThis.c` and call `method` with any object. The parameter is
// therefore refused (`function-escapes:uncounted-member-reference`), and its
// defaulted key `x` is read through the escaped argument's dynamic entry as well
// as through the `{}` default. That dynamic arm can hold `x`, or inherit it, so
// the read may not claim original absence; the prologue read itself must still
// carry a receipt whose `Object.prototype` miss is proved by the operation.
// (Before b56293b70 a prior round's narrowing leaked into this body while the
// ABI held the refusal, and the read claimed `originalAbsent` from that split.)
test('an escaped generator parameter reads its defaulted key through the dynamic arm and never claims original absence', () => {
  const compiled = compile({
    rootFileNames: [resolve('test/runtime/generator-parameter-binding-at-call.runtime.js')],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    closedScriptScope: true,
    includeIr: true
  })
  assert.equal(compiled.diagnostics.clean, true, JSON.stringify(compiled.diagnostics.diagnostics))
  assert.notEqual(compiled.source, null, JSON.stringify(compiled.refusals))
  assert.ok(
    compiled.refusals.some(
      (refusal) => refusal.reason === 'function-escapes:uncounted-member-reference' && refusal.owner?.startsWith('method(') === true
    ),
    JSON.stringify(compiled.refusals)
  )
  const operations = (compiled.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  const reads = operations.filter((operation) => operation.kind === 'get' && operation.nativeFieldViewRead?.key === 'x')
  assert.equal(reads.length, 1)
  for (const operation of reads) {
    assert.ok(operation.kind === 'get')
    assert.equal(operation.ordinaryObjectPrototypeKeyAbsent, true)
    const receipt = operation.nativeFieldViewRead!
    assert.ok(receipt.sources.some(({ source }) => source.kind === 'undefined'))
    assert.ok(receipt.sources.some(({ source }) => source.kind === 'dynamic'))
    assert.equal(receipt.originalAbsent, undefined)
    assert.equal(nativeFieldViewReceiptMatches(receipt, { ...receipt, originalAbsent: true }), false)
  }
})

test('a live fixed-field view preserves original absence and refuses to borrow mutated prototype absence', () => {
  const file = resolve('test/runtime/fixed-field-assignment-widening.runtime.js')
  const request = {
    rootFileNames: [file],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    closedScriptScope: true,
    includeIr: true
  }
  const compiled = compile(request)
  assert.equal(compiled.diagnostics.clean, true, JSON.stringify(compiled.diagnostics.diagnostics))
  assert.notEqual(compiled.source, null, JSON.stringify(compiled.refusals))
  const operations = (compiled.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  const keys = new Map(
    operations.flatMap((operation) =>
      operation.kind === 'constant' && operation.literal === 'string' ? [[operation.result.id, operation.text] as const] : []
    )
  )
  assert.ok(
    operations.some(
      (operation) => operation.kind === 'get' && keys.get(operation.key.value) === 'depth' && operation.nativeFieldViewRead?.originalAbsent
    )
  )
  const reparented = compile({
    ...request,
    sourceOverlay: new Map([
      [
        file,
        readFileSync(file, 'utf8').replace(
          'fixedSource.data = requiredImage',
          'Object.setPrototypeOf(requiredImage, { depth: 9 });\nfixedSource.data = requiredImage'
        )
      ]
    ])
  })
  const changedOperations = (reparented.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  const changedKeys = new Map(
    changedOperations.flatMap((operation) =>
      operation.kind === 'constant' && operation.literal === 'string' ? [[operation.result.id, operation.text] as const] : []
    )
  )
  const changedReads = changedOperations.filter((operation) => operation.kind === 'get' && changedKeys.get(operation.key.value) === 'depth')
  assert.ok(changedReads.length > 0)
  for (const read of changedReads) {
    assert.ok(read.kind === 'get')
    assert.notEqual(
      read.nativeFieldViewRead?.originalAbsent,
      true,
      'an altered allocation prototype cannot borrow standard prototype absence'
    )
  }
  const mutated = compile({
    ...request,
    sourceOverlay: new Map([[file, `Reflect.set(Object.prototype, 'depth', 9)\n${readFileSync(file, 'utf8')}`]])
  })
  const reads = [...mutated.graph.operations.values()].filter(
    (operation) =>
      operation.family === 'property' &&
      operation.internalMethod === 'get' &&
      operation.operands.some((operand) => operand.role === 'key' && operand.source.kind === 'constant' && operand.source.text === 'depth')
  )
  assert.ok(reads.length > 0)
  for (const read of reads) assert.equal('ordinaryObjectPrototypeKeyAbsent' in read && read.ordinaryObjectPrototypeKeyAbsent, false)
})

test('Document marker cleanup retains the operation identity of dominating native presence receipts', () => {
  const compiled = compile({
    rootFileNames: [resolve('test/fixtures/owned-record-union.ts')],
    projectFileName: null,
    closedScriptScope: true,
    includeIr: true
  })
  assert.equal(compiled.diagnostics.clean, true, JSON.stringify(compiled.diagnostics.diagnostics))
  assert.notEqual(compiled.source, null, JSON.stringify(compiled.refusals))
  const operations = (compiled.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  const keys = new Map(
    operations.flatMap((operation) =>
      operation.kind === 'constant' && operation.literal === 'string' ? [[operation.result.id, operation.text] as const] : []
    )
  )
  const writes = operations.filter((operation) => operation.kind === 'set' && keys.get(operation.key.value) === '$type')
  const reads = operations.filter((operation) => operation.kind === 'get' && keys.get(operation.key.value) === '$type')
  assert.equal(writes.length, 1)
  assert.equal(reads.length, 1)
  for (const write of writes) assert.ok(write.kind === 'set' && write.nativeFieldViewWrite)
  for (const read of reads) assert.ok(read.kind === 'get' && read.nativeFieldViewRead && !read.nativeFieldViewRead.originalAbsent)
})

test('an open runtime key needs no fixed-key receipt only over Document-only live views', () => {
  const entry: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
  const document = { kind: 'dictionary', key: 'string', ownership: 'shared-refcount', value: entry } as const
  const documentPlan = {
    source: document,
    target: view as Extract<Representation, { kind: 'record' }>,
    fields: [{ key: 'shown', read: entry, write: entry, declaredAnyEntry: true as const }]
  }
  const recordPlan = {
    source: view as Extract<Representation, { kind: 'record' }>,
    target: view as Extract<Representation, { kind: 'record' }>,
    fields: [{ key: 'shown', read: text, write: text }]
  }
  const targets = new Set(['view'])
  const documents = nativeFieldViewDocumentTargetSetOf([documentPlan])
  assert.deepEqual([...documents], ['view'])
  const open: GetOperation = { ...get, result: { id: 'read' as IrValueId, representation: entry } }
  assert.equal(nativeFieldViewOpenDocumentRead(open, undefined, targets, documents), true)
  // A finite proven key set keeps its exact per-key receipt; so does a constant key.
  assert.equal(nativeFieldViewOpenDocumentRead({ ...open, provenKeyTexts: ['shown'] }, undefined, targets, documents), false)
  assert.equal(nativeFieldViewOpenDocumentRead(open, 'shown', targets, documents), false)
  // Writes always need their exact target route.
  assert.equal(nativeFieldViewOpenDocumentRead(set, undefined, targets, documents), false)
  // One fixed-field record view beside the Document view has placeholder slots an open key would read.
  const mixedDocuments = nativeFieldViewDocumentTargetSetOf([documentPlan, recordPlan])
  assert.equal(mixedDocuments.size, 0)
  assert.equal(nativeFieldViewOpenDocumentRead(open, undefined, targets, mixedDocuments), false)
})

test('a same-key callable copy cites original storage without erasing its receiver ABI', () => {
  const file = resolve('test/fixtures/native-field-view-original-slot.js')
  const build = (mutation: string) =>
    compile({
      rootFileNames: [file],
      projectFileName: null,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          file,
          `// @ts-nocheck
      export {};
      function allocate() { return { callback: null }; }
      function make(active) {
        const update = allocate();
        if (active) update.callback = function () { console.log('plain'); };
        else update.callback = /** @this {{value: number}} */ function () { console.log(this.value); };
        return update;
      }
      function copy(update) { return { callback: update.callback }; }
      const first = make(true), second = make(false);
      ${mutation}
      console.log(typeof copy(first).callback, typeof copy(second).callback);
      try { copy(null); } catch (error) { console.log('null receiver threw'); }
    `
        ]
      ])
    })
  const copied = build('')
  assert.ok(copied.source, JSON.stringify([...copied.refusals, ...copied.emissionRefusals]))
  const semantic = [...copied.graph.operations.values()].find(
    (one) => one.family === 'property' && one.nativeOwnSlot?.key === 'callback' && one.nativeOwnSlot.sealedOrdinaryRead
  )
  assert.ok(semantic)
  const bodies = copied.irBodies ?? []
  const operations = bodies.flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  const get = operations.find(
    (operation): operation is GetOperation => operation.kind === 'get' && operationOfResult(operation.lineage) === semantic.id
  )
  assert.ok(get)
  assert.ok(get.receiver.representation.kind === 'record' && get.receiver.representation.ownership === 'shared-refcount')
  const result = get.result.representation
  assert.ok(result.kind === 'optional' && result.absence === 'null' && result.payload.kind === 'tagged-union')
  const callbacks = result.payload.arms.map(({ value }) => value)
  assert.ok(callbacks.some((value) => value.kind === 'function-value-dispatch' && value.abi.receiver === null))
  assert.ok(callbacks.some((value) => value.kind === 'function-value-dispatch' && value.abi.receiver?.kind === 'record'))
  const definitions = new Map(
    operations.flatMap((operation) => {
      const result = resultOfIrOperation(operation)
      return result === null ? [] : [[result.id, operation] as const]
    })
  )
  const read = nativeOriginalFieldReadAuthorityOf({
    bodies,
    graph: copied.graph,
    deriver: copied.representations.deriver,
    conversions: copied.conversionCensus,
    plans: nativeFieldViewLivePlansOf(bodies, copied.conversionCensus),
    flow: flowOf(number)
  })(get, 'callback', (id) => definitions.get(id) ?? null)
  assert.ok(read)
  assert.ok(read.sources.every(({ source }) => source.kind !== 'dynamic'))
  const dynamic: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
  const rejected = copied.conversionCensus.nodeFor(dynamic, get.result.representation)
  assert.equal(recipeIsMaterializableWithoutPriorSourceGuard(rejected, copied.conversionCensus.nodeById), false)
  const withRejectedCandidate = new Map(
    bodies.map((body) => [
      body.owner,
      {
        ...body,
        blocks: new Map(
          [...body.blocks].map(([id, block]) => [
            id,
            {
              ...block,
              operations: block.operations.map((operation) =>
                operation === get
                  ? {
                      ...get,
                      conversionRecipes: [
                        { role: 'field-read' as const, source: rejected.source, target: rejected.target, conversion: rejected.id }
                      ]
                    }
                  : operation
              )
            }
          ])
        )
      }
    ])
  )
  const publish = (graph: typeof copied.graph) => {
    const body = publishNativeFieldViewFacts({
      bodies: withRejectedCandidate,
      graph,
      placements: copied.projection.placements,
      classes: copied.projection.classes,
      conversions: copied.conversionCensus,
      deriver: copied.representations.deriver
    })
    return [...body.values()]
      .flatMap((one) => [...one.blocks.values()].flatMap(allOperationsOf))
      .find((one): one is GetOperation => one.kind === 'get' && one.lineage === get.lineage)
  }
  const recovered = publish(copied.graph)
  assert.deepEqual(recovered?.nativeFieldViewRead, read)
  assert.deepEqual(recovered.conversionRecipes, [])
  assert.equal(recovered.nativeFieldViewRead?.originalAllocationRead, true)
  const { originalAllocationRead: _receiptOrigin, ...unmarkedReceipt } = read
  assert.equal(nativeFieldViewReceiptMatches(read, unmarkedReceipt), false)
  assert.ok(semantic.family === 'property' && semantic.nativeOwnSlot)
  const { sealedOrdinaryRead: _sealed, ...unproved } = semantic.nativeOwnSlot
  const unrecovered = publish({
    ...copied.graph,
    operations: new Map(copied.graph.operations).set(semantic.id, { ...semantic, nativeOwnSlot: unproved })
  })
  assert.equal(unrecovered?.nativeFieldViewRead, undefined)
  assert.equal(unrecovered?.conversionRecipes?.[0]?.conversion, rejected.id)
  const accessed = build(`Object.defineProperty(first, 'callback', { get() { return null; } });`)
  assert.equal(
    [...accessed.graph.operations.values()].some((one) => one.family === 'property' && one.nativeOwnSlot?.sealedOrdinaryRead),
    false
  )
})

test('a non-null object guard projects only the evaluated named Get receiver', () => {
  const file = resolve('test/fixtures/native-field-view-original-slot.js')
  const build = (intervening: string) =>
    compile({
      rootFileNames: [file],
      projectFileName: null,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          file,
          `// @ts-nocheck
          export {};
          function Frame(state) { this.state = state; }
          function allocate(state) { return new Frame(state); }
          function inspect(frame) {
            let state = frame.state;
            if (typeof state === 'object' && state !== null && ${intervening} state.payload) console.log(0);
          }
          const first = /** @type {{payload: any}} */ ({payload: 3});
          inspect(allocate(first));
          inspect(allocate({other: 7}));
          inspect(allocate('text'));`
        ]
      ])
    })
  const reads = (compiled: ReturnType<typeof build>) => {
    const operations = (compiled.irBodies ?? []).flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
    const readOf = (source: string) =>
      operations.find(
        (operation): operation is GetOperation =>
          operation.kind === 'get' && compiled.textOfNode(nodeOfOperation(operationOfResult(operation.lineage))) === source
      )
    return { full: readOf('frame.state'), selected: readOf('state.payload') }
  }
  const guarded = build('')
  assert.ok(guarded.certificate)
  assert.deepEqual(guarded.refusals, [])
  assert.deepEqual(guarded.emissionRefusals, [])
  const { full, selected } = reads(guarded)
  assert.ok(full && selected)
  const leaves = (value: Representation): readonly Representation['kind'][] =>
    value.kind === 'tagged-union' ? value.arms.flatMap(({ value: arm }) => leaves(arm)) : [value.kind]
  assert.deepEqual(leaves(full.result.representation), ['string', 'record', 'record'])
  assert.deepEqual(leaves(selected.receiver.representation), ['record', 'record'])
  const projection = (guarded.irBodies ?? [])
    .flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
    .find((operation) => operation.kind === 'convert' && operation.result.id === selected.receiver.value)
  assert.ok(projection?.kind === 'convert')
  const conversion = guarded.conversionCensus.nodeById(projection.conversionUse)
  assert.ok(conversion?.capability.kind === 'atom')
  assert.equal(conversion.capability.materializer.allocates, false)
  assert.equal(conversion.capability.materializer.nativePayloadTransport, 'preserved')
  assert.equal(conversion.capability.materializer.executesSourceGuard, true)
  const rebound = reads(build("(state = Math.random() > 0.5 ? state : 'rebound', true) &&"))
  assert.ok(rebound.selected)
  assert.ok(leaves(rebound.selected.receiver.representation).some((kind) => kind === 'string' || kind === 'dynamic'))
})

test('a guarded named read preserves an Array arm with an independently absent descriptor', () => {
  const file = resolve('test/fixtures/native-field-view-original-slot.js')
  const build = (extra: string, dynamic = false) =>
    compile({
      rootFileNames: [file],
      projectFileName: null,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          file,
          `// @ts-nocheck
      export {};
      function Frame(state) { this.state = state; }
      function allocate(state) { return new Frame(state); }
      function inspect(frame) {
        const state = frame.state;
        if (typeof state === 'object' && state !== null) {
          ${
            dynamic
              ? 'console.log(state.payload);'
              : 'const value = state.payload; console.log(value === null || value === void 0 ? 0 : value.node);'
          }
        }
      }
      ${
        dynamic
          ? 'const source = /** @type {{payload: any}} */ ({payload: 3}); inspect(allocate(source));'
          : 'inspect(allocate({payload: {node: 3}})); inspect(allocate({payload: null}));'
      }
      inspect(allocate({other: 7}));
      inspect(allocate('text'));
      const entries = [3];
      ${extra}
      inspect(allocate(entries));
    `
        ]
      ])
    })
  const marksMissingArray = (compiled: ReturnType<typeof build>): boolean =>
    [...compiled.graph.operations.values()].some(
      (one) =>
        one.family === 'property' &&
        compiled.textOfNode(nodeOfOperation(one.id)) === 'state.payload' &&
        one.exactAbsentMemberArms?.some((arm) => compiled.representations.deriver.derive(arm).kind === 'array-object')
    )
  const ordinary = build('')
  assert.ok(ordinary.source)
  assert.deepEqual(ordinary.refusals, [])
  assert.deepEqual(ordinary.emissionRefusals, [])
  assert.equal(marksMissingArray(ordinary), true)
  const bodies = ordinary.irBodies ?? []
  const operations = bodies.flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  const read = operations.find(
    (one): one is GetOperation =>
      one.kind === 'get' && ordinary.textOfNode(nodeOfOperation(operationOfResult(one.lineage))) === 'state.payload'
  )
  assert.ok(read)
  const definitions = new Map(
    operations.flatMap((one) => {
      const result = resultOfIrOperation(one)
      return result === null ? [] : [[result.id, one] as const]
    })
  )
  const originalRead = nativeOriginalFieldReadAuthorityOf({
    bodies,
    graph: ordinary.graph,
    deriver: ordinary.representations.deriver,
    conversions: ordinary.conversionCensus,
    plans: [],
    flow: flowOf(number)
  })
  const definitionOf = (id: IrValueId) => definitions.get(id) ?? null
  assert.equal(originalRead(read, 'payload', definitionOf)?.originalAllocationRead, true)
  const { exactAbsentMemberArms: _absence, ...unproved } = read
  assert.equal(originalRead(unproved, 'payload', definitionOf), null)
  assert.equal(marksMissingArray(build('entries.payload = {node: 4};')), false)
  const erased = build('', true)
  assert.ok(erased.source)
  assert.deepEqual(erased.refusals, [])
  assert.deepEqual(erased.emissionRefusals, [])
  assert.equal(marksMissingArray(erased), true)
  const dynamicRead = (erased.irBodies ?? [])
    .flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
    .find(
      (one): one is GetOperation =>
        one.kind === 'get' && erased.textOfNode(nodeOfOperation(operationOfResult(one.lineage))) === 'state.payload'
    )
  assert.equal(dynamicRead?.result.representation.kind, 'dynamic')
})

test('a named mixed read retains primitive absence with a dynamic present field', () => {
  const file = resolve('test/fixtures/native-field-view-original-slot.js')
  const check = (write: string) => {
    const result = compile({
      rootFileNames: [file],
      projectFileName: null,
      javaScriptSources: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          file,
          `// @ts-nocheck
        export {};
        function Frame(state) { this.state = state; }
        function inspect(frame) {
          const state = frame.state;
          const item = state.payload;
          console.log(item);
        }
        ${write}
        inspect(new Frame({payload: JSON.parse('3')}));
        inspect(new Frame(1));
        inspect(new Frame('text'));
      `
        ]
      ])
    })
    const read = [...result.graph.operations.values()].find(
      (operation) => operation.family === 'property' && result.textOfNode(nodeOfOperation(operation.id)) === 'state.payload'
    )
    assert.ok(read?.family === 'property')
    const absent = read.exactAbsentMemberArms?.map((arm) => result.representations.deriver.derive(arm).kind) ?? []
    return { result, absent }
  }
  const ordinary = check('')
  assert.ok(ordinary.result.source, JSON.stringify(ordinary.result.refusals))
  assert.deepEqual(new Set(ordinary.absent), new Set(['scalar', 'string']))
  assert.ok(!check('Number.prototype.payload = 3;').absent.includes('scalar'))
  assert.ok(!check('String.prototype.payload = 3;').absent.includes('string'))
})

test('a sealed ordinary data read replaces a materializable Dynamic fallback with original native readers', () => {
  const file = resolve('test/fixtures/native-field-view-original-slot.js')
  const compiled = compile({
    rootFileNames: [file],
    projectFileName: null,
    javaScriptSources: true,
    includeIr: true,
    sourceOverlay: new Map([
      [
        file,
        `// @ts-nocheck
        export {};
        function Frame(state) { this.state = state; }
        function allocate(state) { return new Frame(state); }
        function inspect(frame) {
          const state = frame.state;
          const value = state.payload;
          console.log(value === null || value === void 0 ? 0 : value.node);
        }
        inspect(allocate({payload: {node: 3}}));
        inspect(allocate({other: 7}));
        inspect(allocate({payload: null}));`
      ]
    ])
  })
  assert.ok(compiled.source)
  const semantic = [...compiled.graph.operations.values()].find(
    (operation) => operation.family === 'property' && operation.nativeOwnSlot?.key === 'payload'
  )
  assert.ok(semantic?.family === 'property' && semantic.nativeOwnSlot?.sealedOrdinaryRead)
  const bodies = compiled.irBodies ?? []
  const original = bodies
    .flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
    .find((one): one is GetOperation => one.kind === 'get' && operationOfResult(one.lineage) === semantic.id)
  assert.ok(original)
  const source: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
  const candidate = compiled.conversionCensus.nodeFor(source, original.result.representation)
  assert.ok(recipeIsMaterializableWithoutPriorSourceGuard(candidate, compiled.conversionCensus.nodeById))
  const staged = new Map(
    bodies.map((body) => [
      body.owner,
      {
        ...body,
        blocks: new Map(
          [...body.blocks].map(([id, block]) => [
            id,
            {
              ...block,
              operations: block.operations.map((operation) =>
                operation === original
                  ? {
                      ...original,
                      conversionRecipes: [
                        ...(original.conversionRecipes ?? []),
                        { role: 'field-read' as const, source, target: candidate.target, conversion: candidate.id }
                      ]
                    }
                  : operation
              )
            }
          ])
        )
      }
    ])
  )
  const published = publishNativeFieldViewFacts({
    bodies: staged,
    graph: compiled.graph,
    placements: compiled.projection.placements,
    classes: compiled.projection.classes,
    conversions: compiled.conversionCensus,
    deriver: compiled.representations.deriver
  })
  const operations = [...published.values()].flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  const read = operations.find((one): one is GetOperation => one.kind === 'get' && one.lineage === original.lineage)
  assert.equal(read?.nativeFieldViewRead?.originalAllocationRead, true)
  assert.equal(read.nativeFieldViewRead.originalAbsent, true)
  assert.ok(read.nativeFieldViewRead.sources.every((route) => route.source.kind !== 'dynamic'))
  const keys = new Map(
    operations.flatMap((one) => (one.kind === 'constant' ? [[one.result.id, constantPropertyKeyTextOf(one)] as const] : []))
  )
  const downstream = operations.find((one) => one.kind === 'get' && keys.get(one.key.value) === 'node')
  assert.ok(downstream?.kind === 'get')
  assert.equal(downstream.nativeFieldViewRead, undefined)

  const absent = semantic.nativeOwnSlot.roots.find((root) => root.values.length === 0)
  assert.ok(absent)
  const retired = operations.find((one) => one.kind === 'allocate-record' && one.lineage === absent.allocation)
  assert.ok(retired?.kind === 'allocate-record')
  const remaining = [...published.values()].map((body) => ({
    ...body,
    blocks: new Map(
      [...body.blocks].map(([id, block]) => [id, { ...block, operations: block.operations.filter((one) => one !== retired) }])
    )
  }))
  const definitions = new Map(
    operations.flatMap((operation) => {
      const result = resultOfIrOperation(operation)
      return result === null ? [] : [[result.id, operation] as const]
    })
  )
  const originalRead = (withRetirement: boolean) =>
    nativeOriginalFieldReadAuthorityOf({
      bodies: remaining,
      graph: compiled.graph,
      deriver: compiled.representations.deriver,
      conversions: compiled.conversionCensus,
      plans: [],
      flow: flowOf(number),
      ...(withRetirement && { retiredRecordAllocations: new Map([[absent.allocation, [retired]]]) })
    })(read, 'payload', (id) => definitions.get(id) ?? null)
  assert.equal(originalRead(false), null)
  assert.deepEqual(originalRead(true), read.nativeFieldViewRead)

  // Keep the source descriptor identities and vary only the actual physical
  // fixed slot. A Dynamic-to-Dynamic read of that slot is an identity route.
  const withDynamicSlot = (carrier: Representation): Representation => {
    if (carrier.kind === 'optional') return { ...carrier, payload: withDynamicSlot(carrier.payload) }
    if (carrier.kind === 'tagged-union')
      return { ...carrier, arms: carrier.arms.map((arm) => ({ ...arm, value: withDynamicSlot(arm.value) })) }
    if (carrier.kind !== 'record') return carrier
    return {
      ...carrier,
      fields: carrier.fields.map((field) => (field.key === 'payload' ? { ...field, value: source } : field))
    }
  }
  const dynamicBodies = bodies.map((body) => ({
    ...body,
    blocks: new Map(
      [...body.blocks].map(([id, block]) => [
        id,
        {
          ...block,
          operations: block.operations.map((operation) =>
            operation.kind === 'allocate-record'
              ? { ...operation, result: { ...operation.result, representation: withDynamicSlot(operation.result.representation) } }
              : operation
          )
        }
      ])
    )
  }))
  const deriver = compiled.representations.deriver
  const dynamicOriginalRead = nativeOriginalFieldReadAuthorityOf({
    bodies: dynamicBodies,
    graph: compiled.graph,
    deriver: { ...deriver, layoutOf: (id) => withDynamicSlot(deriver.layoutOf(id)) },
    conversions: compiled.conversionCensus,
    plans: [],
    flow: flowOf(number)
  })
  const dynamicReceiver = { ...original.receiver, representation: withDynamicSlot(original.receiver.representation) }
  const dynamicResult = { ...original.result, representation: source }
  const receiverDefinition = definitions.get(dynamicReceiver.value)
  assert.ok(receiverDefinition?.kind === 'binding-read')
  const resolveDefinition = (id: IrValueId) =>
    id === dynamicReceiver.value
      ? { ...receiverDefinition, result: { ...receiverDefinition.result, representation: dynamicReceiver.representation } }
      : (definitions.get(id) ?? null)
  const preserved = dynamicOriginalRead({ ...original, receiver: dynamicReceiver, result: dynamicResult }, 'payload', resolveDefinition)
  assert.equal(preserved?.originalAllocationRead, true)
  assert.equal(preserved.originalAbsent, true)
  assert.ok(preserved.sources.some((route) => representationKey(route.source) === representationKey(source)))
  assert.equal(dynamicOriginalRead({ ...original, receiver: dynamicReceiver }, 'payload', resolveDefinition), null)
})
