import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '../compiler.js'
import { createConversionNodes } from '../conversion/nodes.js'
import { nativeFieldViewIdentityTransportOf } from '../conversion/native-field-view.js'
import { createCppConversionRegistry } from '../targets/cpp/conversions.js'
import { representationKey, type Representation } from '../representation/model.js'
import type { BindingPlacement } from '../projection/bindings.js'
import { allOperationsOf } from './model.js'
import { createIrBodyBuilder } from './build.js'
import { nativeCallableFlowOf } from './callable-class-flow.js'
import { propertyReadConversionInputsOf } from './property-read-conversions.js'
import type { NativeFieldStorageDomain } from './native-field-view-domains.js'
import type { NativeFieldViewRead } from './native-field-view-facts.js'

const entry: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
const source: Representation = { kind: 'dictionary', key: 'string', value: entry, ownership: 'shared-refcount' }
const field: Representation = { kind: 'optional', payload: { kind: 'string' }, absence: 'undefined' }
const target: Representation = {
  kind: 'record',
  shapeId: 'installed-entry-reader',
  ownership: 'shared-refcount',
  fields: [{ key: 'authSource', value: field, required: true }],
  accessors: []
}

test('completed shared binding overwrite reads the exact local allocation before native field writes', () => {
  const file = resolve('test/fixtures/captured-return-field-view.js')
  const source = `// @ts-nocheck
    var head = null
    var owner = { slot: null }
    function mount() {
      var fresh = { state: null, baseState: null, baseQueue: null, queue: null, next: null }
      null === head ? (owner.slot = head = fresh) : (head = head.next = fresh)
      return head
    }
    function other() { return { next: null } }
    var foreign = other()
    head = foreign
    function app() {
      const hook = mount()
      hook.queue = { pending: null, lanes: 0 }
      console.log(hook.queue.lanes)
    }
    app()
    export {}
  `
  const result = compile({
    rootFileNames: [file],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([[file, source]]),
    includeIr: true
  })
  assert.deepEqual(
    result.refusals.map(({ key }) => key),
    []
  )
  assert.ok(result.source)
  const read = [...result.graph.operations.values()].find((operation) => operation.family === 'binding' && operation.exactReadAlias)
  assert.ok(read?.family === 'binding' && read.exactReadAlias)
  const lineage = read.results[0]?.id
  assert.ok(lineage)
  const mount = result.irBodies?.find((body) => body.functionName === 'mount')
  assert.ok(
    mount &&
      [...mount.blocks.values()].some((block) =>
        allOperationsOf(block).some(
          (operation) => operation.kind === 'binding-read' && operation.lineage === lineage && operation.declaration === read.exactReadAlias
        )
      )
  )
})

test('exact installed field readers survive alias edges independently of the retained allocation layout', () => {
  const census = createConversionNodes({ nodes: new Map(), registry: createCppConversionRegistry() })
  const node = census.nodeFor(source, target)
  assert.equal(nativeFieldViewIdentityTransportOf(node), true)
  const builder = createIrBodyBuilder('module' as never, 'module' as never, null)
  const block = builder.openBlock()
  const lineage = 'installed-entry-reader' as never
  const original = builder.bindingRead(block, lineage, 'external-document' as never, source)
  const view = builder.convert(block, lineage, node.id, { value: original, representation: source }, target)
  const binding = 'held-view' as never
  builder.bindingWrite(block, lineage, binding, { value: view, representation: target })
  const alias = builder.bindingRead(block, lineage, binding, target)
  builder.return(block, null, null)
  const body = builder.seal()
  const placements = new Map([[binding, { storage: { kind: 'local' }, representation: target } as BindingPlacement]])
  const flow = nativeCallableFlowOf([body], placements, new Map(), census)
  assert.deepEqual(flow.nativeFieldViewOrigins?.get(view), [node.id])
  assert.deepEqual(flow.nativeFieldViewOrigins?.get(alias), [node.id])

  for (const missing of [null, { ...node, source: { kind: 'string' as const } }]) {
    const unselected = { ...census, nodeById: (id: string) => (id === node.id ? missing : census.nodeById(id)) }
    const rejected = nativeCallableFlowOf([body], placements, new Map(), unselected)
    assert.equal(rejected.nativeFieldViewOrigins?.has(view), false)
    assert.equal(rejected.nativeFieldViewOrigins?.has(alias), false)
  }
})

test('a field-read recipe installs its outer view and defers the nested view until its field read', () => {
  const census = createConversionNodes({ nodes: new Map(), registry: createCppConversionRegistry() })
  const outer: Representation = {
    kind: 'record',
    shapeId: 'outer-entry-reader',
    ownership: 'shared-refcount',
    fields: [{ key: 'options', value: target, required: true }],
    accessors: []
  }
  const readRecipe = census.fieldReadFor(source, outer)
  const nestedRecipe = census.fieldReadFor(entry, target)
  assert.equal(nativeFieldViewIdentityTransportOf(readRecipe), true)
  assert.equal(nativeFieldViewIdentityTransportOf(nestedRecipe), true)

  const builder = createIrBodyBuilder('module' as never, 'module' as never, null)
  const block = builder.openBlock()
  const lineage = 'field-access-view' as never
  const string: Representation = { kind: 'string' }
  const dictionary: Representation = { ...source, value: source }
  const original = builder.bindingRead(block, lineage, 'external-document' as never, dictionary)
  const key = builder.constant(block, lineage, 'entry', 'string', string)
  const read = builder.get(block, lineage, { value: original, representation: dictionary }, { value: key, representation: string }, outer)
  const innerKey = builder.constant(block, lineage, 'options', 'string', string)
  const inner = builder.get(block, lineage, { value: read, representation: outer }, { value: innerKey, representation: string }, target)
  builder.return(block, null, null)
  const body = builder.seal()
  const published = {
    ...body,
    blocks: new Map(
      [...body.blocks].map(([id, row]) => [
        id,
        {
          ...row,
          operations: row.operations.map((op) => {
            if (op.kind !== 'get') return op
            const recipe =
              op.result.id === read
                ? { role: 'index-read' as const, source, target: outer, conversion: readRecipe.id }
                : { role: 'field-read' as const, source: entry, target, conversion: nestedRecipe.id }
            return { ...op, conversionRecipes: [recipe] }
          })
        }
      ])
    )
  }
  const flow = nativeCallableFlowOf([published], new Map(), new Map(), census)
  assert.deepEqual(flow.nativeFieldViewOrigins?.get(read), [readRecipe.id])
  assert.ok(flow.nativeFieldViewOrigins?.get(inner)?.includes(nestedRecipe.id))
})

test('a proved missing receiver arm does not install a dynamic field reader', () => {
  const file = resolve('test/fixtures/captured-return-field-view.js')
  const result = compile({
    rootFileNames: [file],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([
      [
        file,
        `// @ts-nocheck
      const state = { cache: { id: 123 } }
      const queue = { baseState: state }
      function observe(holder) { return holder.baseState }
      const root = observe(Math.random() > 0.5 ? queue : { extra: 1 })
      console.log(root && root.cache.id)
      export {}
    `
      ]
    ]),
    includeIr: true
  })
  assert.ok(result.source, JSON.stringify([...result.refusals, ...result.emissionRefusals]))
  const bodies = result.irBodies ?? []
  const observe = bodies.find((body) => body.functionName === 'observe')
  const read = observe && [...observe.blocks.values()].flatMap(allOperationsOf).find((operation) => operation.kind === 'get')
  assert.ok(read?.kind === 'get' && read.exactAbsentMemberArms?.length === 1)
  assert.ok(read.conversionRecipes?.some(({ source }) => source.kind === 'record'))
  assert.equal(
    read.conversionRecipes?.some(({ source }) => source.kind === 'dynamic'),
    false
  )
  const flow = nativeCallableFlowOf(
    bodies,
    result.projection.placements,
    result.projection.classes,
    result.conversionCensus,
    undefined,
    result.representations.deriver
  )
  assert.equal(flow.nativeFieldViewOrigins?.has(read.result.id), false)

  const { exactAbsentMemberArms: _absence, ...unproved } = read
  const open = propertyReadConversionInputsOf(unproved, 'baseState', result.representations.deriver, result.projection.classes)
  assert.ok(open.some(({ source }) => source.kind === 'dynamic'))
})

// `document-viewed-as-typed-options.runtime.ts` rebinds `options = filtered`
// unconditionally, so only the Document reaches `return options!` and the
// retained option allocation never meets it. Rebinding on one path keeps both
// origins live at the read, which is the mix these assertions are about.
const mixedOriginOptions = (): ReadonlyMap<string, string> => {
  const entry = resolve('test/runtime/document-viewed-as-typed-options.runtime.ts')
  const text = readFileSync(entry, 'utf8')
  const rebound = text.replace('  options = filtered\n', '  if (seen === filtered) options = filtered\n')
  assert.notEqual(rebound, text)
  return new Map([[entry, rebound]])
}

test('a retained native option allocation cannot erase its later installed Document entry reader', () => {
  const result = compile({
    rootFileNames: [resolve('test/runtime/document-viewed-as-typed-options.runtime.ts')],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    closedScriptScope: true,
    includeIr: true,
    sourceOverlay: mixedOriginOptions()
  })
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.notEqual(result.source, null, JSON.stringify(result.refusals))
  const bodies = result.irBodies ?? []
  const flow = nativeCallableFlowOf(
    bodies,
    result.projection.placements,
    result.projection.classes,
    result.conversionCensus,
    undefined,
    result.representations.deriver
  )
  const reads = bodies
    .flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
    .filter(
      (operation) =>
        operation.kind === 'get' &&
        operation.nativeFieldViewRead?.key === 'authSource' &&
        representationKey(operation.result.representation) === representationKey(field)
    )
  assert.ok(reads.length > 0)
  for (const read of reads) {
    assert.ok(read.kind === 'get' && read.nativeFieldViewRead)
    // The read's routes are its guarded allocation selection when every
    // origin is an ordinary allocation; the returned options are the
    // `filterOptions` Document itself, so they are the installed view's own.
    const domains =
      flow.nativeFieldOperationStorageValues?.get(read)?.get('authSource') ??
      flow.nativeFieldViewStorageValues.get(read.receiver.value)?.get('authSource')
    assert.ok(domains?.some((domain) => representationKey(domain.read) === representationKey(field)))
    const dynamicRoute: NativeFieldStorageDomain | undefined = domains?.find(
      (domain) => representationKey(domain.read) === representationKey(entry)
    )
    assert.ok(dynamicRoute?.checkedRead)
    const selected: NativeFieldViewRead['sources'][number] | undefined = read.nativeFieldViewRead.sources.find(
      (route) => representationKey(route.source) === representationKey(entry)
    )
    assert.equal(selected?.conversion, dynamicRoute.checkedRead.id)
    assert.equal(result.certificate?.conversionNodeIds.includes(dynamicRoute.checkedRead.id), true)
    const installed = flow.nativeFieldViewOrigins?.get(read.receiver.value)
    assert.ok(installed?.length)
    for (const id of installed) assert.equal(nativeFieldViewIdentityTransportOf(result.conversionCensus.nodeById(id)), true)
  }
})

test('an inherited own-membership call observes the physical live-view owner', () => {
  const entry = resolve('test/runtime/document-viewed-as-typed-options.runtime.ts')
  const fixture = `
interface WireDocument { [key: string]: any }
interface Face { visible?: boolean }
const original: WireDocument = {};
original.visible = true;
function asFace(doc: WireDocument): Face { return doc; }
const view = asFace(original);
`
  const build = (extra: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: resolve('test/runtime/tsconfig.json'),
      closedScriptScope: true,
      includeIr: true,
      sourceOverlay: new Map([[entry, `${fixture}\n${extra}`]])
    })
  const inherited = build("original.extra = 2; console.log(view.hasOwnProperty('extra'));")
  assert.equal(inherited.diagnostics.clean, true, JSON.stringify(inherited.diagnostics.diagnostics))
  assert.ok(inherited.source, JSON.stringify([...inherited.refusals, ...inherited.emissionRefusals]))
  assert.match(inherited.source, /gea::nativeDynamicHas\([^\n]*extra/)
  const shadowed = build("original.hasOwnProperty = function () { return false; }; console.log(view.hasOwnProperty('visible'));")
  assert.equal(shadowed.source, null)
  assert.ok(shadowed.refusals.some((refusal) => refusal.key === 'property-access:record:get:inherited-own-membership'))
  const changedPrototype = build(
    "Object.prototype.hasOwnProperty = function () { return false; }; console.log(view.hasOwnProperty('visible'));"
  )
  assert.equal(changedPrototype.source, null)
})
