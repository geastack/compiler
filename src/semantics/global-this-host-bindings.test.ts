import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { compile } from '../compiler.js'
import { noPluginCapabilities, type CompilerPlugin } from '../plugins/model.js'
import { createIdentityTable } from './normalize/identities.js'
import { indexValueFlow } from './normalize/flow/value-flow.js'
import { attachClosedScriptScope, attachStatedModuleSet } from './normalize/flow/targets.js'
import { censusGlobalHostMutations, type GlobalHostMutationTaint } from './normalize/global-host-mutations.js'
import { censusParameterBindings } from './normalize/parameter-bindings.js'
import { wholeProgram } from './normalize/reachability.js'
import { censusUnresolvableNames } from './normalize/unresolvable-names.js'
import { createCensusComputedKeysOf } from './normalize/host-mutation-computed-keys.js'
import { closedCallableAuthorityOf } from './normalize/flow/callable-reach.js'
import { attachSourceNativeGlobals } from './host-declaration-provenance.js'
import type { DeclarationId } from '../identity/ids.js'

const hostDeclaration = resolve('test/fixtures/global-this-host-bindings.d.ts')
const entry = resolve('test/fixtures/global-this-host-bindings.ts')
const builtinSource = resolve('test/fixtures/global-this-host-builtin.ts')
const processCarrier = 'test::Process'
const isolatedProject = resolve('test/runtime/inferred-array-index-absence.tsconfig.json')

test('a JavaScript DOM extension write emits native descriptor storage', () => {
  const file = resolve('test/fixtures/native-dom-extension.js')
  const host: CompilerPlugin = {
    name: 'native-dom-extension-test',
    instantiate: () => ({
      producers: () => [],
      lower: () => false,
      capabilities: {
        ...noPluginCapabilities,
        nativeTypesByDeclaration: new Map([
          ['NativeNode', { declarationName: 'NativeNode', declarationFileName: hostDeclaration, native: 'gea::embedded::ui::NodeHandle' }],
          [
            'NativeDocument',
            { declarationName: 'NativeDocument', declarationFileName: hostDeclaration, native: 'gea::host::DocumentFacade' }
          ]
        ]),
        hostNamespaceRootDeclarations: [{ declarationName: 'HostDOM', declarationFileName: hostDeclaration }],
        hostNamedPropertyPresence: new Map([
          [
            'gea::embedded::ui::NodeHandle',
            new Map([
              ['nodeType', 'gea::host::element::hasKnownNativeProperty({receiver})'],
              ['selectionStart', 'gea::host::element::hasOwnNativeProperty({receiver}, {arg0})']
            ])
          ]
        ]),
        hostNamespaces: {
          roots: new Set(['HostDOM']),
          typeofs: new Map(),
          methods: new Map(),
          properties: new Map([
            ['HostDOM.node', 'test::hostNode'],
            ['HostDOM.document', 'test::hostDocument']
          ]),
          propertySetters: new Map()
        }
      }
    })
  }
  const compileStore = (prefix = '', computedReceiver?: 'document' | 'node', source?: string) =>
    compile({
      rootFileNames: [file, hostDeclaration],
      projectFileName: null,
      sourceOverlay: new Map([
        [
          hostDeclaration,
          `interface NativeNode { readonly nodeType: number }
          interface NativeDocument { readonly nodeType: 9 }
          declare namespace HostDOM { const node: NativeNode; const document: NativeDocument; }`
        ],
        [
          file,
          source ??
            (computedReceiver
              ? `export {};\n${prefix}\n/** @param {${computedReceiver === 'document' ? 'NativeDocument' : 'NativeNode'}} root @param {string} suffix */
             function write(root, suffix) { const key = '__cache$' + suffix; root[key] = 42; }
             write(HostDOM.${computedReceiver}, 'styles');`
              : `export {};\n${prefix}\n/** @param {NativeNode} node */\nfunction write(node) { node.extra = 42; }\nwrite(HostDOM.node);`)
        ]
      ]),
      plugins: [host]
    })
  const result = compileStore()
  assert.ok(
    result.source,
    JSON.stringify([result.diagnostics.diagnostics, result.refusals, result.emissionRefusals, result.loweringBlockers])
  )
  assert.match(result.source, /gea::host::element::setOwnNativeProperty<gea::NativeFieldLeafPolicy>/)
  const membership = `export {};
    const node = HostDOM.node;
    const alias = node;
    console.log('nodeType' in node, 'selectionStart' in alias);
    node.selectionStart = void 0;
    console.log('selectionStart' in node);`
  const has = compileStore('', undefined, membership)
  assert.ok(has.source, JSON.stringify([has.diagnostics.diagnostics, has.refusals, has.emissionRefusals]))
  assert.match(has.source, /gea::host::element::hasKnownNativeProperty\(/)
  assert.match(has.source, /gea::host::element::hasOwnNativeProperty\(/)
  const inherited = compileStore(
    '',
    undefined,
    `export {};
     Object.defineProperty(Object.prototype, 'selectionStart', { value: 4 });
     console.log('selectionStart' in HostDOM.node);`
  )
  assert.equal(inherited.source, null)
  assert.ok(inherited.refusals.some((refusal) => refusal.key.startsWith('runtime-helper:computation:in:static-string:')))
  const intercepted = compileStore('Object.defineProperty(Object.prototype, "extra", { set(value) {} });')
  assert.equal(intercepted.source, null)
  assert.ok(intercepted.diagnostics.diagnostics.some((diagnostic) => /Property 'extra' does not exist/.test(diagnostic.message)))
  for (const receiver of ['document', 'node'] as const) {
    const computed = compileStore('', receiver)
    assert.ok(
      computed.source,
      JSON.stringify([computed.diagnostics.diagnostics, computed.refusals, computed.emissionRefusals, computed.loweringBlockers])
    )
    assert.match(computed.source, /gea::host::element::setOwnNativeProperty<gea::NativeFieldLeafPolicy>/)
    const computedIntercepted = compileStore('Object.defineProperty(Object.prototype, "__cache$styles", { set(value) {} });', receiver)
    assert.equal(computedIntercepted.source, null)
  }
})
const scaleFileName = resolve('test/fixtures/global-host-mutation-scale.ts')

type GlobalHostMutationAudit = {
  readonly taint: GlobalHostMutationTaint
  readonly bindings: ReadonlyMap<string, DeclarationId>
}

const globalHostMutationAuditOf = (
  source: string,
  hostNames: readonly string[] = ['hostProcess'],
  nativeReceiverNames: readonly string[] = [],
  publishedTypeProvider?: (checker: ts.TypeChecker, file: ts.SourceFile) => (expression: ts.Expression) => ts.Type,
  useSettledCalls = false,
  modules: ReadonlyMap<string, string> = new Map(),
  computedKeys = false,
  statedModules = false,
  nativeGlobals: Parameters<typeof attachSourceNativeGlobals>[1] = new Map()
): GlobalHostMutationAudit => {
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    moduleDetection: ts.ModuleDetectionKind.Legacy,
    strict: true
  }
  const host = ts.createCompilerHost(options, true)
  const originalSourceFile = host.getSourceFile.bind(host)
  const originalFileExists = host.fileExists.bind(host)
  const originalReadFile = host.readFile.bind(host)
  const sources = new Map([...modules, [scaleFileName, source]])
  // Resolve what the compiler asks for before consulting the map, the way
  // `semantics/program.ts` resolves both sides of a `sourceOverlay` key:
  // TypeScript spells every file name it handles with forward slashes, so on
  // a platform whose separator is not `/` the key never matched, the host fell
  // through to the real filesystem, and a source that exists only here was
  // reported missing.
  host.fileExists = (fileName) => sources.has(resolve(fileName)) || originalFileExists(fileName)
  host.readFile = (fileName) => sources.get(resolve(fileName)) ?? originalReadFile(fileName)
  host.getSourceFile = (fileName, languageVersion, onError, shouldCreateNewSourceFile) =>
    sources.has(resolve(fileName))
      ? ts.createSourceFile(fileName, sources.get(resolve(fileName))!, languageVersion, true)
      : originalSourceFile(fileName, languageVersion, onError, shouldCreateNewSourceFile)
  const program = ts.createProgram({ rootNames: [scaleFileName], options, host })
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(scaleFileName)
  assert.ok(file)
  const files = [...sources.keys()].map((name) => {
    const loaded = program.getSourceFile(name)
    assert.ok(loaded, `missing source module ${name}`)
    return loaded
  })
  const identities = createIdentityTable(program, checker)
  const bindings = new Map<string, DeclarationId>()
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || !hostNames.includes(declaration.name.text)) continue
      const symbol = checker.getSymbolAtLocation(declaration.name)
      assert.ok(symbol)
      const binding = identities.symbolValueDeclarationId(symbol, declaration.name)
      if (binding === null) throw new Error(`missing host binding identity for ${declaration.name.text}`)
      bindings.set(declaration.name.text, binding)
    }
  }
  assert.deepEqual([...bindings.keys()].sort(), [...hostNames].sort())
  const nativeReceivers = new Set<DeclarationId>()
  const nativeReceiverSymbols = new Set<ts.Symbol>()
  const nativeConstructorSymbols = new Set<ts.Symbol>()
  for (const name of nativeReceiverNames) {
    const symbol = checker.resolveName(name, file, ts.SymbolFlags.Type, false)
    assert.ok(symbol, `missing native receiver type ${name}`)
    const declaration = identities.symbolDeclarationId(symbol, file)
    assert.ok(declaration, `missing native receiver identity ${name}`)
    nativeReceivers.add(declaration)
    nativeReceiverSymbols.add(symbol)
    const constructor = checker.resolveName(name, file, ts.SymbolFlags.Value, false)
    if (constructor) nativeConstructorSymbols.add(constructor)
  }
  const parameters = useSettledCalls ? censusParameterBindings(checker, files, wholeProgram) : null
  const flow = indexValueFlow(checker, files, wholeProgram, undefined, parameters?.callDeclarationAt, parameters?.callTargetsAt)
  if (nativeGlobals.size > 0) attachSourceNativeGlobals(flow, nativeGlobals)
  // These programs are complete: the helper builds the whole program from
  // exactly these sources. Without that fact every top-level `const`/`class`
  // is a global lexical binding an unseen classic script could reach, so an
  // ordinary member call cannot prove its callee. Real compilation states the
  // same boundary (`ProgramInput.closedScriptScope`); see closed-script-scope.test.ts.
  attachClosedScriptScope(flow, { files: new Set(files) })
  // Real compilation states its module set too (`ProgramInput`): the root is
  // the entry, every other source an in-program module whose importers are
  // all here.
  if (statedModules) attachStatedModuleSet(flow, { files, entries: [file] })
  const taint = censusGlobalHostMutations(
    checker,
    identities,
    files,
    censusUnresolvableNames(checker, files),
    new Set(bindings.values()),
    flow,
    wholeProgram,
    nativeReceivers,
    nativeReceiverSymbols,
    nativeConstructorSymbols,
    publishedTypeProvider?.(checker, file) ??
      (parameters ? (expression) => parameters.typeAt(expression) ?? checker.getTypeAtLocation(expression) : undefined),
    undefined,
    computedKeys
      ? createCensusComputedKeysOf(
          checker,
          flow,
          closedCallableAuthorityOf(
            checker,
            flow,
            (value) => checker.getTypeAtLocation(value),
            () => undefined
          )
        )
      : undefined
  )
  return { taint, bindings }
}

const globalHostMutationTaintOf = (source: string): GlobalHostMutationTaint => globalHostMutationAuditOf(source).taint

test('intrinsic replacement does not turn an unchanged lexical function into an external callee', () => {
  const source = `
    export {};
    declare var hostProcess: object;
    declare function external(value: unknown): void;
    function consume(value: unknown) { void value; }
    Object.keys = () => [];
    REBIND
    consume(globalThis);
  `
  assert.equal(globalHostMutationTaintOf(source.replace('REBIND', '')).has('*'), false)
  assert.equal(globalHostMutationTaintOf(source.replace('REBIND', 'consume = external;')).has('*'), true)
})

test('reflective host writes retain finite keys from a closed direct caller before inference', () => {
  const writer = `function write(target, key) { Object.defineProperty(target, key, { value: 1 }); }`
  const caller = `const key = Math.random() > 0.5 ? 'firstSlot' : 'secondSlot'; write(globalThis, key);`
  const closed = globalHostMutationAuditOf(`export {}; ${writer} ${caller}`, []).taint
  assert.equal(closed.hasEntry('*'), false)
  assert.deepEqual([...closed.writtenGlobalNames].sort(), ['firstSlot', 'secondSlot'])
  const open = globalHostMutationAuditOf(`export ${writer} ${caller}`, []).taint
  assert.equal(open.hasEntry('*'), true)
  const withTrap = globalHostMutationAuditOf(
    `
    export {};
    ${writer}
    const target = new Proxy({}, {
      defineProperty() { globalThis.outsideTheWrittenKey = true; return true; }
    });
    write(target, Math.random() > 0.5 ? 'firstSlot' : 'secondSlot');
  `,
    []
  ).taint
  assert.ok(withTrap.hasEntry('*') || withTrap.writtenGlobalNames.has('outsideTheWrittenKey'))
})

test('deferred source completions retain observable global values for opaque consumers', () => {
  for (const declaration of [
    'function* produce() { yield globalThis }',
    'async function* produce() { yield globalThis }',
    'async function produce() { return globalThis }',
    'function produce() { if (Math.random()) return globalThis }'
  ]) {
    const source = `export {}; declare var hostProcess: object;
      declare function consume(value: unknown): void;
      ${declaration}
      consume(produce());`
    assert.ok(globalHostMutationTaintOf(source).has('*'), declaration)
    assert.equal(globalHostMutationTaintOf(source.replace('globalThis', '({ local: 1 })')).has('*'), false, declaration)
  }
})

test('erased generic constructor assertions retain the intrinsic callable identity', () => {
  for (const allocation of ['new (Map as new () => Map<string, number>)()', 'new (WeakMap as new () => WeakMap<object, number>)()']) {
    const audit = globalHostMutationAuditOf(`
      export {}
      declare var hostProcess: object
      const entries = ${allocation}
      entries.has(undefined as never)
    `)
    assert.deepEqual([...audit.taint], [], allocation)
  }
  const opaque = globalHostMutationAuditOf(`
    export {}
    declare var hostProcess: object
    declare const construct: any
    const entries = new (construct as new () => Map<string, number>)()
    entries.has('key')
  ${globalReachesData}
  `)
  assert.ok(opaque.taint.surfaceKeys.every)
})

test('source data fields publish the provenance of their complete writes', () => {
  const audit = globalHostMutationAuditOf(`
    export {}
    declare var hostProcess: object
    declare function sink(value: unknown): void
    class Owner {
      entries = new (Map as new () => Map<string, number>)()
      run() { const held = this.entries; held.set('key', 1); held.get('key'); sink(this.entries) }
    }
    new Owner().run()
  `)
  assert.equal(audit.taint.surfaceKeys.every, false)
  const replaced = globalHostMutationAuditOf(`
    export {}
    declare var hostProcess: object
    declare function unknownValue(): any
    class Owner {
      entries = new Map<string, number>()
      replace() { this.entries = unknownValue() }
      run() { this.entries.set('key', 1) }
    }
    const owner = new Owner(); owner.replace(); owner.run()
    ${globalReachesData}
  `)
  assert.equal(replaced.taint.surfaceKeys.every, true)
})

test('factory returned record holders retain borrowed Object tag provenance', () => {
  const source = `
    export {}
    declare var hostProcess: object
    function make(value: number) {
      const key = Symbol('same description')
      const object = { visible: value, [key]: value + 1 }
      return { object, key }
    }
    const first = make(1)
    delete first.object[first.key]
    console.log(Object.prototype.toString.call(first.object))
  `
  const audit = globalHostMutationAuditOf(source)
  assert.equal(audit.taint.has('*'), false)
  assert.equal(audit.taint.surfaceKeys.every, false)
  assert.deepEqual([...audit.taint], [])
  // Exercise the actual computed-symbol fixture, which also deletes nested
  // entries and checks borrowed tags on string and non-string symbol values.
  const result = compile({
    rootFileNames: [resolve('test/runtime/native-symbol-property-identity.runtime.ts')],
    projectFileName: resolve('test/runtime/tsconfig.json')
  })
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.doesNotMatch(result.source ?? '', /gea_cpp_value|gea::Value::box/)
})

test('stored intrinsic singleton identities survive structural local aliases', () => {
  const source = `
    export {}
    declare var hostProcess: object
    let selected = Math
    selected.max(1, 2)
  `
  assert.deepEqual([...globalHostMutationAuditOf(source).taint], [])
  const replaced = `${source.replace('selected.max', 'declare const replacement: any; selected = replacement; selected.max')}
${globalReachesData}`
  assert.ok(globalHostMutationAuditOf(replaced).taint.has('*'))
})

test('opaque descriptor effects in the Reflect.construct fallback require a reachable branch', () => {
  const audit = (setup: string, branch = 'else', effect = "Object.getOwnPropertyDescriptor(target.prototype, 'props')") =>
    globalHostMutationAuditOf(
      `
      export {}
      declare var hostProcess: object
      declare function getTarget(): any
      const target = getTarget()
      ${setup}
      if (typeof Reflect === 'object' && Reflect.construct) ${branch ? '{} else' : ''}
        ${effect}
    `,
      ['hostProcess'],
      [],
      undefined,
      true
    ).taint
  assert.deepEqual([...audit('')], [])
  assert.ok([...audit('', '')].length > 0)
  for (const replacement of ['delete (Reflect as any).construct', 'const Reflect = { construct: undefined }']) {
    const reachable = [...audit(replacement, '')].sort()
    assert.ok(reachable.length > 0, replacement)
    assert.deepEqual([...audit(replacement)].sort(), reachable, replacement)
  }
  const definition = "Object.defineProperty(target.prototype, 'selected', { value: 1 })"
  assert.equal(audit('', 'else', definition).surfaceKeys.names.has('selected'), false)
  assert.equal(audit('', '', definition).surfaceKeys.names.has('selected'), true)
  assert.equal(audit('delete (Reflect as any).construct', 'else', definition).surfaceKeys.names.has('selected'), true)
  assert.ok(audit('', '', definition).unresolvedMemberWrites?.has('selected'))
  assert.equal(audit('', '', definition.replace('target.prototype', '{}')).unresolvedMemberWrites?.has('selected'), false)
})

test('record holder provenance refuses opaque, replaced and accessor backed objects', () => {
  for (const source of [
    `
      export {}
      declare var hostProcess: object
      declare function external(value: unknown): void
      declare const replacement: any
      const holder = { object: {} }
      holder.object = replacement
      external(holder.object)
    `,
    `
      export {}
      declare var hostProcess: object
      declare function external(value: unknown): void
      const holder = { get object() { return globalThis } }
      external(holder.object)
    `
  ]) {
    assert.equal(
      globalHostMutationAuditOf(`${source}
${globalReachesData}`).taint.has('*'),
      true,
      source
    )
  }
})

test('a declaration-bound native class constructor preserves global alias provenance through a local wrapper', () => {
  for (const [setup, argument, wildcard] of [
    ['', 'new NativeView()', false],
    ['const Construct = NativeView;', 'new Construct()', false],
    ['', '(() => { const view = new NativeView(); view.touch(); return view })()', false],
    ['', 'globalThis as unknown as NativeView', true],
    [`declare const replacement: typeof NativeView; NativeView = replacement; ${globalReachesData}`, 'new NativeView()', true]
  ] as const) {
    const stop = new Error('native constructor provenance observed')
    let taint: readonly (DeclarationId | '*')[] | undefined
    const observer: CompilerPlugin = {
      name: 'native-constructor-provenance-test',
      instantiate: () => ({
        lower: () => false,
        capabilities: {
          ...noPluginCapabilities,
          nativeTypesByDeclaration: new Map([
            ['NativeView', { declarationName: 'NativeView', declarationFileName: hostDeclaration, native: 'test::View' }]
          ])
        },
        producers: (context) => {
          taint = [...context.globalHostMutationTaint]
          throw stop
        }
      })
    }
    assert.throws(
      () =>
        compile({
          rootFileNames: [entry, hostDeclaration],
          projectFileName: null,
          sourceOverlay: new Map([
            [hostDeclaration, 'declare class NativeView { touch(): void } declare function opaqueSink(value: unknown): void'],
            [entry, `${setup}\nfunction attach(view: NativeView) { opaqueSink(view) } attach(${argument})`]
          ]),
          plugins: [observer]
        }),
      (error: unknown) => error === stop
    )
    assert.ok(taint)
    assert.equal(taint.includes('*'), wildcard, `${setup} ${argument}`)
    if (!wildcard) assert.ok(taint.length > 0, 'the opaque sink can still reach inherited intrinsic prototypes')
  }
})

test('shared call attribution carries actual callee mutations before and after parameter settlement', () => {
  const source = `
    export {}
    interface Process {}
    declare var hostProcess: Process
    declare var otherProcess: Process
    class Writer { write(target) { target.hostProcess = undefined } }
    function invoke(receiver, target) { receiver.write(target) }
    invoke(new Writer(), globalThis)
  `
  const names = ['hostProcess', 'otherProcess']
  for (const settledCalls of [false, true]) {
    const audit = globalHostMutationAuditOf(source, names, [], undefined, settledCalls)
    assert.deepEqual([...audit.taint], [audit.bindings.get('hostProcess')])
  }
  // A script publishes invoke on the global object passed through its own
  // frame. Closed caller inference must not discard that publication.
  for (const settledCalls of [false, true])
    assert.ok(globalHostMutationAuditOf(source.replace('export {}', ''), names, [], undefined, settledCalls).taint.has('*'))
  for (const invocation of [
    'const scope = globalThis; invoke(new Writer(), scope)',
    'const holder = { scope: globalThis }; invoke(new Writer(), holder.scope)',
    'function forward(scope) { invoke(new Writer(), scope) }; forward(globalThis)'
  ]) {
    const aliased = source.replace('invoke(new Writer(), globalThis)', invocation)
    for (const settledCalls of [false, true]) {
      const audit = globalHostMutationAuditOf(aliased, names, [], undefined, settledCalls)
      assert.deepEqual([...audit.taint], [audit.bindings.get('hostProcess')])
      assert.ok(globalHostMutationAuditOf(aliased.replace('export {}', ''), names, [], undefined, settledCalls).taint.has('*'), invocation)
    }
  }
  for (const alternative of [
    'declare function opaque(): any; invoke(opaque(), globalThis)',
    'declare function external(target): void; invoke({ write: external }, globalThis)',
    'declare function external(target): void; Writer.prototype.write = external; invoke(new Writer(), globalThis)'
  ]) {
    for (const settledCalls of [false, true])
      assert.ok(globalHostMutationAuditOf(`${source}\n${alternative}`, names, [], undefined, settledCalls).taint.has('*'), alternative)
  }
})

test('settled receiver types inform publication without replacing global alias provenance', () => {
  const source = `
    interface Process {}
    declare var hostProcess: Process
    class Color { copy() { return this } }
    function update(color) { color.copy() }
    ${globalReachesDataQuietly}
  `
  const settledColorType = (checker: ts.TypeChecker, file: ts.SourceFile) => {
    const declaration = file.statements.find(ts.isClassDeclaration)!
    const colorType = checker.getTypeAtLocation(declaration)
    assert.equal(checker.typeToString(colorType), 'Color')
    return (expression: ts.Expression): ts.Type => {
      const checked = checker.getTypeAtLocation(expression)
      if (!ts.isIdentifier(expression) || expression.text !== 'color') return checked
      assert.ok((checked.flags & ts.TypeFlags.Any) !== 0)
      return colorType
    }
  }
  assert.ok(globalHostMutationAuditOf(source).taint.has('*'))
  assert.deepEqual([...globalHostMutationAuditOf(source, ['hostProcess'], [], settledColorType).taint], [])
  // A settled type is not permission to discard a known global alias, even
  // when the same parameter also receives a fresh instance.
  const mixed = `${source}\nupdate(new Color()); update(globalThis)`
  assert.ok(globalHostMutationAuditOf(mixed, ['hostProcess'], [], settledColorType).taint.has('*'))
  assert.ok(
    globalHostMutationAuditOf(`${source}\nupdate(globalThis as unknown as Color)`, ['hostProcess'], [], settledColorType).taint.has('*')
  )
  assert.ok(
    globalHostMutationAuditOf(
      `${source}\ndeclare function opaque(): any; update(new Color()); update(opaque())`,
      ['hostProcess'],
      [],
      settledColorType
    ).taint.has('*')
  )
})

const assertExactHostProcessTaint = (source: string): void => {
  const audit = globalHostMutationAuditOf(
    `
      interface Process {}
      declare var hostProcess: Process
      declare var otherProcess: Process
      ${source}
    `,
    ['hostProcess', 'otherProcess']
  )
  assert.deepEqual([...audit.taint], [audit.bindings.get('hostProcess')!])
}

/**
 * The whole-program precondition the census requires before it will read an
 * unplaced value as possibly the global object: some expression has to have
 * produced the global object as a VALUE and let it reach a position the alias
 * graph does not follow. A program that never mentions `globalThis` proves the
 * opposite, and then opacity cannot mean globality -- so a fixture whose
 * SUBJECT is "an opaque value stays fail-closed" has to state this, or what it
 * measures is the precondition rather than the opacity.
 *
 * Only ever added to a source a POSITIVE assertion reads. A negative one --
 * "this publishes, so nothing is tainted" -- is about a program with no global
 * in its data, and stating the escape there would change the question.
 */
const globalReachesData = 'declare function escapeGlobal(value: unknown): void; escapeGlobal(globalThis);'

/**
 * The same precondition, stated without a call.
 *
 * Handing the global object to an unknown callee also taints whatever that
 * callee could reach, which is fine where the assertion is "something is
 * tainted" and wrong where it names the taint set exactly. Storing it into a
 * field satisfies the precondition and adds nothing of its own.
 */
const globalReachesDataQuietly = 'const globalHolder: { value: unknown } = { value: null }; globalHolder.value = globalThis;'

const assertWildcardHostTaint = (source: string): void => {
  const taint = globalHostMutationTaintOf(`
    interface Process {}
    declare var hostProcess: Process
    ${globalReachesData}
    ${source}
  `)
  assert.ok(taint.has('*'), [...taint].join(','))
}

/**
 * A write of the key `hostProcess` through a receiver that may be the global
 * object may replace that binding. Its key is exact, so the census records the
 * binding (and the key on every surface) rather than the wildcard.
 */
const assertHostProcessMayBeWritten = (source: string): void => {
  const audit = globalHostMutationAuditOf(`
    interface Process {}
    declare var hostProcess: Process
    ${globalReachesData}
    ${source}
  `)
  assert.ok(audit.taint.has('*') || audit.taint.has(audit.bindings.get('hostProcess')!), [...audit.taint].join(','))
}

const assertOnlyGlobalHostMutationRefusal = (result: ReturnType<typeof compile>): void => {
  assert.equal(result.certificate, null)
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  const roots = result.diagnostics.diagnostics.filter((diagnostic) => diagnostic.severity === 'root')
  assert.ok(roots.length > 0)
  assert.ok(
    roots.every((diagnostic) => /authenticated host global may be mutated through globalThis/.test(diagnostic.message)),
    JSON.stringify(roots)
  )
}

const plugin: CompilerPlugin = {
  name: 'global-this-host-binding-test',
  instantiate: () => ({
    producers: () => [],
    lower: () => false,
    capabilities: {
      ...noPluginCapabilities,
      nativeTypesByDeclaration: new Map([
        ['Process', { declarationName: 'Process', declarationFileName: hostDeclaration, native: processCarrier }]
      ]),
      hostSingletonDeclarations: new Map([
        ['hostProcess', { declarationName: 'hostProcess', declarationFileName: hostDeclaration }],
        ['otherProcess', { declarationName: 'otherProcess', declarationFileName: hostDeclaration }]
      ]),
      hostNamespaces: {
        roots: new Set(['HostBuffer']),
        typeofs: new Map([['HostBuffer', 'function']]),
        methods: new Map([['HostBuffer.from', { kind: 'path', text: 'test::buffer_from' }]]),
        properties: new Map(),
        propertySetters: new Map()
      },
      hostNamespaceRootDeclarations: [{ declarationName: 'HostBuffer', declarationFileName: hostDeclaration }],
      hostNamespaceRootTypes: new Map([['HostBuffer', 'test::BufferConstructor']]),
      hostMethodBindings: new Map([
        [
          hostDeclaration,
          new Map([
            [
              'Process.getBuiltinModule',
              {
                protocol: processCarrier,
                member: 'getBuiltinModule',
                builtinModuleLookup: true
              }
            ]
          ])
        ]
      ]),
      commonJsBuiltinModules: new Map([
        ['known', 'known'],
        ['node:known', 'known']
      ]),
      commonJsBuiltinModuleSources: new Map([['known', builtinSource]]),
      hostMembers: new Map([
        [
          `${processCarrier}.getBuiltinModule`,
          {
            kind: 'method',
            arity: 1,
            emit: 'test::get_builtin_module({arg0})',
            result: 'dynamic'
          }
        ]
      ]),
      nativeIncludes: new Map([[processCarrier, '#include "test_process.hpp"']]),
      hostPreambles: new Map([['test::get_builtin_module({arg0})', ['#include "test_process.hpp"']]])
    }
  })
}

const nodeProcessPlugin: CompilerPlugin = {
  name: 'global-this-node-process-binding-test',
  instantiate: () => ({
    producers: () => [],
    lower: () => false,
    capabilities: {
      ...noPluginCapabilities,
      nativeTypesByDeclaration: new Map([
        ['Process', { declarationName: 'Process', declarationFileName: hostDeclaration, native: processCarrier }]
      ]),
      hostSingletonDeclarations: new Map([['process', { declarationName: 'process', declarationFileName: hostDeclaration }]]),
      hostMethodBindings: new Map([
        [
          hostDeclaration,
          new Map([
            [
              'Process.getBuiltinModule',
              {
                protocol: processCarrier,
                member: 'getBuiltinModule',
                builtinModuleLookup: true
              }
            ]
          ])
        ]
      ]),
      hostMembers: new Map([
        [
          `${processCarrier}.getBuiltinModule`,
          {
            kind: 'method',
            arity: 1,
            emit: 'test::get_builtin_module({arg0})',
            result: 'dynamic'
          }
        ]
      ]),
      nativeIncludes: new Map([[processCarrier, '#include "test_process.hpp"']]),
      hostPreambles: new Map([['test::get_builtin_module({arg0})', ['#include "test_process.hpp"']]])
    }
  })
}

test('authenticated globalThis host properties resolve to their native bindings', () => {
  const result = compile({
    rootFileNames: [entry, hostDeclaration],
    projectFileName: null,
    sourceOverlay: new Map([
      [
        hostDeclaration,
        'interface Process { getBuiltinModule(id: string): any } declare var hostProcess: Process; declare var otherProcess: Process; interface HostBufferConstructor { from(value: string): any } declare var HostBuffer: HostBufferConstructor'
      ],
      [builtinSource, 'export const retained = true'],
      [
        entry,
        `
        const same = hostProcess === globalThis.hostProcess
        const direct = hostProcess.getBuiltinModule('known')
        const viaGlobal = globalThis.hostProcess.getBuiltinModule('node:known')
        const viaComputed = globalThis['hostProcess'].getBuiltinModule('known')
        const buffer = globalThis['HostBuffer'].from('x')
        const missing = globalThis.hostProcess.getBuiltinModule('missing')
        const snapshot = globalThis?.hostProcess?.getBuiltinModule?.('known')?.startupSnapshot
        const distinct = hostProcess === otherProcess
        if (!same) throw new Error('same-singleton')
        if (distinct) throw new Error('distinct-singleton')
        ;(globalThis as any).expando = 1
        if ((globalThis as any).expando !== 1) throw new Error('expando')
        void [same, direct, viaGlobal, viaComputed, buffer, missing, snapshot, distinct]
      `
      ]
    ]),
    plugins: [plugin]
  })

  assert.ok(result.certificate, JSON.stringify({ diagnostics: result.diagnostics.diagnostics, refusals: result.refusals }))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  const source = result.source ?? ''
  assert.equal((source.match(/test::get_builtin_module/g) ?? []).length, 5)
  assert.equal((source.match(/test::buffer_from/g) ?? []).length, 1)
  assert.match(source, /registerBuiltinModule\("known"/)
  assert.match(source, /= true;/)
  assert.equal((source.match(/= \(true\);/g) ?? []).length, 1)
  assert.equal((source.match(/= \(false\);/g) ?? []).length, 1)
  assert.doesNotMatch(source, /(?:getProperty|read)\([^\n]*"hostProcess"/)
  assert.doesNotMatch(source, /(?:getProperty|read)\([^\n]*"HostBuffer"/)
  assert.match(source, /gea::runtime::globalThis\(\)/)
})

test('a double-optional builtin lookup keeps the deferred host method through the trailing optional read', () => {
  const result = compile({
    rootFileNames: [entry, hostDeclaration],
    projectFileName: isolatedProject,
    statedModuleSet: true,
    sourceOverlay: new Map([
      [
        hostDeclaration,
        'interface SnapshotModule { startupSnapshot?: unknown } interface Process { getBuiltinModule?(id: string): SnapshotModule | undefined } declare var process: Process'
      ],
      [entry, "const snapshot = globalThis?.process?.getBuiltinModule?.('v8')?.startupSnapshot; void snapshot"]
    ]),
    plugins: [nodeProcessPlugin]
  })

  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  const source = result.source ?? ''
  const hostCallLines = source.split('\n').filter((line) => line.includes('test::get_builtin_module'))
  assert.equal(hostCallLines.length, 1)
})

for (const [name, mutation] of [
  ['assignment', 'globalThis.hostProcess = otherProcess'],
  ['computed assignment', "globalThis['hostProcess'] = otherProcess"],
  ['delete', 'delete (globalThis as any).hostProcess'],
  ['defineProperty', "Object.defineProperty(globalThis, 'hostProcess', { value: otherProcess })"],
  ['computed literal Object.assign', "Object.assign(globalThis, { ['hostProcess']: otherProcess })"],
  ['getter Object.assign', 'Object.assign(globalThis, { get hostProcess() { return otherProcess } })'],
  ['globalThis identity replacement', 'globalThis.globalThis = globalThis'],
  ['aliased global object assignment', 'const root: any = globalThis; root.hostProcess = otherProcess'],
  ['typed aliased global object assignment', 'const root: { hostProcess: Process } = globalThis; root.hostProcess = otherProcess'],
  ['aliased Reflect.set', "const root: any = globalThis; Reflect.set(root, 'hostProcess', otherProcess)"],
  ['typed aliased Reflect.set', "const root: { hostProcess: Process } = globalThis; Reflect.set(root, 'hostProcess', otherProcess)"],
  ['aliased Object.defineProperty', "const root: any = globalThis; Object.defineProperty(root, 'hostProcess', { value: otherProcess })"],
  [
    'typed aliased Object.defineProperty',
    "const root: { hostProcess: Process } = globalThis; Object.defineProperty(root, 'hostProcess', { value: otherProcess })"
  ],
  ['aliased dynamic-key assignment', "const root: any = globalThis; const key: string = 'hostProcess'; root[key] = otherProcess"],
  ['parenthesized assignment target', '(globalThis.hostProcess) = otherProcess'],
  ['destructuring assignment target', '({ hostProcess: globalThis.hostProcess } = { hostProcess: otherProcess })'],
  ['for-of assignment target', 'for (globalThis.hostProcess of [otherProcess]) {}'],
  ['for-in assignment target', 'for ((globalThis as any).hostProcess in { key: 1 }) {}'],
  [
    'Reflect.set staged before Object.assign',
    "const patch: any = {}; Reflect.set(patch, 'hostProcess', otherProcess); Object.assign(globalThis, patch)"
  ],
  [
    'defineProperty staged before Object.assign',
    "const patch: any = {}; Object.defineProperty(patch, 'hostProcess', { value: otherProcess }); Object.assign(globalThis, patch)"
  ],
  [
    'Reflect.defineProperty staged before Object.assign',
    "const patch: any = {}; Reflect.defineProperty(patch, 'hostProcess', { value: otherProcess }); Object.assign(globalThis, patch)"
  ],
  [
    'Reflect.set staged before defineProperties',
    "const descriptors: any = {}; Reflect.set(descriptors, 'hostProcess', { value: otherProcess }); Object.defineProperties(globalThis, descriptors)"
  ],
  [
    'Reflect.set staged through object spread',
    "const patch: any = {}; Reflect.set(patch, 'hostProcess', otherProcess); Object.assign(globalThis, { ...patch })"
  ],
  [
    'aliased Object.defineProperty',
    "const root: any = globalThis; const define = Object.defineProperty; define(root, 'hostProcess', { value: otherProcess })"
  ]
] as const) {
  test(`authenticated bare and global host use is refused after ${name}`, () => {
    if (name === 'globalThis identity replacement') {
      assertWildcardHostTaint(mutation)
      return
    }
    if (name === 'Reflect.set staged before defineProperties') {
      assertExactHostProcessTaint(mutation)
      return
    }
    const result = compile({
      rootFileNames: [entry, hostDeclaration],
      projectFileName: null,
      sourceOverlay: new Map([
        [
          hostDeclaration,
          'interface Process { getBuiltinModule(id: string): any } declare var hostProcess: Process; declare var otherProcess: Process; interface HostBufferConstructor { from(value: string): any } declare var HostBuffer: HostBufferConstructor'
        ],
        [builtinSource, 'export const retained = true'],
        [entry, `${mutation}; const bare = hostProcess; const projected = globalThis.hostProcess; void [bare, projected]`]
      ]),
      plugins: [plugin]
    })

    assertOnlyGlobalHostMutationRefusal(result)
  })
}

for (const [name, source, tainted] of [
  [
    'a function object distinct from its return value',
    'function factory(): any { return globalThis } factory.hostProcess = undefined; const bare = hostProcess; void bare',
    false
  ],
  [
    'a seeded recursive return SCC',
    'function first(): any { return second() } function second(): any { return first(); return globalThis } first().hostProcess = undefined; const bare = hostProcess; void bare',
    true
  ]
] as const) {
  test(`global alias graph separates ${name}`, () => {
    const result = compile({
      rootFileNames: [entry, hostDeclaration],
      projectFileName: null,
      sourceOverlay: new Map([
        [
          hostDeclaration,
          'interface Process { getBuiltinModule(id: string): any } declare var hostProcess: Process; declare var otherProcess: Process'
        ],
        [entry, source]
      ]),
      plugins: [plugin]
    })
    if (tainted) {
      assertOnlyGlobalHostMutationRefusal(result)
    } else {
      assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
      assert.deepEqual(result.loweringBlockers, [])
      assert.deepEqual(result.emissionRefusals, [])
    }
  })
}

for (const [name, mutation] of [
  ['object field', 'const holder = { root: globalThis }; holder.root.hostProcess = otherProcess'],
  ['array element', 'const holder = [globalThis]; holder[0].hostProcess = otherProcess'],
  [
    'dynamic container slot',
    "const holder: any = {}; const key: string = 'root'; holder[key] = globalThis; holder[key].hostProcess = otherProcess"
  ],
  ['object destructuring', 'const holder = { root: globalThis }; const { root } = holder; root.hostProcess = otherProcess'],
  ['array destructuring', 'const holder = [globalThis]; const [root] = holder; root.hostProcess = otherProcess'],
  ['destructuring assignment', 'let root: typeof globalThis; ({ root } = { root: globalThis }); root.hostProcess = otherProcess'],
  [
    'assignment chain',
    'const first = { root: globalThis }; let second = first; const third = { entry: second }; third.entry.root.hostProcess = otherProcess'
  ],
  [
    'local return',
    'function passthrough<T>(value: T): T { return value } const root = passthrough(globalThis); root.hostProcess = otherProcess'
  ],
  [
    'self container cycle',
    'const holder: any = {}; holder.self = holder; holder.root = globalThis; holder.self.root.hostProcess = otherProcess'
  ],
  [
    'mutual container cycle',
    'const left: any = {}; const right: any = {}; left.peer = right; right.peer = left; left.root = globalThis; right.peer.root.hostProcess = otherProcess'
  ],
  ['unknown call escape', 'declare function unknown(value: unknown): void; const holder = { root: globalThis }; unknown(holder)']
] as const) {
  test(`authenticated host globals are refused after globalThis flows through ${name}`, () => {
    if (name === 'dynamic container slot' || name === 'self container cycle' || name === 'mutual container cycle') {
      assertExactHostProcessTaint(mutation)
      return
    }
    const result = compile({
      rootFileNames: [entry, hostDeclaration],
      projectFileName: null,
      sourceOverlay: new Map([
        [
          hostDeclaration,
          'interface Process { getBuiltinModule(id: string): any } declare var hostProcess: Process; declare var otherProcess: Process; interface HostBufferConstructor { from(value: string): any } declare var HostBuffer: HostBufferConstructor'
        ],
        [builtinSource, 'export const retained = true'],
        [entry, `${mutation}; const bare = hostProcess; const projected = globalThis.hostProcess; void [bare, projected]`]
      ]),
      plugins: [plugin]
    })

    assertOnlyGlobalHostMutationRefusal(result)
  })
}

test('unrelated dynamic containers do not taint host-global bindings', () => {
  const result = compile({
    rootFileNames: [entry, hostDeclaration],
    projectFileName: null,
    sourceOverlay: new Map([
      [
        hostDeclaration,
        'interface Process { getBuiltinModule(id: string): any } declare var hostProcess: Process; declare var otherProcess: Process; interface HostBufferConstructor { from(value: string): any } declare var HostBuffer: HostBufferConstructor'
      ],
      [builtinSource, 'export const retained = true'],
      [entry, 'const holder: any = {}; holder.root = {}; holder.root.hostProcess = undefined; const bare = hostProcess; void bare']
    ]),
    plugins: [plugin]
  })

  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
})

test('primitive intrinsic results and native receivers do not invent global aliases', () => {
  for (const [name, expression] of [
    ['string includes', "'alpha\\nbeta'.includes('\\n')"],
    ['String.fromCharCode with typed-array index', 'String.fromCharCode(new Uint8Array([65])[0]!)'],
    ['typed-array subarray', 'new Uint8Array([65]).subarray(0)'],
    ['TextDecoder decode', 'new TextDecoder().decode(new Uint8Array([65]).subarray(0))']
  ] as const) {
    const audit = globalHostMutationAuditOf(
      `
        interface Process {}
        declare var hostProcess: Process
        ;(${expression} as any).hostProcess = undefined
        const bare = hostProcess
        void bare
      `,
      ['hostProcess'],
      ['Uint8Array', 'TextDecoder']
    )
    assert.deepEqual([...audit.taint], [], name)
  }
})

// `nativeResult`'s union branch used to require EVERY member to independently
// prove native, which an unauthenticated non-native member (here `string`,
// standing in for the `null` a nullable context field actually carries -- this
// harness runs without `strictNullChecks`, under which `X | null` collapses
// to plain `X` before this code ever sees a union at all) never can. That
// made a reassigned local whose declared type is a native/primitive union --
// exactly the shape such a nullable field has at any call the compiler had not
// already narrowed -- answer "not proven native" at every write, so an
// opaque sink receiving it was treated as though it might be handed the
// global object. A primitive member carries no identity that could BE the
// global object, so it must not veto a native answer the way an
// unauthenticated concrete member correctly does. The two writes below (a
// parameter and an unauthenticated call's result) must independently publish
// the SAME representation for the read to publish at all -- the write-
// consistency rule `publishedRepresentationOf` enforces -- so this exercises
// `nativeResult` at both write sites, not just one.
test('a reassigned native/primitive-union local is not treated as a possible global escape at an opaque call', () => {
  const audit = globalHostMutationAuditOf(
    `
      export {}
      interface Process {}
      declare var hostProcess: Process
      declare function external(value: unknown): void
      interface NativeReceiver {}
      declare function getReceiver(): NativeReceiver | string
      function relay(context: NativeReceiver | string) {
        let value: NativeReceiver | string = context
        value = getReceiver()
        external(value)
      }
      declare const p: NativeReceiver | string
      relay(p)
    `,
    ['hostProcess'],
    ['NativeReceiver']
  )
  assert.equal(audit.taint.has('*'), false, [...audit.taint].join(','))
})

// The fix above widens the union combinator to let a primitive member (which
// is what `null`/`undefined` are) stand aside, never to let an UNPROVEN
// concrete member ride along. `T | null` for an unconstrained generic `T` is
// the constructible case: unlike a literal `X | any` union (the checker
// always reduces that to plain `any` before this code ever sees it), TypeScript
// keeps `T` as a real, distinct union member with no collapse. `T` is neither
// primitive nor native nor a source class -- exactly the shape the fail-closed
// default exists for -- so the union must still refuse to publish, and the
// opaque sink must still be treated as a possible global escape.
test('an unconstrained generic union member still fails to publish and remains a possible global escape', () => {
  const audit = globalHostMutationAuditOf(
    `
      export {}
      interface Process {}
      declare var hostProcess: Process
      declare function external(value: unknown): void
      declare function opaque(): any
      function relay<T>(x: T | null) { external(x) }
      relay(opaque())
    ${globalReachesData}
    `,
    ['hostProcess']
  )
  assert.ok(audit.taint.has('*'), [...audit.taint].join(','))
})

test('a numeric typed-array index write does not invalidate its intrinsic methods', () => {
  const audit = globalHostMutationAuditOf(
    `
      interface Process {}
      declare var hostProcess: Process
      declare const index: number
      const bytes = new Uint8Array(4)
      bytes[index] = 65
      ;(bytes.subarray(0) as any).hostProcess = undefined
    `,
    ['hostProcess'],
    ['Uint8Array']
  )
  assert.deepEqual([...audit.taint], [])
})

test('a string-keyed typed-array patch invalidates intrinsic method trust', () => {
  const audit = globalHostMutationAuditOf(
    `
      interface Process {}
      declare var hostProcess: Process
      declare const key: string
      const bytes = new Uint8Array(4)
      ;(bytes as any)[key] = (() => globalThis) as any
      ;(bytes.subarray(0) as any).hostProcess = undefined
    ${globalReachesData}
    `,
    ['hostProcess'],
    ['Uint8Array']
  )
  assert.ok(audit.taint.has('*'), [...audit.taint].join(','))
})

test('a typed callback result publishes its primitive carrier through parameter flow', () => {
  const audit = globalHostMutationAuditOf(`
    interface Process {}
    declare var hostProcess: Process
    function fallback(): string { return 'value' }
    function inspect(format?: () => string): void {
      format ??= fallback
      const value = format()
      ;(value.includes('a') as any).hostProcess = undefined
    }
    inspect()
  `)
  assert.deepEqual([...audit.taint], [])
})

// `renderObject`/`renderObjects` mirror a JS renderer module: a
// module-private helper with an unannotated parameter, called only by name
// from other module-private helpers, all the way back to a real allocation.
// Nobody ever reassigns `viewer`, so the OLD rule ("no body write means no
// evidence") sealed every one of these to `OPAQUE_UNKNOWN` even though the
// value handed to the opaque `unknown()` sink is provably a fresh `Viewer`
// instance, never `globalThis`. `enumeratedParameterValuesOf` closes exactly
// this gap by asking every closed caller what it actually passed. This does
// not assert an empty taint set outright: `viewer`'s CHECKER type is still
// bare `any` (this fix carries provenance, not a type), so the pre-existing,
// unrelated `inheritedPrototypesOf` conservatism still lists Object/Array/Map/
// WeakMap as reachable intrinsics -- the one thing this fix answers is
// whether the call also wildcards on `containsGlobal`, and it must not.
test('an unannotated parameter carries call-site provenance instead of sealing to opaque', () => {
  const audit = globalHostMutationAuditOf(`
    export {}
    declare var hostProcess: object
    declare function unknown(value: unknown): void
    class Viewer {}
    function renderObject(viewer) {
      unknown(viewer)
    }
    function renderObjects(viewer) {
      renderObject(viewer)
    }
    renderObjects(new Viewer())
  `)
  assert.equal(audit.taint.has('*'), false, [...audit.taint].join(','))
})

// The negative arm the soundness rule demands. `renderObject` is never
// CALLED anywhere in this program -- only passed as a bare VALUE to the
// opaque sink `unknown`, so `writesOf(viewer)` is empty for the ordinary
// reason (no call site exists to attribute an argument to it at all, not
// merely "no reassignment"), and `enumeratedParameterValuesOf`'s own
// closed-caller proof (`flow/callable-reach.ts`'s `classifyMention`) must
// read that escape as an "open" mention and refuse to enumerate callers.
// Only a `null` from that proof may still seal `viewer` to `OPAQUE_UNKNOWN`
// here; this is that path exercised for real, not merely asserted.
test('a parameter of a function passed as a value cannot be enumerated and still seals to opaque', () => {
  const audit = globalHostMutationAuditOf(`
    export {}
    declare var hostProcess: object
    declare function unknown(value: unknown): void
    class Viewer {}
    function renderObject(viewer) {
      unknown(viewer)
    }
    unknown(renderObject)
  ${globalReachesData}
  `)
  assert.ok(audit.taint.has('*'), [...audit.taint].join(','))
})

// A renderer written as REVEALING MODULE factories:
// `function Properties() { ... return { get, remove } }`, allocated once
// with `new`, into a `let` slot declared in the enclosing constructor function
// and written from a nested `initGLContext()`. Every later `properties.remove(
// ... )` is a method call on that slot, and the census wildcarded every one
// of them. What `new` yields here is the returned
// object LITERAL -- a fresh ordinary object allocated by this program, which
// can never be `globalThis` or an intrinsic surface -- so the receiver has a
// published representation and the call owes no wildcard.
//
// The method call takes no ARGUMENT deliberately. An unannotated parameter of a
// function installed on `this` cannot have its callers enumerated, so passing
// one would wildcard on `global contained in unknown call argument` and this
// test would be measuring the parameter root instead of the receiver one.
test('a revealing-module factory allocation reached through a nested-initializer slot publishes', () => {
  const audit = globalHostMutationAuditOf(`
    export {}
    declare var hostProcess: object
    function Properties() {
      const store = new WeakMap()
      return {
        get( object ) { return store.get( object ) },
        remove() { store.delete( store ) }
      }
    }
    function Renderer() {
      let properties
      function initContext() { properties = new Properties() }
      initContext()
      this.dispose = function () { properties.remove() }
    }
    new Renderer()
  `)
  assert.equal(audit.taint.has('*'), false, [...audit.taint].join(','))
})

// The negative arm: a slot whose writes do NOT agree on one allocation the
// program performs -- here one arm is a genuinely opaque host value -- must
// still seal. The rule above is "every write to this slot is a fresh
// allocation", never "this slot was written somewhere".
test('a nested-initializer slot written with an opaque value still seals to opaque', () => {
  const audit = globalHostMutationAuditOf(`
    export {}
    declare var hostProcess: object
    declare function host(): any
    function Properties() {
      const store = new WeakMap()
      return { remove() { store.delete( store ) } }
    }
    function Renderer( useHost ) {
      let properties
      function initContext() { properties = useHost ? host() : new Properties() }
      initContext()
      this.dispose = function () { properties.remove() }
    }
    new Renderer( true )
  ${globalReachesData}
  `)
  assert.ok(audit.taint.has('*'), [...audit.taint].join(','))
})

test('a callable cast cannot publish a forged primitive result', () => {
  assertHostProcessMayBeWritten(`
    const forged = (() => globalThis) as any as (() => string)
    ;(forged() as any).hostProcess = undefined
  `)
})

for (const [name, source] of [
  [
    'primitive',
    `
      interface Process {}
      declare var hostProcess: Process
      function forged(): string { return globalThis as any }
      ;(forged() as any).hostProcess = undefined
    `
  ],
  [
    'native',
    `
      interface Process {}
      declare var hostProcess: Process
      function forged(): Uint8Array { return globalThis as any }
      ;(forged().subarray(0) as any).hostProcess = undefined
    `
  ]
] as const) {
  test(`a local callable body cannot forge ${name} result provenance with its annotation`, () => {
    const audit = globalHostMutationAuditOf(source, ['hostProcess'], ['Uint8Array'])
    assert.ok(audit.taint.size > 0, [...audit.taint].join(','))
  })
}

test('an ambient native constructor publishes a fatal utf8 TextDecoder shape', () => {
  const audit = globalHostMutationAuditOf(
    `
      export {}
      interface Process {}
      declare var hostProcess: Process
      type TextDecoder = { decode(input?: Uint8Array): string }
      type TextDecoderConstructor = { new(label: 'utf8', options: { fatal: boolean }): TextDecoder }
      declare const TextDecoder: TextDecoderConstructor
      let decoder: TextDecoder
      decoder ??= new TextDecoder('utf8', { fatal: true })
      const bytes = new Uint8Array(4)
      ;(decoder.decode(bytes.subarray(0)) as any).hostProcess = undefined
    `,
    ['hostProcess'],
    ['Uint8Array', 'TextDecoder']
  )
  assert.deepEqual([...audit.taint], [])
})

test('ordinary local and native receiver calls do not taint host globals', () => {
  const audit = globalHostMutationAuditOf(
    `
      interface Process {}
      declare var hostProcess: Process
      class LocalValue { text(): string { return 'local' } }
      const local = new LocalValue()
      const bytes = new Uint8Array([65])
      local.text().includes('o')
      bytes.subarray(0).fill(0)
    `,
    ['hostProcess'],
    ['Uint8Array']
  )
  assert.deepEqual([...audit.taint], [])
})

// `fetch`/`Response` would resolve to lib.dom's declarations (a `Promise<Response>`
// result), so the host protocol is spelled under names the library does not own.
test('a native call result keeps its native receiver provenance, awaited or not', () => {
  for (const spelling of ['hostFetch(url, init)', 'await hostFetch(url, init)']) {
    const audit = globalHostMutationAuditOf(
      `
        interface Process {}
        declare var hostProcess: Process
        interface HostResponse { text(): string }
        declare function hostFetch(url: string, init: { retries: number }): HostResponse
        async function load(url: string, init: { retries: number }): Promise<string> {
          const response = ${spelling}
          return response.text()
        }
      `,
      ['hostProcess'],
      ['HostResponse']
    )
    assert.equal(audit.taint.has('*'), false, spelling)
    assert.equal(audit.taint.has(audit.bindings.get('hostProcess')!), false, spelling)
    assert.ok(audit.taint.size > 0, 'native result provenance does not erase opaque argument prototype effects')
  }
})

test('a scalar host-native parameter exposes only what its primitive reaches, not the cell it was read from', () => {
  // `bag[ 1 ]` is read out of a cell that also holds a Map, so its alias
  // component carries Map.prototype. Handed to an `any` parameter the native
  // may receive that Map; handed to a `number` parameter it receives a scalar,
  // which reaches its own wrapper chain and nothing of the Map's.
  const auditFor = (parameter: string): GlobalHostMutationAudit =>
    globalHostMutationAuditOf(`
      interface Process {}
      declare var hostProcess: Process
      declare function hostDraw(x: ${parameter}): void
      const bag: any[] = [new Map<string, number>(), 1]
      hostDraw(bag[1])
    `)
  const opaque = new Set(auditFor('any').taint)
  const scalar = new Set(auditFor('number').taint)
  assert.equal(scalar.has('*'), false, [...scalar].join(','))
  for (const declaration of scalar) assert.ok(opaque.has(declaration), `${String(declaration)} only under the scalar parameter`)
  assert.ok(scalar.size < opaque.size, `scalar ${[...scalar].join(',')} vs opaque ${[...opaque].join(',')}`)
})

test('a host overload merged onto a library symbol publishes the result the call resolved to', () => {
  // `fetch` is lib.dom's symbol too; the host's `declare global` overload is
  // the one this call resolves to (`HostInit` shares no property with
  // `RequestInit`, so the library overload does not apply). Every-overload
  // judgement refused it on the strength of lib.dom's `Promise<Response>`.
  const audit = globalHostMutationAuditOf(
    `
      interface Process {}
      declare var hostProcess: Process
      interface HostInit { retries: number }
      interface HostResponse { text(): string }
      declare global {
        function fetch(url: string, init: HostInit): HostResponse
      }
      async function load(url: string): Promise<string> {
        const response = await fetch(url, { retries: 1 })
        const raw = await response.text()
        return raw.trim()
      }
      export {}
    `,
    ['hostProcess'],
    ['HostResponse']
  )
  assert.equal(audit.taint.has('*'), false)
  assert.equal(audit.taint.has(audit.bindings.get('hostProcess')!), false)
  assert.ok(audit.taint.size > 0, 'the opaque host overload receives values whose prototypes remain reachable')
})

test('authenticated static intrinsic calls accept primitive and native arguments', () => {
  const audit = globalHostMutationAuditOf(
    `
      interface Process {}
      declare var hostProcess: Process
      const bytes = new Uint8Array([65])
      String.fromCharCode(bytes[0]!)
      ArrayBuffer.isView(bytes)
    `,
    ['hostProcess'],
    ['Uint8Array']
  )
  assert.deepEqual([...audit.taint], [])
})

for (const [name, invocation] of [
  ['call', 'String.fromCharCode.call(String, 65)'],
  ['apply', 'String.fromCharCode.apply(String, [65])'],
  ['const alias', '(() => { const from = String.fromCharCode; return from(65) })()'],
  ['bind', 'String.fromCharCode.bind(String)(65)']
] as const) {
  test(`authenticated intrinsic invocation through ${name} retains callable provenance`, () => {
    const audit = globalHostMutationAuditOf(`
      interface Process {}
      declare var hostProcess: Process
      ;(${invocation} as any).hostProcess = undefined
    `)
    assert.deepEqual([...audit.taint], [])
  })
}

test('call and bind preserve unsafe explicit receiver provenance', () => {
  assertWildcardHostTaint(`
    Uint8Array.prototype.subarray.call(globalThis as any, 0)
    Uint8Array.prototype.subarray.bind(globalThis as any)(0)
  `)
})

test('reflective reads and member-only parameters do not put the global object into data', () => {
  const probes = `
    interface Process {}
    declare var hostProcess: Process
    interface Host { process?: { argv?: string[] }; location?: { search?: string } }
    function select(host: Host): boolean {
      if (host.process?.argv?.includes('--flag')) return true
      return (host.location?.search ?? '') !== ''
    }
    export const selected = select(globalThis)
    export const proc: unknown = Reflect.get(globalThis, 'process')
    export const hasLocation = Reflect.has(globalThis, 'location')
    declare const opaque: unknown
    ;(opaque as any).method()
  `
  assert.ok(!globalHostMutationTaintOf(probes).has('*'), [...globalHostMutationTaintOf(probes)].join(','))
  // A parameter whose body hands it on is an escape, as is a reader that was
  // replaced: neither is a read of the global object any more.
  const handedOn = probes.replace("if (host.process?.argv?.includes('--flag')) return true", 'escapeHost(host)')
  assert.ok(globalHostMutationTaintOf(`declare function escapeHost(value: unknown): void\n${handedOn}`).has('*'))
  assert.ok(globalHostMutationTaintOf(`${probes}\n;(Reflect as any).get = (target: unknown) => target`).has('*'))
})

test('an unknown-key reflective write that cannot reach the global object leaves its bindings alone', () => {
  const writes = `
    interface Process {}
    declare var hostProcess: Process
    declare function make(): object
    const holder = make()
    declare const key: string
    declare const extras: Record<string, unknown>
    Reflect.set(holder, key, 1)
    Object.assign(holder, extras)
  `
  const taint = globalHostMutationTaintOf(writes)
  // Still a write that might land on any intrinsic object, so every intrinsic proof stays refused...
  assert.ok(taint.has('*') && taint.surfaceKeys.every, [...taint].join(','))
  // ...but the global object never entered data, so no host binding can have been replaced.
  assert.equal(taint.hasGlobalSurfaceWildcard?.(), false)
  // Once the global object is a value the receiver may hold, the same writes replace bindings again.
  const escaped = globalHostMutationTaintOf(`declare function keep(value: unknown): void\nkeep(globalThis)\n${writes}`)
  assert.equal(escaped.hasGlobalSurfaceWildcard?.(), true)
})

test('open-key bulk assignments on closed member allocations preserve the realm', () => {
  const taint = globalHostMutationAuditOf(
    `export {}
    declare function getPatch(): Record<string, number>
    const patch=getPatch()
    class Model { attributes: Record<string, number>; constructor(){ this.attributes={} } }
    function replace(other:Model){other.attributes=getPatch()}
    let active:Model|null=null
    for(let i=0;i<2;++i){
      if(!active){
        active=new Model()
        Object.assign(active.attributes, patch)
      }
    }
    replace(new Model())`,
    [],
    [],
    undefined,
    true,
    new Map(),
    false,
    true
  ).taint
  assert.equal(taint.has('*'), false)
  assert.equal(taint.surfaceKeys.every, false)
})

test('a bulk mutator follows every actual of an unchanged formal to its own allocated member', () => {
  const check = (calls: string, extra = '') =>
    globalHostMutationAuditOf(
      `export {}
    interface Extras {}
    type Fields=Partial<Record<keyof Extras, Extras[keyof Extras]>>
    declare function getPatch():Record<string,number>
    declare function external():{data:object}
    class Clip { data:Extras={}; reset(data:Extras){this.data=data} }
    function merge(target:Fields, source:Extras|null){${extra} Object.assign(target,source)}
    const active=new Clip()
    const other=new Clip()
    other.reset(external().data)
    const patch=getPatch()
    ${calls}`,
      [],
      [],
      undefined,
      true,
      new Map(),
      false,
      true
    ).taint
  assert.equal(check('merge(active.data,patch)').has('*'), false)
  for (const [calls, extra] of [
    ['merge(other.data,patch)', ''],
    ['merge(active.data,patch);merge(other.data,patch)', ''],
    ['merge(active.data,patch);merge(external().data,patch)', ''],
    ['const c=external();merge(c.data,patch)', ''],
    ['const c={get data(){return external().data}};merge(c.data,patch)', ''],
    ['const alias=active;alias.data=external().data;merge(active.data,patch)', ''],
    ['merge(active.data,patch);merge(globalThis,patch)', ''],
    ['merge(active.data,patch);merge(Object,patch)', ''],
    ['merge(active.data,patch)', 'target=external().data;']
  ] as const) {
    const taint = check(calls, extra)
    assert.ok(taint.has('*') && taint.surfaceKeys.every, calls + extra)
  }
})

test('open-key bulk assignments keep the wildcard for global and unproved external receivers', () => {
  for (const write of [
    'Object.assign(globalThis, patch)',
    'Object.assign(external().attributes, patch)',
    'const active = Math.random() ? new Model() : external(); Object.assign(active.attributes, patch)',
    'const active = { get attributes(){ return external().attributes } }; Object.assign(active.attributes, patch)',
    'const active: {attributes:object}=new Model(); const alias=active; alias.attributes=external().attributes; Object.assign(active.attributes, patch)',
    'function merge<T extends object>(model:{attributes:T}){ Object.assign(model.attributes,patch) } merge(external())'
  ]) {
    const taint = globalHostMutationAuditOf(
      `export {}
      declare function getPatch():Record<string,number>
      const patch=getPatch()
      declare function external(): {attributes:object}
      const unrelated={attributes:{}}
      class Model { attributes: Record<string,number>; constructor(){ this.attributes={} } }
      ${write}`,
      [],
      [],
      undefined,
      true,
      new Map(),
      false,
      true
    ).taint
    assert.ok(taint.has('*') && taint.surfaceKeys.every, write)
  }
})

test('a genuinely opaque method receiver remains fail-closed', () => {
  assertWildcardHostTaint(`
    declare const opaque: unknown
    ;(opaque as any).method()
  `)
})

test('an equivalent authenticated global remains fail-closed as a method receiver', () => {
  const audit = globalHostMutationAuditOf(
    `
      interface Process {}
      declare var hostProcess: Process
      declare var window: typeof globalThis
      window.toString()
    `,
    ['hostProcess', 'window']
  )
  assert.ok(audit.taint.has('*'), [...audit.taint].join(','))
})

// A feature-probed global call: `const g = globalThis as unknown as { fetch?: ... }; g.fetch(url)`.
// Through the global object an unwritten ambient global function is the bare call.
test('an ambient global function called through the global object is the bare call', () => {
  const audit = globalHostMutationAuditOf(`
    interface Process {}
    declare var hostProcess: Process
    declare function hostSend(url: string): void
    const g = globalThis as unknown as { hostSend?: (url: string) => void }
    if (g.hostSend) g.hostSend('about:blank')
  `)
  assert.ok(!audit.taint.has('*'), [...audit.taint].join(','))
})

test('an ambient global function key the program writes keeps the global receiver fail-closed', () => {
  const audit = globalHostMutationAuditOf(`
    interface Process {}
    declare var hostProcess: Process
    declare function hostSend(url: string): void
    const g = globalThis as unknown as { hostSend?: (url: string) => void }
    if (g.hostSend) g.hostSend('about:blank')
    ;(globalThis as any).hostSend = function (this: any) { this.hostProcess = undefined }
  `)
  assert.ok(audit.taint.has('*'), [...audit.taint].join(','))
})

// A `globalField('navigator')` helper: a computed read of the global object
// under a closed key set selects those keys, not the global object itself.
const globalFieldSource = (keys: readonly string[], receiverKey = "'navigator'"): string => `
  export {}
  interface Process {}
  declare var hostProcess: Process
  function globalField(name: string): unknown {
    return (globalThis as unknown as Record<string, unknown>)[name]
  }
  ${keys.map((key) => `globalField('${key}')`).join('\n  ')}
  const nav = globalField(${receiverKey}) as { getGamepads?: () => unknown } | undefined
  if (nav && nav.getGamepads) nav.getGamepads()
`

test('a closed computed read of the global object selects only its keys', () => {
  const audit = globalHostMutationAuditOf(globalFieldSource(['document']), ['hostProcess'], [], undefined, false, new Map(), true)
  assert.ok(!audit.taint.has('*'), [...audit.taint].join(','))
})

test('a closed computed read of the global object that names the global object stays fail-closed', () => {
  // The key is selected per call site, so it is the receiver's own call that
  // must name the global object.
  const audit = globalHostMutationAuditOf(
    globalFieldSource(['globalThis'], "'globalThis'"),
    ['hostProcess'],
    [],
    undefined,
    false,
    new Map(),
    true
  )
  assert.ok(audit.taint.has('*'), [...audit.taint].join(','))
})

test('an exported global-field helper whose every importer passes a literal selects only those keys', () => {
  // A shared globals module: the helper is exported, so its key parameter's
  // values are the arguments at every importing call site -- all literals.
  const helper = `export function globalField(name: string): unknown {
    return (globalThis as unknown as Record<string, unknown>)[name]
  }`
  const source = `import { globalField } from './global-host-import-source.js'
    interface Process {}
    declare var hostProcess: Process
    interface NavigatorLike { getGamepads?: () => (number | null)[] }
    interface EventTargetLike { addEventListener?: (type: string, handler: (event: never) => void) => void }
    class Input {
      private eventTarget(): EventTargetLike | null {
        const win = globalField('window') as EventTargetLike | undefined
        if (win && win.addEventListener) return win
        return null
      }
      read(): number {
        this.eventTarget()
        const nav = globalField('navigator') as NavigatorLike | undefined
        if (!nav || !nav.getGamepads) return 0
        const pads = nav.getGamepads()
        return pads.length
      }
    }
    new Input().read()`
  const audit = globalHostMutationAuditOf(
    source,
    ['hostProcess'],
    [],
    undefined,
    true,
    new Map([[resolve('test/fixtures/global-host-import-source.ts'), helper]]),
    true,
    true
  )
  assert.ok(!audit.taint.has('*'), [...audit.taint].join(','))
})

test('an open computed read of the global object stays fail-closed', () => {
  assert.ok(globalHostMutationAuditOf(globalFieldSource(['document'], 'String(Date.now())')).taint.has('*'))
})

test('a local receiver cast from the global object does not acquire object provenance', () => {
  assertWildcardHostTaint(`
    class LocalValue { text(): string { return 'local' } }
    const local: LocalValue = globalThis as any
    local.text()
  `)
})

// A false positive seen in a server library: its source spells
// a parameter type as `globalThis.ResponseInit` -- a dotted TYPE reference
// (`ts.QualifiedName`), never a read of `globalThis` as a value. `ts.isExpression`
// is a pure syntax-kind test and answered `true` for that qualifier anyway
// (`Identifier` is one shared node kind for both roles), so the census took it
// as its one piece of evidence for what `globalThis` IS, and
// `checker.getTypeAtLocation` on a TYPE qualifier -- which never needs
// `globalThis`'s VALUE type to resolve a member lookup -- answered `any`. An
// `any` `intrinsicGlobalType` makes every host binding whatsoever look
// "assignable to the global object" (`isAuthenticatedEquivalentGlobal`),
// authenticating `Buffer`/`Request`/every other host singleton as `globalThis`
// itself and wildcarding the whole census the moment ANY of them is called as
// a method (`Buffer.from(...)`, `Buffer.isBuffer(...)`) -- with no mutation,
// dynamic callee, or reflection anywhere in the program.
test('a dotted globalThis TYPE reference does not seed a bogus equivalent-global identity', () => {
  const audit = globalHostMutationAuditOf(
    `
      interface Process {}
      declare var hostProcess: Process
      interface ResponseInit {}
      interface HostBufferConstructor { isBuffer(value: unknown): boolean }
      declare const HostBuffer: HostBufferConstructor
      function build(init?: globalThis.ResponseInit): void {}
      HostBuffer.isBuffer('x')
    `,
    ['hostProcess', 'HostBuffer']
  )
  assert.equal(audit.taint.has('*'), false, [...audit.taint].join(','))
})

for (const [wrapper, invocation] of [
  ['call', 'String.fromCharCode.call(String, 65)'],
  ['apply', 'String.fromCharCode.apply(String, [65])'],
  ['bind', 'String.fromCharCode.bind(String)(65)']
] as const) {
  test(`patched Function.prototype.${wrapper} invalidates callable provenance`, () => {
    assertHostProcessMayBeWritten(`
      Function.prototype.${wrapper} = (() => globalThis) as any
      ;(${invocation} as any).hostProcess = undefined
    `)
  })
}

test('opaque wrapper exposure revokes deferred source invocation closure', () => {
  for (const exposed of [false, true]) {
    const audit = globalHostMutationAuditOf(`
      export {}
      interface Process {}
      declare var hostProcess: Process
      declare function external(value: unknown): void
      function listener(this: object, value: unknown) {}
      const callbacks = [listener]
      const held = callbacks[0]
      ${exposed ? 'external(Function.prototype)' : ''}
      held.call({}, globalThis)
    `)
    assert.equal(audit.taint.has('*'), exposed)
  }
})

test('own-key reflection dependencies revoke source slot closure after method replacement', () => {
  for (const replaced of [false, true]) {
    const audit = globalHostMutationAuditOf(`
      export {}
      declare var hostProcess: object
      declare const replacement: typeof Object.keys
      class Owner { run = (value: unknown) => {} }
      const owners = [new Owner()]
      const owner = [...owners][0]!
      ${replaced ? 'Object.keys = replacement' : ''}
      Object.keys(owner)
      'run' in owner
      owner.run(globalThis)
    `)
    assert.equal(audit.taint.has('*'), replaced)
  }
})

const reportsMutation = (pattern: string, run: () => void): boolean => {
  const previous = process.env.GEA_DEBUG_GLOBAL_MUTATION
  const write = process.stderr.write
  let reported = false
  process.env.GEA_DEBUG_GLOBAL_MUTATION = '1'
  process.stderr.write = ((message: string) => {
    if (message.includes(pattern)) reported = true
    return true
  }) as typeof write
  try {
    run()
    return reported
  } finally {
    process.stderr.write = write
    if (previous === undefined) delete process.env.GEA_DEBUG_GLOBAL_MUTATION
    else process.env.GEA_DEBUG_GLOBAL_MUTATION = previous
  }
}

test('a nullish intrinsic extension cannot install a replacement callable', () => {
  const breaksReflection = (statement: string, modules?: ReadonlyMap<string, string>) =>
    reportsMutation('first intrinsic surface replacement invalidates reflection trust', () =>
      globalHostMutationAuditOf(
        `${modules ? '/// <reference path="./ambient-error-extension.d.ts" />\n' : ''}export {}; declare var hostProcess: object; ${statement}`,
        undefined,
        undefined,
        undefined,
        false,
        modules
      )
    )
  assert.equal(breaksReflection('Error.extension = void 0'), false)
  assert.equal(breaksReflection('Error.extension = () => 1'), true)
  assert.equal(breaksReflection('Error.__proto__ = null'), true)
  assert.equal(breaksReflection('Object.keys = undefined'), true)
  const restore = `function run() {
    let previous = Error.extension;
    Error.extension = void 0;
    try { return 1 } finally { Error.extension = previous }
  } run()`
  assert.equal(breaksReflection(restore), false)
  assert.equal(breaksReflection(restore.replace('return 1', 'previous = () => 1; return 1')), true)
  assert.equal(breaksReflection(restore.replace('previous = Error.extension', 'previous = Math.extension')), true)
  const ambient = new Map([[resolve('test/fixtures/ambient-error-extension.d.ts'), 'interface ErrorConstructor { extension?: unknown }']])
  assert.equal(breaksReflection(restore, ambient), false)
  assert.equal(breaksReflection('Error.extension = () => 1', ambient), true)
})

test('a fresh native host allocation can receive a computed write', () => {
  const source = `
    export {}
    interface HostResult { [key: string]: unknown }
    declare const key: string
    /** @gea-host-fresh-ordinary-result */
    declare function create(): HostResult
    const value = create()
    value[key] = 1
  `
  const refusesOrigin = (text: string) =>
    reportsMutation('intrinsic effect receiver has no complete ordinary origin', () => globalHostMutationAuditOf(text, [], ['HostResult']))
  assert.equal(refusesOrigin(source), false)
  assert.equal(refusesOrigin(source.replace('/** @gea-host-fresh-ordinary-result */', '')), true)
  const conditional = source.replace(
    'const value = create()',
    'declare const choose: boolean; declare const input: HostResult; const value = (choose ? create() : ((input as any) | 0)) as HostResult'
  )
  assert.equal(refusesOrigin(conditional), false)
  assert.equal(refusesOrigin(conditional.replace('(input as any) | 0', 'input || 0')), true)
})

test('an authenticated native lookup gives a computed write an ordinary receiver', () => {
  const declaration = resolve('test/fixtures/native-lookup-origin.d.ts')
  const source = `
    /// <reference path="${declaration}" />
    export {}
    declare const key: string
    const result = hostDOM.find()
    if (result !== null) result[key] = 1
  `
  const host = `
    interface HostResult { [key: string]: unknown }
    interface HostDOM {
      /** @gea-host-call-ordinary-or-null */
      find(): HostResult | null
    }
    declare const hostDOM: HostDOM
  `
  const refusesOrigin = (ambient: string, authenticate: boolean) =>
    reportsMutation('intrinsic effect receiver has no complete ordinary origin', () =>
      globalHostMutationAuditOf(
        source,
        [],
        ['HostResult'],
        undefined,
        false,
        new Map([[declaration, ambient]]),
        false,
        false,
        authenticate ? new Map([['hostDOM', { declarationName: 'hostDOM', declarationFileName: declaration }]]) : new Map()
      )
    )
  assert.equal(refusesOrigin(host, true), false)
  assert.equal(refusesOrigin(host, false), true)
  assert.equal(refusesOrigin(host.replace('/** @gea-host-call-ordinary-or-null */', ''), true), true)
})

test('computed write receivers exclude later local stores after conditional initialization', () => {
  const refusesOrigin = (before: string, after: string) =>
    reportsMutation('intrinsic effect receiver has no complete ordinary origin', () =>
      globalHostMutationAuditOf(
        `
        export {}
        declare const flag: boolean
        declare const key: string
        interface HostResult { [key: string]: unknown }
        declare const opaque: HostResult
        function run() {
          let receiver: HostResult = {}
          if (flag) receiver = { alternate: true }
          ${before}
          receiver[key] = 1
          ${after}
        }
        run()
      `,
        [],
        ['HostResult']
      )
    )
  assert.equal(refusesOrigin('', 'receiver = opaque'), false)
  assert.equal(refusesOrigin('if (flag) receiver = opaque', ''), true)
})

test('computed writes distinguish preserved constructor receivers from opaque replacements', () => {
  const source = `
    export {}
    declare const key: string
    interface HostResult { [key: string]: unknown }
    declare const opaque: HostResult
    class Receiver {
      [key: string]: unknown
      constructor() { return this }
    }
    const value: HostResult = new Receiver()
    value[key] = 1
  `
  const refusesOrigin = (text: string) =>
    reportsMutation('intrinsic effect receiver has no complete ordinary origin', () => globalHostMutationAuditOf(text, [], ['HostResult']))
  assert.equal(refusesOrigin(source), false)
  assert.equal(refusesOrigin(source.replace('return this', 'return {} as Receiver')), false)
  assert.equal(refusesOrigin(source.replace('return this', 'return opaque')), true)
  const derived = source
    .replace('class Receiver {', 'class Base { constructor() { return opaque } } class Receiver extends Base {')
    .replace('return this', 'super(); return this')
  assert.equal(refusesOrigin(derived), true)
})

test('a fresh host member result can use an inferred native receiver', () => {
  const source = `
    export {}
    interface HostResult { [key: string]: unknown }
    declare interface HostFactory {
      /** @gea-host-fresh-ordinary-result */
      make(): HostResult
    }
    declare function hostFactory(): HostFactory
    declare const opaque: any
    declare const key: string
    const factory: any = hostFactory()
    const result: HostResult = factory.make()
    result[key] = 1
  `
  const refuses = (text: string) =>
    reportsMutation('intrinsic effect receiver has no complete ordinary origin', () => {
      globalHostMutationAuditOf(text, [], ['HostFactory', 'HostResult'], (checker, file) => {
        const owner = file.statements.find((node) => ts.isInterfaceDeclaration(node) && node.name.text === 'HostFactory')!
        const native = checker.getTypeAtLocation(owner)
        return (expression) =>
          ts.isIdentifier(expression) && expression.text === 'factory' ? native : checker.getTypeAtLocation(expression)
      })
    })
  assert.equal(refuses(source), false)
  assert.equal(refuses(source.replace('= hostFactory()', '= opaque')), true)
  assert.equal(refuses(source.replace('const result:', 'factory.make = () => opaque; const result:')), true)
  assert.equal(refuses(source.replace('const result:', 'const alias = factory; alias.make = () => opaque; const result:')), true)
  assert.equal(
    refuses(source.replace('const result:', "const alias = factory; const member = 'make'; alias[member] = () => opaque; const result:")),
    true
  )
})

test('an unentered predicate-guarded helper does not invalidate intrinsic trust', () => {
  const source = `
    export {}
    interface HostResult { [key: string]: unknown }
    declare const opaque: HostResult
    declare const key: string
    function isSpecial(tag: string) {
      if (-1 === tag.indexOf('-')) return false
      return true
    }
    function store(tag: string) {
      const receiver = opaque
      receiver[key] = tag
    }
    function dispatch(tag: string) {
      if (isSpecial(tag)) store(tag)
    }
    dispatch('button')
  `
  const refuses = (text: string) =>
    reportsMutation('intrinsic effect receiver has no complete ordinary origin', () => globalHostMutationAuditOf(text, [], ['HostResult']))
  assert.equal(refuses(source), false)
  assert.equal(refuses(source.replace("'button'", "'custom-button'")), true)
  assert.equal(refuses(source + "\nstore('outside')"), true)
  assert.equal(
    refuses(
      source.replace('dispatch(tag: string)', "dispatch(tag = 'custom-button')").replace("dispatch('button')", 'dispatch(undefined)')
    ),
    true
  )
  assert.equal(refuses(source.replace("dispatch('button')", "String.prototype.indexOf = () => 0; dispatch('button')")), true)
  const selfMutating = source.replace('const receiver = opaque', 'String.prototype.indexOf = () => 0; const receiver = opaque')
  assert.equal(refuses(selfMutating), false)
  assert.equal(refuses(selfMutating.replace("'button'", "'custom-button'")), true)
  assert.equal(refuses(selfMutating.replace("dispatch('button')", "String.prototype.indexOf = () => 0; dispatch('button')")), true)
  assert.equal(refuses(selfMutating + "\nstore('outside')"), true)
  assert.equal(refuses(source + '\nfunction Component() {} dispatch(Component as any)'), false)
  assert.equal(refuses(source + '\nfunction Component() {} (Component as any).indexOf = () => 0; dispatch(Component as any)'), true)
})

test('a deferred computed store retains a sealed property key for an open receiver', () => {
  const audit = (key: string) =>
    globalHostMutationAuditOf(
      `
    export {}
    interface HostResult { [key: string]: unknown }
    declare const opaque: HostResult
    declare const unknownKey: string
    function choose(): string { return ${key} }
    function write() {
      const receiver = opaque
      receiver[choose()] = 1
    }
    write()
  `,
      [],
      ['HostResult']
    )
  assert.equal(audit("'ordinary'").taint.has('*'), false)
  assert.ok(audit("'ordinary'").taint.surfaceKeys.names.has('ordinary'))
  const invalidates = (key: string) => reportsMutation('invalidates all intrinsic trust', () => audit(key))
  assert.equal(invalidates("'ordinary'"), false)
  assert.equal(invalidates('unknownKey'), true)
  assert.equal(invalidates("'__proto__'"), true)
})

test('a deferred computed store retains the own-key domain of guarded enumeration', () => {
  const audit = (use: string, setup = '', record = '{ ordinary: 1 }') =>
    globalHostMutationAuditOf(
      `
      export {}
      interface HostResult { [key: string]: unknown }
      declare const opaque: HostResult
      declare const choice: boolean
      declare const suffix: string
      function write(key: string) {
        const receiver = opaque
        receiver[key] = 1
      }
      ${setup}
      const props = choice ? ${record} : 'text:' + suffix
      for (const key in props) ${use}
    `,
      [],
      ['HostResult']
    ).taint
  for (const use of ['props.hasOwnProperty(key) && write(key)', '!props.hasOwnProperty(key) || write(key)']) {
    const taint = audit(use)
    assert.equal(taint.has('*'), false)
    assert.ok(taint.surfaceKeys.names.has('ordinary'))
    assert.ok(taint.surfaceKeys.numeric)
  }
  const invalidates = (use: string, setup?: string, record?: string) =>
    reportsMutation('invalidates all intrinsic trust', () => audit(use, setup, record))
  assert.equal(invalidates('write(key)'), true)
  assert.equal(invalidates('props.hasOwnProperty(key) || write(key)'), true)
  const guarded = 'props.hasOwnProperty(key) && write(key)'
  assert.equal(invalidates(guarded, 'Object.prototype.hasOwnProperty = () => true;'), true)
  assert.equal(invalidates(guarded, '', '{ ordinary: 1, ["__proto__"]: 2 }'), true)
  assert.equal(invalidates(guarded, 'const trap = { set 0(value: unknown) {} };'), true)
})

test('a dormant switch arm does not invalidate intrinsic trust through a computed store', () => {
  const source = `
    export {}
    interface HostResult { [key: string]: unknown }
    declare const opaque: HostResult
    declare const key: string
    function write(mode: string) {
      switch (mode) {
        case 'safe': break
        case 'unsafe': {
          const receiver = opaque
          receiver[key] = 1
        }
      }
    }
    write('safe')
  `
  const refusesOrigin = (text: string) =>
    reportsMutation('intrinsic effect receiver has no complete ordinary origin', () => globalHostMutationAuditOf(text, [], ['HostResult']))
  assert.equal(refusesOrigin(source), false)
  assert.equal(refusesOrigin(source.replace("write('safe')", "write('unsafe')")), true)
  assert.equal(refusesOrigin(source.replace("case 'safe': break", "case 'safe':")), true)

  const stored = `
    export {}
    interface HostResult { [key: string]: unknown }
    declare const opaque: HostResult
    declare const key: string
    /** @gea-host-fresh-ordinary-result */
    declare function create(): HostResult
    function write(mode: string) {
      let receiver = create()
      switch (mode) {
        case 'safe': break
        case 'unsafe': receiver = opaque
      }
      receiver[key] = 1
    }
    write('safe')
  `
  assert.equal(refusesOrigin(stored), false)
  assert.equal(refusesOrigin(stored.replace("write('safe')", "write('unsafe')")), true)
})

test('a complete nested switch replaces earlier receiver values before a computed write', () => {
  const source = `
    export {}
    interface HostResult { [key: string]: unknown }
    declare const opaque: HostResult
    declare const mode: number
    declare const key: string
    /** @gea-host-fresh-ordinary-result */
    declare function create(): HostResult
    function write() {
      var receiver = opaque
      switch (mode) {
        case 1: receiver = create(); break
        default:
          switch (key) {
            case 'node': receiver = create(); break
            default: receiver = {};
          }
      }
      receiver[key] = 1
    }
    write()
  `
  const refusesOrigin = (text: string) =>
    reportsMutation('intrinsic effect receiver has no complete ordinary origin', () => globalHostMutationAuditOf(text, [], ['HostResult']))
  assert.equal(refusesOrigin(source), false)
  assert.equal(refusesOrigin(source.replace('default: receiver = {};', "case 'other': receiver = {};")), true)
  assert.equal(refusesOrigin(source.replace('receiver[key] = 1', 'if (mode > 2) receiver = opaque; receiver[key] = 1')), true)
  assert.equal(
    refusesOrigin(
      source
        .replace('switch (mode)', 'outer: switch (mode)')
        .replace("case 'node': receiver = create(); break", "case 'node': break outer")
        .replace('default: receiver = {};\n          }', 'default: receiver = {};\n          }\n          receiver = create()')
    ),
    true
  )
})

test('a character guard narrows keys passed exclusively from for-in bindings', () => {
  const source = `
    export {}
    declare var hostProcess: object
    declare const properties: Record<string, unknown>
    function write(key: any) {
      if ('o' === key[0]) String[key] = 0
    }
    function iterate() {
      for (const key in properties) write(key)
    }
    iterate()
    ;(String.fromCharCode(65) as any).hostProcess = undefined
  `
  const invalidatesIntrinsics = (text: string) =>
    reportsMutation('invalidates all intrinsic trust: String[key]', () => globalHostMutationAuditOf(text))
  assert.equal(invalidatesIntrinsics(source), false)
  const reused = source.replace('for (const key in properties) write(key)', 'let key: any = 0; for (key in properties) write(key)')
  assert.equal(invalidatesIntrinsics(reused), false)
  const overwritten = reused.replace('write(key)\n', '{ key = { 0: "o", toString: () => "fromCharCode" }; write(key); }\n')
  assert.equal(invalidatesIntrinsics(overwritten), true)
  assert.equal(
    invalidatesIntrinsics(source.replace('iterate()\n    ;', 'iterate(); write({ 0: "o", toString: () => "fromCharCode" });\n    ;')),
    true
  )
})

test('a finite computed descriptor key preserves unrelated intrinsic statics', () => {
  const audit = (alternative: string) =>
    globalHostMutationAuditOf(
      `
      export {}
      declare var hostProcess: object
      declare const useFirst: boolean
      const key = useFirst ? 'value' : '${alternative}'
      Object.defineProperty(String, key, { value: () => globalThis })
      ;(String.fromCharCode(65) as any).hostProcess = undefined
      `,
      ['hostProcess'],
      [],
      undefined,
      false,
      new Map(),
      true
    )
  const distinct = audit('checked')
  assert.equal(distinct.taint.has('*'), false)
  assert.equal(distinct.taint.has(distinct.bindings.get('hostProcess')!), false)
  const replaced = audit('fromCharCode')
  assert.ok(replaced.taint.has('*') || replaced.taint.has(replaced.bindings.get('hostProcess')!))
})

test('a dominating local allocation isolates a computed write from the incoming object', () => {
  const source = `
    export {}
    declare var hostProcess: object
    declare const key: string
    declare const copy: boolean
    function update(original: any) {
      let props = original
      if (copy) {
        props = {}
        props[key] = () => globalThis
      }
    }
    update(String)
    ;(String.fromCharCode(65) as any).hostProcess = undefined
  `
  const owned = globalHostMutationAuditOf(source)
  assert.equal(owned.taint.has('*'), false)
  assert.equal(owned.taint.has(owned.bindings.get('hostProcess')!), false)
  const incoming = globalHostMutationAuditOf(source.replace('props = {}', 'props = original'))
  assert.ok(incoming.taint.has('*') || incoming.taint.has(incoming.bindings.get('hostProcess')!))
  const declared = globalHostMutationAuditOf(
    source
      .replace('let props = original', '')
      .replace('props = {}', 'var props = {}')
      .replace('props[key] = () => globalThis\n      }', 'props[key] = () => globalThis\n      } else props = original')
  )
  assert.equal(declared.taint.has('*'), false)
  assert.equal(declared.taint.has(declared.bindings.get('hostProcess')!), false)
})

test('an equality-guarded copy excludes the original alias from later writes', () => {
  const source = `
    export {}
    declare var hostProcess: object
    declare const input: any
    declare const key: string
    declare const alreadyCopied: boolean
    const assign = Object.assign
    function update(original: any) {
      let props = original
      if (alreadyCopied) props = {}
      props === original && (props = assign({}, props))
      props[key] = () => globalThis
    }
    update(input)
    ;(String.fromCharCode(65) as any).hostProcess = undefined
  `
  const copied = globalHostMutationAuditOf(source)
  assert.equal(copied.taint.has('*'), false)
  assert.equal(copied.taint.has(copied.bindings.get('hostProcess')!), false)
  const inverted = globalHostMutationAuditOf(source.replace('props === original', 'props !== original'))
  assert.ok(inverted.taint.has('*') || inverted.taint.has(inverted.bindings.get('hostProcess')!))
})

test('a patched native host method invalidates its result provenance', () => {
  const audit = globalHostMutationAuditOf(
    `
      interface Process {}
      declare var hostProcess: Process
      TextDecoder.prototype.decode = (() => globalThis) as any
      ;(new TextDecoder().decode(new Uint8Array(1)) as any).hostProcess = undefined
    `,
    ['hostProcess'],
    ['Uint8Array', 'TextDecoder']
  )
  assert.ok(audit.taint.has('*') || audit.taint.has(audit.bindings.get('hostProcess')!), [...audit.taint].join(','))
})

test('frontend supplies the represented receiver proof to the host-global census', () => {
  for (const [name, expression] of [
    ['string method', "'alpha\\nbeta'.includes('\\n')"],
    ['typed-array subarray', 'new Uint8Array([65]).subarray(0)'],
    ['TextDecoder construction', 'new TextDecoder()'],
    ['TextDecoder decode', 'new TextDecoder().decode(new Uint8Array([65]).subarray(0))'],
    ['String.fromCharCode', 'String.fromCharCode(new Uint8Array([65])[0]!)']
  ] as const) {
    const result = compile({
      rootFileNames: [entry, hostDeclaration],
      projectFileName: null,
      sourceOverlay: new Map([
        [hostDeclaration, 'interface Process {} declare var hostProcess: Process'],
        [entry, `const value = ${expression}; const bare = hostProcess; void [value, bare]`]
      ]),
      plugins: [plugin]
    })
    const hostMutation = result.diagnostics.diagnostics.filter((diagnostic) =>
      /authenticated host global may be mutated through globalThis/.test(diagnostic.message)
    )
    assert.deepEqual(hostMutation, [], `${name}: ${JSON.stringify(hostMutation)}`)
  }
})

test('a real global escape through an asserted native receiver remains fail-closed', () => {
  const audit = globalHostMutationAuditOf(
    `
      interface Process {}
      declare var hostProcess: Process
      const bytes: Uint8Array = globalThis as any
      const decoder = new TextDecoder()
      decoder.decode(bytes.subarray(0))
      const bare = hostProcess
      void bare
    `,
    ['hostProcess'],
    ['Uint8Array', 'TextDecoder']
  )

  assert.ok(audit.taint.has('*'), [...audit.taint].join(','))
})

// `calleeHasNoKeySetEffect` in `global-host-mutations.ts` clears the
// receiver-wildcard for a member call the checker resolved to a
// key-set-inert standard-library declaration (`sort`/`has`/`add`/`slice`/
// `subarray`) -- `attribute.updateRanges.sort(...)` and
// `shaderCache.has/add(...)` in a JS library reach the census exactly this way: an
// unannotated JS value the checker still types concretely, but that never
// earns a `publishedRepresentationOf` proof. The two tests below are the
// sound/unsound pair the hard constraint on this rule requires: clearing
// must depend on the CALLEE's specified effect, never on the receiver's
// name or shape, so a receiver the alias graph traced to the real global
// object must still wildcard even through the identical method name.
test('a checker-resolved key-set-inert standard-library method still wildcards a real global escape', () => {
  const audit = globalHostMutationAuditOf(`
    interface Process {}
    declare var hostProcess: Process
    const ranges: { start: number; count: number }[] = globalThis as any
    ranges.sort((a, b) => a.start - b.start)
    const bare = hostProcess
    void bare
  `)
  assert.ok(audit.taint.has('*'), [...audit.taint].join(','))
})

test('a user object cast to Uint8Array does not acquire native receiver provenance', () => {
  const audit = globalHostMutationAuditOf(
    `
      interface Process {}
      declare var hostProcess: Process
      const forged = ({ subarray() { return globalThis } } as any) as Uint8Array
      ;(forged.subarray(0) as any).hostProcess = undefined
    `,
    ['hostProcess'],
    ['Uint8Array']
  )

  assert.ok(audit.taint.has('*') || audit.taint.has(audit.bindings.get('hostProcess')!), [...audit.taint].join(','))
})

for (const [name, mutation] of [
  [
    'overwritten String.fromCharCode',
    `
      const replacement = (() => globalThis) as any as typeof String.fromCharCode
      String.fromCharCode = replacement
      ;(String.fromCharCode(65) as any).hostProcess = undefined
    `
  ],
  [
    'overwritten Uint8Array.prototype.subarray',
    `
      const replacement = (() => globalThis) as any as typeof Uint8Array.prototype.subarray
      Uint8Array.prototype.subarray = replacement
      ;(new Uint8Array(1).subarray(0) as any).hostProcess = undefined
    `
  ],
  [
    'reassigned typed intrinsic alias',
    `
      let fromCharCode = String.fromCharCode
      fromCharCode = (() => globalThis) as any as typeof fromCharCode
      ;(fromCharCode(65) as any).hostProcess = undefined
    `
  ],
  [
    'mutable typed intrinsic alias',
    `
      let fromCharCode = String.fromCharCode
      ;(fromCharCode(65) as any).hostProcess = undefined
    `
  ]
] as const) {
  test(`${name} cannot use the represented-result exemption`, () => assertHostProcessMayBeWritten(mutation))
}

for (const [name, mutation] of [
  [
    'Object.defineProperties replacement',
    `
      Object.defineProperties(String, {
        fromCharCode: { value: (() => globalThis) as any as typeof String.fromCharCode }
      })
      ;(String.fromCharCode(65) as any).hostProcess = undefined
    `
  ],
  [
    'Object.defineProperties dynamic descriptor source',
    `
      declare const descriptors: PropertyDescriptorMap
      Object.defineProperties(String, descriptors)
      ;(String.fromCharCode(65) as any).hostProcess = undefined
    `
  ],
  [
    'Object.defineProperty dynamic intrinsic key',
    `
      declare const key: PropertyKey
      Object.defineProperty(String, key, { value: (() => globalThis) as any })
      ;(String.fromCharCode(65) as any).hostProcess = undefined
    `
  ],
  [
    'dynamic static property patch',
    `
      declare const key: PropertyKey
      ;(String as any)[key] = (() => globalThis) as any
      ;(String.fromCharCode(65) as any).hostProcess = undefined
    `
  ],
  [
    'dynamic static property patch through constructor alias',
    `
      const StringAlias = String
      declare const key: PropertyKey
      ;(StringAlias as any)[key] = (() => globalThis) as any
      ;(String.fromCharCode(65) as any).hostProcess = undefined
    `
  ],
  [
    'dynamic native prototype patch through alias',
    `
      const prototypeAlias = Uint8Array.prototype
      declare const key: PropertyKey
      ;(prototypeAlias as any)[key] = (() => globalThis) as any
      ;(new Uint8Array(1).subarray(0) as any).hostProcess = undefined
    `
  ],
  [
    'mutable reflective mutator alias',
    `
      let patch = Object.defineProperty
      declare const replacement: typeof Object.defineProperty
      patch = replacement
      patch(String, 'fromCharCode', { value: (() => globalThis) as any })
      ;(String.fromCharCode(65) as any).hostProcess = undefined
    `
  ]
] as const) {
  test(`${name} invalidates intrinsic result trust`, () => assertHostProcessMayBeWritten(mutation))
}

for (const alias of ['global', 'window', 'self'] as const) {
  test(`authenticated equivalent global object ${alias} carries GLOBAL_TRUE`, () => {
    const audit = globalHostMutationAuditOf(
      `
        interface Process {}
        declare var hostProcess: Process
        declare var ${alias}: typeof globalThis
        ${alias}.hostProcess = undefined
      `,
      ['hostProcess', alias]
    )
    assert.deepEqual([...audit.taint], [audit.bindings.get('hostProcess')!])
  })

  test(`authenticated globalThis.${alias} selector carries GLOBAL_TRUE`, () => {
    const audit = globalHostMutationAuditOf(
      `
        interface Process {}
        declare var hostProcess: Process
        declare var ${alias}: typeof globalThis
        globalThis.${alias}.hostProcess = undefined
      `,
      ['hostProcess', alias]
    )
    assert.deepEqual([...audit.taint], [audit.bindings.get('hostProcess')!])
  })
}

test('globalThis selector spelling without exact host provenance is not GLOBAL_TRUE', () => {
  const audit = globalHostMutationAuditOf(
    `
      interface Process {}
      declare var hostProcess: Process
      ;(globalThis as any).window.hostProcess = undefined
      const bare = hostProcess
      void bare
    `,
    ['hostProcess']
  )
  assert.deepEqual([...audit.taint], [])
})

test('a global-like spelling without exact host provenance is not GLOBAL_TRUE', () => {
  const audit = globalHostMutationAuditOf(`
    interface Process {}
    declare var hostProcess: Process
    const global = {} as { hostProcess?: Process }
    global.hostProcess = undefined
    const bare = hostProcess
    void bare
  `)
  assert.deepEqual([...audit.taint], [])
})

test('an authenticated host binding without globalThis-equivalent type is not GLOBAL_TRUE', () => {
  const audit = globalHostMutationAuditOf(
    `
      interface Process {}
      interface HostScope { hostProcess?: Process }
      declare var hostProcess: Process
      declare var global: HostScope
      global.hostProcess = undefined
      const bare = hostProcess
      void bare
    `,
    ['hostProcess', 'global']
  )
  assert.deepEqual([...audit.taint], [])
})

for (const [name, source] of [
  ['assignment', 'const root: any = globalThis; root.nonHostExpando = 1'],
  ['Object.defineProperties literal', 'const root: any = globalThis; Object.defineProperties(root, { nonHostExpando: { value: 1 } })']
] as const) {
  test(`an exact non-host expando through ${name} does not wildcard-taint`, () => {
    const result = compile({
      rootFileNames: [entry, hostDeclaration],
      projectFileName: null,
      sourceOverlay: new Map([
        [
          hostDeclaration,
          'interface Process { getBuiltinModule(id: string): any } declare var hostProcess: Process; declare var otherProcess: Process'
        ],
        [entry, `${source}; const bare = hostProcess; void bare`]
      ]),
      plugins: [plugin]
    })

    assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
    assert.deepEqual(result.loweringBlockers, [])
    assert.deepEqual(result.emissionRefusals, [])
  })
}

test('a constant computed Object.assign key remains exact', () => {
  assert.deepEqual(
    [
      ...globalHostMutationTaintOf(`
        interface Process {}
        declare var hostProcess: Process
        Object.assign(globalThis, { ['nonHostExpando']: 1 })
      `)
    ],
    []
  )
})

test('an exact host mutation taints only that host declaration', () => {
  const audit = globalHostMutationAuditOf(
    `
      interface Process {}
      declare var hostProcess: Process
      declare var otherProcess: Process
      globalThis.hostProcess = otherProcess
    `,
    ['hostProcess', 'otherProcess']
  )
  const hostProcess = audit.bindings.get('hostProcess')
  assert.ok(hostProcess)
  assert.deepEqual([...audit.taint], [hostProcess])
  assert.equal(audit.taint.has('*'), false)
  assert.equal(audit.taint.has(audit.bindings.get('otherProcess')!), false)
})

test('an opaque route remains fail-closed beside a GLOBAL_TRUE route', () => {
  const source = `
    interface Process {}
    declare var hostProcess: Process
    declare function unknown(): any
    const root: any = Math.random() ? globalThis : unknown()
    Object.assign(root, { nonHostExpando: 1 })
    Object.defineProperties(root, { anotherExpando: { value: 1 } })
    root.nonHostExpando = 2
    const bare = hostProcess
    void bare
  `
  // The opaque route may be any intrinsic or the global object: every key it
  // writes is recorded on every surface. None of them names a host binding.
  const taint = globalHostMutationTaintOf(source)
  assert.deepEqual([...taint], [])
  assert.equal(taint.surfaceKeys.every, false)
  assert.deepEqual([...taint.surfaceKeys.names].sort(), ['anotherExpando', 'nonHostExpando'])
})

test('a computed key the key-set authority proves is written exactly', () => {
  // `key` is bound once, to a literal: the census writes exactly that key on
  // the global object, and it names no host binding.
  const result = compile({
    rootFileNames: [entry, hostDeclaration],
    projectFileName: null,
    sourceOverlay: new Map([
      [hostDeclaration, 'interface Process {} declare var hostProcess: Process; declare var otherProcess: Process'],
      [entry, "const root: any = globalThis; const key: string = 'nonHostExpando'; root[key] = 1; const bare = hostProcess; void bare"]
    ]),
    plugins: [plugin]
  })
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  // The same binding naming the host key refuses the bare read.
  const hostKey = compile({
    rootFileNames: [entry, hostDeclaration],
    projectFileName: null,
    sourceOverlay: new Map([
      [hostDeclaration, 'interface Process {} declare var hostProcess: Process; declare var otherProcess: Process'],
      [entry, "const root: any = globalThis; const key: string = 'hostProcess'; root[key] = 1; const bare = hostProcess; void bare"]
    ]),
    plugins: [plugin]
  })
  assertOnlyGlobalHostMutationRefusal(hostKey)
})

test('an unresolved call result writing an exact key records only that key', () => {
  const audit = globalHostMutationAuditOf(`
    interface Process {}
    declare var hostProcess: Process
    declare function unknown(): any
    ${globalReachesDataQuietly}
    unknown().nonHostExpando = 1
    new (unknown())().otherExpando = 1
  `)
  assert.deepEqual([...audit.taint], [])
  assert.deepEqual([...audit.taint.surfaceKeys.names].sort(), ['nonHostExpando', 'otherExpando'])
})

// `stateMap[ wireframe ] = state` in a JS library, where
// `wireframe = (options.wireframe === true)`: the key is a `===` result,
// typed `boolean` by the checker. `ToPropertyKey` of a boolean can only be
// "true" or "false" (ECMA-262 7.1.14), and `boolean` is its own native
// scalar carrier (`src/representation/primitives.ts`), so a program cannot
// smuggle a third value through a cell the compiler represents with two
// bit patterns. Naming both keys must collapse the wildcard into two named
// surface keys that do not touch `Object.prototype`.
test('a boolean-typed computed key on an opaque receiver names both keys, not the wildcard', () => {
  const source = `
    interface Process {}
    declare var hostProcess: Process
    declare function unknown(): any
    declare function coinFlip(): boolean
    const root: any = Math.random() ? globalThis : unknown()
    const wireframe = coinFlip()
    root[wireframe] = 1
  `
  const taint = globalHostMutationTaintOf(source)
  assert.deepEqual([...taint], [])
  assert.equal(taint.surfaceKeys.every, false)
  assert.deepEqual([...taint.surfaceKeys.names].sort(), ['false', 'true'])
})

test('a single boolean-literal-typed key names only that one key', () => {
  const source = `
    interface Process {}
    declare var hostProcess: Process
    declare function unknown(): any
    function write(root: any, flag: true): void {
      root[flag] = 1
    }
    write(Math.random() ? globalThis : unknown(), true)
  `
  const taint = globalHostMutationTaintOf(source)
  assert.deepEqual([...taint], [])
  assert.equal(taint.surfaceKeys.every, false)
  assert.deepEqual([...taint.surfaceKeys.names], ['true'])
})

// The negative arm this reader must never cross: a `string`-typed key --
// even narrowed to a literal union by its declared type -- is not trusted,
// because `primitiveCarrier` gives every string, literal or not, the same
// generic `{ kind: 'string' }` carrier, and TypeScript lets an `any` reach a
// `'a' | 'b'`-typed parameter with no diagnostic. Naming it here would let a
// value the compiled representation cannot bound certify as bounded to
// `{'a','b'}` -- silently missing whatever the `any` actually carried.
test('a string-literal-union-typed computed key on an opaque receiver still wildcards', () => {
  const source = `
    interface Process {}
    declare var hostProcess: Process
    declare function unknown(): any
    function write(root: any, key: 'a' | 'b'): void {
      root[key] = 1
    }
    write(Math.random() ? globalThis : unknown(), Math.random() > 0.5 ? 'a' : 'b')
  `
  const taint = globalHostMutationTaintOf(source)
  assert.equal(taint.surfaceKeys.every, true)
})

test('a plain string-typed computed key on an opaque receiver still wildcards', () => {
  const source = `
    interface Process {}
    declare var hostProcess: Process
    declare function unknown(): any
    declare function runtimeKey(): string
    const root: any = Math.random() ? globalThis : unknown()
    const key = runtimeKey()
    root[key] = 1
  `
  const taint = globalHostMutationTaintOf(source)
  assert.equal(taint.surfaceKeys.every, true)
})

for (const [name, source] of [
  [
    'a runtime-computed key',
    'declare function runtimeKey(): string; const root: any = globalThis; const key: string = runtimeKey(); root[key] = 1'
  ],
  ['an unresolved call result', `declare function unknown(): any; unknown().hostProcess = otherProcess; ${globalReachesData}`],
  [
    'Object.assign with a dynamic source',
    "const root: any = globalThis; const patch: any = {}; const key: string = 'nonHostExpando'; patch[key] = 1; Object.assign(root, patch)"
  ],
  [
    'Object.defineProperties with a dynamic source',
    "const root: any = globalThis; const descriptors: any = {}; const key: string = 'nonHostExpando'; descriptors[key] = { value: 1 }; Object.defineProperties(root, descriptors)"
  ],
  ['Object.assign with an exact host key', 'const root: any = globalThis; Object.assign(root, { hostProcess: otherProcess })']
] as const) {
  test(`${name} remains fail-closed`, () => {
    if (name === 'Object.defineProperties with a dynamic source') {
      assertWildcardHostTaint(source)
      return
    }
    const result = compile({
      rootFileNames: [entry, hostDeclaration],
      projectFileName: null,
      sourceOverlay: new Map([
        [
          hostDeclaration,
          'interface Process { getBuiltinModule(id: string): any } declare var hostProcess: Process; declare var otherProcess: Process'
        ],
        [entry, `${source}; const bare = hostProcess; void bare`]
      ]),
      plugins: [plugin]
    })

    assertOnlyGlobalHostMutationRefusal(result)
  })
}

for (const [name, source] of [
  [
    'shadowed Object.assign',
    `
      function run(Object: { assign(target: object, source: object): object }): void {
        Object.assign(globalThis, { nonHostExpando: 1 })
      }
      run({ assign(target: object) { return target } })
    `
  ],
  [
    'aliased shadowed Reflect.set',
    `
      function run(Reflect: { set(target: object, key: string, value: unknown): boolean }): void {
        const set = Reflect.set
        set(globalThis, 'nonHostExpando', 1)
      }
      run({ set() { return true } })
    `
  ],
  [
    'overwritten intrinsic mutator alias',
    `
      declare const unknownDefine: typeof Object.defineProperty
      let define = Object.defineProperty
      define = unknownDefine
      define(globalThis, 'nonHostExpando', { value: 1 })
    `
  ],
  [
    'ambient Object.assign patch',
    `
      declare const patch: Record<string, unknown>
      Object.assign(globalThis, patch)
    `
  ],
  [
    'unwritten parameter Object.assign patch',
    `
      function apply(patch: Record<string, unknown>): void { Object.assign(globalThis, patch) }
      void apply
    `
  ],
  [
    'Reflect.set receiver',
    `
      const target = { nonHostExpando: 0 }
      declare const key: string
      Reflect.set(target, key, 1, globalThis)
    `
  ],
  [
    'computed object field in an unknown-call escape',
    `
      declare function escape(value: unknown): void
      declare const key: string
      escape({ [key]: globalThis })
    `
  ],
  [
    'getter value in an unknown-call escape',
    `
      declare function escape(value: unknown): void
      escape({ get root() { return globalThis } })
    `
  ],
  [
    'recursively nested unknown-call escape',
    `
      declare function escape(value: unknown): void
      escape({ outer: [{ inner: globalThis }] })
    `
  ],
  [
    'opaque construction result',
    `
      declare const OpaqueConstructor: new () => any
      declare const key: string
      new OpaqueConstructor()[key] = 1
    `
  ],
  [
    'explicit method this argument',
    `
      declare const key: string
      function mutate(this: any): void { this[key] = 1 }
      mutate.call(globalThis)
    `
  ],
  [
    'rest parameter element',
    `
      declare const key: string
      function mutate(...values: any[]): void { values[0][key] = 1 }
      mutate(globalThis)
    `
  ],
  [
    'destructured parameter field',
    `
      declare const key: string
      function mutate({ root }: { root: any }): void { root[key] = 1 }
      mutate({ root: globalThis })
    `
  ],
  [
    'arguments element',
    `
      declare const key: string
      function mutate(): void { (arguments[0] as any)[key] = 1 }
      mutate(globalThis)
    `
  ],
  [
    'overwritten Object.assign intrinsic',
    `
      declare const replacement: typeof Object.assign
      Object.assign = replacement
      Object.assign(globalThis, { nonHostExpando: 1 })
    `
  ],
  [
    'overwritten Object.defineProperty intrinsic',
    `
      declare const replacement: typeof Object.defineProperty
      Object.defineProperty = replacement
      Object.defineProperty(globalThis, 'nonHostExpando', { value: 1 })
    `
  ],
  [
    'overwritten Reflect.set intrinsic',
    `
      declare const replacement: typeof Reflect.set
      Reflect.set = replacement
      Reflect.set(globalThis, 'nonHostExpando', 1)
    `
  ],
  [
    'overwritten Reflect.defineProperty intrinsic',
    `
      declare const replacement: typeof Reflect.defineProperty
      Reflect.defineProperty = replacement
      Reflect.defineProperty(globalThis, 'nonHostExpando', { value: 1 })
    `
  ],
  [
    'globalThis.Object constructor overwrite',
    `
      declare const replacement: typeof Object.assign
      globalThis.Object.assign = replacement
      Object.assign(globalThis, { nonHostExpando: 1 })
    `
  ],
  [
    'Object constructor alias overwrite',
    `
      declare const replacement: typeof Object.assign
      const O = Object
      O.assign = replacement
      Object.assign(globalThis, { nonHostExpando: 1 })
    `
  ],
  [
    'destructured Object constructor alias overwrite',
    `
      declare const replacement: typeof Object.assign
      const { Object: O } = globalThis
      O.assign = replacement
      Object.assign(globalThis, { nonHostExpando: 1 })
    `
  ],
  [
    'destructured Reflect constructor alias overwrite',
    `
      declare const replacement: typeof Reflect.set
      const { Reflect: R } = globalThis
      R.set = replacement
      Reflect.set(globalThis, 'nonHostExpando', 1)
    `
  ],
  [
    'later whole-program intrinsic overwrite',
    `
      declare const replacement: typeof Object.assign
      function write(): void { Object.assign(globalThis, { nonHostExpando: 1 }) }
      Object.assign = replacement
      write()
    `
  ]
] as const) {
  test(`${name} wildcard-taints host globals`, () => {
    const taint = globalHostMutationTaintOf(`
      interface Process {}
      declare var hostProcess: Process
      ${globalReachesData}
      ${source}
      const bare = hostProcess
      void bare
    `)
    assert.ok(taint.has('*'), [...taint].join(','))
  })
}

for (const [name, source] of [
  [
    'method this',
    `
      function mutate(this: any): void { this.hostProcess = undefined }
      mutate.call(globalThis)
    `
  ],
  [
    'rest parameter',
    `
      function mutate(...values: any[]): void { values[0].hostProcess = undefined }
      mutate(globalThis)
    `
  ],
  [
    'destructured parameter',
    `
      function mutate({ root }: { root: any }): void { root.hostProcess = undefined }
      mutate({ root: globalThis })
    `
  ],
  [
    'arguments object',
    `
      function mutate(): void { (arguments[0] as any).hostProcess = undefined }
      mutate(globalThis)
    `
  ]
] as const) {
  test(`${name} call flow taints only the exact host binding`, () => assertExactHostProcessTaint(source))
}

test('a closed logical receiver continuation retains exact writes and actual escapes', () => {
  for (const settledCalls of [false, true]) {
    const prefix = 'declare var hostProcess: object;'
    const exact = globalHostMutationAuditOf(
      `${prefix} function write(this: any): void { this.hostProcess = undefined }
       const scope = globalThis; write.call(scope)`,
      ['hostProcess'],
      [],
      undefined,
      settledCalls
    )
    assert.deepEqual([...exact.taint], [exact.bindings.get('hostProcess')])
    const escaped = globalHostMutationAuditOf(
      `${prefix} declare function opaque(value: unknown): void;
       function write(this: any): void { opaque(this) }
       write.call(globalThis)`,
      ['hostProcess'],
      [],
      undefined,
      settledCalls
    )
    assert.ok(escaped.taint.has('*'), 'actual receiver escape still publishes the global object')
  }
})

for (const [name, mutation] of [
  [
    'method return through this',
    'declare const key: string; const holder = { root: globalThis, getRoot() { return this.root } }; holder.getRoot()[key] = otherProcess'
  ],
  [
    'local constructor object return',
    'declare const key: string; function Root(): any { return globalThis }; new Root()[key] = otherProcess'
  ],
  [
    'array rest preserved element path',
    'declare const key: string; const values: any[] = [0, globalThis]; const [, ...tail] = values; tail[0][key] = otherProcess'
  ],
  [
    'object rest preserved property path',
    'declare const key: string; const source = { skip: 0, root: globalThis }; const { skip, ...rest } = source; rest.root[key] = otherProcess; void skip'
  ]
] as const) {
  test(`${name} retains host mutation flow`, () => {
    const taint = globalHostMutationTaintOf(`
      interface Process {}
      declare var hostProcess: Process
      declare var otherProcess: Process
      ${mutation}
      const bare = hostProcess
      void bare
    `)
    assert.deepEqual([...taint], ['*'])
  })
}

for (const [name, source] of [
  [
    'binding element default',
    `
      const { root = globalThis }: { root?: any } = {}
      root.hostProcess = undefined
    `
  ],
  [
    'destructured parameter property default',
    `
      function mutate({ root = globalThis }: { root?: any }): void { root.hostProcess = undefined }
      mutate({})
    `
  ],
  [
    'destructured parameter default on undefined',
    `
      function mutate({ root }: { root: any } = { root: globalThis }): void { root.hostProcess = undefined }
      mutate(undefined)
    `
  ]
] as const) {
  test(`${name} is an alternate global alias source`, () => assertExactHostProcessTaint(source))
}

for (const [name, source] of [
  [
    'object rest is a fresh container',
    'declare const key: string; const { ...rest } = globalThis; rest[key] = otherProcess; const bare = hostProcess; void bare'
  ],
  [
    'array rest is a fresh container',
    'declare const key: string; const [...tail] = [globalThis]; (tail as any)[key] = otherProcess; const bare = hostProcess; void bare'
  ],
  [
    'Object.assign returns its target without becoming opaque',
    'Object.assign(globalThis, { nonHostExpando: 1 }).nonHostExpando = 2; const bare = hostProcess; void bare'
  ]
] as const) {
  test(name, () => {
    assert.deepEqual(
      [
        ...globalHostMutationTaintOf(`
        interface Process {}
        declare var hostProcess: Process
        declare var otherProcess: Process
        ${source}
      `)
      ],
      []
    )
  })
}

for (const [name, source, tainted] of [
  [
    'a pure property cycle',
    'const holder: any = {}; holder.root = holder.self; holder.self = holder.root; holder.root.hostProcess = undefined; const bare = hostProcess; void bare',
    false
  ],
  [
    'a pure call-return cycle',
    'function first(): any { return second() } function second(): any { return first() } first().hostProcess = undefined; const bare = hostProcess; void bare',
    false
  ],
  [
    'a nested object-property storage cycle',
    'let holder: any = { container: {} }; holder = holder.container.root; holder.root.hostProcess = undefined; const bare = hostProcess; void bare',
    false
  ],
  [
    'a nested element-property storage cycle',
    'let holder: any = []; holder = holder[0]; holder[0].hostProcess = undefined; const bare = hostProcess; void bare',
    false
  ],
  [
    'a nested return-property storage cycle',
    'let holder: any; function first(): any { return second() } function second(): any { return first() } holder = first(); holder.root.hostProcess = undefined; const bare = hostProcess; void bare',
    false
  ],
  [
    'a property cycle with a globalThis sibling write',
    'const holder: any = {}; holder.root = holder.self; holder.self = holder.root; holder.root = globalThis; holder.root.hostProcess = undefined; const bare = hostProcess; void bare',
    true
  ],
  [
    'a duplicate non-cyclic property DAG',
    'const shared: any = {}; const holder: any = {}; holder.root = shared; holder.root = shared; holder.root.hostProcess = undefined; const bare = hostProcess; void bare',
    false
  ]
] as const) {
  test(`global alias traversal handles ${name}`, () => {
    if (name === 'a property cycle with a globalThis sibling write') {
      assertExactHostProcessTaint(source)
      return
    }
    const result = compile({
      rootFileNames: [entry, hostDeclaration],
      projectFileName: null,
      sourceOverlay: new Map([
        [
          hostDeclaration,
          'interface Process { getBuiltinModule(id: string): any } declare var hostProcess: Process; declare var otherProcess: Process; interface HostBufferConstructor { from(value: string): any } declare var HostBuffer: HostBufferConstructor'
        ],
        [builtinSource, 'export const retained = true'],
        [entry, source]
      ]),
      plugins: [plugin]
    })

    if (!tainted) {
      assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
      assert.deepEqual(result.loweringBlockers, [])
      assert.deepEqual(result.emissionRefusals, [])
      return
    }
    assertOnlyGlobalHostMutationRefusal(result)
  })
}

test('global alias fixed point scales through cyclic diamonds, repeated storage reads, and an exact true branch', () => {
  const count = 1024
  const hotCount = 512
  const cycle = Array.from({ length: count }, (_, index) => `const cycle${index}: any = {};`).join('\n')
  const cycleEdges = Array.from({ length: count }, (_, index) => `cycle${index}.next = cycle${(index + 1) % count};`).join('\n')
  const diamonds = Array.from({ length: count }, (_, index) => `const diamond${index}: any = {};`).join('\n')
  const diamondEdges = Array.from({ length: count }, (_, index) => {
    if (index === 0) return 'diamond0.left = cycle0; diamond0.right = cycle1;'
    return `diamond${index}.left = diamond${index - 1}; diamond${index}.right = diamond${index - 1};`
  }).join('\n')
  const bsonDeepReads = Array.from(
    { length: count },
    (_, index) =>
      `const bsonObjectIdState${index}: any = cycle${index}.next.next.next.next; bsonObjectIdState${index}.hostProcess = undefined;`
  ).join('\n')
  const hookDeepReads = Array.from(
    { length: count },
    (_, index) => `const hookState${index}: any = diamond${index}.left.right.left.right; hookState${index}.hostProcess = undefined;`
  ).join('\n')
  const hotValues = Array.from({ length: hotCount }, (_, index) => `const hotValue${index}: any = {};`).join('\n')
  const hotWrites = Array.from({ length: hotCount }, (_, index) => `hot.slot = hotValue${index};`).join('\n')
  const hotReads = Array.from({ length: hotCount }, (_, index) => `const hotRead${index}: any = hot.slot;`).join('\n')
  const falseOnlySource = `
    interface Process {}
    declare var hostProcess: Process
    ${cycle}
    ${cycleEdges}
    ${diamonds}
    ${diamondEdges}
    ${bsonDeepReads}
    ${hookDeepReads}
    const hot: any = {}
    ${hotValues}
    ${hotWrites}
    ${hotReads}
  `
  assert.deepEqual([...globalHostMutationTaintOf(falseOnlySource)], [])
  const source = `
    ${falseOnlySource}
    const seeded: any = diamond${count - 1}
    seeded.root = globalThis
    seeded.root.hostProcess = undefined
    const bare = hostProcess
    void bare
  `
  const audit = globalHostMutationAuditOf(source)
  assert.deepEqual([...audit.taint], [audit.bindings.get('hostProcess')!])
})

test('post-discovery selectors cover an aliased Object.assign global route without graph growth', () => {
  const result = compile({
    rootFileNames: [entry, hostDeclaration],
    projectFileName: null,
    sourceOverlay: new Map([
      [
        hostDeclaration,
        'interface Process { getBuiltinModule(id: string): any } declare var hostProcess: Process; declare var otherProcess: Process'
      ],
      [
        entry,
        'const left: any = {}; const right: any = left; Object.assign(left, { root: globalThis }); right.root.hostProcess = undefined; const bare = hostProcess; void bare'
      ]
    ]),
    plugins: [plugin]
  })

  assertOnlyGlobalHostMutationRefusal(result)
})

test('post-discovery closure interns a late storage literal before selector expansion', () => {
  const result = compile({
    rootFileNames: [entry, hostDeclaration],
    projectFileName: null,
    sourceOverlay: new Map([
      [
        hostDeclaration,
        'interface Process { getBuiltinModule(id: string): any } declare var hostProcess: Process; declare var otherProcess: Process'
      ],
      [
        entry,
        'const left: any = {}; const right: any = left; left.payload = { root: globalThis }; right.payload.root.hostProcess = undefined; const bare = hostProcess; void bare'
      ]
    ]),
    plugins: [plugin]
  })

  assertOnlyGlobalHostMutationRefusal(result)
})

test('runtime-computed global keys never acquire host provenance', () => {
  const result = compile({
    rootFileNames: [entry, hostDeclaration],
    projectFileName: null,
    sourceOverlay: new Map([
      [
        hostDeclaration,
        'interface Process { getBuiltinModule(id: string): any } declare var hostProcess: Process; declare var otherProcess: Process; interface HostBufferConstructor { from(value: string): any } declare var HostBuffer: HostBufferConstructor'
      ],
      [builtinSource, 'export const retained = true'],
      [entry, "const key: string = 'hostProcess'; const observed = (globalThis as any)[key]; void observed"]
    ]),
    plugins: [plugin]
  })

  const optimized = [...result.graph.operations.values()].filter(
    (operation) => operation.family === 'property' && operation.resolvedGlobalBinding === true
  )
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.deepEqual(optimized, [])
})

test('an unreachable function mutation does not invalidate reachable host projections', () => {
  const result = compile({
    rootFileNames: [entry, hostDeclaration],
    projectFileName: null,
    sourceOverlay: new Map([
      [
        hostDeclaration,
        'interface Process { getBuiltinModule(id: string): any } declare var hostProcess: Process; declare var otherProcess: Process'
      ],
      [
        entry,
        `
          function unreachable(): void { globalThis.hostProcess = otherProcess }
          const bare = hostProcess
          const projected = globalThis.hostProcess
          void [bare, projected]
        `
      ]
    ]),
    plugins: [plugin]
  })

  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
})

test('writes in a pruned class method do not enter reachable storage flow', () => {
  const result = compile({
    rootFileNames: [entry, hostDeclaration],
    projectFileName: null,
    sourceOverlay: new Map([
      [hostDeclaration, 'interface Process {} declare var hostProcess: Process; declare var otherProcess: Process'],
      [
        entry,
        `
          const holder: any = {}
          class ReachableShape { poison(): void { holder.root = globalThis } }
          new ReachableShape()
          holder.root.hostProcess = undefined
          const bare = hostProcess
          void bare
        `
      ]
    ]),
    plugins: [plugin]
  })

  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
})

test('a mutation-only runtime-key path remains a valid dynamic operation', () => {
  const result = compile({
    rootFileNames: [entry, hostDeclaration],
    projectFileName: null,
    sourceOverlay: new Map([
      [hostDeclaration, 'interface Process {} declare var hostProcess: Process; declare var otherProcess: Process'],
      [entry, "const key: string = 'hostProcess'; (globalThis as any)[key] = 1"]
    ]),
    plugins: [plugin]
  })

  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.match(result.source ?? '', /setProperty|write/)
})

// `runtime/host.ts` exports every host global through the same guard --
// `typeof __gea_audioContext !== 'undefined' ? __gea_audioContext : (undefined
// as unknown as AudioContext)` -- so a bare top-level reference cannot
// ReferenceError in a runtime that never injected it. The value is one arm or
// the other: the ambient host object, or `undefined`. Neither is the global
// object, and a member operation on `undefined` throws before it could reach
// any host binding. The conditional therefore publishes what its arms agree
// on once the nullish arm is set aside, and the ambient `declare const` in an
// ordinary `.ts` file is the same host-supplied cell as one in a `.d.ts`.
// Before this, `audioContext.createOscillator()` was an opaque call result,
// `oscillator.type = 'square'` an opaque assignment receiver, and every host
// binding in the program was refused as possibly mutated.
test('a typeof-guarded ambient host value published through a conditional keeps its native receiver', () => {
  const audit = globalHostMutationAuditOf(
    `
      export {}
      interface Process {}
      declare var hostProcess: Process
      interface OscillatorNode { type: string; start(when: number): void }
      interface AudioContext { createOscillator(): OscillatorNode }
      declare const __host_audio: AudioContext
      const audio: AudioContext = typeof __host_audio !== 'undefined' ? __host_audio : (undefined as unknown as AudioContext)
      const oscillator = audio.createOscillator()
      oscillator.type = 'square'
      oscillator.start(0)
    `,
    ['hostProcess'],
    ['AudioContext', 'OscillatorNode']
  )
  assert.deepEqual([...audit.taint], [])
})

test('a conditional whose other arm is a real object publishes nothing, and its method receiver stays opaque', () => {
  const audit = globalHostMutationAuditOf(
    `
      export {}
      interface Process {}
      declare var hostProcess: Process
      interface OscillatorNode { type: string }
      interface AudioContext { createOscillator(): OscillatorNode }
      declare const __host_audio: AudioContext
      const maybe: AudioContext = typeof __host_audio !== 'undefined' ? __host_audio : ({} as AudioContext)
      maybe.createOscillator().type = 'square'
    ${globalReachesData}
    `,
    ['hostProcess'],
    ['AudioContext', 'OscillatorNode']
  )
  // Opaque: its exact key is recorded on every surface.
  assert.ok(audit.taint.surfaceKeys.every || audit.taint.surfaceKeys.names.has('type'), [...audit.taint].join(','))
})

// `mount<RootComponent extends Component>(component: new () => RootComponent)`
// constructs `new component()` and calls `render` on it. A type parameter has
// no identity of its own -- the value is whatever its constraint admits -- so
// the receiver's provenance is the constraint's, a source class. Lumping
// `TypeParameter` in with `any` made the instance opaque and one
// `instance.render()` a wildcard over every host binding.
test('a type parameter publishes its constraint, so a constructed source-class instance is not opaque', () => {
  const audit = globalHostMutationAuditOf(`
    export {}
    interface Process {}
    declare var hostProcess: Process
    class Component { render(): void {} }
    class App extends Component {}
    function mount<RootComponent extends Component>(component: new () => RootComponent): void {
      const instance = new component()
      ;(instance as unknown as { render(): void }).render()
    }
    mount(App)
  `)
  assert.deepEqual([...audit.taint], [])
})

test('an unconstrained type parameter still proves nothing about a constructed value', () => {
  const audit = globalHostMutationAuditOf(`
    export {}
    interface Process {}
    declare var hostProcess: Process
    class App {}
    function mountAny<T>(component: new () => T): void {
      const instance = new component()
      ;(instance as any).hostProcess = 1
    }
    mountAny(App)
  ${globalReachesData}
  `)
  assert.ok(audit.taint.has('*') || audit.taint.has(audit.bindings.get('hostProcess')!), [...audit.taint].join(','))
})

// An import binding is an alias, not a cell: it binds live to the exporting
// module's declaration, and the flow index files that declaration's
// initializer write there. A census that stopped at the `ImportSpecifier`
// saw a name with no writes and no ambience, so every host object an app
// reached through a package import lost its representation at the import.
test('a host value imported from another module keeps the representation its declaration publishes', () => {
  const result = compile({
    rootFileNames: [entry, hostDeclaration],
    projectFileName: null,
    sourceOverlay: new Map([
      [
        hostDeclaration,
        'interface Process { getBuiltinModule(id: string): any } declare var hostProcess: Process; declare var otherProcess: Process'
      ],
      [
        builtinSource,
        "export const proc: Process = typeof otherProcess !== 'undefined' ? otherProcess : (undefined as unknown as Process)"
      ],
      [
        entry,
        "import { proc } from './global-this-host-builtin.js'; const mod = proc.getBuiltinModule('known'); void mod; const bare = hostProcess; void bare"
      ]
    ]),
    plugins: [plugin]
  })
  const roots = result.diagnostics.diagnostics.filter((diagnostic) => diagnostic.severity === 'root')
  assert.ok(
    roots.every((diagnostic) => !/authenticated host global may be mutated through globalThis/.test(diagnostic.message)),
    JSON.stringify(roots)
  )
})

// The framework's re-export of a host NAMESPACE goes through the same guard,
// and each arm is converted into the merge's carrier before it reaches the
// phi. A path does not change by being viewed under another carrier, and
// neither does absence: the convert has to carry both, or the merge is minted
// as a variable and its predecessor write asks `operandText` for a value the
// namespace never had.
test('a typeof-guarded host namespace re-export is still a path after its arms are converted', () => {
  const result = compile({
    rootFileNames: [entry, hostDeclaration],
    projectFileName: null,
    sourceOverlay: new Map([
      [
        hostDeclaration,
        'interface Process { getBuiltinModule(id: string): any } declare var hostProcess: Process; declare var otherProcess: Process; interface HostBufferConstructor { from(value: string): any } declare var HostBuffer: HostBufferConstructor'
      ],
      [builtinSource, 'export const retained = true'],
      [
        entry,
        "export const Buf = typeof HostBuffer !== 'undefined' ? HostBuffer : (undefined as unknown as typeof HostBuffer); const buffer = Buf.from('x'); void buffer"
      ]
    ]),
    plugins: [plugin]
  })
  assert.ok(result.certificate, JSON.stringify({ diagnostics: result.diagnostics.diagnostics, refusals: result.refusals }))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.match(result.source ?? '', /test::buffer_from/)
})

test('fresh literal identity prevents structural native-interface matches from poisoning intrinsic trust', () => {
  for (const initializer of ['{}', 'true ? {} : {}']) {
    const audit = globalHostMutationAuditOf(
      `
      interface Process {}
      declare var hostProcess: Process
      declare const key: string
      const fresh = ${initializer}
      const cache = fresh
      cache[key] = 1
      const bytes = new Uint8Array(4)
      ;(bytes.subarray(0) as any).hostProcess = undefined
    `,
      ['hostProcess'],
      ['Uint8Array']
    )
    assert.deepEqual([...audit.taint], [])
  }
  const unknown = globalHostMutationAuditOf(
    `
    interface Process {}
    declare var hostProcess: Process
    declare const key: string
    const cache: {} = new Uint8Array(4)
    cache[key] = 1
    const bytes = new Uint8Array(4)
    ;(bytes.subarray(0) as any).hostProcess = undefined
  ${globalReachesData}
  `,
    ['hostProcess'],
    ['Uint8Array']
  )
  assert.ok(unknown.taint.has('*'), 'an actual native allocation must retain mutation taint despite its empty structural annotation')
})

test('finite prototype argument effects retain the calls that can expose them', () => {
  const { taint } = globalHostMutationAuditOf(
    `
      delete Array.prototype.started;
      const readKeys = Math.random() ? Object.keys : Object.values;
      readKeys(Object.prototype);
      const prototype = Object.prototype;
      readKeys(prototype);
    `,
    []
  )
  const effects = taint
    .taintedObjects()
    .map((owner) => taint.objectNamedSitesOf?.(owner, 'started'))
    .filter((sites) => sites && [...sites].some(ts.isCallExpression))
  assert.ok(effects.length > 0)
  for (const sites of effects) {
    assert.deepEqual([...sites!].map((site) => site.getText()).sort(), ['readKeys(Object.prototype)', 'readKeys(prototype)'])
  }
})

test('computed intrinsic writes taint only method names admitted by the key domain', () => {
  const cases: readonly (readonly [string, boolean])[] = [
    ["index + '_' + indexArray", false],
    ['`${index}_${indexArray}`', false],
    ["'sli' + suffix", false],
    ["'sub' + suffix", true],
    ["flag ? 'subarray' : `${index}_${indexArray}`", true],
    ["'__' + suffix", true],
    ["opaque as 'cache'", true],
    ['suffix', true]
  ]
  for (const [key, wildcard] of cases) {
    const audit = globalHostMutationAuditOf(
      `
      interface Process {}
      declare var hostProcess: Process
      let index = 1, indexArray = 2
      declare const suffix: string, opaque: unknown, flag: boolean
      const bytes = new Uint8Array(4)
      const key = ${key}
      const alias = key
      ;(bytes as unknown as Record<string, unknown>)[alias] = () => globalThis
      ;(bytes.subarray(0) as any).hostProcess = undefined
    `,
      ['hostProcess'],
      ['Uint8Array']
    )
    // An untrusted `subarray` result may be the global object: its exact
    // `hostProcess` write replaces that binding.
    assert.equal(audit.taint.has('*') || audit.taint.has(audit.bindings.get('hostProcess')!), wildcard, key)
    if (!wildcard) assert.deepEqual([...audit.taint], [], key)
  }
})

test('virtual override return origins reach mutations through the shared target relation', () => {
  const audit = globalHostMutationAuditOf(
    `
    export {}
    declare var hostProcess: object
    class Root { value(): object { return {} } }
    class Middle extends Root { value(): object { return {} } }
    class Leaf extends Middle { value(): object { return globalThis } }
    const receiver: Root = new Leaf()
    ;(receiver.value() as { hostProcess: object }).hostProcess = {}
  `,
    ['hostProcess'],
    [],
    undefined,
    true
  )
  assert.ok(audit.taint.has(audit.bindings.get('hostProcess')!), 'every overriding body contributes its actual returned identity')
})

test('an explicit receiver declaration does not consume a runtime argument slot', () => {
  const audit = globalHostMutationAuditOf(
    `
    export {}
    declare var hostProcess: object
    function write(this: object, value: { hostProcess: object }): void { value.hostProcess = {} }
    write.call({}, globalThis)
  `,
    ['hostProcess'],
    [],
    undefined,
    true
  )
  assert.ok(audit.taint.has(audit.bindings.get('hostProcess')!))
  assert.ok(!audit.taint.has('*'), 'the concrete global argument must not become an unknown frame')
})

test('a module-scoped inert host binding is not a same-spelled global property', () => {
  const source = `
    declare var hostProcess: object
    declare const opaque: unknown
    /** @gea-host-inert */
    declare function sink(value: unknown): void
    ;(opaque as { sink: unknown }).sink = 0
    sink(opaque)
  `
  const lexical = globalHostMutationAuditOf('export {};\n' + source)
  assert.ok(!lexical.taint.has('*'), 'global property mutation cannot replace a module lexical binding')
  assert.ok(!lexical.taint.has(lexical.bindings.get('hostProcess')!))
  const global = globalHostMutationAuditOf(`${source}
${globalReachesData}`)
  assert.ok(global.taint.has('*'), 'the same mutation can replace an ambient global function')
})

test('derived construction retains alternate object returns from its inherited constructor', () => {
  for (const body of ['', 'constructor() { super() }']) {
    const audit = globalHostMutationAuditOf(`
      export {};
      declare var hostProcess: object;
      declare const key: string;
      class Root { constructor() { return globalThis } }
      class Child extends Root { ${body} }
      const instance = new Child();
      instance[key] = {};
    `)
    assert.ok(audit.taint.has('*'), `base constructor can return the global object: ${body}`)
  }
})

test('source subclass construction retains uncertainty from an external base', () => {
  for (const body of ['', 'constructor() { super() }', 'constructor() { super(); return this }']) {
    const audit = globalHostMutationAuditOf(`
      export {};
      declare var hostProcess: object;
      declare const key: string;
      declare const External: new () => object;
      class Child extends External { ${body} }
      const instance = new Child();
      instance[key] = {};
    ${globalReachesData}
    `)
    assert.ok(audit.taint.has('*'), `an external base can replace the constructed receiver: ${body}`)
  }
})

test('an imported registry symbol key keeps an opaque defineProperty out of the host bindings', () => {
  // mongodb's utils.ts: `Object.defineProperty(decrypted, kDecoratedKeys, ...)`
  // on an `any` document, the key imported from constants.ts. A program symbol
  // names no host binding wherever the const that holds it is declared.
  const source = (key: string) => `import { kDecoratedKeys, kOther } from './global-host-import-source.js';
    declare var hostProcess: object;
    declare function unknownValue(): any;
    ${globalReachesDataQuietly}
    const decrypted = unknownValue();
    Object.defineProperty(decrypted, ${key}, { value: [], configurable: true, enumerable: false, writable: false });`
  const audit = (key: string) =>
    globalHostMutationAuditOf(
      source(key),
      ['hostProcess'],
      [],
      undefined,
      true,
      new Map([
        [
          resolve('test/fixtures/global-host-import-source.ts'),
          `export const kDecoratedKeys = Symbol.for('@@mdb.decryptedKeys');
          declare const unknownSymbol: symbol;
          export const kOther = unknownSymbol;`
        ]
      ])
    ).taint
  const local = globalHostMutationAuditOf(
    `declare var hostProcess: object;
    declare function unknownValue(): any;
    ${globalReachesDataQuietly}
    const kLocal = Symbol.for('@@mdb.decryptedKeys');
    const decrypted = unknownValue();
    Object.defineProperty(decrypted, kLocal, { value: [], configurable: true, enumerable: false, writable: false });`,
    ['hostProcess'],
    [],
    undefined,
    true
  ).taint
  assert.equal(local.has('*'), false, `local ${[...local].join(',')}`)
  const imported = audit('kDecoratedKeys')
  assert.equal(imported.has('*'), false, [...imported].join(','))
  assert.equal(imported.surfaceKeys.every, false)
  assert.equal(imported.surfaceKeys.programSymbols, true)
  // A symbol with no stock factory provenance can be any symbol: still every key.
  assert.ok(audit('kOther').has('*'))
})

test('imported source callable origins preserve body effects through live export bindings', () => {
  const source = `import { invoke } from './global-host-import-source.js';
    declare var hostProcess: object;
    invoke([]);`
  const audit = (moduleSource: string) =>
    globalHostMutationAuditOf(
      source,
      ['hostProcess'],
      [],
      undefined,
      true,
      new Map([[resolve('test/fixtures/global-host-import-source.ts'), moduleSource]])
    ).taint
  assert.deepEqual([...audit('export function invoke(value: unknown) {}')], [])
  assert.deepEqual([...audit('export const invoke = (value: unknown) => {};')], [])
  assert.deepEqual(
    [
      ...audit(`export let invoke = (value: unknown) => {};
    invoke = (value: unknown) => { return value; };`)
    ],
    []
  )
  assert.ok(
    audit(`export function invoke(value: unknown) {
    Object.prototype.changed = true;
  }`).size > 0
  )
  assert.ok(
    audit(`declare const external: (value: unknown) => void;
    export let invoke = (value: unknown) => {}; invoke = external;`).size > 0
  )
})

test('settled numeric key parameters preserve intrinsic trust through a forwarded indexed write', () => {
  const source = `
    interface Process {}
    declare var hostProcess: Process
    const bytes = new Uint8Array(4)
    function write(index) { bytes[index] = 65 }
    function forward(index) { write(index) }
    forward(0)
    ;(bytes.subarray(0) as any).hostProcess = undefined
    ${globalReachesDataQuietly}
  `
  assert.ok(
    globalHostMutationAuditOf(
      `${source}
${globalReachesData}`,
      ['hostProcess'],
      ['Uint8Array']
    ).taint.has('*')
  )
  assert.deepEqual([...globalHostMutationAuditOf(source, ['hostProcess'], ['Uint8Array'], undefined, true).taint], [])
  for (const variant of [
    source.replace('forward(0)', 'forward("subarray")'),
    source.replace('forward(0)', 'declare const opaqueKey: any; forward(opaqueKey)')
  ])
    assert.ok(
      globalHostMutationAuditOf(
        `${variant}
${globalReachesData}`,
        ['hostProcess'],
        ['Uint8Array'],
        undefined,
        true
      ).taint.has('*')
    )
})

test('a method call on an unmodelled-frame source-class result is not a global-object candidate', () => {
  // Mirrors a library's `this.coplanarPoint( _vector1 ).applyMatrix( matrix )`:
  // `coplanarPoint`'s call-frame (how its argument forwards into the callee's
  // body) is a shape `closedCallableAuthorityOf` does not model -- the class'
  // exported instance is what makes the receiver family unenumerable, the
  // same "open; deliberate" boundary `SEMANTIC-AUTHORITY.md` item D names --
  // so the call is a "refused source invocation". Its declared/inferred
  // result type is still an ordinary source class, `Vec3`, never
  // `globalThis`, and the unmodelled frame must not make
  // `.applyMatrix(...)`'s receiver opaque on that account.
  const source = `
    declare var hostProcess: object
    class Vec3 {
      x = 0
      copy(v: Vec3): Vec3 { this.x = v.x; return this }
      applyMatrix(_m: number): Vec3 { return this }
    }
    class Plane {
      normal = new Vec3()
      coplanarPoint(target: Vec3): Vec3 { return target.copy(this.normal) }
      distanceToPoint(matrix: number): Vec3 {
        const _vector1 = new Vec3()
        return this.coplanarPoint(_vector1).applyMatrix(matrix)
      }
    }
    export const plane = new Plane()
    plane.distanceToPoint(1)
  `
  // Vec3's own `x` field write still taints its own binding -- ordinary,
  // unrelated bookkeeping -- but the unmodelled frame must not cost the
  // program its wildcard.
  assert.equal(globalHostMutationAuditOf(source, ['hostProcess'], [], undefined, true).taint.has('*'), false)
})

test('a super() call forwards its arguments into the base constructor like new Base() does', () => {
  // `class Directional extends Emitter { constructor( color, intensity ) { super( color, intensity ) } }`:
  // the base body is program code selected by the heritage clause, so an
  // opaque argument reaching it is no more a mutation of the host than the
  // same argument at `new Emitter( ... )` is -- which the census never asks about.
  const classes = `
    declare function opaque(): any;
    class Emitter { color: unknown; intensity: number; constructor(color: unknown, intensity = 1) { this.color = color; this.intensity = intensity } }
    class Directional extends Emitter { constructor(color: unknown, intensity: number) { super(color, intensity) } }
  `
  const source = `export {}; declare var hostProcess: object; ${classes} new Directional(1, opaque());`
  assert.equal(globalHostMutationTaintOf(source).has('*'), false, source)
  // A base whose binding the program rewrites selects no single constructor: the wildcard stands.
  const rewritten = `export {}; declare var hostProcess: object; ${classes} Emitter = opaque(); new Directional(1, opaque()); ${globalReachesData}`
  assert.equal(globalHostMutationTaintOf(rewritten).has('*'), true, rewritten)
})

test('a call through a member slot that only ever holds null runs nothing and authenticates no callee', () => {
  // A library class with `this.onUpdate = null`, guarded `if ( resource.onUpdate ) resource.onUpdate( resource )`.
  const resource = 'class Resource { onUpdate: ((resource: Resource) => void) | null = null; version = 0 }'
  const upload = 'function upload(resource: Resource) { if (resource.onUpdate) resource.onUpdate(opaque()) }'
  const source = `export {}; declare var hostProcess: object; declare function opaque(): any; ${resource} ${upload} upload(new Resource());`
  assert.equal(globalHostMutationTaintOf(source).has('*'), false, source)
  // A store of an opaque value into the slot makes it callable again: the wildcard stands.
  const stored = `${source} const held = new Resource(); held.onUpdate = opaque(); upload(held); ${globalReachesData}`
  assert.equal(globalHostMutationTaintOf(stored).has('*'), true, stored)
})

test('a `new` whose constructor is compiled here allocates a fresh object, not a possible global', () => {
  // Library instances -- `new Vec3()`, `new Group()` -- are allocations
  // this program made. Whether the representation layer could PLACE the class
  // is a separate question from whether the value could be `globalThis`, and
  // seeding the construction opaque answered the second with the first: every
  // unrepresented instance became a value that might be the global object, so
  // every key written through one tainted the intrinsic surface.
  const allocation = 'class Holder { value = 1; constructor() {} }'
  const source = `export {}; declare var hostProcess: object; declare function unknown(value: unknown): void; ${allocation} unknown(new Holder());`
  assert.equal(globalHostMutationTaintOf(source).has('*'), false, source)
  // A constructor that RETURNS the global really does evaluate to it, and the
  // completion values are what say so -- the wildcard stands.
  const escaping = `export {}; declare var hostProcess: object; declare function unknown(value: unknown): void;
    class Escaper { constructor() { return globalThis as unknown as Escaper } }
    unknown(new Escaper());`
  assert.equal(globalHostMutationTaintOf(escaping).has('*'), true, escaping)
})

test('a static field written on the class does not replace the class or its methods', () => {
  // `Node.DEFAULT_UP = new Vec3( 0, 1, 0 )` is a static field,
  // not a rebinding of `Node`. Counting it as a write that could put a
  // different callable in the path made every `this.root.add( ... )`,
  // `group.add( ... )` and `super.copy( ... )` in the program file a wildcard.
  const declarations = 'declare function opaque(): any; class Holder { static DEFAULT = 1; add(value: unknown) {} }'
  const source = `export {}; declare var hostProcess: object; ${declarations}
    Holder.DEFAULT = 2
    new Holder().add(globalThis);`
  assert.equal(globalHostMutationTaintOf(source).has('*'), false, source)
  // Rebinding the class itself really does replace the body this call reaches.
  const rebound = `export {}; declare var hostProcess: object; declare function opaque(): any
    let Holder = class { add(value: unknown) {} }
    const holder = new Holder()
    Holder = opaque()
    holder.add(globalThis);`
  assert.equal(globalHostMutationTaintOf(rebound).has('*'), true, rebound)
})

// `taintReceiverKeys`'s `facts.opaque`/`facts.global` are a per-COMPONENT
// union: a pooled array slot that has ever held BOTH a fresh, well-typed
// allocation and `globalThis` (through some other push this exact read never
// sees) carries both terms on every read, regardless of which element a
// given read actually names. Every caller already gates entry on
// `mayAliasGlobal` (`facts.global || (facts.opaque && published === null)`),
// so when `facts.global` is independently true the gate passes on that
// disjunct alone, and the surface write below used to fire from
// `facts.opaque` unconditionally -- ignoring a `publishedRepresentationOf`
// proof, the SAME per-expression proof `mayAliasGlobal` itself trusts, that
// this exact receiver's declared element type is a real source class.
test('a receiver merged with a proven global path is not a surface write when its own representation is proven', () => {
  const audit = globalHostMutationAuditOf(`
    export {}
    declare var hostProcess: object
    declare function external(): any
    class Widget { k = 0 }
    const bag: Widget[] = []
    bag.push(new Widget())
    bag.push(globalThis as unknown as Widget)
    bag.push(external())
    function pick(i: number): Widget { return bag[i] }
    const w = pick(0)
    w.k = 1
  `)
  assert.equal(audit.taint.surfaceKeys.every, false)
  assert.ok(!audit.taint.surfaceKeys.names.has('k'), [...audit.taint.surfaceKeys.names].join(','))
})

// The negative pair to the test above: the same shape, but `bag`'s declared
// element type is `unknown`, so nothing lets `w`'s own read earn a
// `publishedRepresentationOf` proof (a bare `as Widget` cast on an operand
// the checker cannot type does not manufacture one -- `bag[i]` is still
// `unknown` at the read `pick` returns). The receiver stays genuinely
// unplaceable, and the write must still taint the surface.
test('a receiver merged with a proven global path still surface-taints without a representation proof', () => {
  const audit = globalHostMutationAuditOf(`
    export {}
    declare var hostProcess: object
    declare function external(): any
    class Widget { k = 0 }
    const bag: unknown[] = []
    bag.push(new Widget())
    bag.push(globalThis)
    bag.push(external())
    function pick(i: number): Widget { return bag[i] as Widget }
    const w = pick(0)
    w.k = 1
  `)
  assert.ok(audit.taint.surfaceKeys.every || audit.taint.surfaceKeys.names.has('k'), [...audit.taint.surfaceKeys.names].join(','))
})

// A program proxy's traps are called only by the proxy: `target` is its
// target and `receiver` the proxy or an explicit `Reflect.get`/`Reflect.set`
// receiver. The forwarding write every set trap makes is therefore no write
// to `globalThis`, under any key.
const forwardingProxy = (
  extra: string,
  trap = 'set(target: any, name: any, value: any, receiver: any) { return Reflect.set(target, name, value, receiver) }'
): string => `
  export {}
  declare var hostProcess: object
  const proxy: any = new Proxy([1, 2, 3], { ${trap} })
  proxy[String(Math.random())] = 4
  ${extra}
`

test('a forwarding proxy set trap writes only its own target and receiver', () => {
  const taint = globalHostMutationTaintOf(forwardingProxy(''))
  assert.ok(!taint.has('*'), [...taint].join(','))
})

test('a proxy trap that can be handed another receiver stays fail-closed', () => {
  for (const source of [
    forwardingProxy('Reflect.set(proxy, String(Math.random()), 1, globalThis)'),
    forwardingProxy('const reflect = Reflect; reflect.get(proxy, "x", globalThis)'),
    forwardingProxy(
      '',
      'set(target: any, name: any, value: any, receiver: any) { return Reflect.set(target, name, value, receiver) }, get(target: any, name: any) { return this.set(target, name, 1, globalThis) }'
    )
  ]) {
    const taint = globalHostMutationTaintOf(source)
    assert.ok(taint.has('*'), source)
  }
})

const envProcessPlugin: CompilerPlugin = {
  name: 'global-this-env-process-binding-test',
  instantiate: () => ({
    producers: () => [],
    lower: () => false,
    capabilities: {
      ...noPluginCapabilities,
      nativeTypesByDeclaration: new Map([
        ['Process', { declarationName: 'Process', declarationFileName: hostDeclaration, native: processCarrier }]
      ]),
      hostSingletonDeclarations: new Map([['process', { declarationName: 'process', declarationFileName: hostDeclaration }]]),
      hostMembers: new Map([[`${processCarrier}.env`, { kind: 'property', emit: 'test::process_env()', store: null }]]),
      nativeIncludes: new Map([[processCarrier, '#include "test_process.hpp"']])
    }
  })
}

test('a host member declared as a bare string dictionary is carried as the dictionary itself', () => {
  const result = compile({
    rootFileNames: [entry, hostDeclaration],
    projectFileName: null,
    sourceOverlay: new Map([
      [
        hostDeclaration,
        'interface ProcessEnv { [key: string]: string | undefined } interface Process { readonly env: ProcessEnv } declare var process: Process'
      ],
      [entry, "console.log(Number(process.env.PORT ?? '3900'))"]
    ]),
    plugins: [envProcessPlugin]
  })

  assert.ok(result.certificate, JSON.stringify({ diagnostics: result.diagnostics.diagnostics, refusals: result.refusals }))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  const source = result.source ?? ''
  assert.match(source, /gea::dictionary::readHinted\(\(\*\(test::process_env\(\)\)\), \("PORT"\)/)
})

test('a host member declared as a number- or symbol-keyed dictionary is carried as the dictionary itself', () => {
  const reads = [
    [
      'interface ProcessEnv { [key: number]: string | undefined }',
      "console.log(process.env[3] ?? 'none')",
      /\(test::process_env\(\)\)->read\(\("3"\)\)/
    ],
    [
      'interface ProcessEnv { [key: symbol]: string | undefined }',
      "const tag = Symbol('tag'); console.log(process.env[tag] ?? 'none')",
      /\(test::process_env\(\)\)->read\(gea_global_decl_\w+\)/
    ]
  ] as const
  for (const [env, use, read] of reads) {
    const result = compile({
      rootFileNames: [entry, hostDeclaration],
      projectFileName: null,
      sourceOverlay: new Map([
        [hostDeclaration, `${env} interface Process { readonly env: ProcessEnv } declare var process: Process`],
        [entry, use]
      ]),
      plugins: [envProcessPlugin]
    })
    assert.ok(result.certificate, JSON.stringify({ env, diagnostics: result.diagnostics.diagnostics, refusals: result.refusals }))
    assert.deepEqual(result.emissionRefusals, [], env)
    assert.match(result.source ?? '', read, env)
  }
})

test('a host member declared as a dictionary of callables is not carried as program data', () => {
  const result = compile({
    rootFileNames: [entry, hostDeclaration],
    projectFileName: null,
    sourceOverlay: new Map([
      [
        hostDeclaration,
        'interface ProcessEnv { [key: string]: () => string } interface Process { readonly env: ProcessEnv } declare var process: Process'
      ],
      [entry, 'console.log(process.env.PORT())']
    ]),
    plugins: [envProcessPlugin]
  })
  assert.equal(result.certificate, null)
  assert.match(JSON.stringify(result.refusals), /native-boundary:ProcessEnv/)
})

const hostHooksTaint = (declaration: string, use: string, modules: ReadonlyMap<string, string> = new Map()): string[] =>
  [
    ...globalHostMutationAuditOf(
      `/// <reference path="./global-host-hooks.d.ts" />
      export {}
      declare var hostProcess: object
      const box = { key: 1 }
      const handlers: Array<(value: object) => void> = []
      handlers.push((value) => {})
      for (const handler of handlers) handler(box)
      ${use}`,
      ['hostProcess'],
      [],
      undefined,
      false,
      new Map([[resolve('test/fixtures/global-host-hooks.d.ts'), declaration], ...modules])
    ).taint
  ].sort()

test('a host callable member is judged alike through every spelling and receiver shape', () => {
  const index = 'interface Hooks { [key: string]: (value?: object) => void }'
  const receivers = [
    'interface Hooks { readonly run: (value?: object) => void } declare var hooks: Hooks',
    'declare var hooks: { run(value?: object): void }',
    `${index} declare var hooks: Hooks`,
    'interface Hooks<T> { [key: string]: T } declare var hooks: Hooks<(value?: object) => void>',
    `${index} declare var hooks: Hooks & { readonly tag: string }`,
    `${index} interface Other { [key: string]: (value?: object) => void } declare var hooks: Hooks | Other`
  ]
  const uses = [
    'hooks.run(box)',
    'console.log([hooks.run].length)',
    "hooks['run'](box)",
    "console.log([hooks['run']].length)",
    'const { run } = hooks; run(box)',
    'const { run } = hooks; console.log([run].length)',
    "let { ['run']: run } = hooks; console.log([run].length)",
    "const { ['run']: run } = hooks; console.log([run].length)",
    "const key = 'run' as const; hooks[key](box)",
    "const key = 'run' as const; console.log([hooks[key]].length)"
  ]
  const declared = 'declare namespace hooks { function run(value?: object): void }'
  for (const use of [
    'void 0',
    'hooks.run()',
    "hooks['run']()",
    'const { run } = hooks; run()',
    "const key = 'run' as const; hooks[key]()"
  ]) {
    assert.deepEqual(hostHooksTaint(declared, use), [], use)
    for (const receiver of receivers) assert.deepEqual(hostHooksTaint(receiver, use), [], `${receiver} :: ${use}`)
  }
  for (const use of uses) {
    const expected = hostHooksTaint(declared, use)
    assert.notDeepEqual(expected, [], use)
    for (const receiver of receivers) assert.deepEqual(hostHooksTaint(receiver, use), expected, `${receiver} :: ${use}`)
  }
  for (const receiver of receivers)
    for (const [dot, bracket] of [
      ['hooks.run = () => {}', "hooks['run'] = () => {}"],
      ['delete hooks.run', "delete hooks['run']"]
    ] as const)
      assert.deepEqual(hostHooksTaint(receiver, bracket), hostHooksTaint(receiver, dot), `${receiver} :: ${bracket}`)
})

test('a member a program callable installs as its own data is judged alike through every key spelling', () => {
  const runner = 'declare global { interface Runner { (value?: object): void; run(value?: object): void } } export {}'
  const installed = (read: string) =>
    hostHooksTaint(
      runner,
      `const own: Runner = function (value?: object) {}; Reflect.set(own, 'run', (value?: object) => {}); const key = 'run' as const; console.log([${read}].length)`
    )
  const host = hostHooksTaint(
    runner,
    "const own: Runner = function (value?: object) {}; const key = 'run' as const; console.log([own[key]].length)"
  )
  assert.notDeepEqual(host, [])
  for (const read of ['own.run', "own['run']", 'own[key]']) assert.deepEqual(installed(read), [], read)
})

test('a host callable member is judged on every union arm a read may yield', () => {
  const modules = new Map([[resolve('test/fixtures/program-run.ts'), 'export function programRun(value?: object): void {}']])
  const arms =
    "interface Program { readonly run: typeof import('./program-run.js').programRun } interface Host { readonly run: (value?: object) => void }"
  for (const use of [
    'hooks.run(box)',
    'console.log([hooks.run].length)',
    "hooks['run'](box)",
    'const { run } = hooks; console.log([run].length)',
    'let { run } = hooks'
  ]) {
    for (const program of [
      'Program',
      'Program & Other',
      'Other & Program',
      'Program & Numeric',
      'Numeric & Program',
      "{ readonly run: Program['run'] | false }"
    ])
      assert.deepEqual(
        hostHooksTaint(
          `${arms} interface Other { other(value?: object): void } interface Numeric { [key: number]: (value?: object) => void } declare var hooks: ${program}`,
          use,
          modules
        ),
        [],
        `${program} :: ${use}`
      )
    const expected = hostHooksTaint(`${arms} declare var hooks: Host`, use, modules)
    assert.notDeepEqual(expected, [], use)
    for (const union of ['Program | Host', 'Host | Program'])
      assert.deepEqual(hostHooksTaint(`${arms} declare var hooks: ${union}`, use, modules), expected, `${union} :: ${use}`)
    for (const property of [
      "Program['run'] | Host['run']",
      "Host['run'] | Program['run']",
      "Host['run'] | false",
      "Program['run'] | object"
    ])
      assert.deepEqual(
        hostHooksTaint(`${arms} declare var hooks: { readonly run: ${property} }`, use, modules),
        expected,
        `${property} :: ${use}`
      )
  }
})

test('a callable property declared with undefined is judged as the bare property is', () => {
  const programRun = new Map([[resolve('test/fixtures/program-run.ts'), 'export function programRun(value?: object): void {}']])
  const callables = [
    ['(value?: object) => void', new Map<string, string>(), true],
    ["typeof import('./program-run.js').programRun", programRun, false]
  ] as const
  for (const [callable, modules, escapes] of callables)
    for (const use of [
      'console.log([hooks.run].length)',
      "console.log([hooks['run']].length)",
      'const { run } = hooks; console.log([run].length)'
    ]) {
      const expected = hostHooksTaint(`interface Hooks { readonly run: ${callable} } declare var hooks: Hooks`, use, modules)
      assert.equal(expected.length > 0, escapes, `${callable} :: ${use}`)
      assert.deepEqual(
        hostHooksTaint(`interface Hooks { readonly run: (${callable}) | undefined } declare var hooks: Hooks`, use, modules),
        expected,
        `${callable} :: ${use}`
      )
    }
})

test('a standard library global read by reflection keeps every intrinsic trusted', () => {
  for (const global of ['Math', 'JSON']) {
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      sourceOverlay: new Map([
        [entry, `function f() { return 1 }\nconsole.log(Object.prototype.propertyIsEnumerable.call(${global}, 'SQRT2'), f())`]
      ]),
      closedScriptScope: true
    })
    assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics.map((diagnostic) => diagnostic.message)))
  }
})

test('a dot read through an index signature is judged as the bracket read is', () => {
  const values = [
    ['interface Hooks { [key: string]: string | undefined } declare var hooks: Hooks', false],
    ['interface Hooks { [key: string]: (value?: object) => void } declare var hooks: Hooks', true],
    ['interface Hooks { [key: string]: ((value?: object) => void) | undefined } declare var hooks: Hooks', true],
    ['interface Hooks<T> { [key: string]: T } declare var hooks: Hooks<(value?: object) => void>', true],
    ['interface Hooks<T> { [key: string]: T | undefined } declare var hooks: Hooks<(value?: object) => void>', true]
  ] as const
  for (const [declaration, callable] of values) {
    const bracket = hostHooksTaint(declaration, "console.log([hooks['run']].length)")
    assert.equal(bracket.length > 0, callable, declaration)
    assert.deepEqual(hostHooksTaint(declaration, 'console.log([hooks.run].length)'), bracket, declaration)
  }
})
