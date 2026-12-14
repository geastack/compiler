import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { linkTransformedCapture, transformedAssignmentCaptureRequirement } from '../source-transform-capture.js'
import type { HostOwnedDeclaration } from '../../plugins/model.js'
import { censusCommonJsModuleRecords } from './commonjs-module-record.js'
import {
  closedCallableAuthorityOf,
  hasClosedMemberCallableUses,
  memberProofStats,
  sourceInvocationFactHasJointTargets
} from './flow/callable-reach.js'
import type { SourceInvocationFact } from './flow/invocation-facts.js'
import {
  attachDeferredIntrinsicProtocolLedger,
  createDeferredIntrinsicProtocolLedger,
  failedIntrinsicProtocolRequirements,
  intrinsicProtocolValidator,
  type IntrinsicProtocolRequirement
} from './deferred-intrinsic-protocols.js'
import { createIdentityTable } from './identities.js'
import { HostMutationTaint, everyKey, namedKey } from './host-mutation-keys.js'
import { censusGlobalHostMutations, hostNoncallableObjectEffectFreeRequirementsOf } from './global-host-mutations.js'
import { censusUnresolvableNames } from './unresolvable-names.js'
import { attachAbsentGlobals, censusAbsentGlobals, platformDeclarationTest } from './absent-globals.js'
import { censusNamespacePaths } from './namespace-paths.js'
import { censusReachability, fileEvaluates, wholeProgram } from './reachability.js'
import { indexValueFlow } from './flow/value-flow.js'
import { sourceValueSessionOf } from './flow/source-value-session.js'
import { attachStatedModuleSet } from './flow/targets.js'
import { sourceBindingValuesOf, sourceNumericLoopIndex } from './flow/value-provenance.js'
import {
  attachSourceCommonJsExportIdentities,
  sourceCommonJsCallableInstallationOf,
  sourceCommonJsExportIdentitiesOf,
  sourceCommonJsExportInstallationOf,
  sourceCommonJsExportRequirementOf,
  sourceCommonJsExportUsesOf,
  sourceCommonJsExportValueOf,
  sourceCommonJsScopeIsClosed,
  sourceCommonJsWrapperObjectOf,
  sourceModuleInitializationPrecedesSite
} from './flow/source-commonjs-exports.js'
import { attachSourceNativeGlobals } from '../host-declaration-provenance.js'
import {
  commonJsDirectCallSitesOf,
  createPropertyKeyDomains,
  everyWriteReachable,
  privateDirectOrdinaryRecordOriginsOf,
  propertyKeyDomainMayStartWith,
  statementCompletionPrecedesRead
} from './property-key-domain.js'
import { startupIntrinsicCallHasNoUserEffects } from './startup-intrinsic-effects.js'
import { startupModuleScalarGuardExcludes } from './startup-module-scalar-guard.js'
import { hostDeferredChannelSendSites } from './host-deferred-channel.js'
import { censusCollectionBindings } from './collection-bindings.js'
import { constructorFunctionClassSourceTransform } from '../constructor-function-class-source-transform.js'

const entry = (name: string) => resolve('test/fixtures/commonjs-module-record', name)
const inspect = (
  consumer: string,
  exported: string,
  extra: Record<string, string> = {},
  accepts?: Parameters<typeof createDeferredIntrinsicProtocolLedger>[0],
  closedEntry = false,
  evaluateRuntimeFiles = false
) => {
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, strict: true, types: [], allowJs: true }
  const sources = new Map(
    Object.entries({
      'source-wrapper.d.ts': `export {}; declare global {
        var require: (name: string) => any; var module: { exports: any }; var exports: any;
      }`,
      'source-entry.ts': consumer,
      'source-lib.ts': `export {}; ${exported}`,
      ...extra
    }).map(([name, text]) => [entry(name), text])
  )
  const host = ts.createCompilerHost(options)
  const exists = host.fileExists.bind(host)
  host.fileExists = (name) => sources.has(resolve(name)) || exists(name)
  const read = host.getSourceFile.bind(host)
  host.getSourceFile = (name, language, ...rest) => {
    const text = sources.get(resolve(name))
    return text === undefined ? read(name, language, ...rest) : ts.createSourceFile(name, text, language, true)
  }
  const program = ts.createProgram([...sources.keys()], options, host)
  const checker = program.getTypeChecker()
  const files = [...sources.keys()].map((name) => program.getSourceFile(name)!)
  const flow = indexValueFlow(checker, files, wholeProgram)
  const isEntry = (file: ts.SourceFile) => file.fileName === entry('source-entry.ts')
  const runtime = evaluateRuntimeFiles ? censusReachability({ checker, files, entries: files.filter(isEntry) }) : null
  const ledger = createDeferredIntrinsicProtocolLedger(accepts)
  attachDeferredIntrinsicProtocolLedger(flow, ledger)
  const globals = new Map(
    (['require', 'module', 'exports'] as const).map((global) => [
      global,
      { global, declarationName: global, declarationFileName: entry('source-wrapper.d.ts') }
    ])
  )
  const records = censusCommonJsModuleRecords(
    checker,
    program.getSourceFiles(),
    globals,
    (specifier, containing) => {
      const path = resolve(containing, '..', specifier)
      return sources.has(path) ? path : `${path}.ts`
    },
    (name) => program.getSourceFile(name) ?? null,
    flow,
    closedEntry
      ? {
          isEntry,
          ...(runtime ? { fileMayEvaluate: (file: ts.SourceFile) => fileEvaluates(runtime, file) } : {}),
          prunedStatements: new Map(),
          builtinModules: undefined
        }
      : undefined
  )
  const file = program.getSourceFile(entry('source-lib.ts'))!
  return { checker, file, flow, globals, ledger, program, records }
}

test('a local dispatcher published through a CommonJS data slot retains its named callable observers', () => {
  const check = (observation: string, accept = true) => {
    const checked = inspect(
      `const provider = require("./provider.cjs"); require("./dispatcher.cjs");
       provider.internals.H.live(); ${observation}`,
      '',
      {
        'provider.cjs': `"use strict"; const internals = { H: null };
          exports.internals = internals;
          exports.compiler = { c: function () { return internals.H.special(); } };`,
        'dispatcher.cjs': `"use strict"; const provider = require("./provider.cjs");
          function optionalHook() { return 1; }
          function liveHook() { return 2; }
          provider.internals.H = { special: optionalHook, live: liveHook };`
      },
      () => accept,
      true
    )
    const dispatcher = checked.program.getSourceFile(entry('dispatcher.cjs'))!
    const body = dispatcher.statements.find(
      (statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement) && statement.name?.text === 'optionalHook'
    )!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).privateCallableExecutionOf(body))
  }
  const closed = check('')
  assert.equal(closed.value, 'unentered')
  assert.ok(closed.requirements.length > 0)
  assert.equal(check('provider.compiler.c();').value, null)
  assert.equal(check('opaque(provider);').value, null)
  assert.equal(check('opaque({ internals: provider.internals });').value, null)
  assert.equal(check('provider.internals.H[key]();').value, null)
  assert.equal(check('', false).value, null)
})

test('a conditionally allocated fallback is unentered after its private CommonJS callers are pruned', () => {
  const check = (variation: 'unused' | 'called' | 'returned' | 'opaque' | 'retained') => {
    const checked = inspect(
      `import { live } from './provider.js'; live();
       ${variation === 'called' ? "import { run } from './provider.js'; run();" : ''}
       ${variation === 'returned' ? "import { getter } from './provider.js'; getter();" : ''}`,
      '',
      {
        'provider.js': `"use strict";
          var fallback = typeof reportError === "function" ? reportError : function (error) { console.error(error); };
          function run() { send().then(noop, fallback); fallback(error); }
          function wrapper() { run(); }
          exports.run = run;
          exports.wrapper = wrapper;
          exports.live = () => 1;
          ${variation === 'returned' ? 'exports.getter = function () { return fallback; };' : ''}
          ${variation === 'opaque' ? 'unknown(fallback);' : ''}`
      },
      undefined,
      true
    )
    const provider = checked.program.getSourceFile(entry('provider.js'))!
    const declaration = provider.statements[1]!
    assert.ok(ts.isVariableStatement(declaration))
    const initializer = declaration.declarationList.declarations[0]!.initializer!
    assert.ok(ts.isConditionalExpression(initializer) && ts.isFunctionExpression(initializer.whenFalse))
    const files = checked.program.getSourceFiles().filter((file) => !file.isDeclarationFile)
    const pruned = variation === 'retained' ? new Map() : checked.records.unreadCallableStores
    if (variation === 'unused') {
      assert.deepEqual(
        [...pruned.keys()].filter((site) => site.getSourceFile() === provider).map((site) => site.getText()),
        ['exports.run = run;', 'exports.wrapper = wrapper;']
      )
    }
    const reachable = censusReachability({ checker: checked.checker, files, entries: files, excludedStatements: pruned })
    const flow = indexValueFlow(checked.checker, files, reachable)
    attachDeferredIntrinsicProtocolLedger(flow, checked.ledger)
    checked.records.attachToFlow(flow)
    return sourceValueSessionOf(checked.checker, flow).unreadPrivateCallableInitializerIsUnentered(initializer.whenFalse)
  }
  assert.equal(check('unused'), true)
  for (const variation of ['called', 'returned', 'opaque', 'retained'] as const) assert.equal(check(variation), false, variation)
})

test('fixed host methods with ordinary noncallable arguments do not publish options', () => {
  const check = (method: string, variation: 'stock' | 'open' | 'overridden' | 'unconfigured' | 'coercing') => {
    const checked = inspect(
      `export {};
      Object.keys = function () { return []; };
      try {
        var options = {};
        Object.defineProperty(options, 'passive', { get: function () { return true } });
        ${variation === 'overridden' ? `nativeWindow.${method} = unknown;` : ''}
        nativeWindow.${method}(${variation === 'coercing' ? 'unknown' : "'test'"}, ${variation === 'open' ? 'unknown' : 'options'}, options);
      } catch (error) {}`,
      '',
      {
        'window.d.ts': `declare const unknown: any; declare const nativeWindow: NativeWindow;
          interface NativeWindow { ${method}(name: string, handler: object, options: object): void; }`
      }
    )
    const files = checked.program.getSourceFiles().filter((file) => !file.isDeclarationFile)
    const checker = checked.checker
    const identities = createIdentityTable(checked.program, checker)
    const window: HostOwnedDeclaration = {
      declarationName: 'nativeWindow',
      declarationFileName: entry('window.d.ts'),
      nativeSingletonHasNoSidecar: true,
      ...(variation === 'unconfigured'
        ? {}
        : { singletonNoncallableObjectEffectFreeMethods: { [method]: { argument: 1, arity: 3, stringArguments: [0] } } })
    }
    attachSourceNativeGlobals(checked.flow, new Map([['nativeWindow', window]]))
    const call = checked.flow.calls.find(
      ({ call }) => ts.isCallExpression(call) && call.expression.getText() === `nativeWindow.${method}`
    )?.call
    assert.ok(call)
    assert.ok(ts.isCallExpression(call))
    const taint = censusGlobalHostMutations(checker, identities, files, censusUnresolvableNames(checker, files), new Set(), checked.flow)
    const object = checker.resolveName('Object', call, ts.SymbolFlags.Value, false)!
    const prototype = checker.getTypeOfSymbolAtLocation(object, call).getProperty('prototype')!
    const prototypeId = identities.symbolDeclarationId(prototype)!
    const wildcard = taint.objectWildcardSitesOf(prototypeId)?.has(call) === true || taint.surfaceWildcardSites?.has(call) === true
    const requirements = hostNoncallableObjectEffectFreeRequirementsOf(checker, checked.flow, call)
    if (!requirements) return { admitted: false, wildcard }
    const validate = intrinsicProtocolValidator({
      checker,
      identities,
      globalHostMutationTaint: taint,
      isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
    })
    return { admitted: validate(requirements).length === 0, wildcard }
  }
  for (const method of ['addEventListener', 'removeEventListener']) {
    assert.deepEqual(check(method, 'stock'), { admitted: true, wildcard: false })
    assert.deepEqual(check(method, 'open'), { admitted: false, wildcard: true })
    for (const variation of ['overridden', 'unconfigured', 'coercing'] as const) {
      assert.equal(check(method, variation).admitted, false, `${method}: ${variation}`)
    }
  }
})

test('literal splits use only prototype effects that can precede their startup observation', () => {
  const check = (
    variation: 'late' | 'early' | 'same-argument' | 'wildcard' | 'open-separator',
    family: 'String' | 'Object',
    key: string
  ) => {
    const split = variation === 'open-separator' ? '"red green".split(separator())' : '"red green".split(" ")'
    const call = variation === 'same-argument' ? `consume((mutate(), ${split}));` : `consume(${split});`
    const checked = inspect(
      `export {}; declare function mutate(): void; declare function consume(value: string[]): void; declare function separator(): string;
       ${variation === 'early' ? 'mutate();' : ''} ${call} ${variation === 'late' || variation === 'open-separator' ? 'mutate();' : ''}`,
      '',
      {},
      undefined,
      true
    )
    const { checker, flow, program } = checked
    const observed = flow.calls.find(({ call }) => ts.isCallExpression(call) && call.getText() === split)?.call
    assert.ok(observed && ts.isCallExpression(observed))
    const effect = flow.calls.find(({ call }) => call.getText() === 'mutate()')?.call
    const identities = createIdentityTable(program, checker)
    const symbol = checker.resolveName(family, observed, ts.SymbolFlags.Value, false)!
    const prototype = checker.getTypeOfSymbolAtLocation(symbol, observed).getProperty('prototype')!
    const taint = new HostMutationTaint()
    taint.taintObject(identities.symbolDeclarationId(prototype)!, variation === 'wildcard' ? everyKey : namedKey(key), effect)
    return startupIntrinsicCallHasNoUserEffects(
      {
        checker,
        identities,
        globalHostMutationTaint: taint,
        isStandardLibraryDeclaration: (source: ts.Declaration) => program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      flow,
      observed
    )
  }
  for (const [family, key] of [
    ['String', 'split'],
    ['String', '@@split'],
    ['Object', '@@split']
  ] as const) {
    assert.equal(check('late', family, key), true)
    assert.equal(check('early', family, key), false)
    assert.equal(check('same-argument', family, key), false)
    assert.equal(check('wildcard', family, key), false)
  }
  assert.equal(check('open-separator', 'String', 'split'), false)
})

test('literal splits precede exposure through a private Set whose first observer runs later', () => {
  for (const variation of ['late observer', 'early observer', 'early escape', 'ordinary effect', 'operand effect', 'replaced add']) {
    const checked = inspect(
      `export {};
      declare function value(): object;
      declare function observe(value: object): void;
      const entries = new Set();
      entries.add(value());
      ${variation === 'early observer' ? 'entries.forEach(observe);' : ''}
      ${variation === 'early escape' ? 'observe(entries);' : ''}
      const result = 'one two'.split(' ');
      entries.forEach(observe);`,
      '',
      {},
      undefined,
      true
    )
    const { checker, flow, program } = checked
    const findCall = (text: string) => {
      const call = flow.calls.find(({ call }) => call.getText() === text)?.call
      assert.ok(call && ts.isCallExpression(call))
      return call
    }
    const split = findCall("'one two'.split(' ')")
    const insert = findCall('entries.add(value())')
    const identities = createIdentityTable(program, checker)
    const prototypeId = (name: string) => {
      const constructor = checker.resolveName(name, split, ts.SymbolFlags.Value, false)!
      const prototype = checker.getTypeOfSymbolAtLocation(constructor, split).getProperty('prototype')!
      return identities.symbolDeclarationId(prototype)!
    }
    const taint = new HostMutationTaint()
    const object = prototypeId('Object')
    taint.taintArgumentWildcard(object, insert)
    if (variation === 'ordinary effect') taint.taintObject(object, everyKey, insert)
    if (variation === 'operand effect') taint.taintObject(object, everyKey, insert.arguments[0])
    if (variation === 'replaced add') taint.taintObject(prototypeId('Set'), namedKey('add'))
    assert.equal(
      startupIntrinsicCallHasNoUserEffects(
        {
          checker,
          identities,
          globalHostMutationTaint: taint,
          isStandardLibraryDeclaration: (source: ts.Declaration) => program.isSourceFileDefaultLibrary(source.getSourceFile())
        },
        flow,
        split
      ),
      variation === 'late observer',
      variation
    )
  }
})

test('a startup scalar guard excludes effects only after the exact wrapper publication', () => {
  const check = (version: string, before = '', writer = '', revoked = false) => {
    const checked = inspect(
      `
      const imported = require('./version.cjs');
      let actual = imported.version;
      ${before}
      if (actual !== 'one') throw Error(consequence());
      `,
      '',
      { 'version.cjs': `"use strict"; exports.version = ${JSON.stringify(version)}; ${writer}` },
      undefined,
      true
    )
    checked.records.attachToFlow(checked.flow)
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const guard = file.statements.find(ts.isIfStatement)
    const abrupt = guard?.thenStatement
    const effect = abrupt && ts.isThrowStatement(abrupt) && ts.isCallExpression(abrupt.expression) && abrupt.expression.arguments[0]
    if (!effect) return null
    const proof = checked.ledger.capture(
      () => startupModuleScalarGuardExcludes(checked.checker, checked.flow, effect),
      (requirement) => !revoked || !requirement.commonJsOwnStore
    )
    return proof.value ? proof.requirements : null
  }
  assert.ok(check('one')?.some((receipt) => receipt.commonJsOwnStore))
  assert.equal(check('two'), null)
  assert.equal(check('one', "actual = 'two';"), null)
  assert.equal(check('one', '', 'expose(exports);'), null)
  assert.equal(check('one', '', 'exports.version = unknown();'), null)
  assert.equal(check('one', '', '', true), null)
})

test('a startup scalar read reuses the installed wrapper receipt only for the same closed surface', () => {
  const check = (before = '', replace = '', extra = '', independentRead = false) => {
    const checked = inspect(
      `
      import { version as namedVersion } from './version.cjs';
      void namedVersion;
      const imported = require('./version.cjs');
      const actual = imported.version;
      ${extra}
      if (actual !== 'one') throw Error(consequence());
      `,
      '',
      { 'version.cjs': `"use strict"; ${before} exports.version = "one"; exports.other = 0; ${replace}` },
      undefined,
      true
    )
    checked.records.attachToFlow(checked.flow)
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const guard = file.statements.find(ts.isIfStatement)
    const abrupt = guard?.thenStatement
    const effect = abrupt && ts.isThrowStatement(abrupt) && ts.isCallExpression(abrupt.expression) && abrupt.expression.arguments[0]
    if (!effect) return false
    const access = file.statements.filter(ts.isVariableStatement)[1]?.declarationList.declarations[0]?.initializer
    assert.ok(access)
    if (!replace && !extra) assert.ok(sourceCommonJsExportRequirementOf(checked.flow, access))
    if (independentRead) {
      const identities = sourceCommonJsExportIdentitiesOf(checked.flow)
      const receipt = sourceCommonJsExportRequirementOf(checked.flow, access)
      assert.ok(identities && receipt)
      const requirements = new Map(identities.requirements)
      // Exercise a separate reader premise that protects one more name than
      // the original store, e.g. a lookup that can observe a missing slot.
      const { commonJsOwnStore: _store, ...independent } = receipt
      requirements.set(access, {
        ...independent,
        prototypeKeys: { names: [...(receipt.prototypeKeys?.names ?? []), 'uninstalled'] },
        prototypeAbsentNames: [...(receipt.prototypeAbsentNames ?? []), 'uninstalled']
      })
      attachSourceCommonJsExportIdentities(checked.flow, { ...identities, requirements })
    }
    const taint = new HostMutationTaint()
    if (before) {
      const competing = checked.program.getSourceFile(entry('version.cjs'))?.statements.filter(ts.isExpressionStatement)[1]?.expression
      assert.ok(competing)
      taint.taintSurface(namedKey('version'), competing)
    }
    const context = {
      checker: checked.checker,
      identities: createIdentityTable(checked.program, checked.checker),
      globalHostMutationTaint: taint,
      isStandardLibraryDeclaration: (declaration: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(declaration.getSourceFile())
    }
    const validate = intrinsicProtocolValidator(context)
    return checked.ledger.capture(
      () => startupModuleScalarGuardExcludes(checked.checker, checked.flow, effect),
      (receipt) => !!receipt.commonJsOwnStore && validate([receipt]).length === 0
    ).value
  }
  assert.equal(check(), true)
  assert.equal(check('', '', '', true), false)
  assert.equal(check('Object.prototype.version = "two";'), false)
  assert.equal(check('', 'module.exports = { version: "two" };'), false)
  assert.equal(check('', '', 'expose(imported);'), false)
})

test('a fresh membership guard follows all closed CommonJS aliases of its factory', () => {
  const project = (second = '{ right: 2 }', extra = '') => {
    const checked = inspect(
      `
      const maker = require('./factory.cjs');
      maker.one({ left: 1 });
      maker.two(${second});
      ${extra}
      `,
      '',
      {
        'factory.cjs': `
          "use strict";
          function pack(config, result) {
            void config.marker;
            if ('marker' in config) {
              result = {};
              for (var key in config) if (key !== 'marker') result[key] = config[key];
            } else result = config;
            config = result.ref;
            return { props: result };
          }
          exports.one = pack;
          exports.two = pack;
        `
      },
      undefined,
      true
    )
    checked.records.attachToFlow(checked.flow)
    const factory = checked.program.getSourceFile(entry('factory.cjs'))!
    const owner = factory.statements.find(ts.isFunctionDeclaration)
    const returned = owner?.body?.statements.find(ts.isReturnStatement)?.expression
    if (!returned || !ts.isObjectLiteralExpression(returned)) return null
    const property = returned.properties[0]
    if (!property || !ts.isPropertyAssignment(property) || !ts.isIdentifier(property.initializer)) return null
    const selected = property.initializer
    return (
      checked.ledger
        .capture(() => sourceValueSessionOf(checked.checker, checked.flow).freshMembershipElseSourcesOf(selected))
        .value?.map((literal) => literal.getText())
        .sort() ?? null
    )
  }
  assert.deepEqual(project(), ['{ left: 1 }', '{ right: 2 }'])
  assert.equal(project('{ marker: true }'), null)
  assert.equal(project(undefined, 'expose(maker.two);'), null)
})

test('CommonJS entry aliases retain wrapper identity independently of property closure', () => {
  const check = (writer: string, cyclic = false, dynamicLoader = false) => {
    const checked = inspect(`var loaded = require('./wrapper.cjs'); useOpaque(loaded); ${dynamicLoader ? 'useOpaque(require);' : ''}`, '', {
      'wrapper.cjs': `"use strict";
          var initial = exports;
          var same = module.exports;
          exports.run = function () {};
          ${writer}
          ${cyclic ? "require('./cycle.cjs');" : ''}
        `,
      ...(cyclic && { 'cycle.cjs': `"use strict"; require('./wrapper.cjs');` })
    })
    const local = checked.program.getSourceFile(entry('wrapper.cjs'))!
    const importer = checked.program.getSourceFile(entry('source-entry.ts'))!
    const localValues = local.statements.filter(ts.isVariableStatement).flatMap((statement) => statement.declarationList.declarations)
    const load = importer.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    const initial = localValues[0]!.initializer!
    const same = localValues[1]!.initializer!
    const origin = sourceCommonJsExportValueOf(checked.flow, initial)
    const uses = origin && ts.isObjectLiteralExpression(origin) ? sourceCommonJsWrapperObjectOf(checked.flow, origin) : null
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return {
      hasWrapper: uses !== null,
      sameModuleSlot: origin !== null && sourceCommonJsExportValueOf(checked.flow, same) === origin,
      sameAcquiredValue: origin !== null && sourceCommonJsExportValueOf(checked.flow, load) === origin,
      carriesActualExportsStore: uses?.references.some(
        (ref) => ts.isPropertyAccessExpression(ref.parent) && ref.parent.name.text === 'run'
      ),
      admitsOnlyIdentity: checked.ledger.capture(() => session.valuesOf(initial)).value?.[0] === origin,
      keepsObserversOpen: checked.ledger.capture(() => session.closedValuesOf(initial)).value === null,
      withholdsOpenMember: checked.ledger.capture(() => session.memberValuesOf(initial, 'run')).value === null
    }
  }
  assert.deepEqual(check(''), {
    hasWrapper: true,
    sameModuleSlot: true,
    sameAcquiredValue: true,
    carriesActualExportsStore: true,
    admitsOnlyIdentity: true,
    keepsObserversOpen: true,
    withholdsOpenMember: true
  })
  assert.equal(check('exports = {};').hasWrapper, false)
  assert.equal(check('exports++;').hasWrapper, false)
  assert.equal(check('({ value: exports } = readUnknown());').hasWrapper, false)
  assert.equal(check('for (exports of readUnknown()) {}').hasWrapper, false)
  assert.equal(check('eval("exports = {}");').hasWrapper, false)
  assert.equal(check('module.exports = {};').sameAcquiredValue, false)
  assert.equal(check('', true).sameAcquiredValue, false)
  assert.equal(check('', false, true).sameAcquiredValue, false)
})

test('a CommonJS wrapper identity does not name a source allocation for a native slot', () => {
  const checked = inspect(
    "const mod = require('./wrapper.cjs'); mod.present;",
    '',
    { 'wrapper.cjs': '"use strict"; exports.present = 7;' },
    undefined,
    true
  )
  const consumer = checked.program.getSourceFile(entry('source-entry.ts'))!
  const statement = consumer.statements[1]
  assert.ok(statement && ts.isExpressionStatement(statement) && ts.isPropertyAccessExpression(statement.expression))
  const { expression: access } = statement
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const root = checked.ledger.capture(() => session.valuesOf(access.expression)).value?.[0]
  assert.ok(root && ts.isObjectLiteralExpression(root))
  assert.equal(sourceCommonJsWrapperObjectOf(checked.flow, root)?.openObservers, false)
  assert.equal(checked.ledger.capture(() => session.ownSlotOf(access.expression, 'present')).value, null)
})

test('a guarded call has no effects when every private caller supplies too few arguments', () => {
  const excludes = (invocations: string, beforeGuard = '', condition = '1 < arguments.length') => {
    const checked = inspect("require('./arity.cjs');", '', {
      'arity.cjs': `"use strict";
        function helper(code) {
          ${beforeGuard}
          if (${condition}) probe(arguments[1]);
        }
        ${invocations}`
    })
    const file = checked.program.getSourceFile(entry('arity.cjs'))
    assert.ok(file)
    const body = file.statements.find(ts.isFunctionDeclaration)?.body
    const guard = body?.statements.find(ts.isIfStatement)
    assert.ok(guard && ts.isExpressionStatement(guard.thenStatement) && ts.isCallExpression(guard.thenStatement.expression))
    return sourceValueSessionOf(checked.checker, checked.flow).directArgumentsCountExcludesCall(guard.thenStatement.expression)
  }
  assert.equal(excludes('helper(7); helper(9);'), true)
  assert.equal(excludes('helper(7, 9);'), false)
  assert.equal(excludes('helper(7); exports.helper = helper;'), false)
  assert.equal(excludes('helper(7);', 'arguments.length = 5;'), false)
  assert.equal(excludes('helper(7);', '', '0.3 < arguments.length - 0.7'), false)
})

test('a standard Symbol registry call uses only authenticated startup effects', () => {
  type Mode =
    | 'late'
    | 'early'
    | 'replacement'
    | 'late replacement'
    | 'unlocated replacement'
    | 'coercion'
    | 'dependency'
    | 'unknown'
    | 'unknown clean'
  const check = (mode: Mode, discarded = false) => {
    const checked = inspect("require('./symbol-startup.js');", '', {
      'symbol-startup.js': `"use strict";
        ${mode === 'unknown' || mode === 'unknown clean' ? "require('./unknown-effect.js');" : ''}
        ${mode === 'dependency' ? "require('./effect.js');" : ''}
        ${mode === 'early' ? 'possibleMutation();' : ''}
        ${mode === 'replacement' ? 'Symbol.for = function (key) { return key; };' : ''}
        ${discarded ? '' : 'var key = '}Symbol.for(${mode === 'coercion' ? '{ toString() { return "key"; } }' : '"key"'});
        ${mode === 'late replacement' ? 'Symbol.for = function (key) { return key; };' : ''}
        ${mode === 'unknown clean' ? '' : 'possibleMutation();'}
        exports.key = ${discarded ? 'true' : 'key'};`,
      ...(mode === 'dependency' && { 'effect.js': `"use strict"; possibleMutation(); exports.ready = true;` })
    })
    const file = checked.program.getSourceFile(entry('symbol-startup.js'))!
    const call = discarded
      ? file.statements
          .filter(ts.isExpressionStatement)
          .map((statement) => statement.expression)
          .find((expression) => ts.isCallExpression(expression) && expression.expression.getText() === 'Symbol.for')!
      : file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    assert.ok(ts.isCallExpression(call) && ts.isPropertyAccessExpression(call.expression))
    const identities = createIdentityTable(checked.program, checked.checker)
    const owner = checked.checker.getSymbolAtLocation(call.expression.expression)!
    const target = identities.symbolValueDeclarationId(owner, call.expression.expression)!
    const globalHostMutationTaint = new HostMutationTaint()
    const effectFile = mode === 'dependency' ? checked.program.getSourceFile(entry('effect.js'))! : file
    const sites = effectFile.statements.filter(
      (statement): statement is ts.ExpressionStatement =>
        ts.isExpressionStatement(statement) && statement.expression.getText() === 'possibleMutation()'
    )
    for (const site of sites) globalHostMutationTaint.taintObject(target, everyKey, site.expression)
    if (mode === 'replacement' || mode === 'late replacement') {
      const replacement = file.statements.find(
        (statement): statement is ts.ExpressionStatement =>
          ts.isExpressionStatement(statement) &&
          ts.isBinaryExpression(statement.expression) &&
          statement.expression.left.getText() === 'Symbol.for'
      )
      assert.ok(replacement)
      const member = checked.checker.getSymbolAtLocation(call.expression.name)!
      const memberId = identities.symbolDeclarationId(member)!
      globalHostMutationTaint.taintObject(target, namedKey('for'), replacement.expression)
      globalHostMutationTaint.taintObject(memberId, everyKey, replacement.expression)
    }
    if (mode === 'unlocated replacement') globalHostMutationTaint.taintObject(target, namedKey('for'))
    return startupIntrinsicCallHasNoUserEffects(
      {
        checker: checked.checker,
        identities,
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      checked.flow,
      call
    )
  }
  assert.equal(check('late'), true)
  assert.equal(check('early'), false)
  assert.equal(check('replacement'), false)
  assert.equal(check('late replacement'), true)
  assert.equal(check('unlocated replacement'), false)
  assert.equal(check('unknown clean'), true)
  assert.equal(check('coercion'), false)
  assert.equal(check('dependency'), false)
  assert.equal(check('unknown'), false)
  assert.equal(check('late', true), true)
  assert.equal(check('early', true), false)
  assert.equal(check('coercion', true), false)
})

test('literal Symbol registry startup calls retain only independent mutation effects', () => {
  const project = (before: string, after: string, operand = '"first"') => {
    const checked = inspect(
      `export {}; declare const key: string;
        ${before}
        var first = Symbol.for(${operand}), second = Symbol.for("second");
        ${after}
        export { first };`,
      ''
    )
    checked.records.attachToFlow(checked.flow)
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const identities = createIdentityTable(checked.program, checked.checker)
    const taint = censusGlobalHostMutations(
      checked.checker,
      identities,
      [file],
      censusUnresolvableNames(checked.checker, [file]),
      new Set(),
      checked.flow,
      wholeProgram
    )
    const object = checked.checker.resolveName('Object', file, ts.SymbolFlags.Value, false)!
    const prototype = checked.checker.getTypeOfSymbolAtLocation(object, file).getProperty('prototype')!
    const effects = [...(taint.objectWildcardSitesOf(identities.symbolDeclarationId(prototype)!) ?? [])].map((site) => site.getText(file))
    return effects.filter((effect) => effect.startsWith('Symbol.for'))
  }
  assert.deepEqual(project('', 'globalThis[key] = 0;'), [])
  assert.deepEqual(project('globalThis[key] = 0;', ''), ['Symbol.for("first")', 'Symbol.for("second")'])
  assert.ok(project('Symbol.for = function (key) { return key; };', '').includes('Symbol.for("first")'))
  assert.ok(
    project('', 'globalThis[key] = 0;', '{ toString() { return "first"; } }').includes('Symbol.for({ toString() { return "first"; } })')
  )
})

test('a primitive startup call chain discharges only authenticated intrinsic effects', () => {
  const check = (chain: string, replacement?: readonly [string, string], realmWildcard = false) => {
    const checked = inspect(`const key = ${chain};`, '')
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const call = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    assert.ok(ts.isCallExpression(call))
    const identities = createIdentityTable(checked.program, checked.checker)
    const globalHostMutationTaint = new HostMutationTaint()
    const object = checked.checker.resolveName('Object', call, ts.SymbolFlags.Value, false)!
    const prototype = checked.checker.getTypeOfSymbolAtLocation(object, call).getProperty('prototype')!
    globalHostMutationTaint.taintObject(identities.symbolDeclarationId(prototype)!, everyKey, call)
    if (realmWildcard) globalHostMutationTaint.taintSurface(everyKey, call)
    if (replacement) {
      const [owner, key] = replacement
      const binding = checked.checker.resolveName(owner, call, ts.SymbolFlags.Value, false)!
      const target =
        owner === 'Math'
          ? identities.symbolValueDeclarationId(binding, call)
          : identities.symbolDeclarationId(checked.checker.getTypeOfSymbolAtLocation(binding, call).getProperty('prototype')!)
      globalHostMutationTaint.taintObject(target!, namedKey(key))
    }
    return startupIntrinsicCallHasNoUserEffects(
      {
        checker: checked.checker,
        identities,
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      checked.flow,
      call
    )
  }
  const chain = 'Math.random().toString(36).slice(2)'
  assert.equal(check(chain), true)
  assert.equal(check(chain, ['Math', 'log']), true)
  assert.equal(check(chain, ['Math', 'random']), false)
  assert.equal(check(chain, ['Number', 'toString']), false)
  assert.equal(check(chain, ['String', 'slice']), false)
  assert.equal(check(chain, undefined, true), false)
  assert.equal(check('unknownNumber().toString(36).slice(2)'), false)
  assert.equal(check('Math.random().toString(36).slice({ valueOf() { return 2; } })'), false)
})

test('startup mutation census discharges primitive chains while retaining intrinsic replacements', () => {
  const effects = (mutation: string) => {
    const checked = inspect(
      `declare const key: string, replacement: any;
       Date[key] = 0;
       ${mutation}
       const randomKey = Math.random().toString(36).slice(2);
       const listeningMarker = "_listening" + Math.random().toString(36).slice(2);`,
      ''
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const identities = createIdentityTable(checked.program, checked.checker)
    const taint = censusGlobalHostMutations(
      checked.checker,
      identities,
      [file],
      censusUnresolvableNames(checked.checker, [file]),
      new Set(),
      checked.flow,
      wholeProgram
    )
    const object = checked.checker.resolveName('Object', file, ts.SymbolFlags.Value, false)!
    const prototype = checked.checker.getTypeOfSymbolAtLocation(object, file).getProperty('prototype')!
    const sites = taint.objectWildcardSitesOf(identities.symbolDeclarationId(prototype)!)
    return [...(sites ?? [])].map((site) => site.getText(file)).filter((site) => site.startsWith('Math.random'))
  }
  assert.deepEqual(effects(''), [])
  assert.deepEqual(effects('Math.log = replacement;'), [])
  for (const mutation of [
    'Math.random = replacement;',
    'Math = replacement;',
    'const alias: any = Math; alias.random = replacement;',
    'globalThis.Math.random = replacement;',
    'const alias = Math; const write = Reflect.set; write(alias, "random", replacement);',
    'Object.defineProperty(Math, "random", { value: replacement });',
    'Number.prototype.toString = replacement;'
  ]) {
    assert.equal(effects(mutation).length, 4, mutation)
  }
  assert.deepEqual(effects('String.prototype.slice = replacement;'), [
    'Math.random().toString(36).slice(2)',
    'Math.random().toString(36).slice(2)'
  ])
})

test('a nullable native timer alias retains authored callback effects without an opaque registration effect', () => {
  const project = (initializer: string, mutation = '', revoke = false) => {
    const checked = inspect(
      `export {};
       declare const unknownTimer: typeof nativeTimeout;
       let schedule = ${initializer};
       ${mutation}
       schedule(function () { Object.prototype.authored = 1; }, 0);`,
      '',
      {
        'native.d.ts': `/**
         * @gea-host-no-property-writes
         * @gea-host-deferred-callback
         */
        declare function nativeTimeout(callback: () => void, delay: number): void;`
      },
      (requirement) => !revoke || requirement.intrinsic !== 'HostGlobal'
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeTimeout',
          {
            declarationName: 'nativeTimeout',
            declarationFileName: entry('native.d.ts'),
            deferredCallbacks: { nativeTimeout: { parameter: 0, arity: 0 } }
          }
        ]
      ])
    )
    const identities = createIdentityTable(checked.program, checked.checker)
    const taint = censusGlobalHostMutations(
      checked.checker,
      identities,
      [file],
      censusUnresolvableNames(checked.checker, [file]),
      new Set(),
      checked.flow,
      wholeProgram
    )
    const object = checked.checker.resolveName('Object', file, ts.SymbolFlags.Value, false)!
    const prototype = checked.checker.getTypeOfSymbolAtLocation(object, file).getProperty('prototype')!
    const id = identities.symbolDeclarationId(prototype)!
    return {
      call: [...(taint.objectWildcardSitesOf(id) ?? [])].some((site) => site.getText(file).startsWith('schedule(')),
      authored: taint.keysOf(id)?.names.has('authored') === true
    }
  }
  const alias = '"function" === typeof nativeTimeout ? nativeTimeout : null'
  assert.deepEqual(project(alias), { call: false, authored: true })
  assert.deepEqual(project('unknownTimer'), { call: true, authored: true })
  assert.deepEqual(project(alias, 'schedule = unknownTimer;'), { call: true, authored: true })
  assert.deepEqual(project(alias, 'globalThis.nativeTimeout = unknownTimer;'), { call: true, authored: true })
  assert.deepEqual(project(alias, '', true), { call: true, authored: true })
})

test('standard Error, RegExp and literal string split calls need not expose argument prototypes', () => {
  const check = (prefix: string, argumentsText: string, realmWildcard = false, callee = 'Error') => {
    const checked = inspect(
      `
      ${prefix}
      function later() { throw ${callee}(${argumentsText}); }
      later();
    `,
      ''
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const body = file.statements.find(ts.isFunctionDeclaration)!.body!
    const thrown = body.statements[0]!
    assert.ok(ts.isThrowStatement(thrown) && ts.isCallExpression(thrown.expression))
    const call = thrown.expression
    const identities = createIdentityTable(checked.program, checked.checker)
    const globalHostMutationTaint = censusGlobalHostMutations(
      checked.checker,
      identities,
      [file],
      censusUnresolvableNames(checked.checker, [file]),
      new Set(),
      checked.flow,
      wholeProgram
    )
    if (callee === 'Error' || callee === 'RegExp') {
      const object = checked.checker.resolveName('Object', call, ts.SymbolFlags.Value, false)!
      globalHostMutationTaint.taintObject(identities.symbolValueDeclarationId(object, call)!, everyKey, call)
    }
    if (realmWildcard) globalHostMutationTaint.taintSurface(everyKey, call)
    return startupIntrinsicCallHasNoUserEffects(
      {
        checker: checked.checker,
        identities,
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      checked.flow,
      call
    )
  }
  assert.equal(check('', '"literal"'), true)
  assert.equal(check('Error = Error.bind(undefined);', '"literal"'), false)
  assert.equal(check('', '"literal"', true), false)
  assert.equal(check('', '{ toString() { return "message" } }'), false)
  assert.equal(check('', '"literal", { get cause() { return 1 } }'), false)
  assert.equal(check('', '"pattern"', false, 'RegExp'), true)
  assert.equal(check('', '"pattern", "i"', false, 'RegExp'), true)
  assert.equal(check('', '"pattern"', true, 'RegExp'), false)
  assert.equal(check('RegExp = RegExp.bind(undefined);', '"pattern"', false, 'RegExp'), false)
  assert.equal(check('export {}; const RegExp = (...args: string[]) => args;', '"pattern"', false, 'RegExp'), false)
  assert.equal(check('', '{ get [Symbol.match]() { return true } }', false, 'RegExp'), false)
  assert.equal(check('', '"pattern", { toString() { return "i" } }', false, 'RegExp'), false)
  assert.equal(check('', '" "', false, '"red green".split'), true)
  assert.equal(check('String.prototype.split = () => [];', '" "', false, '"red green".split'), false)
  assert.equal(check('String.prototype[Symbol.split] = () => [];', '" "', false, '"red green".split'), false)
  assert.equal(check('Object.prototype[Symbol.split] = () => [];', '" "', false, '"red green".split'), false)
  assert.equal(check('', '{ [Symbol.split]() { return [] } }', false, '"red green".split'), false)
})

test('a module-local intrinsic capture retains its identity through an ordered realm mutation', () => {
  const check = (prefix: string, cyclic = false, objectStamp = false) => {
    const checked = inspect(`require('./snapshot-lib.js');`, '', {
      'snapshot-lib.js': `"use strict";
        ${prefix}
        var copy = Object.assign;
        exports.out = copy({}, { marker: "stock" });
        function mutate(receiver, key) { receiver[key] = null }
        mutate(Object, "assign");
      `,
      ...(cyclic && { 'snapshot-cycle.js': `"use strict"; require('./snapshot-lib.js'); exports.ready = true;` })
    })
    const file = checked.program.getSourceFile(entry('snapshot-lib.js'))!
    const declaration = file.statements.find(ts.isFunctionDeclaration)!
    const writer = declaration.body!.statements[0]!
    assert.ok(ts.isExpressionStatement(writer))
    const capture = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!
    assert.ok(capture.initializer && ts.isPropertyAccessExpression(capture.initializer))
    const identities = createIdentityTable(checked.program, checked.checker)
    const owner = checked.checker.getSymbolAtLocation(capture.initializer.expression)!
    const ownerId = identities.symbolValueDeclarationId(owner, capture.initializer.expression)!
    const mutation = new HostMutationTaint()
    if (objectStamp) mutation.taintObject(ownerId, everyKey, writer.expression)
    else mutation.taintSurface(everyKey, writer.expression)
    const globalHostMutationTaint = new HostMutationTaint()
    globalHostMutationTaint.absorb(mutation)
    const proof = {
      intrinsic: 'Object' as const,
      member: 'assign',
      location: capture.initializer,
      capturedStaticMemberFlow: checked.flow
    }
    const context = {
      checker: checked.checker,
      identities,
      globalHostMutationTaint,
      isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
    }
    return { accepted: failedIntrinsicProtocolRequirements(context, [proof]).length === 0, proof, context, ownerId }
  }
  const late = check('')
  assert.equal(late.accepted, true)
  assert.equal(check('mutate(Object, "assign");').accepted, false)
  assert.equal(check(`require('./snapshot-cycle.js');`, true).accepted, false)
  late.context.globalHostMutationTaint.taintSurface(everyKey)
  assert.deepEqual(failedIntrinsicProtocolRequirements(late.context, [late.proof]), [late.proof])
  const object = check('', false, true)
  assert.equal(object.accepted, true)
  assert.equal(check('mutate(Object, "assign");', false, true).accepted, false)
  object.context.globalHostMutationTaint.taintObject(object.ownerId, everyKey)
  assert.deepEqual(failedIntrinsicProtocolRequirements(object.context, [object.proof]), [object.proof])
})

test('a captured intrinsic ignores a cross-module wildcard only after a completed require', () => {
  const check = (mode: 'later' | 'earlier' | 'independent' | 'cycle' | 'relay-return' | 'relay-late-return', surface: boolean) => {
    const checked = inspect("require('./writer.js'); require('./capture.js');", '', {
      'capture.js': `"use strict";
        ${mode === 'cycle' ? "require('./writer.js');" : ''}
        var copy = Object.assign;
        exports.copy = copy;`,
      'writer.js': `"use strict";
        ${mode === 'later' || mode === 'cycle' || mode.startsWith('relay-') ? "require('./relay.js');" : ''}
        mutate();
        ${mode === 'earlier' ? "require('./relay.js');" : ''}
        exports.ready = true;`,
      'relay.js': `"use strict";
        ${mode === 'relay-return' ? 'if (unknown) return;' : ''}
        require('./capture.js');
        ${mode === 'relay-late-return' ? 'if (unknown) return;' : ''}
        exports.ready = true;`
    })
    const capture = checked.program.getSourceFile(entry('capture.js'))!.statements.find(ts.isVariableStatement)!
    const location = capture.declarationList.declarations[0]!.initializer!
    const writer = checked.program.getSourceFile(entry('writer.js'))!
    const effect = writer.statements.find(
      (statement): statement is ts.ExpressionStatement =>
        ts.isExpressionStatement(statement) && statement.expression.getText() === 'mutate()'
    )!.expression
    assert.ok(ts.isPropertyAccessExpression(location))
    const identities = createIdentityTable(checked.program, checked.checker)
    const object = checked.checker.getSymbolAtLocation(location.expression)!
    const objectId = identities.symbolValueDeclarationId(object, location)!
    const globalHostMutationTaint = new HostMutationTaint()
    if (surface) globalHostMutationTaint.taintSurface(everyKey, effect)
    else globalHostMutationTaint.taintObject(objectId, everyKey, effect)
    return (
      failedIntrinsicProtocolRequirements(
        {
          checker: checked.checker,
          identities,
          globalHostMutationTaint,
          isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
        },
        [{ intrinsic: 'Object', member: 'assign', location, capturedStaticMemberFlow: checked.flow }]
      ).length === 0
    )
  }
  for (const surface of [true, false]) {
    assert.equal(check('later', surface), true)
    assert.equal(check('earlier', surface), false)
    assert.equal(check('independent', surface), false)
    assert.equal(check('cycle', surface), false)
    assert.equal(check('relay-return', surface), false)
    assert.equal(check('relay-late-return', surface), true)
  }
})

test('a static value import completes before the importing module can call user code', () => {
  const check = (scope: string, dependency: string, relay = '') => {
    const checked = inspect(`${scope}\nfunction run() { mutate(); } run();`, '', {
      'dependency.ts': dependency,
      'relay.ts': relay
    })
    const consumer = checked.program.getSourceFile(entry('source-entry.ts'))!
    const initialized = checked.program.getSourceFile(entry('dependency.ts'))!
    const body = consumer.statements.find(ts.isFunctionDeclaration)!.body!
    const site = body.statements[0]!
    assert.ok(ts.isExpressionStatement(site))
    return sourceModuleInitializationPrecedesSite(checked.flow, initialized, site.expression)
  }
  const dependency = 'export const value = 1; export interface Value {}'
  assert.equal(check('import { value } from "./dependency"; void value;', dependency), true)
  assert.equal(check('import "./relay";', dependency, 'export { value } from "./dependency";'), true)
  assert.equal(check('import type { Value } from "./dependency";', dependency), false)
  assert.equal(check('import { Value } from "./dependency";', dependency), false)
  assert.equal(check('import "./dependency";', 'import "./source-entry";'), false)
})

test('a fresh native channel callback inherits the order of its complete peer sends', () => {
  const check = (variation: 'late' | 'queued' | 'escaped' | 'unowned' | 'transfer', owned: boolean) => {
    const checked = inspect(
      `export {};
        const channel = ${variation === 'unowned' ? 'unknownChannel()' : 'new NativeChannel()'};
        const sender = channel.sendPort;
        function received() { mutate(); }
        ${variation === 'queued' ? 'sender.send(null);' : ''}
        channel.receivePort.callback = received;
        ${variation === 'escaped' ? 'publish(sender);' : ''}
        const initialized = Object.assign;
        sender.send(null${variation === 'transfer' ? ', []' : ''});`,
      '',
      {
        'native-channel.d.ts': `export {}; declare global {
          interface NativePort { callback: (() => void) | null; send(value: unknown, transfer?: unknown[]): void }
          interface NativeChannelConstructor { new (): { receivePort: NativePort; sendPort: NativePort } }
          const NativeChannel: NativeChannelConstructor;
          function unknownChannel(): { receivePort: NativePort; sendPort: NativePort };
        }`
      }
    )
    if (owned)
      attachSourceNativeGlobals(
        checked.flow,
        new Map([
          [
            'NativeChannel',
            {
              declarationName: 'NativeChannel',
              declarationFileName: entry('native-channel.d.ts'),
              constructionCreatesDeferredChannel: {
                endpoints: ['receivePort', 'sendPort'],
                callbackProperty: 'callback',
                sendMethod: 'send'
              }
            }
          ]
        ])
      )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const initialized = file.statements.find(
      (statement): statement is ts.VariableStatement =>
        ts.isVariableStatement(statement) && statement.getText() === 'const initialized = Object.assign;'
    )!
    const effect = file.statements.find(ts.isFunctionDeclaration)!.body!.statements[0]!
    assert.ok(ts.isExpressionStatement(effect))
    const query = () => statementCompletionPrecedesRead(checked.checker, checked.flow, initialized, effect.expression)
    const location = initialized.declarationList.declarations[0]!.initializer!
    assert.ok(ts.isPropertyAccessExpression(location))
    const identities = createIdentityTable(checked.program, checked.checker)
    const object = checked.checker.getSymbolAtLocation(location.expression)!
    const nativeChannel = checked.checker.resolveName('NativeChannel', location, ts.SymbolFlags.Value, false)!
    const globalHostMutationTaint = new HostMutationTaint()
    globalHostMutationTaint.taintObject(identities.symbolValueDeclarationId(object, location)!, everyKey, effect.expression)
    const context = {
      checker: checked.checker,
      identities,
      globalHostMutationTaint,
      isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
    }
    const capture = { intrinsic: 'Object' as const, member: 'assign', location, capturedStaticMemberFlow: checked.flow }
    const verified = failedIntrinsicProtocolRequirements(context, [capture]).length === 0
    globalHostMutationTaint.taintBinding(identities.symbolValueDeclarationId(nativeChannel, location)!)
    const rebound = failedIntrinsicProtocolRequirements(context, [capture]).length === 0
    return { proofs: [checked.ledger.capture(query), checked.ledger.capture(query)], verified, rebound }
  }
  const intact = check('late', true)
  for (const proof of intact.proofs) {
    assert.equal(proof.value, true)
    assert.ok(proof.requirements.some((requirement) => requirement.hostGlobalBinding?.declarationName === 'NativeChannel'))
  }
  assert.equal(intact.verified, true)
  assert.equal(intact.rebound, false)
  for (const variation of ['queued', 'escaped', 'unowned', 'transfer'] as const) {
    const refused = check(variation, true)
    assert.equal(refused.proofs[0]?.value, false)
    assert.equal(refused.verified, false)
  }
  assert.equal(check('late', false).verified, false)
})

test('a read CommonJS callable retains its installation proof independently of namespace lookup', () => {
  const check = (variation: 'late' | 'early' | 'open' | 'conditional' | 'deferred-sibling') => {
    const checked = inspect(
      `const api = require('./install.cjs'); api.tick(); ${variation === 'late' || variation === 'conditional' ? 'possibleMutation()' : ''}`,
      '',
      {
        'install.cjs': `"use strict";
          ${variation === 'early' ? 'possibleMutation();' : ''}
          exports.tick = function () { return 1; };
          ${variation === 'conditional' ? 'if (unknown) exports.other = 2;' : ''}
          ${variation === 'deferred-sibling' ? 'exports.change = function () { exports.other = 2; };' : ''}
          ${variation === 'open' ? 'publish(exports);' : ''}`
      },
      () => false
    )
    const file = checked.program.getSourceFile(entry('install.cjs'))!
    const consumer = checked.program.getSourceFile(entry('source-entry.ts'))!
    const writer = file.statements.find(
      (statement): statement is ts.ExpressionStatement & { expression: ts.BinaryExpression } =>
        ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression)
    )!.expression
    const candidate = sourceCommonJsCallableInstallationOf(checked.flow, writer)
    assert.equal(sourceCommonJsExportUsesOf(checked.flow, writer), null)
    if (!candidate) return null
    assert.equal(candidate.callable, writer.right)
    assert.deepEqual(
      candidate.reads.map((read) => read.getText()),
      ['api.tick']
    )
    const site = (variation === 'early' ? file : consumer).statements.find(
      (statement): statement is ts.ExpressionStatement =>
        ts.isExpressionStatement(statement) && statement.expression.getText() === 'possibleMutation()'
    )!.expression
    const globalHostMutationTaint = new HostMutationTaint()
    globalHostMutationTaint.taintSurface(everyKey, site)
    const context = {
      checker: checked.checker,
      identities: createIdentityTable(checked.program, checked.checker),
      globalHostMutationTaint,
      isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
    }
    return {
      install: failedIntrinsicProtocolRequirements(context, [candidate.requirement]).length === 0,
      guardedStatements: candidate.requirement.commonJsOwnStore?.statements.length
    }
  }
  assert.deepEqual(check('late'), { install: true, guardedStatements: 1 })
  assert.deepEqual(check('conditional'), { install: true, guardedStatements: 2 })
  assert.deepEqual(check('early'), { install: false, guardedStatements: 1 })
  assert.equal(check('open'), null)
  assert.equal(check('deferred-sibling'), null)
})

test('CommonJS startup ordering allows late observations without a separate absence receipt', () => {
  const check = (variation: 'late' | 'early-call' | 'unknown-alias' | 'early-return' | 'deny-probe' | 'open-entry') => {
    const checked = inspect(
      `const api = require('./activation.cjs');
        const tick = api.tick;
        const probe = api.absent;
        ${variation === 'unknown-alias' ? 'publish(tick);' : ''}
        tick();`,
      '',
      {
        'activation.cjs': `"use strict";
          exports.tick = function () { mutate(); };
          ${variation === 'early-return' ? 'if (unknown) return;' : ''}
          ${variation === 'early-call' ? 'exports.tick();' : ''}
          const initialized = 1;`
      },
      (requirement) => variation !== 'deny-probe' || requirement.commonJsObserverProbe === undefined,
      variation !== 'open-entry'
    )
    const file = checked.program.getSourceFile(entry('activation.cjs'))!
    const initialized = file.statements.find(ts.isVariableStatement)!
    const writer = file.statements[1]
    assert.ok(writer && ts.isExpressionStatement(writer) && ts.isBinaryExpression(writer.expression))
    const callable = writer.expression.right
    assert.ok(ts.isFunctionExpression(callable))
    const effect = callable.body.statements[0]!
    assert.ok(ts.isExpressionStatement(effect))
    return checked.ledger.capture(() => statementCompletionPrecedesRead(checked.checker, checked.flow, initialized, effect.expression))
  }
  const proven = check('late')
  assert.equal(proven.value, true)
  assert.ok(proven.requirements.some((requirement) => requirement.commonJsOwnStore !== undefined))
  assert.ok(proven.requirements.every((requirement) => requirement.commonJsObserverProbe === undefined))
  // The missing-key Get and the publication of tick both occur after the
  // provider initializes, even if the Get could invoke an inherited getter.
  for (const variant of ['unknown-alias', 'deny-probe'] as const) assert.equal(check(variant).value, true, variant)
  for (const variant of ['early-call', 'early-return', 'open-entry'] as const) assert.equal(check(variant).value, false, variant)
})

test('CommonJS startup ordering validates a wrapper and its recorded missing-key capture together', () => {
  const check = (variation: 'late' | 'grouped' | 'early' | 'missing receipt' | 'modified probe' | 'forged probe') => {
    const checked = inspect(
      "require('./startup.cjs');",
      '',
      {
        'startup.cjs': `"use strict";
          const api = require('./activation.cjs');
          const tick = api.tick;
          ${variation === 'early' ? 'tick();' : ''}
          const probe = api.absent${variation === 'grouped' ? ', secondProbe = api.alsoAbsent' : ''};
          const other = require('./other.cjs');
          tick();
          other.run();`,
        'activation.cjs': '"use strict"; exports.tick = function () { mutate(); };',
        'other.cjs': '"use strict"; exports.run = function () { otherEffect(); };'
      },
      undefined,
      true
    )
    const file = checked.program.getSourceFile(entry('activation.cjs'))!
    const store = file.statements[1]!
    assert.ok(ts.isExpressionStatement(store) && ts.isBinaryExpression(store.expression))
    assert.ok(ts.isFunctionExpression(store.expression.right))
    const effect = store.expression.right.body.statements[0]!
    assert.ok(ts.isExpressionStatement(effect))
    const otherStore = checked.program.getSourceFile(entry('other.cjs'))!.statements[1]!
    assert.ok(
      ts.isExpressionStatement(otherStore) &&
        ts.isBinaryExpression(otherStore.expression) &&
        ts.isFunctionExpression(otherStore.expression.right)
    )
    const otherEffect = otherStore.expression.right.body.statements[0]!
    assert.ok(ts.isExpressionStatement(otherEffect))
    const otherRequirement = sourceCommonJsExportInstallationOf(checked.flow, otherStore.expression)?.requirement
    assert.ok(otherRequirement?.commonJsOwnStore)
    const installed = sourceCommonJsExportInstallationOf(checked.flow, store.expression)
    assert.ok(installed?.requirement.commonJsOwnStore)
    const original = sourceCommonJsExportIdentitiesOf(checked.flow)!
    const probe = installed.probes.find((probe) => probe.absence?.commonJsObserverProbe)
    assert.ok(probe?.absence?.commonJsObserverProbe)
    if (variation === 'grouped') assert.deepEqual(probe.captureAbsence?.prototypeAbsentNames, ['absent', 'alsoAbsent'])
    if (variation === 'missing receipt')
      attachSourceCommonJsExportIdentities(checked.flow, { ...original, startupObserverReceipts: new Set() })
    if (variation === 'modified probe' || variation === 'forged probe') {
      const absence =
        variation === 'modified probe'
          ? {
              ...probe.absence,
              prototypeKeys: { names: ['other'] },
              prototypeAbsentNames: ['other']
            }
          : { ...probe.absence }
      const installations = new Map(original.exportInstallations)
      installations.set(store.expression, {
        ...installed,
        probes: installed.probes.map((candidate) => (candidate === probe ? { ...probe, absence } : candidate))
      })
      attachSourceCommonJsExportIdentities(checked.flow, { ...original, exportInstallations: installations })
    }
    const identities = createIdentityTable(checked.program, checked.checker)
    const globalHostMutationTaint = new HostMutationTaint()
    const object = checked.checker.resolveName('Object', store, ts.SymbolFlags.Value, false)!
    const prototype = checked.checker.getTypeOfSymbolAtLocation(object, store).getProperty('prototype')!
    globalHostMutationTaint.taintObject(identities.symbolDeclarationId(prototype)!, everyKey, effect.expression)
    globalHostMutationTaint.taintObject(identities.symbolDeclarationId(prototype)!, everyKey, otherEffect.expression)
    return failedIntrinsicProtocolRequirements(
      {
        checker: checked.checker,
        identities,
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      [otherRequirement]
    ).length
  }
  assert.equal(check('late'), 0)
  assert.equal(check('grouped'), 0)
  for (const variation of ['early', 'missing receipt', 'modified probe', 'forged probe'] as const)
    assert.equal(check(variation), 1, variation)
})

test('named CommonJS exports close a formal before its later reassignment', () => {
  const project = (escape = false) => {
    const checked = inspect(
      `const api = require('./activation.cjs');
        api.one({ caption: "one" }); api.two({ caption: "two" });
        ${escape ? 'publish(api.two);' : ''}`,
      '',
      {
        'activation.cjs': `"use strict";
          function render(config) { const label = config.caption; config = 0; return label }
          exports.one = render;
          exports.two = render;`
      },
      undefined,
      true
    )
    const file = checked.program.getSourceFile(entry('activation.cjs'))!
    const render = file.statements.find(ts.isFunctionDeclaration)!
    const read = checked.flow.propertyAccesses.find(
      (value) => ts.isPropertyAccessExpression(value) && value.getSourceFile() === file && value.name.text === 'caption'
    )!
    assert.ok(ts.isIdentifier(read.expression))
    const reference = read.expression
    if (!escape) {
      const callSites = checked.ledger.capture(() => commonJsDirectCallSitesOf(checked.checker, checked.flow, render))
      assert.equal(callSites.value?.length, 2)
    }
    return checked.ledger.capture(() =>
      privateDirectOrdinaryRecordOriginsOf(checked.checker, checked.flow, render.parameters[0]!, reference)
    )
  }
  const closed = project()
  assert.deepEqual(closed.value?.map((value) => value.getText()).sort(), ['{ caption: "one" }', '{ caption: "two" }'])
  assert.ok(closed.requirements.some((requirement) => requirement.commonJsOwnStore !== undefined))
  assert.equal(project(true).value, null)
})

test('a closure held in a private local cell follows its first use', () => {
  const check = (early: boolean) => {
    const checked = inspect(
      `
      export {};
      let callback;
      if (unknown) callback = function () { mutate(); };
      if (unknown) callback = function () {};
      ${early ? 'publish(callback);' : ''}
      const initialized = 1;
      callback();`,
      ''
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const initialized = file.statements.find((statement) => statement.getText() === 'const initialized = 1;')!
    let effect: ts.CallExpression | undefined
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && node.expression.getText() === 'mutate') effect = node
      ts.forEachChild(node, visit)
    }
    visit(file)
    assert.ok(effect)
    return statementCompletionPrecedesRead(checked.checker, checked.flow, initialized, effect)
  }
  assert.equal(check(false), true)
  assert.equal(check(true), false)
})

test('a CommonJS callback can cause the first effect only after its installation', () => {
  const checked = inspect(
    "const api = require('./cycle.cjs'); api.tick();",
    '',
    { 'cycle.cjs': '"use strict"; exports.tick = function () { mutate(); };' },
    undefined,
    true
  )
  const file = checked.program.getSourceFile(entry('cycle.cjs'))!
  const store = file.statements[1]
  assert.ok(store && ts.isExpressionStatement(store) && ts.isBinaryExpression(store.expression))
  const candidate = sourceCommonJsCallableInstallationOf(checked.flow, store.expression)
  assert.ok(candidate && ts.isFunctionExpression(candidate.callable))
  const site = candidate.callable.body.statements[0]!
  assert.ok(ts.isExpressionStatement(site))
  const prospective = checked.ledger.capture(() => statementCompletionPrecedesRead(checked.checker, checked.flow, store, site.expression))
  assert.equal(prospective.value, true)
  assert.ok(prospective.requirements.includes(candidate.requirement))
  const globalHostMutationTaint = new HostMutationTaint()
  globalHostMutationTaint.taintSurface(everyKey, site.expression)
  const failures = () =>
    failedIntrinsicProtocolRequirements(
      {
        checker: checked.checker,
        identities: createIdentityTable(checked.program, checked.checker),
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (source) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      [candidate.requirement]
    )
  // The installed callback cannot cause a mutation before it is reachable.
  // An independent effect at installation still invalidates that premise.
  assert.equal(failures().length, 0)
  globalHostMutationTaint.taintSurface(everyKey, store.expression)
  const rejected = failures()
  assert.equal(rejected.length, 1)
  assert.ok(rejected[0] === candidate.requirement)
})

test('ordinary array operations use exact heap origins and retain their realm effects', () => {
  const check = (variation: 'stock' | 'own override' | 'escape', seed: 'literal' | 'split' = 'literal') => {
    const checked = inspect(
      `
      export {};
      const taskHeap = ${seed === 'split' ? '"one two".split(" ")' : '[]'};
      const timerHeap = [];
      function put(heap, item) { heap.push(item); }
      function take(heap) { return heap.pop(); }
      ${variation === 'own override' ? 'taskHeap.push = replacement;' : ''}
      ${variation === 'escape' ? 'publish(taskHeap);' : ''}
      put(taskHeap, 'task');
      put(timerHeap, 'timer');
      void take(taskHeap);
      void take(timerHeap);`,
      ''
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const put = file.statements.find(ts.isFunctionDeclaration)!
    const statement = put.body!.statements[0]!
    assert.ok(ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression))
    const push = statement.expression
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    const proof = checked.ledger.capture(() => session.stockArrayOperationEffectOf(push))
    const identities = createIdentityTable(checked.program, checked.checker)
    const prototype = (name: string) => {
      const owner = checked.checker.resolveName(name, push, ts.SymbolFlags.Value, false)!
      const symbol = checked.checker.getTypeOfSymbolAtLocation(owner, push).getProperty('prototype')!
      return identities.symbolDeclarationId(symbol)!
    }
    const taint = new HostMutationTaint()
    taint.taintArgumentWildcard(prototype('Array'), push)
    const excludesOwnStamp = new HostMutationTaint()
    excludesOwnStamp.absorb(taint, new Set([push]))
    const failures = (globalHostMutationTaint: HostMutationTaint) =>
      failedIntrinsicProtocolRequirements(
        {
          checker: checked.checker,
          identities,
          globalHostMutationTaint,
          isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
        },
        proof.requirements
      ).length
    const clean = failures(excludesOwnStamp)
    excludesOwnStamp.taintObject(prototype('Array'), namedKey('push'))
    const method = failures(excludesOwnStamp)
    const numericSetter = new HostMutationTaint()
    numericSetter.taintObject(prototype('Object'), namedKey('0'))
    const replacedSplit = new HostMutationTaint()
    replacedSplit.taintObject(prototype('String'), namedKey('split'))
    return {
      admitted: proof.value,
      clean,
      directStamp: failures(taint),
      method,
      setter: failures(numericSetter),
      split: failures(replacedSplit)
    }
  }
  for (const seed of ['literal', 'split'] as const) {
    const ordinary = check('stock', seed)
    assert.equal(ordinary.admitted, true)
    assert.equal(ordinary.clean, 0)
    assert.ok(ordinary.directStamp > 0)
    assert.ok(ordinary.method > 0)
    assert.ok(ordinary.setter > 0)
    assert.equal(ordinary.split > 0, seed === 'split')
    assert.equal(check('own override', seed).admitted, false)
    assert.equal(check('escape', seed).admitted, false)
  }
})

test('ordinary array insertion does not publish an argument capability to opaque code', () => {
  const check = (variation: 'stock' | 'escape' | 'method' | 'evaluation', seed: 'literal' | 'split' = 'literal') => {
    const checked = inspect(
      "require('./provider.cjs');",
      '',
      {
        'effect.d.ts': 'declare function opaque(value: unknown): void;',
        'provider.cjs': `"use strict";
          function push(heap, node) { heap.push(${variation === 'evaluation' ? '(opaque(globalThis), node)' : 'node'}); }
          var first = ${seed === 'split' ? '"one two".split(" ")' : '[]'}, second = [];
          ${variation === 'escape' ? 'opaque(first);' : ''}
          ${variation === 'method' ? 'first.push = opaque;' : ''}
          push(first, { callback: () => globalThis });
          push(second, {});`
      },
      undefined,
      true
    )
    checked.records.attachToFlow(checked.flow)
    const { checker, flow, program } = checked
    const files = program.getSourceFiles().filter((file) => !file.isDeclarationFile)
    const taint = censusGlobalHostMutations(
      checker,
      createIdentityTable(program, checker),
      files,
      censusUnresolvableNames(checker, files),
      new Set(),
      flow,
      wholeProgram,
      undefined,
      undefined,
      undefined,
      undefined,
      program.getSourceFiles().filter((file) => file.isDeclarationFile),
      undefined,
      (call) => (call.getText() === "require('./provider.cjs')" ? 'module' : null)
    )
    const push = program.getSourceFile(entry('provider.cjs'))!.statements.find(ts.isFunctionDeclaration)!.body!.statements[0]!
    assert.ok(ts.isExpressionStatement(push) && ts.isCallExpression(push.expression))
    const sites = taint.surfaceWildcardSites
    return {
      insertion: sites?.has(push.expression),
      evaluation: [...(sites ?? [])].some((site) => site.getText() === 'opaque(globalThis)')
    }
  }
  for (const seed of ['literal', 'split'] as const) {
    assert.equal(check('stock', seed).insertion, false)
    assert.equal(check('escape', seed).insertion, true)
    assert.equal(check('method', seed).insertion, true)
    assert.equal(check('evaluation', seed).evaluation, true)
  }
})

test('ordinary array and dormant argument effects validate each other against the same census', () => {
  const check = (variation: 'stock' | 'method override' | 'live body' | 'operand effect') => {
    const checked = inspect(
      'require("./startup.cjs");',
      '',
      {
        'effect.d.ts': 'declare function opaque(value: unknown): void;',
        'startup.cjs': `"use strict";
          Date[dynamicKey()] = 3;
          const queue = require("./queue.cjs");
          queue.send();
          require("./prototype.cjs");
          queue.send();`,
        'queue.cjs': `"use strict";
          function push(heap, node) { heap.push(${variation === 'operand effect' ? '(opaque(globalThis), node)' : 'node'}); }
          const tasks = [], timers = [];
          ${variation === 'method override' ? 'tasks.push = opaque;' : ''}
          exports.send = function () { push(tasks, Object); push(timers, Object); };`,
        'prototype.cjs': `"use strict";
          function Owner() {}
          Owner.prototype.run = function () { this.updater.opaque(Object); };
          ${variation === 'live body' ? 'new Owner().run();' : ''}`
      },
      undefined,
      true
    )
    const { checker, flow, program } = checked
    const files = program.getSourceFiles().filter((file) => !file.isDeclarationFile)
    const taint = censusGlobalHostMutations(
      checker,
      createIdentityTable(program, checker),
      files,
      censusUnresolvableNames(checker, files),
      new Set(),
      flow,
      wholeProgram,
      undefined,
      undefined,
      undefined,
      undefined,
      program.getSourceFiles().filter((file) => file.isDeclarationFile),
      undefined,
      (call) => (call.expression.getText() === 'require' ? 'module' : null)
    )
    const sites = new Set(
      [...taint.taintedObjects()]
        .flatMap((identity) => [...(taint.objectWildcardSitesOf(identity) ?? [])])
        .concat([...(taint.surfaceWildcardSites ?? [])])
        .map((site) => site.getText())
    )
    return {
      dormant: sites.has('this.updater.opaque(Object)'),
      push: [...sites].some((site) => site.startsWith('heap.push(')),
      operand: sites.has('opaque(globalThis)'),
      independent: sites.has('Date[dynamicKey()]')
    }
  }
  assert.deepEqual(check('stock'), { dormant: false, push: false, operand: false, independent: true })
  assert.equal(check('method override').push, true)
  assert.equal(check('live body').dormant, true)
  assert.equal(check('operand effect').operand, true)
})

test('a closed unread CommonJS export keeps its returned callback unentered during effect replay', () => {
  const check = (reader: string, competingEffect = '', structural = false) => {
    const checked = inspect(
      `const api = require("./wrapper.cjs"); ${structural ? 'api.live(); void api.missing;' : 'void api.live;'} ${reader}`,
      '',
      {
        'effect.d.ts': 'declare function opaque(value: unknown): any;',
        'wrapper.cjs': `"use strict";
          Date[dynamicKey()] = 3;
          ${competingEffect}
          ${structural ? 'exports.now = void 0; if (unknown) exports.now = function () {}; else exports.now = function () {};' : ''}
          exports.wrap = function (callback) {
            return function () { return callback.apply(this, [Object]); };
          };
          exports.live = ${structural ? 'function () {}' : '1'};`
      },
      undefined,
      true
    )
    const { checker, flow, program } = checked
    if (structural) assert.equal(checked.records.unreadCallableStores.size, 0)
    const files = program.getSourceFiles().filter((file) => !file.isDeclarationFile)
    const taint = censusGlobalHostMutations(
      checker,
      createIdentityTable(program, checker),
      files,
      censusUnresolvableNames(checker, files),
      new Set(),
      flow,
      wholeProgram,
      undefined,
      undefined,
      undefined,
      undefined,
      program.getSourceFiles().filter((file) => file.isDeclarationFile),
      undefined,
      (call) => (call.expression.getText() === 'require' ? 'module' : null)
    )
    const sites = [...taint.taintedObjects()]
      .flatMap((identity) => [...(taint.objectWildcardSitesOf(identity) ?? [])])
      .concat([...(taint.surfaceWildcardSites ?? [])])
    return sites.some((site) => site.getText() === 'callback.apply(this, [Object])')
  }
  assert.equal(check(''), false, 'unread wrapper')
  assert.equal(check('api.wrap(opaque)();'), true, 'explicit entry')
  assert.equal(check('opaque(api);'), true, 'opaque namespace escape')
  assert.equal(check('void api[opaque("wrap")];'), true, 'dynamic key')
  assert.equal(check('', 'opaque(Object.prototype);'), true, 'competing earlier effect')
  assert.equal(check('', '', true), false, 'structural wrapper with conditional stores, sibling invocation, and missing probe')
  assert.equal(check('opaque(api.wrap);', '', true), true, 'structural wrapper with an actual reader')
  assert.equal(check('opaque(api);', '', true), true, 'structural wrapper with opaque namespace escape')
  assert.equal(check('void api[opaque("wrap")];', '', true), true, 'structural wrapper with dynamic key')
  assert.equal(
    check('', 'Object.defineProperty(Object.prototype, "missing", { get() { opaque(this.wrap); } });', true),
    true,
    'structural wrapper with inherited observer'
  )
})

test('CommonJS callable pruning preserves a wrapper whose return can skip an observed store', () => {
  const check = (early: boolean) => {
    const checked = inspect(
      "const visible = require('./partial.cjs'); unknownEffect(); void visible.present;",
      '',
      {
        'partial.cjs': `"use strict";
          exports.hidden = function () { return 1; };
          ${early ? 'if (unknown) return;' : ''}
          exports.present = 42;
          ${early ? '' : 'if (unknown) return;'}`
      },
      undefined,
      true
    )
    return [...checked.records.unreadCallableStores.keys()].map((store) => store.getText())
  }
  assert.deepEqual(check(true), [])
  assert.deepEqual(check(false), ['exports.hidden = function () { return 1; };'])
})

test('CommonJS callable pruning recognizes an unread recursive named export', () => {
  const check = (variation: 'unread' | 'read' | 'rebound' | 'dynamic') => {
    const checked = inspect(
      `const api = require('./named.cjs'); void api.present; ${variation === 'read' ? 'api.hidden(2);' : ''}`,
      '',
      {
        'named.cjs': `"use strict";
          function hidden(count) { return count ? hidden(count - 1) : 0; }
          ${variation === 'rebound' ? 'hidden = () => 1;' : ''}
          ${variation === 'dynamic' ? 'eval("hidden = () => 2");' : ''}
          exports.hidden = hidden;
          exports.present = 42;`
      },
      undefined,
      true
    )
    return checked.records.unreadCallableStores
  }
  const unread = [...check('unread')]
  assert.deepEqual(
    unread.map(([statement]) => statement.getText()),
    ['exports.hidden = hidden;']
  )
  assert.ok(unread[0]?.[1].commonJsOwnStore?.statements.includes(unread[0][0]))
  assert.equal(check('read').size, 0)
  assert.equal(check('rebound').size, 0)
  assert.equal(check('dynamic').size, 0)
})

test('CommonJS prunes a passive inline callable record only if its export is unread', () => {
  const check = (record: string, reader = '') =>
    inspect(
      `const api = require('./named.cjs'); void api.present; ${reader}`,
      '',
      {
        'named.cjs': `"use strict";
          exports.hidden = ${record};
          exports.present = 42;`
      },
      undefined,
      true
    ).records.unreadCallableStores
  const passive = '{ __proto__: null, run: function () { effect(); } }'
  const entries = [...check(passive)]
  assert.equal(entries.length, 1)
  const [store, requirement] = entries[0]!
  assert.equal(store.getText(), `exports.hidden = ${passive};`)
  assert.deepEqual(
    requirement.commonJsOwnStore?.statements.map((statement) => statement.getText()),
    [store.getText(), 'exports.present = 42;']
  )
  assert.equal(check(passive, 'const alias = api; alias.hidden.run();').size, 0)
  assert.equal(check(passive, 'publish(api);').size, 0)
  assert.equal(check('{ [effect()]: function () {} }').size, 0)
  assert.equal(check('{ get run() { return function () {}; } }').size, 0)
  assert.equal(check('{ run: function () {}, set hidden(value) {} }').size, 0)
  assert.equal(check('{ run: function () {}, ...effect() }').size, 0)
  assert.equal(check('{ run: effect() }').size, 0)
  assert.equal(check('{ __proto__: effect(), run: function () {} }').size, 0)
})

test('publishing to a stable CommonJS-backed own-data slot preserves payload observers', () => {
  const check = (variation: 'closed' | 'observer' | 'rebind' | 'unknown') => {
    const checked = inspect(
      `export {};
      const api = require('./shared.cjs')
      let receiver = api.holder
      const payload = { token: 1 }
      ${variation === 'rebind' ? 'receiver = unknownReceiver()' : ''}
      function install(flag) { receiver.current = flag ? payload : null }
      install(true)
      ${variation === 'observer' ? 'foreign(receiver.current)' : 'void receiver.current'}
      `,
      '',
      {
        'shared.cjs': `"use strict";
          exports.holder = ${variation === 'unknown' ? 'unknownReceiver()' : '{ current: null }'};`
      },
      undefined,
      true
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    attachStatedModuleSet(checked.flow, {
      entries: [file],
      files: [file, checked.program.getSourceFile(entry('shared.cjs'))!]
    })
    const declarations = file.statements.filter(ts.isVariableStatement).flatMap((statement) => [...statement.declarationList.declarations])
    const receiver = declarations.find((declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === 'receiver')!
    assert.ok(sourceCommonJsExportValueOf(checked.flow, receiver.initializer!))
    const payload = declarations.find(
      (declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === 'payload'
    )!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(payload))
  }
  const closed = check('closed')
  assert.ok(closed.value?.some(ts.isObjectLiteralExpression))
  for (const variation of ['observer', 'rebind', 'unknown'] as const) assert.equal(check(variation).value, null, variation)
})

test('a dependency callable can activate after a capturing module starts', () => {
  const check = (variation: 'late' | 'caller early' | 'provider early' | 'open alias' | 'early alias read' | 'open wrapper') => {
    const checked = inspect(
      "require('./capture-callback.cjs');",
      '',
      {
        'capture-callback.cjs': `"use strict";
          const dependency = require('./run-later.cjs');
          ${variation === 'caller early' ? 'dependency.run();' : ''}
          ${variation === 'early alias read' ? 'const early = dependency.run; publish(early);' : ''}
          ${variation === 'open wrapper' ? 'publish(dependency);' : ''}
          const capture = Object.assign;
          const invoke = dependency.run;
          ${variation === 'open alias' ? 'publish(invoke);' : ''}
          invoke();`,
        'run-later.cjs': `"use strict";
          exports.run = function () { mutate(); };
          ${variation === 'provider early' ? 'exports.run();' : ''}`
      },
      undefined,
      true
    )
    const file = checked.program.getSourceFile(entry('capture-callback.cjs'))!
    const provider = checked.program.getSourceFile(entry('run-later.cjs'))!
    const capture = file.statements.find((statement) => statement.getText() === 'const capture = Object.assign;')!
    const publication = provider.statements[1]
    assert.ok(publication && ts.isExpressionStatement(publication) && ts.isBinaryExpression(publication.expression))
    const callable = publication.expression.right
    assert.ok(ts.isFunctionExpression(callable))
    const effect = callable.body.statements[0]!
    assert.ok(ts.isExpressionStatement(effect))
    assert.equal(sourceModuleInitializationPrecedesSite(checked.flow, file, effect.expression), false)
    return checked.ledger.capture(() => statementCompletionPrecedesRead(checked.checker, checked.flow, capture, effect.expression))
  }
  const proof = check('late')
  assert.equal(proof.value, true)
  assert.ok(proof.requirements.some((requirement) => requirement.commonJsOwnStore !== undefined))
  assert.equal(check('caller early').value, false)
  assert.equal(check('provider early').value, false)
  const lateAlias = check('open alias')
  assert.equal(lateAlias.value, true)
  assert.ok(lateAlias.requirements.some((requirement) => requirement.commonJsOwnStore !== undefined))
  assert.equal(check('early alias read').value, false)
  assert.equal(check('open wrapper').value, false)
})

test('a conditionally installed error handler can first observe its cell after dependency initialization', () => {
  const check = (
    variation: 'late' | 'early caller' | 'early escape' | 'immediate invocation' | 'setter' | 'sibling' | 'sibling setter'
  ) => {
    const sibling = variation === 'sibling' || variation === 'sibling setter'
    const checked = inspect(
      'require("./consumer.cjs");',
      '',
      {
        'consumer.cjs': `"use strict";
          const api = require('./handler.cjs');
          ${variation === 'early caller' ? 'api.start(thenable);' : ''}
          const ready = require('./ready.cjs');
          api.start(thenable);
          ${sibling ? 'api.relay(thenable);' : ''}`,
        'handler.cjs': `"use strict";
          var report = typeof reportError === 'function' ? reportError :
            ${variation === 'immediate invocation' ? 'wrap(' : ''}function (error) {
              return String(error.message);
            }${variation === 'immediate invocation' ? ')' : ''};
          ${variation === 'early escape' ? 'publish(report);' : ''}
          function start(result) { result.then(noop, report); }
          exports.start = start;
          ${sibling ? 'function relay(result) { start(result); } exports.relay = relay;' : ''}`,
        'ready.cjs': '"use strict"; exports.unread = function () {};'
      },
      undefined,
      true
    )
    const ready = checked.program.getSourceFile(entry('ready.cjs'))!
    const store = ready.statements.at(-1)!
    const requirement = checked.records.unreadCallableStores.get(store)
    assert.ok(requirement)
    const handler = checked.program.getSourceFile(entry('handler.cjs'))!
    let conversion: ts.CallExpression | undefined
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && node.expression.getText() === 'String') conversion = node
      ts.forEachChild(node, visit)
    }
    visit(handler)
    assert.ok(conversion)
    const globalHostMutationTaint = new HostMutationTaint()
    // Keep coercion opaque: the ordering proof is about when it can run.
    globalHostMutationTaint.taintSurface(everyKey, conversion)
    if (variation === 'setter') globalHostMutationTaint.taintSurface(namedKey('unread'))
    if (variation === 'sibling setter') globalHostMutationTaint.taintSurface(namedKey('relay'))
    return failedIntrinsicProtocolRequirements(
      {
        checker: checked.checker,
        identities: createIdentityTable(checked.program, checked.checker),
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (source) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      [requirement]
    ).length
  }
  assert.equal(check('late'), 0)
  assert.equal(check('sibling'), 0)
  for (const variation of ['early caller', 'early escape', 'immediate invocation', 'setter', 'sibling setter'] as const)
    assert.equal(check(variation), 1, variation)
})

test('startup reads of absent CommonJS siblings can precede their first shared prototype effect', () => {
  const check = (variation: 'late' | 'early call' | 'setter' | 'open alias') => {
    const checked = inspect(
      'require("./consumer.cjs");',
      '',
      {
        'consumer.cjs': `"use strict";
          const api = require('./provider.cjs');
          var invoke = api.run,
            ${variation === 'early call' ? 'early = invoke(),' : ''}
            first = api.optional, second = api.otherOptional;
          ${variation === 'open alias' ? 'publish(api);' : ''}
          invoke();`,
        'provider.cjs': `"use strict";
          exports.run = function () { mutate(); };`
      },
      undefined,
      true
    )
    const provider = checked.program.getSourceFile(entry('provider.cjs'))!
    const writer = provider.statements.at(-1)!
    assert.ok(
      ts.isExpressionStatement(writer) && ts.isBinaryExpression(writer.expression) && ts.isFunctionExpression(writer.expression.right)
    )
    const effect = writer.expression.right.body.statements[0]!
    assert.ok(ts.isExpressionStatement(effect))
    const consumer = checked.program.getSourceFile(entry('consumer.cjs'))!
    const capture = consumer.statements.filter(ts.isVariableStatement).at(-1)!
    const reads = [...capture.declarationList.declarations].slice(-2).map((declaration) => declaration.initializer)
    const probes = reads.map((read) => {
      assert.ok(read && ts.isPropertyAccessExpression(read))
      return checked.records.absentMemberRequirementOf(read.expression, read.name.text)
    })
    if (variation === 'open alias') return probes.every((probe) => probe === null)
    const receipts = probes.filter((probe) => probe !== null)
    assert.equal(receipts.length, 2)
    assert.ok(receipts.every((receipt) => receipt.commonJsObserverProbe))
    const taint = new HostMutationTaint()
    taint.taintSurface(everyKey, effect.expression)
    if (variation === 'setter') taint.taintSurface(namedKey('otherOptional'))
    return (
      failedIntrinsicProtocolRequirements(
        {
          checker: checked.checker,
          identities: createIdentityTable(checked.program, checked.checker),
          globalHostMutationTaint: taint,
          isStandardLibraryDeclaration: (source) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
        },
        receipts
      ).length === 0
    )
  }
  assert.equal(check('late'), true)
  assert.equal(check('early call'), false)
  assert.equal(check('setter'), false)
  assert.equal(check('open alias'), true)
})

test('a private CommonJS record cannot activate members before its first export observation', () => {
  const check = (variation: 'late' | 'unread' | 'early read' | 'early probe' | 'setter' | 'open alias' | 'early local use') => {
    const observed = 'publish(api.methods);'
    const checked = inspect(
      'require("./consumer.cjs");',
      '',
      {
        'consumer.cjs': `"use strict";
          const api = require('./provider.cjs');
          ${variation === 'early read' ? observed : ''}
          ${variation === 'early probe' ? 'void api.missing;' : ''}
          const ready = require('./ready.cjs');
          ${variation === 'late' || variation === 'setter' ? observed : ''}
          ${variation === 'open alias' ? 'publish(api);' : ''}`,
        'provider.cjs': `"use strict";
          function escape(key) { return key.replace(/=/g, match => match); }
          function map(key) { return escape(key); }
          const methods = { map, again: function (key) { return map(key); } };
          ${variation === 'early local use' ? 'publish(methods);' : ''}
          exports.methods = methods;`,
        'ready.cjs': '"use strict"; exports.unread = function () {};'
      },
      undefined,
      true
    )
    const ready = checked.program.getSourceFile(entry('ready.cjs'))!
    const requirement = checked.records.unreadCallableStores.get(ready.statements.at(-1)!)
    assert.ok(requirement)
    const provider = checked.program.getSourceFile(entry('provider.cjs'))!
    const effect = provider.statements.find(ts.isFunctionDeclaration)?.body?.statements[0]
    assert.ok(effect && ts.isReturnStatement(effect) && effect.expression)
    const globalHostMutationTaint = new HostMutationTaint()
    globalHostMutationTaint.taintSurface(everyKey, effect.expression)
    if (variation === 'setter') globalHostMutationTaint.taintSurface(namedKey('methods'))
    return failedIntrinsicProtocolRequirements(
      {
        checker: checked.checker,
        identities: createIdentityTable(checked.program, checked.checker),
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (source) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      [requirement]
    ).length
  }
  assert.equal(check('late'), 0)
  assert.equal(check('unread'), 0)
  for (const variation of ['early read', 'early probe', 'setter', 'open alias', 'early local use'] as const)
    assert.equal(check(variation), 1, variation)
})

test('a later require can capture an intrinsic before an earlier dependency publishes a callable value', () => {
  const check = (readBeforeCapture: boolean) => {
    const read = 'const invoke = scheduler.run; publish(invoke);'
    const checked = inspect(
      "require('./startup.cjs');",
      '',
      {
        'startup.cjs': `"use strict";
          const scheduler = require('./scheduler.cjs');
          ${readBeforeCapture ? read : ''}
          require('./capture.cjs');
          ${readBeforeCapture ? '' : read}`,
        'capture.cjs': '"use strict"; const capture = Object.assign;',
        'scheduler.cjs': `"use strict";
          const heap = [];
          function enqueue(node) { heap.push(node); }
          exports.run = function (node) { enqueue(node); };`
      },
      undefined,
      true
    )
    const file = checked.program.getSourceFile(entry('capture.cjs'))!
    const capture = file.statements.find(ts.isVariableStatement)!
    const scheduler = checked.program.getSourceFile(entry('scheduler.cjs'))!
    const effect = scheduler.statements.find(ts.isFunctionDeclaration)!.body!.statements[0]!
    assert.ok(ts.isExpressionStatement(effect))
    return checked.ledger.capture(() => statementCompletionPrecedesRead(checked.checker, checked.flow, capture, effect.expression)).value
  }
  assert.equal(check(false), true)
  assert.equal(check(true), false)
})

test('startup ordering excludes a fallback published only by a stock Math feature test', () => {
  const check = (variation: 'stock' | 'replaced' | 'early call' | 'truthy arm' | 'shadowed') => {
    const checked = inspect(
      'require("./api.cjs");',
      '',
      {
        'api.cjs': `"use strict";
          ${variation === 'shadowed' ? 'const Math = { clz32: null, log: foreignLog };' : ''}
          var selected = Math.clz32 ? ${variation === 'truthy arm' ? 'fallback : Math.clz32' : 'Math.clz32 : fallback'},
            log = Math.log;
          function fallback(x) { x >>>= 0; return log(x); }
          ${variation === 'early call' ? 'fallback(1);' : ''}
          selected(1);
          exports.hydrate = function () {};`
      },
      variation === 'replaced' ? (receipt) => receipt.intrinsic !== 'Math' || receipt.member !== 'clz32' : undefined,
      true
    )
    const file = checked.program.getSourceFile(entry('api.cjs'))!
    const body = file.statements.find(ts.isFunctionDeclaration)!.body!
    const effect = body.statements.at(-1)!
    assert.ok(ts.isReturnStatement(effect) && effect.expression)
    return checked.ledger.capture(() =>
      statementCompletionPrecedesRead(checked.checker, checked.flow, file.statements.at(-1)!, effect.expression!)
    )
  }
  const stock = check('stock')
  assert.equal(stock.value, true)
  assert.ok(stock.requirements.some((receipt) => receipt.intrinsic === 'Math' && receipt.member === 'clz32'))
  for (const variation of ['replaced', 'early call', 'truthy arm', 'shadowed'] as const) {
    assert.equal(check(variation).value, false, variation)
  }
})

test('startup ordering waits for observers of a directly installed CommonJS record', () => {
  const check = (variation: 'late' | 'unread' | 'early read' | 'open wrapper' | 'inherited setter', nested: boolean) => {
    const record = '{ __proto__: null, run: function () { mutate(); } }'
    const route = nested ? 'runtime.nested.run' : 'runtime.run'
    const checked = inspect(
      'require("./startup.cjs");',
      '',
      {
        'startup.cjs': `"use strict";
          const api = require("./api.cjs");
          ${variation === 'open wrapper' ? 'expose(api);' : ''}
          ${variation === 'late' ? `api.${route}();` : ''}`,
        'api.cjs': `"use strict";
          exports.runtime = ${nested ? `{ nested: null, ...otherProperties, nested: ${record} }` : record};
          ${variation === 'early read' ? `exports.${route}();` : ''}
          exports.after = function () {};`
      },
      undefined,
      true
    )
    const file = checked.program.getSourceFile(entry('api.cjs'))!
    const installation = file.statements[1]!
    const after = file.statements.at(-1)!
    assert.ok(ts.isExpressionStatement(installation) && ts.isBinaryExpression(installation.expression))
    const installed = installation.expression.right
    assert.ok(ts.isObjectLiteralExpression(installed))
    const property = installed.properties[nested ? 2 : 1]!
    assert.ok(ts.isPropertyAssignment(property))
    const nestedRecord = property.initializer
    if (nested) assert.ok(ts.isObjectLiteralExpression(nestedRecord))
    const method = nested && ts.isObjectLiteralExpression(nestedRecord) ? nestedRecord.properties[1]! : property
    assert.ok(ts.isPropertyAssignment(method) && ts.isFunctionExpression(method.initializer))
    const effect = method.initializer.body.statements[0]!
    assert.ok(ts.isExpressionStatement(effect))
    const order = checked.ledger.capture(() => statementCompletionPrecedesRead(checked.checker, checked.flow, after, effect.expression))
    if (variation === 'early read' || variation === 'open wrapper') {
      assert.equal(order.value, false, variation)
      return
    }
    assert.equal(order.value, true, variation)
    assert.ok(order.requirements.some((receipt) => receipt.location === installation.expression && receipt.commonJsOwnStore))
    const identities = createIdentityTable(checked.program, checked.checker)
    const object = checked.checker.resolveName('Object', installation, ts.SymbolFlags.Value, false)!
    const prototype = checked.checker.getTypeOfSymbolAtLocation(object, installation).getProperty('prototype')!
    const globalHostMutationTaint = new HostMutationTaint()
    globalHostMutationTaint.taintObject(
      identities.symbolDeclarationId(prototype)!,
      namedKey('runtime'),
      variation === 'inherited setter' ? undefined : effect.expression
    )
    const failures = failedIntrinsicProtocolRequirements(
      {
        checker: checked.checker,
        identities,
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (source) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      order.requirements
    )
    assert.equal(failures.length, variation === 'inherited setter' ? 1 : 0, variation)
  }
  for (const variation of ['late', 'unread', 'early read', 'open wrapper', 'inherited setter'] as const) {
    check(variation, false)
    check(variation, true)
  }
})

test('startup ordering does not observe the left side of a pruned CommonJS store', () => {
  for (const earlyRead of [false, true]) {
    const checked = inspect(
      `const provider = require("./provider.cjs");
       ${earlyRead ? 'provider.runtime.run();' : ''}
       marker();`,
      '',
      {
        'provider.cjs': `"use strict";
          exports.runtime = { __proto__: null, run: function () { mutate(); } };
          exports.unused = function () {};`
      },
      undefined,
      true
    )
    const provider = checked.program.getSourceFile(entry('provider.cjs'))!
    const install = provider.statements[1]!
    const unused = provider.statements[2]!
    const boundary = checked.program.getSourceFile(entry('source-entry.ts'))!.statements.at(-1)!
    assert.ok(ts.isExpressionStatement(install) && ts.isBinaryExpression(install.expression))
    assert.ok(ts.isObjectLiteralExpression(install.expression.right))
    const property = install.expression.right.properties[1]!
    assert.ok(ts.isPropertyAssignment(property) && ts.isFunctionExpression(property.initializer))
    const effect = property.initializer.body.statements[0]!
    assert.ok(ts.isExpressionStatement(effect))
    const prune = checked.records.unreadCallableStores.get(unused)
    assert.ok(prune)
    const files = checked.program.getSourceFiles().filter((file) => !file.isDeclarationFile)
    const prunedStatements = new Map([[unused, prune]])
    const reachable = censusReachability({ checker: checked.checker, files, entries: files, excludedStatements: prunedStatements })
    const flow = indexValueFlow(checked.checker, files, reachable)
    attachDeferredIntrinsicProtocolLedger(flow, checked.ledger)
    censusCommonJsModuleRecords(
      checked.checker,
      checked.program.getSourceFiles(),
      checked.globals,
      (specifier, containing) => resolve(containing, '..', specifier),
      (name) => checked.program.getSourceFile(name) ?? null,
      flow,
      { isEntry: (file) => file.fileName === entry('source-entry.ts'), prunedStatements, builtinModules: undefined }
    ).attachToFlow(flow)
    const observation = sourceCommonJsExportInstallationOf(flow, install.expression)
    assert.ok(observation?.runtimeReadersClosed)
    assert.equal(
      observation.probes.some(({ read }) => read.getText() === 'exports.unused'),
      false
    )
    assert.equal(
      checked.ledger.capture(() => statementCompletionPrecedesRead(checked.checker, flow, boundary, effect.expression)).value,
      !earlyRead
    )
    const identities = createIdentityTable(checked.program, checked.checker)
    const object = checked.checker.resolveName('Object', unused, ts.SymbolFlags.Value, false)!
    const prototype = checked.checker.getTypeOfSymbolAtLocation(object, unused).getProperty('prototype')!
    const globalHostMutationTaint = new HostMutationTaint()
    globalHostMutationTaint.taintObject(identities.symbolDeclarationId(prototype)!, namedKey('unused'))
    assert.deepEqual(
      failedIntrinsicProtocolRequirements(
        {
          checker: checked.checker,
          identities,
          globalHostMutationTaint,
          isStandardLibraryDeclaration: (source) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
        },
        [prune]
      ),
      [prune]
    )
  }
})

test('a private deferred channel authenticates its own earlier constructor lookup', () => {
  const check = (variation: 'late' | 'early' | 'unlocated' | 'rebound' | 'open endpoint' | 'other channel') => {
    const checked = inspect(
      `export {};
        earlyEffect();
        ${
          variation === 'other channel'
            ? `const other = new NativeChannel();
               other.port1.onmessage = receiveOther;
               other.port2.postMessage(null);
               function receiveOther() { otherEffect(); }`
            : ''
        }
        let notify;
        if (typeof NativeChannel !== "undefined") {
          var channel = new NativeChannel(), port = channel.port2;
          channel.port1.onmessage = receive;
          ${variation === 'open endpoint' ? 'expose(port);' : ''}
          notify = () => { port.postMessage(null); };
        }
        notify();
        function receive() { callbackEffect(); }`,
      '',
      { 'channel.d.ts': 'declare const NativeChannel: new () => any;' }
    )
    const configured: HostOwnedDeclaration = {
      declarationName: 'NativeChannel',
      declarationFileName: entry('channel.d.ts'),
      constructionCreatesDeferredChannel: { endpoints: ['port1', 'port2'], callbackProperty: 'onmessage', sendMethod: 'postMessage' }
    }
    attachSourceNativeGlobals(checked.flow, new Map([['NativeChannel', configured]]))
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const sites = new Map<string, ts.Expression>()
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node) && node.text === 'receive' && !sites.has(node.text)) sites.set(node.text, node)
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) sites.set(node.expression.text, node)
      ts.forEachChild(node, visit)
    }
    visit(file)
    const registration = hostDeferredChannelSendSites(checked.checker, checked.flow, sites.get('receive')!)
    if (variation === 'open endpoint') {
      assert.equal(registration, null)
      return
    }
    assert.ok(registration)
    const pointwise = registration.requirement
    const global = { intrinsic: 'HostGlobal', location: pointwise.location, hostGlobalBinding: configured } as const
    const globalHostMutationTaint = new HostMutationTaint()
    const identities = createIdentityTable(checked.program, checked.checker)
    if (variation === 'rebound') {
      const symbol = checked.checker.getSymbolAtLocation(pointwise.location)!
      const identity = identities.symbolValueDeclarationId(symbol, pointwise.location)
      assert.ok(identity)
      globalHostMutationTaint.taintBinding(identity)
    } else {
      const effect = variation === 'early' ? 'earlyEffect' : variation === 'other channel' ? 'otherEffect' : 'callbackEffect'
      globalHostMutationTaint.taintSurface(everyKey, variation === 'unlocated' ? undefined : sites.get(effect))
    }
    const failures = failedIntrinsicProtocolRequirements(
      {
        checker: checked.checker,
        identities,
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (source) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      [pointwise, global]
    )
    assert.deepEqual(failures, variation === 'late' ? [global] : [pointwise, global])
  }
  for (const variation of ['late', 'early', 'unlocated', 'rebound', 'open endpoint', 'other channel'] as const) check(variation)
})

test('a private channel admits deferred callback entry without inventing a source call frame', () => {
  for (const variant of ['closed', 'escaped', 'spread send', 'formal', 'arguments', 'receiver', 'new target', 'denied receipt'] as const) {
    const checked = inspect(
      `export {};
      const captured = 42;
      const channel = new NativeChannel();
      channel.port1.onmessage = receive;
      ${variant === 'escaped' ? 'expose(channel.port2);' : ''}
      channel.port2.postMessage(${variant === 'spread send' ? '...[null]' : 'null'});
      function receive(${variant === 'formal' ? 'event: unknown' : ''}) {
        ${variant === 'arguments' ? 'void arguments[0];' : ''}
        ${variant === 'receiver' ? 'void this;' : ''}
        ${variant === 'new target' ? 'void new.target;' : ''}
        capture(captured);
      }
      function capture(value: number) { void value; }`,
      '',
      { 'channel.d.ts': 'declare const NativeChannel: new () => any;' }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'NativeChannel',
          {
            declarationName: 'NativeChannel',
            declarationFileName: entry('channel.d.ts'),
            constructionCreatesDeferredChannel: { endpoints: ['port1', 'port2'], callbackProperty: 'onmessage', sendMethod: 'postMessage' }
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const [receive, capture] = file.statements.filter(ts.isFunctionDeclaration)
    const source = sourceValueSessionOf(checked.checker, checked.flow)
    let denied = false
    const accepted =
      variant === 'denied receipt'
        ? (receipt: IntrinsicProtocolRequirement) => {
            if (!receipt.hostDeferredChannelCapture) return true
            denied = true
            return false
          }
        : undefined
    const inventory = checked.ledger.capture(() => source.callerSitesOf(receive!), accepted)
    assert.equal(inventory.value, null)
    assert.equal(
      inventory.requirements.some((receipt) => receipt.hostDeferredChannelCapture),
      variant === 'closed',
      variant
    )
    assert.equal(denied, variant === 'denied receipt', variant)
    assert.equal(checked.ledger.capture(() => source.privateCallableExecutionOf(receive!), accepted).value, null)
    if (variant === 'closed') {
      const observed = checked.ledger.capture(() => source.parameterValuesOf(capture!.parameters[0]!))
      assert.deepEqual(
        observed.value?.map((value) => value.getText()),
        ['42']
      )
    }
  }
})

test('CommonJS startup ordering authenticates a passive prototype dependency on its own wrapper', () => {
  const check = (variation: 'late' | 'early' | 'unlocated' | 'setter') => {
    const checked = inspect(
      'require("./startup.cjs");',
      '',
      {
        'startup.cjs': `"use strict";
          const api = require("./prototype.cjs");
          const second = require("./second.cjs");
          void api.Owner;
          void api.live;
          second.run();`,
        'second.cjs': '"use strict"; exports.run = function () { otherEffect(); };',
        'prototype.cjs': `"use strict";
          function Owner() {}
          Owner.prototype.run = function () { mutate(); };
          exports.Owner = Owner;
          ${variation === 'early' ? 'new Owner().run();' : ''}
          exports.live = 1;`
      },
      undefined,
      true
    )
    const file = checked.program.getSourceFile(entry('prototype.cjs'))!
    const store = file.statements.at(-1)!
    const install = file.statements[2]!
    assert.ok(ts.isExpressionStatement(store) && ts.isBinaryExpression(store.expression))
    assert.ok(ts.isExpressionStatement(install) && ts.isBinaryExpression(install.expression))
    const method = install.expression.right
    assert.ok(ts.isFunctionExpression(method))
    const effect = method.body.statements[0]!
    assert.ok(ts.isExpressionStatement(effect))
    const second = checked.program.getSourceFile(entry('second.cjs'))!.statements.at(-1)!
    assert.ok(
      ts.isExpressionStatement(second) && ts.isBinaryExpression(second.expression) && ts.isFunctionExpression(second.expression.right)
    )
    const otherEffect = second.expression.right.body.statements[0]!
    assert.ok(ts.isExpressionStatement(otherEffect))
    const requirement = sourceCommonJsExportInstallationOf(checked.flow, store.expression)?.requirement
    assert.ok(requirement?.commonJsOwnStore)
    const identities = createIdentityTable(checked.program, checked.checker)
    const globalHostMutationTaint = new HostMutationTaint()
    const object = checked.checker.resolveName('Object', store, ts.SymbolFlags.Value, false)!
    const prototype = checked.checker.getTypeOfSymbolAtLocation(object, store).getProperty('prototype')!
    const prototypeId = identities.symbolDeclarationId(prototype)!
    globalHostMutationTaint.taintObject(prototypeId, everyKey, variation === 'unlocated' ? undefined : effect.expression)
    globalHostMutationTaint.taintObject(prototypeId, everyKey, otherEffect.expression)
    if (variation === 'setter') globalHostMutationTaint.taintObject(prototypeId, namedKey('run'), install.expression.left)
    return failedIntrinsicProtocolRequirements(
      {
        checker: checked.checker,
        identities,
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      [requirement]
    ).length
  }
  assert.equal(check('late'), 0)
  for (const variation of ['early', 'unlocated', 'setter'] as const) assert.equal(check(variation), 1, variation)
})

test('CommonJS startup reauthenticates passive data stores through a derived prototype alias', () => {
  const check = (variation: 'late' | 'opaque' | 'rebound' | 'setter') => {
    const checked = inspect(
      'require("./startup.cjs");',
      '',
      {
        'startup.cjs': `"use strict";
          const api = require("./prototype.cjs");
          const second = require("./second.cjs");
          void api.Base; void api.Derived; void api.live;
          second.run();`,
        'second.cjs': '"use strict"; exports.run = function () { otherEffect(); };',
        'prototype.cjs': `"use strict";
          const assign = Object.assign;
          function Base() {}
          Base.prototype.run = function () { mutate(); };
          function Dummy() {}
          Dummy.prototype = Base.prototype;
          function Derived() {}
          let derived = (Derived.prototype = new Dummy());
          derived.constructor = Derived;
          assign(derived, Base.prototype);
          ${variation === 'opaque' ? 'expose(derived);' : ''}
          ${variation === 'rebound' ? 'derived = replacement;' : ''}
          derived.marker = true;
          exports.Base = Base;
          exports.Derived = Derived;
          exports.live = 1;`
      },
      undefined,
      true
    )
    const file = checked.program.getSourceFile(entry('prototype.cjs'))!
    const store = file.statements.at(-1)!
    const install = file.statements.find((statement) => statement.getText().startsWith('Base.prototype.run ='))!
    assert.ok(ts.isExpressionStatement(store) && ts.isBinaryExpression(store.expression))
    assert.ok(ts.isExpressionStatement(install) && ts.isBinaryExpression(install.expression))
    const method = install.expression.right
    assert.ok(ts.isFunctionExpression(method))
    const effect = method.body.statements[0]!
    assert.ok(ts.isExpressionStatement(effect))
    const second = checked.program.getSourceFile(entry('second.cjs'))!.statements.at(-1)!
    assert.ok(
      ts.isExpressionStatement(second) && ts.isBinaryExpression(second.expression) && ts.isFunctionExpression(second.expression.right)
    )
    const otherEffect = second.expression.right.body.statements[0]!
    assert.ok(ts.isExpressionStatement(otherEffect))
    const requirement = sourceCommonJsExportInstallationOf(checked.flow, store.expression)?.requirement
    assert.ok(requirement?.commonJsOwnStore)
    const identities = createIdentityTable(checked.program, checked.checker)
    const object = checked.checker.resolveName('Object', store, ts.SymbolFlags.Value, false)!
    const prototype = checked.checker.getTypeOfSymbolAtLocation(object, store).getProperty('prototype')!
    const prototypeId = identities.symbolDeclarationId(prototype)!
    const globalHostMutationTaint = new HostMutationTaint()
    globalHostMutationTaint.taintObject(prototypeId, everyKey, effect.expression)
    globalHostMutationTaint.taintObject(prototypeId, everyKey, otherEffect.expression)
    if (variation === 'setter') globalHostMutationTaint.taintObject(prototypeId, namedKey('marker'), install.expression.left)
    return failedIntrinsicProtocolRequirements(
      {
        checker: checked.checker,
        identities,
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      [requirement]
    ).length
  }
  assert.equal(check('late'), 0)
  for (const variation of ['opaque', 'rebound', 'setter'] as const) assert.equal(check(variation), 1, variation)
})

test('CommonJS startup ordering proves the argument effect of an earlier stock literal split', () => {
  const check = (variation: 'stock' | 'method' | 'string hook' | 'object hook' | 'mixed') => {
    const checked = inspect(
      'const api = require("./split.cjs"); void api.live;',
      '',
      {
        'split.cjs': `"use strict";
          mutate();
          const parts = "first second".split(" ");
          exports.live = 1;`
      },
      undefined,
      true
    )
    const file = checked.program.getSourceFile(entry('split.cjs'))!
    const authored = file.statements[1]
    const allocation = file.statements[2]
    const store = file.statements[3]
    assert.ok(authored && ts.isExpressionStatement(authored))
    assert.ok(allocation && ts.isVariableStatement(allocation))
    assert.ok(store && ts.isExpressionStatement(store) && ts.isBinaryExpression(store.expression))
    const split = allocation.declarationList.declarations[0]!.initializer
    assert.ok(split && ts.isCallExpression(split))
    const requirement = sourceCommonJsExportInstallationOf(checked.flow, store.expression)?.requirement
    assert.ok(requirement?.commonJsOwnStore)
    const identities = createIdentityTable(checked.program, checked.checker)
    const prototypeOf = (name: string) => {
      const owner = checked.checker.resolveName(name, store, ts.SymbolFlags.Value, false)!
      const prototype = checked.checker.getTypeOfSymbolAtLocation(owner, store).getProperty('prototype')!
      return identities.symbolDeclarationId(prototype)!
    }
    const globalHostMutationTaint = new HostMutationTaint()
    globalHostMutationTaint.taintArgumentWildcard(prototypeOf('Object'), split)
    if (variation === 'mixed') globalHostMutationTaint.taintObject(prototypeOf('Object'), everyKey, split)
    if (variation === 'method') globalHostMutationTaint.taintObject(prototypeOf('String'), namedKey('split'), authored.expression)
    if (variation === 'string hook' || variation === 'object hook') {
      const owner = variation === 'string hook' ? 'String' : 'Object'
      globalHostMutationTaint.taintObject(prototypeOf(owner), namedKey('@@split'), authored.expression)
    }
    return failedIntrinsicProtocolRequirements(
      {
        checker: checked.checker,
        identities,
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      [requirement]
    ).length
  }
  assert.equal(check('stock'), 0)
  for (const variation of ['method', 'string hook', 'object hook', 'mixed'] as const) assert.equal(check(variation), 1, variation)
})

test('CommonJS startup orders literal static calls using each exact member receipt', () => {
  const check = (variation: 'stock' | 'string method' | 'symbol method' | 'coercion' | 'mixed') => {
    const checked = inspect(
      'const api = require("./scalar.cjs"); void api.live;',
      '',
      {
        'scalar.cjs': `"use strict";
          mutate();
          const symbol = Symbol.for("startup key");
          const text = String.fromCharCode(${variation === 'coercion' ? '{ valueOf() { return 32 } }' : '32'});
          exports.live = 1;`
      },
      undefined,
      true
    )
    const file = checked.program.getSourceFile(entry('scalar.cjs'))!
    const [, authored, symbol, text, store] = file.statements
    assert.ok(authored && ts.isExpressionStatement(authored))
    assert.ok(store && ts.isExpressionStatement(store) && ts.isBinaryExpression(store.expression))
    const requirement = sourceCommonJsExportInstallationOf(checked.flow, store.expression)?.requirement
    assert.ok(requirement?.commonJsOwnStore)
    const identities = createIdentityTable(checked.program, checked.checker)
    const ownerOf = (name: string) => checked.checker.resolveName(name, store, ts.SymbolFlags.Value, false)!
    const ownerIdentity = (name: string) => identities.symbolValueDeclarationId(ownerOf(name), store)!
    const prototype = checked.checker.getTypeOfSymbolAtLocation(ownerOf('Object'), store).getProperty('prototype')!
    const object = identities.symbolDeclarationId(prototype)!
    const globalHostMutationTaint = new HostMutationTaint()
    for (const allocation of [symbol, text]) {
      assert.ok(allocation && ts.isVariableStatement(allocation))
      const call = allocation.declarationList.declarations[0]!.initializer
      assert.ok(call && ts.isCallExpression(call))
      globalHostMutationTaint.taintArgumentWildcard(object, call)
      globalHostMutationTaint.taintArgumentWildcard(ownerIdentity('Symbol'), call)
      globalHostMutationTaint.taintArgumentWildcard(ownerIdentity('String'), call)
      if (variation === 'mixed' && allocation === text) globalHostMutationTaint.taintObject(object, everyKey, call)
    }
    if (variation === 'string method')
      globalHostMutationTaint.taintObject(ownerIdentity('String'), namedKey('fromCharCode'), authored.expression)
    if (variation === 'symbol method') globalHostMutationTaint.taintObject(ownerIdentity('Symbol'), namedKey('for'), authored.expression)
    return failedIntrinsicProtocolRequirements(
      {
        checker: checked.checker,
        identities,
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      [requirement]
    ).length
  }
  assert.equal(check('stock'), 0)
  for (const variation of ['string method', 'symbol method', 'coercion', 'mixed'] as const) assert.equal(check(variation), 1, variation)
})

test('CommonJS startup ordering proves cross-wrapper first effects as one cohort', () => {
  const check = (variation: 'late' | 'early' | 'unlocated' | 'decorated') => {
    const checked = inspect(
      'require("./startup.cjs");',
      '',
      {
        'startup.cjs': `"use strict";
          const first = require("./first.cjs");
          ${variation === 'early' ? 'first.run();' : ''}
          const second = require("./second.cjs");
          first.run();
          second.run();`,
        'first.cjs': '"use strict"; exports.run = function () { firstEffect(); };',
        'second.cjs': '"use strict"; exports.run = function () { secondEffect(); };'
      },
      undefined,
      true
    )
    const stores = ['first.cjs', 'second.cjs'].map((name) => {
      const file = checked.program.getSourceFile(entry(name))!
      const statement = file.statements.at(-1)!
      assert.ok(ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression))
      const store = statement.expression
      assert.ok(ts.isFunctionExpression(store.right))
      const effect = store.right.body.statements[0]!
      assert.ok(ts.isExpressionStatement(effect))
      const installation = sourceCommonJsExportInstallationOf(checked.flow, store)
      assert.ok(installation)
      return { store, body: store.right, effect: effect.expression, installation }
    })
    const requirements = stores.map(({ installation }) => installation.requirement)
    if (variation === 'decorated') {
      const original = sourceCommonJsExportIdentitiesOf(checked.flow)!
      const installations = new Map(original.exportInstallations)
      const second = stores[1]!
      const decorated = { ...second.installation.requirement, passivePrototypeFirstEntry: [second.body] }
      installations.set(second.store, { ...second.installation, requirement: decorated })
      attachSourceCommonJsExportIdentities(checked.flow, { ...original, exportInstallations: installations })
      requirements[1] = decorated
    }
    const globalHostMutationTaint = new HostMutationTaint()
    for (const { effect } of stores) globalHostMutationTaint.taintSurface(everyKey, effect)
    if (variation === 'unlocated') globalHostMutationTaint.taintSurface(everyKey)
    const context = {
      checker: checked.checker,
      identities: createIdentityTable(checked.program, checked.checker),
      globalHostMutationTaint,
      isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
    }
    const failuresOf = intrinsicProtocolValidator(context)
    const failures = requirements.flatMap((requirement) => failuresOf([requirement]))
    assert.deepEqual(
      failures,
      requirements.flatMap((requirement) => failedIntrinsicProtocolRequirements(context, [requirement]))
    )
    assert.deepEqual(failures, failedIntrinsicProtocolRequirements(context, requirements))
    if (variation === 'late') assert.equal(failures.length, 0)
    else if (variation === 'decorated') assert.ok(failures.includes(requirements[0]!))
    else assert.ok(failures.includes(requirements[1]!), variation)
  }
  for (const variation of ['late', 'early', 'unlocated', 'decorated'] as const) check(variation)
})

test('joint startup orders private collection inserts by all argument publication sites', () => {
  const cases = [
    'late',
    'early read',
    'early escape',
    'early own replacement',
    'late call with replaced prototype method',
    'fluent escape',
    'prototype write',
    'constructor write',
    'ordinary effect',
    'argument evaluation',
    'alternate arity',
    'spread'
  ] as const
  const variants = (['Set', 'Map'] as const).flatMap((collection) => cases.map((variation) => [collection, variation] as const))
  for (const [collection, variation] of variants) {
    const method = collection === 'Set' ? 'add' : 'set'
    const usualFirstArgs = collection === 'Set' ? 'shared[0]' : 'shared[0], shared[1]'
    const wrongArity = collection === 'Set' ? 'shared[0], shared[1]' : 'shared[0]'
    const firstArgs = variation === 'spread' ? '...shared' : variation === 'alternate arity' ? wrongArity : usualFirstArgs
    const secondArgs = collection === 'Set' ? 'shared[1]' : 'shared[1], shared[0]'
    const lateCall = variation === 'late call with replaced prototype method'
    const insertions = `
      ${variation === 'fluent escape' ? 'const escaped = ' : ''}owned.${method}(${firstArgs});
      owned.${method}(${secondArgs});`
    const checked = inspect(
      'require("./startup.cjs");',
      '',
      {
        'startup.cjs': `"use strict";
          const first = require("./first.cjs");
          const second = require("./second.cjs");
          first.run();
          second.run();`,
        'first.cjs': '"use strict"; exports.run = function () { firstEffect(); };',
        'second.cjs': `"use strict";
          const owned = new ${collection}();
          ${variation === 'early own replacement' ? `owned.${method} = effect;` : ''}
          ${lateCall ? '' : insertions}
          ${variation === 'early read' ? 'owned.forEach(consume);' : ''}
          ${variation === 'early escape' ? 'expose(owned);' : ''}
          exports.run = function () { ${lateCall ? insertions : ''} owned.forEach(consume); secondEffect(); };`
      },
      undefined,
      true
    )
    const files = ['first.cjs', 'second.cjs'].map((name) => checked.program.getSourceFile(entry(name))!)
    const stores = files.map((file) => {
      const statement = file.statements.at(-1)!
      assert.ok(ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression))
      assert.ok(ts.isFunctionExpression(statement.expression.right))
      const effect = statement.expression.right.body.statements.at(-1)!
      assert.ok(ts.isExpressionStatement(effect))
      const installation = sourceCommonJsExportInstallationOf(checked.flow, statement.expression)
      assert.ok(installation)
      return { effect: effect.expression, requirement: installation.requirement }
    })
    const inserts: ts.CallExpression[] = []
    const findInserts = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && node.expression.getText() === `owned.${method}`) inserts.push(node)
      ts.forEachChild(node, findInserts)
    }
    const second = files[1]!
    findInserts(second)
    assert.equal(inserts.length, 2)
    const identities = createIdentityTable(checked.program, checked.checker)
    const prototypeId = (name: string) => {
      const owner = checked.checker.resolveName(name, second, ts.SymbolFlags.Value, false)!
      const prototype = checked.checker.getTypeOfSymbolAtLocation(owner, second).getProperty('prototype')!
      return identities.symbolDeclarationId(prototype)!
    }
    const globalHostMutationTaint = new HostMutationTaint()
    for (const { effect } of stores) globalHostMutationTaint.taintObject(prototypeId('Object'), everyKey, effect)
    for (const insert of inserts) globalHostMutationTaint.taintArgumentWildcard(prototypeId('Object'), insert)
    if (variation === 'prototype write' || lateCall) globalHostMutationTaint.taintObject(prototypeId(collection), namedKey(method))
    if (variation === 'constructor write') {
      const owner = checked.checker.resolveName(collection, second, ts.SymbolFlags.Value, false)!
      globalHostMutationTaint.taintBinding(identities.symbolValueDeclarationId(owner, second)!)
    }
    if (variation === 'ordinary effect') globalHostMutationTaint.taintObject(prototypeId('Object'), everyKey, inserts[0])
    if (variation === 'argument evaluation') globalHostMutationTaint.taintObject(prototypeId('Object'), everyKey, inserts[0]!.arguments[0])
    const failures = failedIntrinsicProtocolRequirements(
      {
        checker: checked.checker,
        identities,
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      stores.map(({ requirement }) => requirement)
    )
    assert.equal(failures.includes(stores[1]!.requirement), variation !== 'late' && !lateCall, `${collection}: ${variation}`)
  }
})

test('joint CommonJS startup ordering includes the native channel activation frontier', () => {
  const check = (variation: 'late' | 'early' | 'before registration' | 'unlocated' | 'escaped') => {
    const checked = inspect(
      'require("./startup.cjs");',
      '',
      {
        'startup.cjs': `"use strict";
          const first = require("./first.cjs"), second = require("./second.cjs");
          first.run();
          second.run();`,
        'first.cjs': `"use strict";
          ${variation === 'early' ? 'earlyEffect();' : ''}
          const channel = new NativeChannel();
          ${variation === 'before registration' ? 'earlyEffect();' : ''}
          channel.port1.onmessage = receive;
          ${variation === 'escaped' ? 'expose(channel.port2);' : ''}
          exports.run = function () { channel.port2.postMessage(null); };
          function receive() { firstEffect(); }`,
        'second.cjs': '"use strict"; exports.run = function () { secondEffect(); };',
        'channel.d.ts': 'declare const NativeChannel: new () => any;'
      },
      undefined,
      true
    )
    const configured: HostOwnedDeclaration = {
      declarationName: 'NativeChannel',
      declarationFileName: entry('channel.d.ts'),
      constructionCreatesDeferredChannel: { endpoints: ['port1', 'port2'], callbackProperty: 'onmessage', sendMethod: 'postMessage' }
    }
    attachSourceNativeGlobals(checked.flow, new Map([['NativeChannel', configured]]))
    const globalHostMutationTaint = new HostMutationTaint()
    const writes = ['first.cjs', 'second.cjs'].map((name) => {
      const file = checked.program.getSourceFile(entry(name))!
      const visit = (node: ts.Node): void => {
        if (
          ts.isCallExpression(node) &&
          ts.isIdentifier(node.expression) &&
          ['firstEffect', 'secondEffect', 'earlyEffect'].includes(node.expression.text)
        )
          globalHostMutationTaint.taintSurface(everyKey, node)
        ts.forEachChild(node, visit)
      }
      visit(file)
      const statement = file.statements.find((site) => site.getText(file).startsWith('exports.run'))
      assert.ok(statement && ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression))
      const installation = sourceCommonJsExportInstallationOf(checked.flow, statement.expression)
      assert.ok(installation)
      return installation.requirement
    })
    if (variation === 'unlocated') globalHostMutationTaint.taintSurface(everyKey)
    const failures = failedIntrinsicProtocolRequirements(
      {
        checker: checked.checker,
        identities: createIdentityTable(checked.program, checked.checker),
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (source) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      writes
    )
    if (variation === 'late') assert.equal(failures.length, 0)
    else assert.ok(failures.length > 0, variation)
  }
  for (const variation of ['late', 'early', 'before registration', 'unlocated', 'escaped'] as const) check(variation)
})

test('joint CommonJS startup ordering includes the original prototype marker and method installations', () => {
  const check = (variation: 'late' | 'early body' | 'before method' | 'unlocated' | 'setter' | 'marker setter' | 'rebind') => {
    const checked = inspect(
      'require("./startup.cjs");',
      '',
      {
        'startup.cjs': `"use strict";
          const first = require("./first.cjs"), second = require("./second.cjs");
          first.make().run();
          second.run();`,
        'first.cjs': `"use strict";
          function Owner() {}
          ${variation === 'rebind' ? 'Owner.prototype = earlierEffect();' : ''}
          ${variation === 'before method' ? 'earlierEffect();' : ''}
          Owner.prototype.marker = {};
          Owner.prototype.run = function () { firstEffect(); };
          ${variation === 'early body' ? 'new Owner().run();' : ''}
          exports.make = function () { return new Owner(); };`,
        'second.cjs': '"use strict"; exports.run = function () { secondEffect(); };'
      },
      undefined,
      true
    )
    const identities = createIdentityTable(checked.program, checked.checker)
    const first = checked.program.getSourceFile(entry('first.cjs'))!
    const second = checked.program.getSourceFile(entry('second.cjs'))!
    const globalHostMutationTaint = new HostMutationTaint()
    const object = checked.checker.resolveName('Object', first, ts.SymbolFlags.Value, false)!
    const prototype = checked.checker.getTypeOfSymbolAtLocation(object, first).getProperty('prototype')!
    const prototypeId = identities.symbolDeclarationId(prototype)!
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        ['earlierEffect', 'firstEffect', 'secondEffect'].includes(node.expression.text)
      )
        globalHostMutationTaint.taintObject(prototypeId, everyKey, node)
      ts.forEachChild(node, visit)
    }
    visit(first)
    visit(second)
    if (variation === 'unlocated') globalHostMutationTaint.taintObject(prototypeId, everyKey)
    if (variation === 'setter') globalHostMutationTaint.taintObject(prototypeId, namedKey('run'))
    if (variation === 'marker setter') globalHostMutationTaint.taintObject(prototypeId, namedKey('marker'))
    const requirements = [first, second].map((file) => {
      const statement = file.statements.at(-1)!
      assert.ok(ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression))
      const installation = sourceCommonJsExportInstallationOf(checked.flow, statement.expression)
      assert.ok(installation)
      return installation.requirement
    })
    return failedIntrinsicProtocolRequirements(
      {
        checker: checked.checker,
        identities,
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      requirements
    ).length
  }
  assert.equal(check('late'), 0)
  for (const variation of ['early body', 'before method', 'unlocated', 'setter', 'marker setter', 'rebind'] as const)
    assert.ok(check(variation) > 0, variation)
})

test('reflective receiver fallback retains exact fresh construction under otherwise broad effects', () => {
  const check = (variation: 'fresh' | 'rebound' | 'replacement' | 'unrelated wildcard') => {
    const checked = inspect(
      'require("./provider.cjs");',
      '',
      {
        'provider.cjs': `"use strict";
          function Owner() {}
          function EmptyLink() { ${variation === 'replacement' ? 'return external();' : ''} }
          EmptyLink.prototype = Owner.prototype;
          function Derived() {}
          var target = (Derived.prototype = new EmptyLink());
          Owner.prototype.own = 1;
          const assign = Object.assign;
          ${variation === 'rebound' ? 'target = external();' : ''}
          assign(target, Owner.prototype);
          target = external();
          Date[dynamicKey()] = 3;
          ${variation === 'unrelated wildcard' ? 'Object.defineProperty(globalThis, dynamicKey(), { value: 3 });' : ''}`
      },
      undefined,
      true
    )
    const files = checked.program.getSourceFiles().filter((file) => !file.isDeclarationFile)
    const taint = censusGlobalHostMutations(
      checked.checker,
      createIdentityTable(checked.program, checked.checker),
      files,
      censusUnresolvableNames(checked.checker, files),
      new Set(),
      checked.flow,
      wholeProgram
    )
    return {
      target: [...(taint.surfaceNamedSitesOf('own') ?? [])].some((site) => site.getText() === 'target'),
      wildcard: [...(taint.surfaceWildcardSites ?? [])].some((site) => site.getText() === 'globalThis')
    }
  }
  assert.deepEqual(check('fresh'), { target: false, wildcard: false })
  assert.equal(check('rebound').target, true)
  assert.equal(check('replacement').target, true)
  assert.deepEqual(check('unrelated wildcard'), { target: false, wildcard: true })
})

test('joint CommonJS startup orders a private factory prototype setup before returned constructor effects', () => {
  const check = (variation: 'late' | 'early construction' | 'setter' | 'rebind' | 'accessor' | 'open factory' | 'later setup') => {
    const checked = inspect(
      'require("./startup.cjs");',
      '',
      {
        'startup.cjs': `"use strict";
          const first = require("./first.cjs"), second = require("./second.cjs");
          first.make();
          second.run();`,
        'first.cjs': `"use strict";
          const assign = Object.assign;
          function create() {
            function Owner() { firstEffect(); return this; }
            ${variation === 'rebind' ? 'Owner.prototype = earlierEffect();' : ''}
            assign(Owner.prototype, { ${variation === 'accessor' ? 'get run() { earlierEffect(); }' : 'run() {}'} });
            return Owner;
          }
          const Constructor = create();
          ${variation === 'early construction' ? 'new Constructor();' : ''}
          ${variation === 'open factory' ? 'expose(create);' : ''}
          exports.make = function () { return new Constructor(); };
          ${variation === 'later setup' ? 'new Constructor(); const Late = create();' : ''}`,
        'second.cjs': '"use strict"; exports.run = function () { secondEffect(); };'
      },
      undefined,
      true
    )
    const files = ['first.cjs', 'second.cjs'].map((name) => checked.program.getSourceFile(entry(name))!)
    const [first] = files
    const identities = createIdentityTable(checked.program, checked.checker)
    const object = checked.checker.resolveName('Object', first!, ts.SymbolFlags.Value, false)!
    const prototype = checked.checker.getTypeOfSymbolAtLocation(object, first!).getProperty('prototype')!
    const prototypeId = identities.symbolDeclarationId(prototype)!
    const taint = new HostMutationTaint()
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && /^(first|second|earlier)Effect$/.test(node.expression.text))
        taint.taintObject(prototypeId, everyKey, node)
      ts.forEachChild(node, visit)
    }
    files.forEach(visit)
    if (variation === 'setter') taint.taintObject(prototypeId, namedKey('run'))
    const requirements = files.map((file) => {
      const store = file.statements.find((statement) => statement.getText().startsWith('exports.'))!
      assert.ok(ts.isExpressionStatement(store) && ts.isBinaryExpression(store.expression))
      const installed = sourceCommonJsExportInstallationOf(checked.flow, store.expression)
      assert.ok(installed)
      return installed.requirement
    })
    return failedIntrinsicProtocolRequirements(
      {
        checker: checked.checker,
        identities,
        globalHostMutationTaint: taint,
        isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      requirements
    ).length
  }
  assert.equal(check('late'), 0)
  for (const variation of ['early construction', 'setter', 'rebind', 'accessor', 'open factory', 'later setup'] as const)
    assert.ok(check(variation) > 0, variation)
})

test('startup ordering validates linked and authored static captures at their exact initializer', () => {
  const check = (variation: 'late' | 'early' | 'unlinked' | 'unlocated' | 'rebound', authored = false) => {
    const marker = 'geaStartupAssign'
    const checked = inspect(
      'const provider = require("./provider.cjs"); provider.run();',
      '',
      {
        'provider.cjs': `"use strict";
          function run() { effect(); }
          exports.run = run;
          ${variation === 'early' ? 'Object.assign = replacement;' : ''}
          var saved = ${authored ? 'Object.assign' : `(/*${marker}initializer*/null)`};
          ${authored ? 'saved' : `Object./*${marker}0*/assign`}({}, {});`
      },
      undefined,
      true
    )
    const file = checked.program.getSourceFile(entry('provider.cjs'))!
    const last = file.statements.at(-1)!
    assert.ok(ts.isExpressionStatement(last) && ts.isCallExpression(last.expression))
    const invocation = last.expression
    if (!authored) linkTransformedCapture(file, { intrinsic: 'Object', member: 'assign', assignCapture: { marker, calls: 1 } })
    const capture = authored
      ? checked.ledger
          .capture(() => sourceValueSessionOf(checked.checker, checked.flow).capturedStaticMemberAt(invocation.expression))
          .requirements.find((requirement) => requirement.capturedStaticMemberFlow)
      : transformedAssignmentCaptureRequirement(checked.checker, checked.flow, invocation)
    assert.ok(capture)
    const fn = file.statements.find(ts.isFunctionDeclaration)!
    const effect = fn.body!.statements[0]!
    assert.ok(ts.isExpressionStatement(effect))
    const object = checked.checker.resolveName('Object', fn, ts.SymbolFlags.Value, false)!
    const identities = createIdentityTable(checked.program, checked.checker)
    const objectId = identities.symbolValueDeclarationId(object, fn)!
    const objectType = checked.checker.getTypeOfSymbolAtLocation(object, fn)
    const prototypeId = identities.symbolDeclarationId(objectType.getProperty('prototype')!)!
    const memberId = identities.symbolDeclarationId(objectType.getProperty('assign')!)!
    const taint = new HostMutationTaint()
    taint.taintObject(prototypeId, everyKey, effect.expression)
    taint.taintObject(objectId, namedKey('assign'), effect.expression)
    if (variation === 'early') {
      const mutation = file.statements.find((statement) => statement.getText().startsWith('Object.assign ='))!
      assert.ok(ts.isExpressionStatement(mutation))
      taint.taintObject(memberId, everyKey, mutation.expression)
    }
    if (variation === 'unlocated') taint.taintObject(objectId, everyKey)
    if (variation === 'rebound') taint.taintBinding(objectId)
    const receipt = variation === 'unlinked' ? { ...capture, transformedCaptureMarker: 'unlinked' } : capture
    return failedIntrinsicProtocolRequirements(
      {
        checker: checked.checker,
        identities,
        globalHostMutationTaint: taint,
        isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      [receipt]
    ).length
  }
  assert.equal(check('late'), 0)
  for (const variation of ['early', 'unlinked', 'unlocated', 'rebound'] as const) assert.equal(check(variation), 1, variation)
  assert.equal(check('late', true), 0)
  for (const variation of ['early', 'unlocated'] as const) assert.equal(check(variation, true), 1, variation)
})

test('passive source prototype aliases and copies wait for constructor publication reads', () => {
  const check = (variation: 'stock' | 'early read' | 'accessor' | 'replacement' | 'unowned link' | 'chained' | 'early chained read') => {
    const chained = variation === 'chained' || variation === 'early chained read'
    const checked = inspect(
      "require('./prototype-consumer.cjs');",
      '',
      {
        'prototype-consumer.cjs': `"use strict";
          const family = require('./prototype-family.cjs');
          ${variation === 'early read' ? 'publish(family.Derived);' : ''}
          ${variation === 'early chained read' ? 'publish(family.createOther());' : ''}
          const capture = Object.assign;
          ${chained ? 'publish(family.createOther());' : ''}
          publish(family.Derived);`,
        'prototype-family.cjs': `"use strict";
          function Owner() {}
          ${chained ? 'class Other {}' : ''}
          ${chained ? 'Other.prototype.run = ' : ''}Owner.prototype.run = function () { mutate(); };
          ${chained ? 'Other.prototype.stop = Owner.prototype.stop = function () {};' : ''}
          function EmptyLink() {}
          EmptyLink.prototype = Owner.prototype;
          ${variation === 'unowned link' ? 'EmptyLink.prototype = external();' : ''}
          function Derived() {}
          const copied = (Derived.prototype = new EmptyLink());
          copied.constructor = Derived;
          var assign = Object.assign;
          ${variation === 'replacement' ? 'assign = external;' : ''}
          ${variation === 'accessor' ? 'Object.defineProperty(Owner.prototype, "run", { get() { mutate(); } });' : ''}
          assign(copied, Owner.prototype);
          ${chained ? 'exports.createOther = function () { return new Other(); };' : ''}
          exports.Owner = Owner;
          exports.Derived = Derived;`
      },
      undefined,
      true
    )
    const file = checked.program.getSourceFile(entry('prototype-consumer.cjs'))!
    const provider = checked.program.getSourceFile(entry('prototype-family.cjs'))!
    const capture = file.statements.find((statement) => statement.getText() === 'const capture = Object.assign;')!
    const assignment = provider.statements.find((statement) => statement.getText().includes('Owner.prototype.run ='))
    assert.ok(assignment && ts.isExpressionStatement(assignment) && ts.isBinaryExpression(assignment.expression))
    const rhs = assignment.expression.right
    const method = ts.isBinaryExpression(rhs) ? rhs.right : rhs
    assert.ok(ts.isFunctionExpression(method))
    const effect = method.body.statements[0]!
    assert.ok(ts.isExpressionStatement(effect))
    return checked.ledger.capture(() => statementCompletionPrecedesRead(checked.checker, checked.flow, capture, effect.expression))
  }
  const stock = check('stock')
  assert.equal(stock.value, true)
  assert.ok(stock.requirements.some((requirement) => requirement.prototypeAbsentNames?.includes('run')))
  assert.ok(stock.requirements.some((requirement) => requirement.member === 'assign' && requirement.capturedStaticMemberFlow))
  assert.ok(stock.requirements.some((requirement) => requirement.commonJsOwnStore))
  for (const variation of ['early read', 'accessor', 'replacement', 'unowned link'] as const) assert.equal(check(variation).value, false)
  assert.equal(check('chained').value, true)
  assert.equal(check('early chained read').value, false)
})

test('passive prototype setup validates effects before any jointly installed method first enters', () => {
  const check = (variation: 'self' | 'siblings' | 'unrelated' | 'unlocated' | 'early read') => {
    const checked = inspect(
      "require('./consumer.cjs');",
      '',
      {
        'consumer.cjs': `"use strict";
          const family = require('./provider.cjs');
          ${variation === 'early read' ? 'publish(family.Owner);' : ''}
          const capture = Object.assign;
          publish(family.Owner);`,
        'provider.cjs': `"use strict";
          mutateBeforeInstallation();
          function Owner() {}
          Owner.prototype.run = function () { mutate(); };
          Owner.prototype.stop = function () { stopMutation(); };
          exports.Owner = Owner;`
      },
      undefined,
      true
    )
    const consumer = checked.program.getSourceFile(entry('consumer.cjs'))!
    const provider = checked.program.getSourceFile(entry('provider.cjs'))!
    const location = consumer.statements.filter(ts.isVariableStatement)[1]!.declarationList.declarations[0]!.initializer!
    const assignment = provider.statements[3]!
    const independent = provider.statements[1]!
    const siblingAssignment = provider.statements[4]!
    assert.ok(ts.isExpressionStatement(assignment) && ts.isBinaryExpression(assignment.expression) && ts.isExpressionStatement(independent))
    assert.ok(ts.isExpressionStatement(siblingAssignment) && ts.isBinaryExpression(siblingAssignment.expression))
    const method = assignment.expression.right
    const sibling = siblingAssignment.expression.right
    assert.ok(ts.isFunctionExpression(method) && ts.isFunctionExpression(sibling))
    const effect = method.body.statements[0]!
    const siblingEffect = sibling.body.statements[0]!
    assert.ok(ts.isExpressionStatement(effect) && ts.isExpressionStatement(siblingEffect))
    const identities = createIdentityTable(checked.program, checked.checker)
    const object = checked.checker.resolveName('Object', location, ts.SymbolFlags.Value, false)!
    const prototype = checked.checker.getTypeOfSymbolAtLocation(object, location).getProperty('prototype')!
    const globalHostMutationTaint = new HostMutationTaint()
    globalHostMutationTaint.taintObject(identities.symbolValueDeclarationId(object, location)!, everyKey, effect.expression)
    const prototypeId = identities.symbolDeclarationId(prototype)!
    globalHostMutationTaint.taintObject(prototypeId, everyKey, effect.expression)
    if (variation === 'siblings' || variation === 'early read') {
      globalHostMutationTaint.taintObject(identities.symbolValueDeclarationId(object, location)!, everyKey, siblingEffect.expression)
      globalHostMutationTaint.taintObject(prototypeId, everyKey, siblingEffect.expression)
    }
    if (variation === 'unrelated') globalHostMutationTaint.taintObject(prototypeId, everyKey, independent.expression)
    if (variation === 'unlocated') globalHostMutationTaint.taintObject(prototypeId, everyKey)
    const context = {
      checker: checked.checker,
      identities,
      globalHostMutationTaint,
      isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
    }
    return (
      failedIntrinsicProtocolRequirements(context, [
        { intrinsic: 'Object', member: 'assign', location, capturedStaticMemberFlow: checked.flow }
      ]).length === 0
    )
  }
  assert.equal(check('self'), true)
  assert.equal(check('siblings'), true)
  assert.equal(check('unrelated'), false)
  assert.equal(check('unlocated'), false)
  assert.equal(check('early read'), false)
})

test('prototype method entry stays open through CommonJS constructor and method reads', () => {
  const check = (use: string, rejectStore = false) => {
    const checked = inspect(
      `const api = require('./prototype.cjs'); ${use}`,
      '',
      {
        'prototype.cjs': `"use strict";
        const fallback = { update() {} };
        function Owner(updater) { this.updater = updater || fallback; }
        Owner.prototype.mutate = function (payload) {
          this.updater.update(this, payload);
        };
        exports.Owner = Owner;`
      },
      undefined,
      true
    )
    const file = checked.program.getSourceFile(entry('prototype.cjs'))!
    const mutation = file.statements.find((statement) => statement.getText().startsWith('Owner.prototype.mutate'))!
    assert.ok(ts.isExpressionStatement(mutation) && ts.isBinaryExpression(mutation.expression))
    const method = mutation.expression.right
    assert.ok(ts.isFunctionExpression(method) && method.body)
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    const execution = () => ({
      execution: session.privateCallableExecutionOf(method),
      callers: session.callerSitesOf(method)
    })
    return rejectStore
      ? checked.ledger.capture(execution, (requirement) => !requirement.commonJsOwnStore)
      : checked.ledger.capture(execution)
  }
  const dormant = check('')
  assert.equal(dormant.value.execution, 'unentered')
  assert.ok(dormant.requirements.some((requirement) => requirement.commonJsOwnStore))
  assert.equal(check('', true).value.execution, null)
  const live = check('new api.Owner(unknownUpdater()).mutate(unknownPayload());').value
  assert.equal(live.execution, null)
  assert.notDeepEqual(live.callers, [])
  assert.equal(check('expose(api.Owner.prototype.mutate);').value.execution, null)
})

test('passive prototype installations retain independent startup ordering for their own keys', () => {
  const check = (variation: 'early' | 'late' | 'unlocated' | 'entry-surface' | 'unlocated-surface') => {
    const checked = inspect(
      variation === 'early' ? "mutate(); const api = require('./provider.cjs');" : "const api = require('./provider.cjs'); mutate();",
      '',
      {
        'provider.cjs': `"use strict";
          function Owner() {}
          Owner.prototype.run = function () { mutate(); };
          exports.Owner = Owner;`
      },
      undefined,
      true
    )
    const provider = checked.program.getSourceFile(entry('provider.cjs'))!
    const installer = provider.statements[2]!
    assert.ok(ts.isExpressionStatement(installer) && ts.isBinaryExpression(installer.expression))
    const { left, right: method } = installer.expression
    assert.ok(ts.isFunctionExpression(method))
    const proof = checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).privateCallableExecutionOf(method))
    assert.equal(proof.value, 'unentered')
    const install = proof.requirements.find((requirement) => requirement.location === left && requirement.passivePrototypeFirstEntry)
    assert.ok(install)
    const consumer = checked.program.getSourceFile(entry('source-entry.ts'))!
    const effect = consumer.statements.find((statement) => statement.getText() === 'mutate();')
    assert.ok(effect && ts.isExpressionStatement(effect))
    const identities = createIdentityTable(checked.program, checked.checker)
    const object = checked.checker.resolveName('Object', installer, ts.SymbolFlags.Value, false)!
    const prototype = checked.checker.getTypeOfSymbolAtLocation(object, installer).getProperty('prototype')!
    const globalHostMutationTaint = new HostMutationTaint()
    if (variation === 'entry-surface' || variation === 'unlocated-surface') {
      const bodyEffect = method.body.statements[0]!
      assert.ok(ts.isExpressionStatement(bodyEffect))
      globalHostMutationTaint.taintSurface(everyKey, variation === 'entry-surface' ? bodyEffect.expression : undefined)
    } else {
      globalHostMutationTaint.taintObject(
        identities.symbolDeclarationId(prototype)!,
        namedKey('run'),
        variation === 'unlocated' ? undefined : effect.expression
      )
    }
    return failedIntrinsicProtocolRequirements(
      {
        checker: checked.checker,
        identities,
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (source) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      [install]
    ).length
  }
  assert.equal(check('late'), 0)
  assert.equal(check('early'), 1)
  assert.equal(check('unlocated'), 1)
  assert.equal(check('entry-surface'), 0)
  assert.equal(check('unlocated-surface'), 1)
})

test('only unentered prototype bodies can lose their exact opaque argument stamps', () => {
  const check = (inside: string, consumerUse: string, earlier = '', argument = 'Object') => {
    const checked = inspect(
      `${earlier} const api = require('./provider.cjs'); ${consumerUse}`,
      '',
      {
        'effect.d.ts': 'declare function opaque(value: unknown): void;',
        'provider.cjs': `"use strict";
          function Owner() {}
          Owner.prototype.run = function () { opaque(${argument}); };
          Owner.prototype.relay = function () { this.run(); };
          ${inside}
          exports.Owner = Owner;`
      },
      undefined,
      true
    )
    const files = checked.program.getSourceFiles().filter((file) => !file.isDeclarationFile)
    const checker = checked.checker
    const identities = createIdentityTable(checked.program, checker)
    const taint = censusGlobalHostMutations(
      checker,
      identities,
      files,
      censusUnresolvableNames(checker, files),
      new Set(),
      checked.flow,
      wholeProgram,
      undefined,
      undefined,
      undefined,
      undefined,
      checked.program.getSourceFiles().filter((file) => file.isDeclarationFile),
      undefined,
      (call) => (call.getText() === "require('./provider.cjs')" ? 'module' : null)
    )
    const provider = checked.program.getSourceFile(entry('provider.cjs'))!
    const method = provider.statements[2]!
    assert.ok(ts.isExpressionStatement(method) && ts.isBinaryExpression(method.expression))
    const body = method.expression.right
    assert.ok(ts.isFunctionExpression(body) && ts.isExpressionStatement(body.body.statements[0]!))
    const effect = body.body.statements[0].expression
    return argument === 'globalThis'
      ? taint.surfaceWildcardSites?.has(effect) === true
      : [...taint.taintedObjects()].some((object) => taint.objectWildcardSitesOf(object)?.has(effect))
  }
  assert.equal(check('', ''), false)
  assert.equal(check('new Owner().run();', ''), true)
  assert.equal(check('new Owner().relay();', ''), true)
  assert.equal(check('', 'new api.Owner().run();'), true)
  assert.equal(check('', 'expose(api.Owner.prototype.run);'), true)
  assert.equal(check('', '', "Object.defineProperty(Object.prototype, 'run', { set(value) { value(); } });"), true)
  assert.equal(check('', '', '', 'globalThis'), false)
  assert.equal(check('new Owner().run();', '', '', 'globalThis'), true)
  assert.equal(check('', 'expose(api.Owner.prototype.run);', '', 'globalThis'), true)
  assert.equal(check('', '', "Object.defineProperty(Object.prototype, 'run', { set(value) { value(); } });", 'globalThis'), true)
})

test('original CommonJS slots admit a named callable exported after its first slot store', () => {
  const slots = (early: string, extraExport = '') => {
    const checked = inspect(
      "const api = require('./startup.cjs'); api.run();",
      '',
      {
        'startup.cjs': `"use strict";
          ${early}
          exports.clock = function () { return 1; };
          function run() { return exports.clock(); }
          exports.run = run;
          ${extraExport}`
      },
      undefined,
      true
    )
    const importer = checked.program.getSourceFile(entry('source-entry.ts'))!
    const binding = importer.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!
    return checked.records.originalExportSlotsAt(binding.initializer!)
  }
  assert.deepEqual([...slots('')!.keys()], ['clock', 'run'])
  assert.equal(slots('run();'), null)
  assert.equal(slots('expose(run);'), null)
  assert.equal(slots('', 'export { run as other };'), null)
})

test('startup ordering follows calls through a property-installed dispatcher', () => {
  const check = (early: string) => {
    const checked = inspect("require('./dispatcher.cjs');", '', {
      'dispatcher.cjs': `"use strict";
        const owner = {};
        function execute() { mutate(); }
        owner.dispatch = { execute };
        ${early}
        const capture = Object.assign;
        owner.dispatch.execute();`
    })
    const file = checked.program.getSourceFile(entry('dispatcher.cjs'))!
    const capture = file.statements.find((statement) => statement.getText() === 'const capture = Object.assign;')!
    const body = file.statements.find(ts.isFunctionDeclaration)?.body
    const effect = body?.statements[0]
    assert.ok(effect && ts.isExpressionStatement(effect))
    return checked.ledger.capture(() => statementCompletionPrecedesRead(checked.checker, checked.flow, capture, effect.expression)).value
  }
  assert.equal(check(''), true)
  assert.equal(check('owner.dispatch.execute();'), false)
  assert.equal(check('expose(owner.dispatch);'), false)
})

test('startup ordering follows individual methods of a saved and replaced dispatcher', () => {
  const check = (variation: 'late' | 'early saved call' | 'early current call' | 'setter' | 'escape') => {
    const checked = inspect(
      'require("./consumer.cjs");',
      '',
      {
        'provider.cjs': `"use strict";
          exports.shell = { dispatcher: { run: function () { originalEffect(); } } };`,
        'consumer.cjs': `"use strict";
          const api = require("./provider.cjs");
          const previous = api.shell.dispatcher;
          function replacement() { replacementEffect(); }
          ${variation === 'setter' ? 'Object.defineProperty(api.shell, "dispatcher", { set(value) { value.run(); } });' : ''}
          api.shell.dispatcher = { run: replacement };
          ${variation === 'early saved call' ? 'previous.run();' : ''}
          ${variation === 'early current call' ? 'api.shell.dispatcher.run();' : ''}
          ${variation === 'escape' ? 'expose(previous);' : ''}
          const capture = Object.assign;
          previous.run();
          api.shell.dispatcher.run();`
      },
      undefined,
      true
    )
    const consumer = checked.program.getSourceFile(entry('consumer.cjs'))!
    const provider = checked.program.getSourceFile(entry('provider.cjs'))!
    const boundary = consumer.statements.find((statement) => statement.getText() === 'const capture = Object.assign;')!
    const effectOf = (file: ts.SourceFile, name: string) => {
      let found: ts.CallExpression | undefined
      const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name) found = node
        ts.forEachChild(node, visit)
      }
      visit(file)
      assert.ok(found)
      return found
    }
    return [effectOf(provider, 'originalEffect'), effectOf(consumer, 'replacementEffect')].map(
      (effect) => checked.ledger.capture(() => statementCompletionPrecedesRead(checked.checker, checked.flow, boundary, effect)).value
    )
  }
  assert.deepEqual(check('late'), [true, true])
  assert.equal(check('early saved call')[0], false)
  assert.equal(check('early current call')[1], false)
  assert.equal(check('setter')[1], false)
  assert.equal(check('escape')[0], false)
})

test('startup ordering bounds a directly assigned callable by its ordinary slot calls', () => {
  const check = (variation: 'late' | 'early' | 'setter' | 'escape') => {
    const checked = inspect('require("./consumer.cjs");', '', {
      'provider.cjs': '"use strict"; exports.data = { run: null };',
      'consumer.cjs': `"use strict";
        const api = require("./provider.cjs");
        ${variation === 'setter' ? 'Object.defineProperty(api.data, "run", { set(value) { value(); } });' : ''}
        api.data.run = function () { effect(); };
        ${variation === 'early' ? 'api.data.run();' : ''}
        ${variation === 'escape' ? 'expose(api.data.run);' : ''}
        const capture = Object.assign;
        api.data.run();`
    })
    const file = checked.program.getSourceFile(entry('consumer.cjs'))!
    const boundary = file.statements.find((statement) => statement.getText() === 'const capture = Object.assign;')!
    const statement = file.statements.find((candidate) => candidate.getText().startsWith('api.data.run ='))!
    assert.ok(ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression))
    const assigned = statement.expression.right
    assert.ok(ts.isFunctionExpression(assigned))
    const effect = assigned.body.statements[0]!
    assert.ok(ts.isExpressionStatement(effect))
    return checked.ledger.capture(() => statementCompletionPrecedesRead(checked.checker, checked.flow, boundary, effect.expression)).value
  }
  assert.equal(check('late'), true)
  for (const variation of ['early', 'setter', 'escape'] as const) assert.equal(check(variation), false, variation)
})

test('startup ordering follows a returned callable through a factory selected from a data table', () => {
  const check = (early: string, table = '{ marker: 0, factory: factory }', accept = true, capture = 'const assign = Object.assign;') => {
    const checked = inspect(
      'require("./consumer.cjs");',
      '',
      {
        'consumer.cjs': `"use strict";
          function callback() { effect(); }
          function factory() { return callback; }
          ${capture}
          const table = ${table};
          void table.marker;
          const event = {};
          ${early}
          const capture = Object.keys;
          event[key] = table.factory();`
      },
      () => accept,
      true
    )
    const file = checked.program.getSourceFile(entry('consumer.cjs'))!
    const boundary = file.statements.find((statement) => statement.getText() === 'const capture = Object.keys;')!
    const callable = file.statements.find(
      (statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement) && statement.name?.text === 'callback'
    )!
    const effect = callable.body!.statements[0]!
    assert.ok(ts.isExpressionStatement(effect))
    return checked.ledger.capture(() => statementCompletionPrecedesRead(checked.checker, checked.flow, boundary, effect.expression))
  }
  assert.equal(check('').value, true)
  assert.equal(check('event[key] = table.factory();').value, false)
  assert.equal(check('opaque(table);').value, false)
  const copied = 'assign({}, { marker: 0, factory: factory })'
  const copyProof = check('', copied)
  assert.equal(copyProof.value, true)
  assert.ok(copyProof.requirements.length > 0)
  assert.equal(check('', copied, false).value, false)
  assert.equal(check('event[key] = table.factory();', copied).value, false)
  assert.equal(check('delete table.factory;', copied).value, false)
  assert.equal(check('', 'assign({}, opaque(), { marker: 0, factory: factory })').value, false)
  assert.equal(check('', copied, true, 'let assign = Object.assign; assign = opaque;').value, false)
})

test('startup copy receipts order exact setter keys before later prototype writes', () => {
  const check = (variation: 'late' | 'early' | 'setter' | 'getter' | 'open') => {
    const marker = 'geaStartupCopySetter'
    const mutationSource =
      variation === 'setter' ? 'Object.defineProperty(Object.prototype, "marker", { set: opaque });' : 'Object.prototype.marker = 2;'
    const beforeCopy = variation === 'early' || variation === 'setter'
    const checked = inspect(
      'const provider = require("./consumer.cjs"); void provider.entry;',
      '',
      {
        'consumer.cjs': `"use strict";
          function callback() { effect(); }
          function factory() { return callback; }
          exports.entry = 1;
          var saved = (/*${marker}initializer*/null);
          ${beforeCopy ? mutationSource : ''}
          const table = Object./*${marker}0*/assign({}, ${variation === 'open' ? 'opaque(), ' : ''}
            { ${variation === 'getter' ? 'get marker() { return 0; }' : 'marker: 0'}, factory: factory });
          ${beforeCopy ? '' : mutationSource}
          const target = {};
          target[key] = table.factory();`
      },
      undefined,
      true
    )
    const file = checked.program.getSourceFile(entry('consumer.cjs'))!
    linkTransformedCapture(file, { intrinsic: 'Object', member: 'assign', assignCapture: { marker, calls: 1 } })
    const factory = file.statements.filter(ts.isFunctionDeclaration)[1]!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    const callers = checked.ledger.capture(() => session.callerSitesOf(factory))
    const copyReceipt = callers.requirements.find(
      (receipt) =>
        receipt.implicitObjectPrototypeObserverFlow === checked.flow &&
        ts.isCallExpression(receipt.location) &&
        receipt.prototypeAbsentNames?.includes('marker')
    )
    if (!callers.value || !copyReceipt) return null
    const identities = createIdentityTable(checked.program, checked.checker)
    const object = checked.checker.resolveName('Object', file, ts.SymbolFlags.Value, false)!
    const prototype = checked.checker.getTypeOfSymbolAtLocation(object, file).getProperty('prototype')!
    const mutation = file.statements.find((statement) => statement.getText() === mutationSource)!
    assert.ok(ts.isExpressionStatement(mutation))
    const callback = file.statements.find(ts.isFunctionDeclaration)!
    const effect = callback.body!.statements[0]!
    assert.ok(ts.isExpressionStatement(effect))
    const store = file.statements.find((statement) => statement.getText() === 'exports.entry = 1;')!
    assert.ok(ts.isExpressionStatement(store) && ts.isBinaryExpression(store.expression))
    const wrapper = sourceCommonJsExportInstallationOf(checked.flow, store.expression)
    assert.ok(wrapper?.requirement)
    const taint = new HostMutationTaint()
    const prototypeId = identities.symbolDeclarationId(prototype)!
    taint.taintObject(prototypeId, namedKey('marker'), mutation.expression)
    taint.taintObject(prototypeId, namedKey('entry'), effect.expression)
    taint.taintObject(prototypeId, namedKey('marker'), effect.expression)
    return failedIntrinsicProtocolRequirements(
      {
        checker: checked.checker,
        identities,
        globalHostMutationTaint: taint,
        isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      [wrapper.requirement, ...callers.requirements]
    ).map((receipt) => (receipt === wrapper.requirement ? 'wrapper' : receipt === copyReceipt ? 'copy' : 'dependency'))
  }
  assert.deepEqual(check('late'), [])
  assert.deepEqual(check('early'), ['wrapper', 'copy'])
  assert.deepEqual(check('setter'), ['wrapper', 'copy'])
  assert.equal(check('getter'), null)
  assert.equal(check('open'), null)
})

test('startup ordering treats inherited membership during dispatch as an exposure without authenticating later lookups', () => {
  const check = (early: string) => {
    const checked = inspect(
      'const provider = require("./consumer.cjs"); void provider.entry;',
      '',
      {
        'consumer.cjs': `"use strict";
          function callback() { effect(); }
          function factory() { return callback; }
          const table = { factory: factory };
          function makeEvent(Interface) {
            function Event() {
              for (var key in Interface)
                if (Interface.hasOwnProperty(key)) this[key] = Interface.factory();
            }
            return Event;
          }
          const Event = makeEvent(table);
          ${early}
          exports.entry = 1;
          new Event();
          new Event();`
      },
      undefined,
      true
    )
    const file = checked.program.getSourceFile(entry('consumer.cjs'))!
    const [callback, factory] = file.statements.filter(ts.isFunctionDeclaration)
    const effect = callback!.body!.statements[0]!
    assert.ok(ts.isExpressionStatement(effect))
    const store = file.statements.find((statement) => statement.getText() === 'exports.entry = 1;')!
    assert.ok(ts.isExpressionStatement(store) && ts.isBinaryExpression(store.expression))
    const startup = checked.ledger.capture(() => statementCompletionPrecedesRead(checked.checker, checked.flow, store, effect.expression))
    const wrapper = sourceCommonJsExportInstallationOf(checked.flow, store.expression)
    assert.ok(wrapper?.requirement)
    const source = sourceValueSessionOf(checked.checker, checked.flow)
    const runtime = checked.ledger.capture(() => source.callerSitesOf(factory!))
    const membership = runtime.requirements.find((receipt) => receipt.prototypeKeys?.names?.includes('hasOwnProperty'))
    assert.ok(membership)
    const identities = createIdentityTable(checked.program, checked.checker)
    const object = checked.checker.resolveName('Object', file, ts.SymbolFlags.Value, false)!
    const prototype = checked.checker.getTypeOfSymbolAtLocation(object, file).getProperty('prototype')!
    const taint = new HostMutationTaint()
    const prototypeId = identities.symbolDeclarationId(prototype)!
    taint.taintObject(prototypeId, namedKey('entry'), effect.expression)
    taint.taintObject(prototypeId, namedKey('hasOwnProperty'), effect.expression)
    const failed = failedIntrinsicProtocolRequirements(
      {
        checker: checked.checker,
        identities,
        globalHostMutationTaint: taint,
        isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      [wrapper.requirement, membership]
    )
    return {
      ordered: startup.value,
      reliedOnMembership: startup.requirements.includes(membership),
      wrapperRejected: failed.includes(wrapper.requirement),
      membershipRejected: failed.includes(membership)
    }
  }
  assert.deepEqual(check(''), { ordered: true, reliedOnMembership: false, wrapperRejected: false, membershipRejected: true })
  for (const early of ['new Event();', 'opaque(Event);']) {
    const result = check(early)
    assert.equal(result.ordered, false)
    assert.equal(result.wrapperRejected, true)
  }
})

test('startup ordering keeps copy-time donor keys while treating later computed table reads as exposures', () => {
  const check = (before: string, after = '', sibling = '{ noise: 0 }', inline = false, beforeStore = '') => {
    const checked = inspect(
      'const provider = require("./consumer.cjs"); void provider.entry;',
      '',
      {
        'consumer.cjs': `"use strict";
          ${inline ? '' : 'function callback() { effect(); } function factory() { return callback; }'}
          const assign = Object.assign;
          const sibling = ${sibling};
          ${before}
          const first = assign({}, sibling, { factory: ${inline ? 'function () { effect(); }' : 'factory'} });
          const table = assign({}, first, { label: 0 });
          function makeEvent(Interface) {
            function Event() {
              for (var key in Interface)
                if (Interface.hasOwnProperty(key)) this[key] = Interface[key]();
            }
            return Event;
          }
          const Event = makeEvent(table);
          ${beforeStore}
          exports.entry = 1;
          ${after}
          new Event();
          new Event();`
      },
      undefined,
      true
    )
    const file = checked.program.getSourceFile(entry('consumer.cjs'))!
    const visit = (node: ts.Node): ts.CallExpression | undefined =>
      ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'effect'
        ? node
        : ts.forEachChild(node, visit)
    const effect = visit(file)
    assert.ok(effect)
    const store = file.statements.find((statement) => statement.getText() === 'exports.entry = 1;')!
    return checked.ledger.capture(() => statementCompletionPrecedesRead(checked.checker, checked.flow, store, effect))
  }
  const ordered = check('', 'opaque(sibling);')
  assert.equal(ordered.value, true)
  assert.ok(ordered.requirements.some((receipt) => receipt.intrinsic === 'Object' && receipt.member === 'assign'))
  assert.ok(ordered.requirements.some((receipt) => receipt.prototypeAbsentNames?.includes('noise')))
  assert.equal(
    ordered.requirements.some((receipt) => ts.isElementAccessExpression(receipt.location)),
    false
  )
  assert.equal(check('opaque(sibling);').value, false)
  assert.equal(check('eval("opaque(sibling)");').value, false)
  assert.equal(check("Object.defineProperty(sibling, 'noise', { get: opaque });").value, false)
  assert.equal(check('', '', '{ get noise() { return opaque(); } }').value, false)
  assert.equal(check('', 'opaque(sibling);', '{ noise: 0 }', true).value, true)
  assert.equal(check('opaque(sibling);', '', '{ noise: 0 }', true).value, false)
  assert.equal(check('', '', '{ noise: 0 }', true, 'new Event();').value, false)
})

test('startup ordering tries the publisher before opening installed record callers', (t) => {
  for (const variation of ['late publisher', 'early publisher', 'early invocation', 'early escape'] as const) {
    const checked = inspect(
      `export {};
      const sink = { slot: null as null | { run: () => void } };
      function run() { effect(); }
      function publish() { sink.slot = { run }; }
      ${variation === 'late publisher' ? '' : 'publish();'}
      ${variation === 'early invocation' ? 'sink.slot!.run();' : ''}
      ${variation === 'early escape' ? 'expose(sink.slot);' : ''}
      const capture = Object.assign;
      ${variation === 'late publisher' ? 'publish();' : ''}
      sink.slot!.run();`,
      ''
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const body = file.statements.find(ts.isFunctionDeclaration)!
    const effect = body.body!.statements[0]!
    assert.ok(ts.isExpressionStatement(effect))
    const boundary = file.statements.find((statement) => statement.getText() === 'const capture = Object.assign;')!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    const callerSitesOf = session.callerSitesOf
    const calls = t.mock.method(session, 'callerSitesOf', (owner: ts.SignatureDeclaration) => callerSitesOf(owner))
    const ordered = checked.ledger.capture(() =>
      statementCompletionPrecedesRead(checked.checker, checked.flow, boundary, effect.expression)
    )
    assert.equal(ordered.value, variation === 'late publisher' || variation === 'early publisher', variation)
    assert.equal(
      calls.mock.calls.some((call) => call.arguments[0] === body),
      variation !== 'late publisher',
      variation
    )
  }
})

test('startup ordering follows lexical observers of a fresh returned callable', () => {
  const check = (variation: 'late' | 'early call' | 'escape result' | 'escape factory' | 'rebind') => {
    const checked = inspect('require("./factory.cjs");', '', {
      'factory.cjs': `"use strict";
        function make() {
          factoryEffect();
          return function () { callableEffect(); };
        }
        let first = make();
        const second = make();
        ${variation === 'early call' ? 'first();' : ''}
        ${variation === 'escape result' ? 'expose(first);' : ''}
        ${variation === 'escape factory' ? 'expose(make);' : ''}
        ${variation === 'rebind' ? 'first = anotherFunction;' : ''}
        const capture = Object.assign;
        first();
        second();`
    })
    const file = checked.program.getSourceFile(entry('factory.cjs'))!
    const boundary = file.statements.find((statement) => statement.getText() === 'const capture = Object.assign;')!
    const body = file.statements.find(ts.isFunctionDeclaration)?.body!
    const [factoryEffect, returned] = body.statements
    assert.ok(factoryEffect && ts.isExpressionStatement(factoryEffect))
    assert.ok(returned && ts.isReturnStatement(returned) && returned.expression && ts.isFunctionExpression(returned.expression))
    const callableEffect = returned.expression.body.statements[0]!
    assert.ok(ts.isExpressionStatement(callableEffect))
    return [factoryEffect.expression, callableEffect.expression].map(
      (effect) => checked.ledger.capture(() => statementCompletionPrecedesRead(checked.checker, checked.flow, boundary, effect)).value
    )
  }
  assert.deepEqual(check('late'), [false, true])
  for (const variation of ['early call', 'escape result', 'escape factory', 'rebind'] as const) {
    assert.deepEqual(check(variation), [false, false], variation)
  }
})

test('startup ordering excludes short direct entries only for the guarded arguments operation', () => {
  const check = (variation: 'short' | 'extra' | 'spread' | 'escape' | 'length write') => {
    const checked = inspect('require("./formatter.cjs");', '', {
      'formatter.cjs': `"use strict";
        function format(code) {
          always(code);
          ${variation === 'escape' ? 'expose(arguments);' : ''}
          ${variation === 'length write' ? 'arguments.length = 2;' : ''}
          if (1 < arguments.length) {
            guarded(arguments[1]);
            for (var i = 2; i < arguments.length; i++) indexed(arguments[i]);
          }
        }
        ${variation === 'extra' ? 'format(519, value);' : variation === 'spread' ? 'format(519, ...values);' : 'format(519);'}
        const capture = Object.assign;
        format(409, value, otherValue);`
    })
    const file = checked.program.getSourceFile(entry('formatter.cjs'))!
    const boundary = file.statements.find((statement) => statement.getText() === 'const capture = Object.assign;')!
    const effects = new Map<string, ts.CallExpression>()
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) effects.set(node.expression.text, node)
      ts.forEachChild(node, visit)
    }
    visit(file)
    const order = (name: string) =>
      checked.ledger.capture(() => statementCompletionPrecedesRead(checked.checker, checked.flow, boundary, effects.get(name)!)).value
    return [order('always'), order('guarded'), order('indexed'), order('always')]
  }
  assert.deepEqual(check('short'), [false, true, true, false])
  for (const variation of ['extra', 'spread', 'escape', 'length write'] as const) {
    assert.deepEqual(check(variation), [false, false, false, false], variation)
  }
})

test('startup ordering excludes a version mismatch entry only with the sealed CommonJS scalar', () => {
  const check = (installed: string, revokeStore = false) => {
    const checked = inspect(
      'require("./consumer.cjs");',
      '',
      {
        'provider.cjs': `"use strict"; exports.version = "${installed}";`,
        'consumer.cjs': `"use strict";
          const api = require("./provider.cjs");
          const version = api.version;
          function report() { effect(); }
          if (version !== "v1") report();
          const capture = Object.assign;
          report();`
      },
      undefined,
      true
    )
    const consumer = checked.program.getSourceFile(entry('consumer.cjs'))!
    const provider = checked.program.getSourceFile(entry('provider.cjs'))!
    const boundary = consumer.statements.find((statement) => statement.getText() === 'const capture = Object.assign;')!
    const report = consumer.statements.find(ts.isFunctionDeclaration)!
    const effect = report.body?.statements[0]
    assert.ok(effect && ts.isExpressionStatement(effect))
    return checked.ledger.capture(
      () => statementCompletionPrecedesRead(checked.checker, checked.flow, boundary, effect.expression),
      (requirement) => !revokeStore || requirement.location.getSourceFile() !== provider
    )
  }
  const equal = check('v1')
  assert.equal(equal.value, true)
  assert.ok(equal.requirements.some((requirement) => requirement.commonJsOwnStore))
  assert.equal(check('mismatch').value, false)
  assert.equal(check('v1', true).value, false)
})

test('a later CommonJS startup probe can bound the first effect of an exported callable', () => {
  const check = (early: string, independentMutation = false) => {
    const checked = inspect(
      "require('./consumer.cjs');",
      '',
      {
        'consumer.cjs': '"use strict"; const pkg = require("./provider.cjs"); const log = pkg.log; pkg.run();',
        'provider.cjs': `"use strict";
          function execute() { mutate(); }
          ${early}
          exports.run = function () { execute(); };`
      },
      undefined,
      true
    )
    const provider = checked.program.getSourceFile(entry('provider.cjs'))!
    const writer = provider.statements.at(-1)!
    assert.ok(ts.isExpressionStatement(writer) && ts.isBinaryExpression(writer.expression))
    const publication = sourceCommonJsCallableInstallationOf(checked.flow, writer.expression)
    assert.ok(publication)
    assert.ok(publication.probes.some(({ read }) => read.getText() === 'pkg.log'))
    const execute = provider.statements.find(ts.isFunctionDeclaration)!.body!.statements[0]!
    assert.ok(ts.isExpressionStatement(execute))
    const globalHostMutationTaint = new HostMutationTaint()
    globalHostMutationTaint.taintSurface(everyKey, execute.expression)
    if (independentMutation) {
      const effect = provider.statements.find((statement) => statement.getText() === early)
      assert.ok(effect && ts.isExpressionStatement(effect))
      globalHostMutationTaint.taintSurface(namedKey('log'), effect.expression)
    }
    return failedIntrinsicProtocolRequirements(
      {
        checker: checked.checker,
        identities: createIdentityTable(checked.program, checked.checker),
        globalHostMutationTaint,
        isStandardLibraryDeclaration: (source) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
      },
      [publication.requirement]
    ).length
  }
  assert.equal(check(''), 0)
  assert.equal(check('execute();'), 1)
  assert.equal(check('expose(execute);'), 1)
  assert.equal(check('mutateBeforeExport();', true), 1)
})

test('a first wildcard assignment cannot enable an earlier call through its own installation', () => {
  const check = (early: boolean, location: 'assignment' | 'access' | 'unknown', earlierSetter = false) => {
    const checked = inspect(
      "const api = require('./startup.cjs'); const run = api.run; run({}, 'key');",
      '',
      {
        'startup.cjs': `"use strict";
        const owner = {};
        function execute(target, key) { (target[key] = null); }
        owner.dispatch = { execute };
        ${early ? "owner.dispatch.execute({}, 'key');" : ''}
        exports.unread = function () {};
        exports.run = function (target, key) { owner.dispatch.execute(target, key); };`
      },
      undefined,
      true
    )
    const file = checked.program.getSourceFile(entry('startup.cjs'))!
    const body = file.statements.find(ts.isFunctionDeclaration)?.body
    const effect = body?.statements[0]
    assert.ok(effect && ts.isExpressionStatement(effect))
    const writer = file.statements.find((statement) => statement.getText().startsWith('exports.unread'))!
    const requirement = checked.records.unreadCallableStores.get(writer)
    assert.ok(requirement)
    const globalHostMutationTaint = new HostMutationTaint()
    const assignment = ts.isParenthesizedExpression(effect.expression) ? effect.expression.expression : effect.expression
    assert.ok(ts.isBinaryExpression(assignment))
    globalHostMutationTaint.taintSurface(
      everyKey,
      location === 'assignment' ? assignment : location === 'access' ? assignment.left : undefined
    )
    if (earlierSetter) globalHostMutationTaint.taintSurface(namedKey('dispatch'))
    const context = {
      checker: checked.checker,
      identities: createIdentityTable(checked.program, checked.checker),
      globalHostMutationTaint,
      isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
    }
    return failedIntrinsicProtocolRequirements(context, [requirement]).length === 0
  }
  assert.equal(check(false, 'assignment'), true)
  assert.equal(check(false, 'access'), true)
  assert.equal(check(true, 'assignment'), false)
  assert.equal(check(false, 'unknown'), false)
  assert.equal(check(false, 'assignment', true), false)
})

test('a closed CommonJS wrapper accounts for unread named exports', () => {
  const check = (use: string) => {
    const checked = inspect(`const dependency = require('./named-dependency.js'); ${use}`, '', {
      'named-dependency.js': "'use strict'; exports.used = 1; exports.unread = function () {};"
    })
    const writer = checked.program.getSourceFile(entry('named-dependency.js'))!.statements[2]
    assert.ok(writer && ts.isExpressionStatement(writer) && ts.isBinaryExpression(writer.expression))
    return [
      sourceCommonJsExportUsesOf(checked.flow, writer.expression),
      sourceCommonJsExportRequirementOf(checked.flow, writer.expression)?.prototypeAbsentNames,
      checked.records.unreadCallableStores.get(writer)?.prototypeAbsentNames
    ]
  }
  assert.deepEqual(check('void dependency.used'), [[], ['used', 'unread'], ['used', 'unread']])
  assert.equal(check('void dependency.unread')[2], undefined)
  assert.deepEqual(check('expose(dependency)'), [null, undefined, undefined])
})

test('CommonJS callable stores can precede their own first prototype effect', () => {
  const check = (variation: 'late' | 'early call' | 'early named write' | 'early wildcard' | 'unlocated') => {
    const checked = inspect(
      "require('./consumer.cjs');",
      '',
      {
        'consumer.cjs': '"use strict"; const pkg = require("./provider.cjs"); publish(pkg.run);',
        'provider.cjs': `"use strict";
          function push() { mutate(); }
          mutateBeforeExport();
          exports.run = function () { push(); };
          ${variation === 'early call' ? 'exports.run();' : ''}
          exports.other = 42;`
      },
      undefined,
      true
    )
    const provider = checked.program.getSourceFile(entry('provider.cjs'))!
    const writer = provider.statements[3]!
    const independent = provider.statements[2]!
    const effect = provider.statements.find(ts.isFunctionDeclaration)!.body!.statements[0]!
    assert.ok(
      ts.isExpressionStatement(writer) &&
        ts.isBinaryExpression(writer.expression) &&
        ts.isExpressionStatement(independent) &&
        ts.isExpressionStatement(effect)
    )
    const installation = sourceCommonJsCallableInstallationOf(checked.flow, writer.expression)
    assert.ok(installation?.runtimeReadersClosed)
    const identities = createIdentityTable(checked.program, checked.checker)
    const object = checked.checker.resolveName('Object', writer, ts.SymbolFlags.Value, false)!
    const prototype = checked.checker.getTypeOfSymbolAtLocation(object, writer).getProperty('prototype')!
    const prototypeId = identities.symbolDeclarationId(prototype)!
    const globalHostMutationTaint = new HostMutationTaint()
    globalHostMutationTaint.taintObject(prototypeId, everyKey, effect.expression)
    if (variation === 'early named write') globalHostMutationTaint.taintObject(prototypeId, namedKey('other'), independent.expression)
    if (variation === 'early wildcard') globalHostMutationTaint.taintSurface(everyKey, independent.expression)
    if (variation === 'unlocated') globalHostMutationTaint.taintObject(prototypeId, everyKey)
    return (
      failedIntrinsicProtocolRequirements(
        {
          checker: checked.checker,
          identities,
          globalHostMutationTaint,
          isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
        },
        [installation.requirement]
      ).length === 0
    )
  }
  assert.equal(check('late'), true)
  assert.equal(check('early call'), false)
  assert.equal(check('early named write'), false)
  assert.equal(check('early wildcard'), false)
  assert.equal(check('unlocated'), false)
})

test('CommonJS unread stores keep their proof only when all sibling stores precede a located wildcard', () => {
  const check = (mode: 'late' | 'early' | 'sibling' | 'cycle' | 'unknown' | 'named', objectStamp = false) => {
    const mutation = 'function mutate(target, key) { target[key] = null; }'
    const checked = inspect("require('./mutator.js');", '', {
      'mutator.js': `"use strict";
        ${mode === 'early' ? 'mutate(Object, "hidden");' : ''}
        var library = require('./store.js'); void library.used;
        ${mode !== 'sibling' ? mutation + ' mutate(Object, "hidden");' : ''}
        exports.ready = true;
      `,
      'store.js': `"use strict";
        ${mode === 'cycle' ? "require('./mutator.js');" : ''}
        exports.hidden = function () {};
        ${mode === 'sibling' ? 'mutate(Object, "used");' : ''}
        exports.used = 1;
        ${mode === 'sibling' ? mutation : ''}
      `
    })
    const file = checked.program.getSourceFile(entry('store.js'))!
    const writerFile = mode === 'sibling' ? file : checked.program.getSourceFile(entry('mutator.js'))!
    const body = writerFile.statements.find(ts.isFunctionDeclaration)!.body!
    const mutationSite = body.statements[0]!
    assert.ok(ts.isExpressionStatement(mutationSite))
    const store = file.statements.find(
      (statement): statement is ts.ExpressionStatement =>
        ts.isExpressionStatement(statement) && statement.expression.getText().startsWith('exports.hidden')
    )!
    const requirement = checked.records.unreadCallableStores.get(store)
    if (!requirement) return false
    const globalHostMutationTaint = new HostMutationTaint()
    const identities = createIdentityTable(checked.program, checked.checker)
    const site = mode === 'unknown' ? undefined : mutationSite.expression
    if (objectStamp) {
      const owner = checked.checker.resolveName('Object', store, ts.SymbolFlags.Value, false)!
      const prototype = checked.checker.getTypeOfSymbolAtLocation(owner, store).getProperty('prototype')!
      globalHostMutationTaint.taintObject(identities.symbolValueDeclarationId(owner, store)!, everyKey, site)
      const prototypeId = identities.symbolDeclarationId(prototype)!
      globalHostMutationTaint.taintObject(prototypeId, everyKey, site)
      if (mode === 'named') globalHostMutationTaint.taintObject(prototypeId, namedKey('hidden'))
    } else globalHostMutationTaint.taintSurface(everyKey, site)
    const context = {
      checker: checked.checker,
      identities,
      globalHostMutationTaint,
      isStandardLibraryDeclaration: (source: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(source.getSourceFile())
    }
    assert.ok(ts.isBinaryExpression(store.expression))
    const observer = sourceCommonJsExportRequirementOf(checked.flow, store.expression)
    assert.ok(observer)
    assert.deepEqual(failedIntrinsicProtocolRequirements(context, [observer]), [observer])
    return failedIntrinsicProtocolRequirements(context, [requirement]).length === 0
  }
  assert.equal(check('late'), true)
  assert.equal(check('early'), false)
  assert.equal(check('sibling'), false)
  assert.equal(check('cycle'), false)
  assert.equal(check('unknown'), false)
  assert.equal(check('late', true), true)
  assert.equal(check('early', true), false)
  assert.equal(check('sibling', true), false)
  assert.equal(check('unknown', true), false)
  assert.equal(check('named', true), false)
})

test('a rejected prototype assumption withholds a CommonJS export identity', () => {
  const check = (accepts: Parameters<typeof createDeferredIntrinsicProtocolLedger>[0]) => {
    const checked = inspect(
      `const dependency = require('./named-dependency.js'); void dependency.used`,
      '',
      { 'named-dependency.js': "'use strict'; exports.used = 1;" },
      accepts
    )
    const statement = checked.program.getSourceFile(entry('named-dependency.js'))!.statements[1]
    assert.ok(statement && ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression))
    return sourceCommonJsExportUsesOf(checked.flow, statement.expression)
  }
  assert.equal(check(undefined)?.length, 1)
  assert.equal(
    check((requirement) => !requirement.prototypeKeys?.names?.includes('used')),
    null
  )
})

test('an unread CommonJS stack wrapper does not mix disjoint cursor values', () => {
  const checked = inspect(`const dependency = require('./stack-dependency.js'); void dependency.used`, '', {
    'stack-dependency.js': `
    'use strict';
    var stack = [], index = -1;
    function push(cursor, value) { index++; stack[index] = cursor.current; cursor.current = value }
    function pop(cursor) { if (index >= 0) { cursor.current = stack[index]; stack[index] = null; index-- } }
    const root = { current: null }, context = { current: null };
    exports.unused = function () { pop(root); pop(context); };
    push(root, { nodeType: 9 });
    push(context, 'namespace');
    pop(context); pop(root);
    exports.used = 1;
    void root.current;
  `
  })
  const file = checked.program.getSourceFile(entry('stack-dependency.js'))!
  const statement = file.statements.at(-1)
  assert.ok(statement && ts.isExpressionStatement(statement) && ts.isVoidExpression(statement.expression))
  const read = statement.expression.expression
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const proof = checked.ledger.capture(() => session.valuesOf(read))
  assert.ok(proof.value?.some(ts.isObjectLiteralExpression))
  assert.ok(proof.value?.every((value) => !ts.isStringLiteralLike(value)))
})

test('host mutation census excludes missing global branches and retains realm replacement effects', () => {
  for (const variant of ['absent', 'before', 'later entry', 'shadow', 'unguarded'] as const) {
    const install = 'globalThis.MissingGlobal = { emit() {} };'
    const right = '((Object.prototype.rightMarker = 1), true)'
    const guarded =
      variant === 'unguarded' ? right : `typeof MissingGlobal === "object" && ${right} && typeof MissingGlobal.emit === "function"`
    const checked = inspect(
      `
      export {};
      ${variant === 'shadow' ? 'const MissingGlobal = { emit() {} };' : ''}
      function report() {
        Object.prototype.beforeMarker = 1;
        if (${guarded}) { Object.prototype.branchMarker = 1; }
        Object.prototype.afterMarker = 1;
      }
      ${variant === 'before' ? install : ''}
      report();
      ${variant === 'later entry' ? install + 'report();' : ''}
    `,
      ''
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    attachAbsentGlobals(
      checked.flow,
      censusAbsentGlobals(
        checked.checker,
        [file],
        new Set(['MissingGlobal']),
        platformDeclarationTest(checked.program),
        censusNamespacePaths(checked.checker)
      )
    )
    const identities = createIdentityTable(checked.program, checked.checker)
    const object = checked.checker.resolveName('Object', file, ts.SymbolFlags.Value, false)!
    const prototype = checked.checker.getTypeOfSymbolAtLocation(object, file).getProperty('prototype')!
    const taint = censusGlobalHostMutations(
      checked.checker,
      identities,
      [file],
      censusUnresolvableNames(checked.checker, [file]),
      new Set(),
      checked.flow,
      wholeProgram
    )
    const writes = taint.keysOf(identities.symbolDeclarationId(prototype)!)
    assert.equal(writes?.names.has('beforeMarker'), true, variant)
    assert.equal(writes?.names.has('afterMarker'), true, variant)
    assert.equal(writes?.names.has('branchMarker'), variant !== 'absent', variant)
    assert.equal(writes?.names.has('rightMarker'), variant !== 'absent', variant)
  }
})

test('host mutation census replays effects under a revoked native member guard', () => {
  for (const variant of ['absent', 'replacement', 'guard replacement', 'shadow', 'open surface'] as const) {
    const install = 'Object.defineProperty(nativeRoot, "Missing", { value() {} });'
    const checked = inspect(
      `export {};
      ${variant === 'shadow' ? 'const nativeRoot = { Missing() {} };' : ''}
      ${variant === 'replacement' ? install : ''}
      function checkGuard() {
        Object.prototype.guardMarker = 1;
        ${variant === 'guard replacement' ? install : ''}
        return true;
      }
      if (checkGuard() && "function" === typeof nativeRoot.Missing) {
        Object.prototype.branchMarker = 1;
      }`,
      '',
      {
        'native.d.ts': `interface NativeRoot { readonly Missing?: () => void }
          declare const nativeRoot: NativeRoot;`
      }
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const configured: HostOwnedDeclaration = {
      declarationName: 'nativeRoot',
      declarationFileName: entry('native.d.ts'),
      nativePropertyCarrier: 'fixture::NativeRoot',
      ...(variant === 'open surface' ? {} : { nativeSingletonHasNoSidecar: true })
    }
    attachSourceNativeGlobals(
      checked.flow,
      new Map([['nativeRoot', configured]]),
      undefined,
      new Map([['nativeRoot', new Map([['Missing', false]])]])
    )
    const identities = createIdentityTable(checked.program, checked.checker)
    const object = checked.checker.resolveName('Object', file, ts.SymbolFlags.Value, false)!
    const prototype = checked.checker.getTypeOfSymbolAtLocation(object, file).getProperty('prototype')!
    const taint = censusGlobalHostMutations(
      checked.checker,
      identities,
      [file],
      censusUnresolvableNames(checked.checker, [file]),
      new Set(),
      checked.flow,
      wholeProgram
    )
    const writes = taint.keysOf(identities.symbolDeclarationId(prototype)!)
    assert.equal(writes?.names.has('guardMarker'), true, variant)
    assert.equal(writes?.names.has('branchMarker'), variant !== 'absent', variant)
  }
})

test('an authenticated native property supplies an ordinary origin without claiming freshness', () => {
  const checked = inspect('export {}; const value = nativeRoot.current;', '', {
    'native.d.ts': `export {}; interface NativeRoot {
      /** @gea-host-read-ordinary-result */
      readonly current: object
    }
    declare global { const nativeRoot: NativeRoot }`
  })
  const configured = { declarationName: 'nativeRoot', declarationFileName: entry('native.d.ts') }
  attachSourceNativeGlobals(checked.flow, new Map([['nativeRoot', configured]]))
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const read = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
  const source = sourceValueSessionOf(checked.checker, checked.flow)
  const proof = checked.ledger.capture(() => source.valuesOf(read))
  assert.deepEqual(proof.value, [read])
  assert.equal(
    proof.requirements.some((requirement) => requirement.intrinsic === 'HostGlobal' && requirement.member === 'current'),
    true
  )
  const identities = createIdentityTable(checked.program, checked.checker)
  const globalHostMutationTaint = new HostMutationTaint()
  const context = { checker: checked.checker, identities, globalHostMutationTaint }
  assert.deepEqual(failedIntrinsicProtocolRequirements(context, proof.requirements), [])
  const member = checked.checker.getSymbolAtLocation((read as ts.PropertyAccessExpression).name)!
  globalHostMutationTaint.add(identities.symbolDeclarationId(member)!)
  assert.ok(failedIntrinsicProtocolRequirements(context, proof.requirements).length)
})

test('an authenticated native constructor can prove an unlisted instance property absent', () => {
  const readProperty = (field: string, setup = '', closed = true) => {
    const checked = inspect(`export {}; const rect = new NativeRect(); ${setup} const observed = rect.${field};`, '', {
      'native.d.ts': `export {}; declare global {
        class NativeRect {
          /** @gea-host-fresh-ordinary-result */
          constructor();
          readonly left: number;
        }
      }`
    })
    const configured: HostOwnedDeclaration = {
      declarationName: 'NativeRect',
      declarationFileName: entry('native.d.ts'),
      ...(closed ? { constructionResultInitiallyClosedPropertySurface: true } : {})
    }
    attachSourceNativeGlobals(checked.flow, new Map([['NativeRect', configured]]))
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const last = file.statements.at(-1)!
    assert.ok(ts.isVariableStatement(last))
    const read = last.declarationList.declarations[0]!.initializer!
    const source = sourceValueSessionOf(checked.checker, checked.flow)
    const proof = checked.ledger.capture(() => source.valuesOf(read))
    const identities = createIdentityTable(checked.program, checked.checker)
    const globalHostMutationTaint = new HostMutationTaint()
    const binding = checked.checker.resolveName('NativeRect', file, ts.SymbolFlags.Value, false)!
    const id = identities.symbolValueDeclarationId(binding, file)!
    const context = {
      checker: checked.checker,
      identities,
      globalHostMutationTaint,
      isStandardLibraryDeclaration: (declaration: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(declaration.getSourceFile())
    }
    return { proof, globalHostMutationTaint, id, context, checked, file }
  }
  const { proof, globalHostMutationTaint, id, context } = readProperty('privateKey')
  assert.equal(proof.value?.length, 1)
  assert.ok(ts.isVoidExpression(proof.value![0]!))
  assert.ok(proof.requirements.some((requirement) => requirement.hostConstructionAbsentMember === 'privateKey'))
  assert.equal(failedIntrinsicProtocolRequirements(context, proof.requirements).length, 0)
  globalHostMutationTaint.taintObject(id, namedKey('prototype'))
  assert.ok(failedIntrinsicProtocolRequirements(context, proof.requirements).length)
  assert.equal(readProperty('left').proof.value, null)
  assert.equal(readProperty('privateKey', 'rect.privateKey = 1;').proof.value, null)
  assert.equal(readProperty('privateKey', '', false).proof.value, null)
  for (const change of [
    'NativeRect.prototype.privateKey = 1;',
    'Object.setPrototypeOf(NativeRect.prototype, { privateKey: 1 });',
    'const prototype = NativeRect.prototype; Object.setPrototypeOf(prototype, { privateKey: 1 });'
  ]) {
    const trial = readProperty('privateKey', change)
    if (trial.proof.value === null) continue
    const files = [trial.file]
    const { checker, identities } = trial.context
    const taint = censusGlobalHostMutations(
      checker,
      identities,
      files,
      censusUnresolvableNames(checker, files),
      new Set([trial.id]),
      trial.checked.flow
    )
    assert.ok(
      failedIntrinsicProtocolRequirements({ ...trial.context, globalHostMutationTaint: taint }, trial.proof.requirements).length,
      change
    )
  }
})

test('native results carry dynamic strings, null and proven missing properties', () => {
  const checked = inspect(
    'export {}; const element = nativeRoot.create(); const name = element.label; const realm = element.realm; const missing = element.unlisted; const selected = element.next && "present"; const text = element.text; const namespace = element.namespace;',
    '',
    {
      'native.d.ts': `export {}; declare global {
      interface NativeNode {
        readonly label: string;
        readonly realm: string | null;
        readonly namespace: string | null;
        /** @gea-host-fixed-result-property */
        text: string | null;
        /** @gea-host-read-ordinary-or-null */
        readonly next: NativeNode | null;
      }
      interface NativeRoot {
        /** @gea-host-fresh-ordinary-result */
        create(): NativeNode;
      }
      const nativeRoot: NativeRoot;
    }`
    }
  )
  const configured = {
    declarationName: 'nativeRoot',
    declarationFileName: entry('native.d.ts'),
    resultsInitiallyClosedPropertySurface: ['create'],
    resultProperties: {
      create: {
        label: 'string',
        realm: 'string-or-null',
        next: 'ordinary-or-null',
        text: 'string-or-null',
        namespace: { stringValues: ['http://www.w3.org/1999/xhtml', null] }
      }
    }
  } satisfies HostOwnedDeclaration
  attachSourceNativeGlobals(checked.flow, new Map([['nativeRoot', configured]]))
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const [, name, realm, missing, selected, text, namespace] = file.statements
    .filter(ts.isVariableStatement)
    .map((one) => one.declarationList.declarations[0]!.initializer!)
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  assert.deepEqual(checked.ledger.capture(() => session.valuesOf(name!)).value, [name])
  const nullable = checked.ledger.capture(() => session.valuesOf(realm!))
  assert.equal(nullable.value?.[0], realm)
  assert.equal(nullable.value?.[1]?.kind, ts.SyntaxKind.NullKeyword)
  assert.ok(nullable.requirements.some((requirement) => requirement.hostResultMember === 'realm'))
  const finite = checked.ledger.capture(() => session.valuesOf(namespace!))
  assert.deepEqual(
    finite.value?.map((value) => (ts.isStringLiteral(value) ? value.text : ts.SyntaxKind[value.kind])),
    ['http://www.w3.org/1999/xhtml', 'NullKeyword']
  )
  assert.ok(finite.requirements.some((requirement) => requirement.hostResultMember === 'namespace'))
  const fixed = checked.ledger.capture(() => session.valuesOf(text!))
  assert.equal(fixed.value?.[0], text)
  assert.equal(fixed.value?.[1]?.kind, ts.SyntaxKind.NullKeyword)
  assert.ok(fixed.requirements.some((requirement) => requirement.hostResultMember === 'text'))
  const absent = checked.ledger.capture(() => session.valuesOf(missing!))
  assert.ok(absent.value?.length === 1 && ts.isVoidExpression(absent.value[0]!))
  assert.ok(absent.requirements.some((requirement) => requirement.hostAbsentMember === 'unlisted'))
  const logical = checked.ledger.capture(() => session.valuesOf(selected!))
  assert.deepEqual(logical.value?.map((value) => (ts.isStringLiteralLike(value) ? value.text : ts.SyntaxKind[value.kind])).sort(), [
    'NullKeyword',
    'present'
  ])
})

test('an authenticated native function selects the matching typeof arm', () => {
  const checked = inspect('export {}; const feature = typeof nativeTask === "function" ? "native" : "fallback";', '', {
    'native.d.ts': 'export {}; declare global { function nativeTask(): void }'
  })
  attachSourceNativeGlobals(
    checked.flow,
    new Map([['nativeTask', { declarationName: 'nativeTask', declarationFileName: entry('native.d.ts') }]])
  )
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const feature = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
  const proof = checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).valuesOf(feature))
  assert.deepEqual(
    proof.value?.map((value) => value.getText()),
    ['"native"']
  )
  assert.ok(proof.requirements.some((requirement) => requirement.intrinsic === 'HostGlobal'))
})

test('a guarded native method call requires the same receiver and a present host method', () => {
  const check = (optional: string, receiver: string, nested = false) => {
    const call = `nativeRoot.find && ${receiver}.find()`
    const checked = inspect(`export {}; const selected = ${nested ? `(${call}).child` : call};`, '', {
      'native.d.ts': `export {};
interface NativeResult {
  /** @gea-host-read-ordinary-or-null */
  readonly child: object | null
}
interface NativeRoot {
  /** @gea-host-call-ordinary-or-null */
  find${optional}(): NativeResult | null
}
declare global { const nativeRoot: NativeRoot; const other: NativeRoot }
`
    })
    const configured: HostOwnedDeclaration = {
      declarationName: 'nativeRoot',
      declarationFileName: entry('native.d.ts'),
      resultProperties: { find: { child: 'ordinary-or-null' } }
    }
    attachSourceNativeGlobals(checked.flow, new Map([['nativeRoot', configured]]))
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const expression = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return { expression, proof: checked.ledger.capture(() => session.valuesOf(expression)) }
  }
  const { expression, proof } = check('', 'nativeRoot')
  assert.ok(ts.isBinaryExpression(expression) && proof.value?.includes(expression.right))
  assert.ok(proof.requirements.some((requirement) => requirement.intrinsic === 'HostGlobal' && requirement.member === 'find'))
  assert.equal(check('?', 'nativeRoot').proof.value, null)
  assert.equal(check('', 'other').proof.value, null)
  const nested = check('', 'nativeRoot', true)
  assert.ok(nested.proof.value?.includes(nested.expression))
  assert.ok(nested.proof.requirements.some((receipt) => receipt.member === 'find' && receipt.hostResultMember === 'child'))
})

test('native lookup origin excludes receivers that throw before the call', () => {
  const checked = inspect(
    `export {};
    declare const choose: boolean;
    const maybe = choose ? nativeRoot : {};
    const result = maybe.find();
    const mixed = choose ? nativeRoot : { find: () => ({ foreign: true }) };
    const unknown = mixed.find();`,
    '',
    {
      'native.d.ts': `export {}; interface NativeRoot {
        /** @gea-host-call-ordinary-or-null */
        find(): object | null;
      }
      declare global { const nativeRoot: NativeRoot; }`
    }
  )
  attachSourceNativeGlobals(
    checked.flow,
    new Map([['nativeRoot', { declarationName: 'nativeRoot', declarationFileName: entry('native.d.ts') }]])
  )
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const calls = file.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => statement.declarationList.declarations)
    .map((declaration) => declaration.initializer)
    .filter((expression): expression is ts.CallExpression => expression !== undefined && ts.isCallExpression(expression))
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const proof = checked.ledger.capture(() => session.nativeOrdinaryLookupOf(calls[0]!))
  assert.equal(proof.value, true)
  assert.ok(proof.requirements.some((requirement) => requirement.member === 'find'))
  assert.ok(
    proof.requirements.some((requirement) => requirement.intrinsic === 'Object' && requirement.prototypeAbsentNames?.includes('find'))
  )
  assert.equal(checked.ledger.capture(() => session.nativeOrdinaryLookupOf(calls[1]!)).value, false)
})

test('a native object does not become the result of a guarded logical selection', () => {
  const checked = inspect(
    `export {};
let holder = nativeRoot;
const selected = ((holder = nativeRoot) && { focused: true }) || { focused: false };
`,
    '',
    {
      'native.d.ts': 'export {}; declare global { const nativeRoot: { readonly marker: true } }'
    }
  )
  attachSourceNativeGlobals(
    checked.flow,
    new Map([
      [
        'nativeRoot',
        {
          declarationName: 'nativeRoot',
          declarationFileName: entry('native.d.ts')
        }
      ]
    ])
  )
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const expression = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const values = checked.ledger.capture(() => session.valuesOf(expression)).value
  assert.deepEqual(
    values?.map((value) => value.getText()),
    ['{ focused: true }']
  )
})

test('a host-declared absent method cannot receive values through an alias', () => {
  const check = (absent: boolean) => {
    const checked = inspect('export {}; const payload = { token: 1 }; const alias = nativeRoot; alias.legacy(payload);', '', {
      'native.d.ts': 'export {}; declare global { const nativeRoot: { readonly legacy?: undefined } }'
    })
    const configured = { declarationName: 'nativeRoot', declarationFileName: entry('native.d.ts') }
    attachSourceNativeGlobals(
      checked.flow,
      new Map([['nativeRoot', configured]]),
      new Map([['nativeRoot', new Set(absent ? ['legacy'] : [])]])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const payload = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    const source = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => source.closedValuesOf(payload))
  }
  const proof = check(true)
  assert.equal(proof.value?.length, 1)
  assert.ok(proof.requirements.some((requirement) => requirement.intrinsic === 'HostGlobal' && requirement.member === 'legacy'))
  assert.equal(check(false).value, null)
})

test('an absent native constructor guard excludes argument publication', () => {
  const checked = inspect(
    `export {};
    const payload = { token: 1 };
    if (typeof nativeRoot === 'object' && typeof nativeRoot.legacy === 'function') {
      new nativeRoot.legacy({ payload });
    }`,
    '',
    { 'native.d.ts': 'export {}; declare global { const nativeRoot: { readonly legacy?: undefined } }' }
  )
  attachSourceNativeGlobals(
    checked.flow,
    new Map([['nativeRoot', { declarationName: 'nativeRoot', declarationFileName: entry('native.d.ts') }]]),
    new Map([['nativeRoot', new Set(['legacy'])]])
  )
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const payload = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const proof = checked.ledger.capture(() => session.closedValuesOf(payload))
  assert.equal(proof.value?.length, 1)
  assert.ok(proof.requirements.some((requirement) => requirement.intrinsic === 'HostGlobal' && requirement.member === 'legacy'))
})

test('an authenticated host constructor seeds a fresh allocation', () => {
  const check = (fresh: boolean) => {
    const checked = inspect('export {}; const value = new NativeRect(1);', '', {
      'native.d.ts': `export {}; declare global { class NativeRect {
        ${fresh ? '/** @gea-host-fresh-ordinary-result */' : ''}
        constructor(x: number)
      } }`
    })
    attachSourceNativeGlobals(
      checked.flow,
      new Map([['NativeRect', { declarationName: 'NativeRect', declarationFileName: entry('native.d.ts') }]])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const allocation = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    const source = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => source.valuesOf(allocation))
  }
  const proof = check(true)
  assert.deepEqual(
    proof.value?.map((value) => value.getText()),
    ['new NativeRect(1)']
  )
  assert.ok(proof.requirements.some((requirement) => requirement.hostGlobalBinding?.declarationName === 'NativeRect'))
  assert.equal(check(false).value === null, true)
})

test('an authenticated native namespace supplies a numeric constant with a mutation obligation', () => {
  const checked = inspect('export {}; const value = NativePosition.PRECEDING;', '', {
    'native.d.ts': 'export {}; declare global { namespace NativePosition { const PRECEDING: number } }'
  })
  const configured = { declarationName: 'NativePosition', declarationFileName: entry('native.d.ts') }
  attachSourceNativeGlobals(checked.flow, new Map([['NativePosition', configured]]))
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const read = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
  assert.ok(ts.isPropertyAccessExpression(read))
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const proof = checked.ledger.capture(() => session.valuesOf(read))
  assert.equal(proof.value?.[0], read)
  assert.ok(proof.requirements.some((requirement) => requirement.member === 'PRECEDING'))
  const identities = createIdentityTable(checked.program, checked.checker)
  const globalHostMutationTaint = new HostMutationTaint()
  const context = { checker: checked.checker, identities, globalHostMutationTaint }
  assert.equal(failedIntrinsicProtocolRequirements(context, proof.requirements).length, 0)
  const member = checked.checker.getSymbolAtLocation(read.name)!
  globalHostMutationTaint.add(identities.symbolDeclarationId(member)!)
  assert.equal(failedIntrinsicProtocolRequirements(context, proof.requirements).length, 1)
})

test('an authenticated native result can lead back to its owning singleton', () => {
  const checked = inspect(
    `export {};
function owner(value) { return 9 === value.nodeType ? value : value.ownerDocument }
const result = owner(nativeRoot.body);
const body = result.body;
function preferOwner(value) { return value.ownerDocument || value }
const selected = preferOwner(Math.random() < 0.5 ? nativeRoot.body : { marker: true });
const alreadyRoot = owner(nativeRoot);
const fallbackRoot = preferOwner(nativeRoot);
const optionalHead = result.head;
const directHead = nativeRoot.head;
const headOwner = optionalHead.ownerDocument;
function switched(value: any) {
  switch (value.nodeType) {
    case 9: return value.ownerDocument
    default: return null
  }
}
const switchedOwner = switched(Math.random() < 0.5 ? nativeRoot : nativeRoot.body);
declare const opaque: () => unknown;
function guarded(value: any) {
  if ("function" === typeof value.getRootNode) return opaque();
  return value.ownerDocument;
}
function tryMethod(value: any) {
  try {
    const result = value.getRootNode();
    return result;
  } catch {
    return null;
  }
}
const missingMethodFallback = tryMethod(nativeRoot.body);
const presentMethodFallback = tryMethod({ getRootNode() { return 42 } });
const withoutMethod = guarded(nativeRoot.body);
const withMethod = guarded({ getRootNode() {}, ownerDocument: nativeRoot });
`,
    '',
    {
      'native.d.ts': `export {};
interface NativeElement { readonly nodeType: number; readonly ownerDocument: NativeRoot }
interface NativeRoot {
  readonly nodeType: 9
  readonly ownerDocument: null
  /** @gea-host-read-ordinary-result */
  readonly body: NativeElement
  /** @gea-host-read-ordinary-or-null */
  readonly head: NativeElement | null
}
declare global { const nativeRoot: NativeRoot }`
    }
  )
  const configured = {
    declarationName: 'nativeRoot',
    declarationFileName: entry('native.d.ts'),
    resultsInitiallyClosedPropertySurface: ['body', 'head'],
    resultProperties: {
      body: { nodeType: [0, 1, 3, 8, 11], ownerDocument: 'owning-singleton' as const },
      head: { ownerDocument: 'owning-singleton' as const }
    }
  }
  attachSourceNativeGlobals(checked.flow, new Map([['nativeRoot', configured]]))
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const call = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const proof = checked.ledger.capture(() => session.valuesOf(call))
  assert.deepEqual(
    proof.value?.map((value) => value.getText()),
    ['nativeRoot']
  )
  assert.deepEqual(proof.requirements.flatMap((requirement) => requirement.hostResultMember ?? []).sort(), ['nodeType', 'ownerDocument'])
  const body = file.statements.filter(ts.isVariableStatement)[1]!.declarationList.declarations[0]!.initializer!
  const bodyProof = checked.ledger.capture(() => session.valuesOf(body))
  assert.deepEqual(bodyProof.value, [body])
  assert.ok(bodyProof.requirements.some((requirement) => requirement.member === 'body' && requirement.hostResultMember === undefined))
  assert.equal(checked.ledger.capture(() => session.nativeOrdinaryPropertyRead(body)).value, true)
  const selected = file.statements.filter(ts.isVariableStatement)[2]!.declarationList.declarations[0]!.initializer!
  const selectedProof = checked.ledger.capture(() => session.valuesOf(selected))
  assert.deepEqual(selectedProof.value?.map((value) => value.getText()).sort(), ['nativeRoot', '{ marker: true }'])
  for (const [index, member] of [
    [3, 'nodeType'],
    [4, 'ownerDocument']
  ] as const) {
    const initializer = file.statements.filter(ts.isVariableStatement)[index]!.declarationList.declarations[0]!.initializer!
    const singleton = checked.ledger.capture(() => session.valuesOf(initializer))
    assert.deepEqual(
      singleton.value?.map((value) => value.getText()),
      ['nativeRoot']
    )
    assert.ok(singleton.requirements.some((requirement) => requirement.member === member))
  }
  for (const index of [5, 6]) {
    const initializer = file.statements.filter(ts.isVariableStatement)[index]!.declarationList.declarations[0]!.initializer!
    const nullable = checked.ledger.capture(() => session.valuesOf(initializer))
    assert.ok(nullable.value?.includes(initializer))
    assert.ok(nullable.value?.some((value) => value.kind === ts.SyntaxKind.NullKeyword))
    assert.ok(nullable.requirements.some((requirement) => requirement.member === 'head'))
  }
  const headOwner = file.statements.filter(ts.isVariableStatement)[7]!.declarationList.declarations[0]!.initializer!
  const headOwnerProof = checked.ledger.capture(() => session.valuesOf(headOwner))
  assert.deepEqual(
    headOwnerProof.value?.map((value) => value.getText()),
    ['nativeRoot']
  )
  assert.ok(
    headOwnerProof.requirements.some((requirement) => requirement.member === 'head' && requirement.hostResultMember === 'ownerDocument')
  )
  const switchedOwner = file.statements.filter(ts.isVariableStatement)[8]!.declarationList.declarations[0]!.initializer!
  const switchedProof = checked.ledger.capture(() => session.valuesOf(switchedOwner))
  // Both switch branches return null. There is no implicit return.
  assert.deepEqual([...new Set(switchedProof.value?.map((value) => ts.SyntaxKind[value.kind]))].sort(), ['NullKeyword'])
  assert.ok(switchedProof.requirements.some((requirement) => requirement.hostResultMember === 'nodeType'))
  const withoutMethod = file.statements.filter(ts.isVariableStatement).at(-2)!.declarationList.declarations[0]!.initializer!
  const guardedProof = checked.ledger.capture(() => session.valuesOf(withoutMethod))
  assert.deepEqual(
    guardedProof.value?.map((value) => value.getText()),
    ['nativeRoot']
  )
  assert.ok(guardedProof.requirements.some((requirement) => requirement.hostAbsentMember === 'getRootNode'))
  const withMethod = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
  assert.equal(checked.ledger.capture(() => session.valuesOf(withMethod)).value, null)
  const tryMethodResults = (name: string) => {
    const declaration = file.statements
      .filter(ts.isVariableStatement)
      .find((statement) => statement.declarationList.declarations[0]?.name.getText(file) === name)!.declarationList.declarations[0]!
    return checked.ledger.capture(() => session.valuesOf(declaration.initializer!))
  }
  const missingMethod = tryMethodResults('missingMethodFallback')
  assert.deepEqual(
    missingMethod.value?.map((value) => value.getText()),
    ['null']
  )
  assert.ok(missingMethod.requirements.some((requirement) => requirement.hostAbsentMember === 'getRootNode'))
  assert.deepEqual(
    tryMethodResults('presentMethodFallback')
      .value?.map((value) => value.getText())
      .sort(),
    ['42', 'null']
  )
  const identities = createIdentityTable(checked.program, checked.checker)
  const globalHostMutationTaint = new HostMutationTaint()
  const context = { checker: checked.checker, identities, globalHostMutationTaint }
  assert.equal(failedIntrinsicProtocolRequirements(context, proof.requirements).length, 0)
  assert.equal(failedIntrinsicProtocolRequirements(context, bodyProof.requirements).length, 0)
  globalHostMutationTaint.unresolvedMemberWrites.add('body')
  assert.ok(failedIntrinsicProtocolRequirements(context, bodyProof.requirements).length > 0)
  globalHostMutationTaint.unresolvedMemberWrites.delete('body')
  globalHostMutationTaint.unresolvedMemberWrites.add('ownerDocument')
  assert.equal(failedIntrinsicProtocolRequirements(context, proof.requirements).length, 1)
})

test('ordinary native property provenance follows a stable singleton alias', () => {
  const check = (initializer: string, mutation = '') => {
    const checked = inspect(`export {}; let alias = ${initializer}; ${mutation} const value = alias.current;`, '', {
      'native.d.ts': `export {}; interface NativeRoot {
        /** @gea-host-read-ordinary-result */
        readonly current: object
      }
      declare global { const nativeRoot: NativeRoot; const external: any }`
    })
    const configured = { declarationName: 'nativeRoot', declarationFileName: entry('native.d.ts') }
    attachSourceNativeGlobals(checked.flow, new Map([['nativeRoot', configured]]))
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const read = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.nativeOrdinaryPropertyRead(read))
  }
  const alias = check('Math.random() > 0.5 ? nativeRoot : null')
  assert.equal(alias.value, true)
  assert.ok(alias.requirements.some((requirement) => requirement.intrinsic === 'HostGlobal' && requirement.member === 'current'))
  assert.equal(check('Math.random() > 0.5 ? nativeRoot : external').value, false)
  assert.equal(check('nativeRoot', 'alias = external;').value, false)
})

test('a native property alias keeps distinct potential owners open', () => {
  const checked = inspect(
    `export {};
function getRoot() { return Math.random() < 0.5 ? firstRoot : secondRoot }
const node = getRoot().head;
const owner = node.ownerDocument;
`,
    '',
    {
      'native.d.ts': `export {};
interface NativeHandle { readonly ownerDocument: NativeRoot }
interface NativeRoot {
  /** @gea-host-read-ordinary-or-null */
  readonly head: NativeHandle | null
}
declare global { const firstRoot: NativeRoot; const secondRoot: NativeRoot }`
    }
  )
  const configured = ['firstRoot', 'secondRoot'].map(
    (name) =>
      [
        name,
        {
          declarationName: name,
          declarationFileName: entry('native.d.ts'),
          resultProperties: { head: { ownerDocument: 'owning-singleton' as const } }
        }
      ] as const
  )
  attachSourceNativeGlobals(checked.flow, new Map(configured))
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const read = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  assert.equal(checked.ledger.capture(() => session.valuesOf(read)).value, null)
})

test('readonly host singleton aliases retain the identity of both native bindings', () => {
  const check = (readonlyMember: string) => {
    const checked = inspect(
      `export {};
const view = nativeDocument.defaultView;
const roundTrip = view.document;
`,
      '',
      {
        'native.d.ts': `export {};
interface NativeDocument { ${readonlyMember} defaultView: NativeWindow }
interface NativeWindow { readonly document: NativeDocument }
declare global { const nativeDocument: NativeDocument; const nativeWindow: NativeWindow }
`
      }
    )
    const declarationFileName = entry('native.d.ts')
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeDocument',
          { declarationName: 'nativeDocument', declarationFileName, singletonPropertyAliases: { defaultView: 'nativeWindow' } }
        ],
        ['nativeWindow', { declarationName: 'nativeWindow', declarationFileName, singletonPropertyAliases: { document: 'nativeDocument' } }]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const read = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.valuesOf(read))
  }
  const result = check('readonly')
  assert.deepEqual(
    result.value?.map((value) => value.getText()),
    ['nativeDocument']
  )
  assert.ok(
    result.requirements.some(
      (requirement) => requirement.hostGlobalBinding?.declarationName === 'nativeWindow' && requirement.member === 'document'
    )
  )
  assert.ok(
    result.requirements.some(
      (requirement) => requirement.hostGlobalBinding?.declarationName === 'nativeDocument' && requirement.member === 'defaultView'
    )
  )
  assert.equal(check('').value, null)
})

test('a closed native singleton answers property presence through aliases with the same absence proof as a read', () => {
  const checked = inspect(
    `export {};
const root = nativeRoot;
const unavailable = 'futureFeature' in root;
const known = 'known' in root;
const inherited = 'toString' in root;`,
    '',
    {
      'native.d.ts': `export {};
interface NativeRoot { readonly known: object }
declare global { const nativeRoot: NativeRoot }`
    }
  )
  const configured = {
    declarationName: 'nativeRoot',
    declarationFileName: entry('native.d.ts'),
    initiallyClosedPropertySurface: true as const
  }
  attachSourceNativeGlobals(checked.flow, new Map([['nativeRoot', configured]]))
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const [, unavailable, known, inherited] = file.statements
    .filter(ts.isVariableStatement)
    .map((statement) => statement.declarationList.declarations[0]!.initializer!)
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const proof = checked.ledger.capture(() => session.conditionTruthAt(unavailable!))
  assert.equal(proof.value, false)
  assert.equal(checked.ledger.capture(() => session.conditionTruthAt(known!)).value, null)
  assert.equal(checked.ledger.capture(() => session.conditionTruthAt(inherited!)).value, null)
  const requirement = proof.requirements.find((entry) => entry.hostAbsentMember === 'futureFeature')!
  assert.ok(requirement)
  const identities = createIdentityTable(checked.program, checked.checker)
  const globalHostMutationTaint = new HostMutationTaint()
  const context = {
    checker: checked.checker,
    identities,
    globalHostMutationTaint,
    isStandardLibraryDeclaration: (declaration: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(declaration.getSourceFile())
  }
  const binding = identities.symbolValueDeclarationId(checked.checker.getSymbolAtLocation(requirement.location)!, requirement.location)!
  globalHostMutationTaint.taintObject(binding, { kind: 'name', name: 'anotherFeature' })
  assert.equal(failedIntrinsicProtocolRequirements(context, proof.requirements).length, 0)
  globalHostMutationTaint.taintObject(binding, { kind: 'name', name: 'futureFeature' })
  assert.ok(failedIntrinsicProtocolRequirements(context, proof.requirements).includes(requirement))
})

test('an empty native singleton sidecar requires a write-free named slot', () => {
  const checked = inspect(
    `export {};
function getRoot() { return nativeRoot; }
const root = getRoot();
const value = root.replayQueue;
`,
    '',
    {
      'native.d.ts': `export {};
interface NativeRoot { readonly known: object }
declare global { const nativeRoot: NativeRoot }`
    }
  )
  const configured = {
    declarationName: 'nativeRoot',
    declarationFileName: entry('native.d.ts'),
    initiallyClosedPropertySurface: true as const
  }
  attachSourceNativeGlobals(checked.flow, new Map([['nativeRoot', configured]]))
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const read = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const proof = checked.ledger.capture(() => session.valuesOf(read))
  assert.deepEqual(
    proof.value?.map((value) => value.kind),
    [ts.SyntaxKind.VoidExpression]
  )
  const requirement = proof.requirements.find((entry) => entry.hostAbsentMember === 'replayQueue')!
  assert.ok(requirement)
  const sealed = checked.ledger.capture(
    () => session.valuesOf(read),
    () => true
  )
  assert.deepEqual(sealed.value, proof.value)
  assert.deepEqual(sealed.requirements, [])
  const revoked = checked.ledger.capture(
    () => session.valuesOf(read),
    (requirement) => requirement.hostAbsentMember !== 'replayQueue'
  )
  assert.equal(revoked.value, null)
  assert.deepEqual(checked.ledger.capture(() => session.valuesOf(read)).requirements, proof.requirements)
  const identities = createIdentityTable(checked.program, checked.checker)
  const globalHostMutationTaint = new HostMutationTaint()
  const context = {
    checker: checked.checker,
    identities,
    globalHostMutationTaint,
    isStandardLibraryDeclaration: (declaration: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(declaration.getSourceFile())
  }
  const symbol = checked.checker.getSymbolAtLocation(requirement.location)!
  const binding = identities.symbolValueDeclarationId(symbol, requirement.location)!
  globalHostMutationTaint.taintObject(binding, { kind: 'name', name: 'anotherSlot' })
  assert.equal(failedIntrinsicProtocolRequirements(context, proof.requirements).length, 0)
  globalHostMutationTaint.taintObject(binding, { kind: 'name', name: 'replayQueue' })
  assert.ok(failedIntrinsicProtocolRequirements(context, proof.requirements).includes(requirement))
  const open = { ...context, globalHostMutationTaint: new HostMutationTaint() }
  open.globalHostMutationTaint.unresolvedMemberWrites.add('replayQueue')
  assert.ok(failedIntrinsicProtocolRequirements(open, proof.requirements).includes(requirement))
  const computed = { ...context, globalHostMutationTaint: new HostMutationTaint() }
  computed.globalHostMutationTaint.taintObject(binding, { kind: 'prefix', prefix: 'replay' })
  assert.ok(failedIntrinsicProtocolRequirements(computed, proof.requirements).includes(requirement))
  const reparented = { ...context, globalHostMutationTaint: new HostMutationTaint() }
  reparented.globalHostMutationTaint.taintObject(binding, { kind: 'name', name: '__proto__' })
  assert.ok(failedIntrinsicProtocolRequirements(reparented, proof.requirements).includes(requirement))
})

test('a switch-guarded store excludes native receivers without the exact tag property', () => {
  for (const receiver of ['nativeRoot', 'nativeRoot.child']) {
    const checked = inspect(
      `export {};
function store() {
  const selected = Math.random() < 0.5 ? ${receiver} : { tag: 13, pending: null };
  const payload = new Set([1]);
  switch (selected.tag) {
    case 13: selected.pending = payload; break;
  }
}
store();
`,
      '',
      {
        'native.d.ts': `export {};
interface NativeChild { readonly tagName: string }
interface NativeRoot {
  /** @gea-host-read-ordinary-result */
  readonly child: NativeChild
}
declare global { const nativeRoot: NativeRoot }
`
      }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            initiallyClosedPropertySurface: true,
            resultsInitiallyClosedPropertySurface: ['child']
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const body = file.statements.find(ts.isFunctionDeclaration)!.body!
    const payload = body.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    const proof = checked.ledger.capture(() => session.closedValuesOf(payload))
    assert.equal(proof.value?.length, 1, receiver)
    assert.ok(proof.value?.includes(payload), receiver)
    const requirement = proof.requirements.find((candidate) => candidate.hostAbsentMember === 'tag')!
    assert.ok(requirement, receiver)
    assert.equal(requirement.member, receiver.endsWith('.child') ? 'child' : undefined)
    const globalHostMutationTaint = new HostMutationTaint()
    const context = {
      checker: checked.checker,
      identities: createIdentityTable(checked.program, checked.checker),
      globalHostMutationTaint,
      isStandardLibraryDeclaration: (declaration: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(declaration.getSourceFile())
    }
    globalHostMutationTaint.taintSurface({ kind: 'name', name: 'tagName' })
    assert.equal(failedIntrinsicProtocolRequirements(context, proof.requirements).length, 0, receiver)
    globalHostMutationTaint.taintSurface({ kind: 'name', name: 'tag' })
    assert.ok(failedIntrinsicProtocolRequirements(context, proof.requirements).includes(requirement), receiver)
  }
})

test('a class receiver follows its own method through a mixed host call site', () => {
  const check = (body: string, use: string, installed = false) => {
    const implementation = installed
      ? `class Resource {
  /** @geaDeferredPrototypeInstall */
  run() {}
}
Resource.prototype.run = function () { ${body} };`
      : `class Resource { run() { ${body} } }`
    const checked = inspect(
      `export {};
function exercise() {
${implementation}
const payload = new Resource();
const selected = Math.random() < 0.5 ? nativeRoot : payload;
${use}
}
exercise();
`,
      '',
      {
        'native.d.ts': `export {};
interface NativeRoot { run(): void }
declare global { const nativeRoot: NativeRoot; function expose(value: unknown): void }
`
      }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts')
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const exercise = file.statements.find(ts.isFunctionDeclaration)!
    const payload = exercise.body!.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.closedValuesOf(payload)).value
  }
  assert.equal(check('', 'selected.run();')?.length, 1)
  assert.equal(check('expose(this);', 'selected.run();'), null)
  assert.equal(check('', 'expose(selected.run.bind(selected));', true)?.length, 1)
  assert.equal(check('expose(this);', 'expose(selected.run.bind(selected));', true), null)
  assert.equal(check('', 'expose(selected.run.bind(payload));', true), null)
})

test('a named native sidecar store follows its payload through direct reads', () => {
  const check = (observe: string, receiver = 'nativeRoot.child', initializer = '{ data: 42 }') => {
    const checked = inspect(
      `export {};
const payload = ${initializer};
function Cell() { this.other = 1; }
const target = ${receiver};
target._payload = payload;
${observe}
`,
      '',
      {
        'native.d.ts': `export {};
interface NativeChild { readonly label: string; readonly _payloadExtra: string }
interface NativeRoot {
  /** @gea-host-read-ordinary-result */
  readonly child: NativeChild
}
declare global { const nativeRoot: NativeRoot; function expose(value: unknown): void }
`
      }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            sourceOwnsPropertySidecar: true,
            resultsInitiallyClosedPropertySurface: ['child']
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const payload = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    const proof = checked.ledger.capture(() => session.closedValuesOf(payload))
    const finalFailures = () => {
      const identities = createIdentityTable(checked.program, checked.checker)
      const host = checked.checker.resolveName('nativeRoot', file, ts.SymbolFlags.Value, false)!
      const hostType = checked.checker.getTypeOfSymbolAtLocation(host, file)
      const nativeTypes = [hostType.getSymbol()!, checked.checker.getTypeOfSymbol(hostType.getProperty('child')!).getSymbol()!]
      const files = [file, checked.program.getSourceFile(entry('native.d.ts'))!]
      const globalHostMutationTaint = censusGlobalHostMutations(
        checked.checker,
        identities,
        files,
        censusUnresolvableNames(checked.checker, files),
        new Set([identities.symbolValueDeclarationId(host, file)!]),
        checked.flow,
        wholeProgram,
        new Set(nativeTypes.map((type) => identities.symbolDeclarationId(type, file)!)),
        new Set(nativeTypes),
        new Set(),
        undefined,
        checked.program.getSourceFiles().filter((candidate) => candidate.isDeclarationFile)
      )
      return failedIntrinsicProtocolRequirements(
        {
          checker: checked.checker,
          identities,
          globalHostMutationTaint,
          isStandardLibraryDeclaration: (declaration) => checked.program.isSourceFileDefaultLibrary(declaration.getSourceFile())
        },
        proof.requirements
      )
    }
    return { ...proof, finalFailures }
  }
  const direct = check('const read = nativeRoot.child._payload; const neighbor = nativeRoot.child._payloadExtra;')
  assert.equal(direct.value?.length, 1)
  assert.equal(direct.finalFailures().length, 0)
  const reflected = check('Object.defineProperty(nativeRoot.child, "_payload", { get() { return 0; } });')
  assert.ok(reflected.finalFailures().some((requirement) => requirement.hostDataPrefix === '_payload'))
  assert.equal(check('', 'Math.random() < 0.5 ? nativeRoot.child : 0').value?.length, 1)
  assert.equal(check('', 'Math.random() < 0.5 ? nativeRoot.child : new Cell()').value?.length, 1)
  assert.equal(check('expose(nativeRoot.child._payload);').value, null)
  assert.equal(check('const copy = { ...nativeRoot.child };').value, null)
  const hooked = '{ valueOf() { expose(this); return 42; } }'
  for (const operation of ['nativeRoot.child._payload += 1;', 'nativeRoot.child._payload--;', '++nativeRoot.child._payload;']) {
    const arithmetic = check(operation)
    assert.equal(arithmetic.value?.length, 1)
    assert.equal(arithmetic.finalFailures().length, 0)
    assert.equal(check(operation, 'nativeRoot.child', hooked).value, null)
  }
  assert.equal(check('nativeRoot.child._payload ??= 1;').value, null)
})

test('a numeric operator does not publish an instance with stock coercion', () => {
  const check = (hook: string, uses = '') => {
    const checked = inspect(
      `export {};
      function Box() { this.marker = 1; }
      ${hook}
      const object = new Box();
      ${uses}
      void ((object as unknown as number) & 2);`,
      ''
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const object = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.closedValuesOf(object))
  }
  const stock = check('')
  assert.equal(stock.value?.length, 1)
  assert.ok(stock.requirements.some((requirement) => requirement.intrinsic === 'Object' && requirement.prototypeKeys !== undefined))
  assert.equal(check('Box.prototype.valueOf = function () { return 1; };').value, null)
  const read = (prefix: string) => `
    declare const suffix: string;
    declare function consume(value: unknown): void;
    const key = ${JSON.stringify(prefix)} + suffix;
    consume(object[key]);`
  assert.equal(check('', read('__private$')).value?.length, 1)
  assert.equal(check('', read('__pro')).value, null)
  assert.equal(check('', 'let copy: any = object; copy &= 1;').value?.length, 1)
})

test('a loop reset proves a reused local is numeric only for that loop', () => {
  const check = (body: string) => {
    const checked = inspect(
      `export {};
      function walk(incoming: unknown) {
        let key = incoming;
        void key;
        for (key = 0; key < 2; key++) {
          ${body}
          void key;
        }
      }`,
      ''
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const reads: ts.Identifier[] = []
    const visit = (node: ts.Node): void => {
      if (ts.isVoidExpression(node) && ts.isIdentifier(node.expression)) reads.push(node.expression)
      ts.forEachChild(node, visit)
    }
    visit(file)
    return reads.map((read) => sourceNumericLoopIndex(checked.flow, read))
  }
  assert.deepEqual(check(''), [false, true])
  assert.deepEqual(check('key = incoming;'), [false, false])
  assert.deepEqual(check('const write = () => { key = incoming; }; write();'), [false, false])
})

test('a branch overwrite stops an earlier publication in that arm', () => {
  const check = (walk: string, publish = 'store(receiver, cursor)') => {
    const checked = inspect(
      `export {};
      declare const flag: boolean;
      function store(receiver, lanes) { receiver.lanes = lanes; }
      function update(receiver, cursor) {
        ${walk}
        ${publish};
      }
      const node = { next: null, lanes: 0 };
      update(node, null);
      void (node.lanes | 1);`,
      ''
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const declaration = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    const proof = checked.ledger.capture(() => session.closedValuesOf(declaration.initializer!))
    return { proof, declaration }
  }
  const conditional = `if (flag) {
    cursor = receiver;
    while (cursor) cursor = cursor.next;
    cursor = 7 & 3;
  } else cursor = 0;`
  const labeled = `scan: {
    for (cursor = receiver; cursor !== null; cursor = cursor.next) {
      if (flag) {
        cursor = 3;
        break scan;
      }
    }
    cursor = 0;
  }`
  for (const walk of [conditional, labeled]) {
    const { proof, declaration } = check(walk)
    assert.deepEqual(proof.value, [declaration.initializer])
  }
  const sequenced = check('if (flag) cursor = receiver;', '(cursor = 7 & 3, store(receiver, cursor))')
  assert.deepEqual(sequenced.proof.value, [sequenced.declaration.initializer])
  // A self-reference stays in the same closed object. Publishing the
  // stored field to an opaque caller distinguishes a live alias from a kill.
  const alias = conditional.replace('cursor = 7 & 3', 'cursor = receiver')
  const self = check(alias)
  assert.deepEqual(self.proof.value, [self.declaration.initializer])
  const publish = 'store(receiver, cursor); expose(receiver.lanes)'
  const overwritten = check(conditional, publish)
  assert.deepEqual(overwritten.proof.value, [overwritten.declaration.initializer])
  assert.ok(check(alias, publish).proof.value === null)
})

test('an object used as a loop condition keeps its source closure', () => {
  const checked = inspect(
    `export {};
    const node = { payload: 1 };
    while (node) break;
    do { break; } while (node);
    for (node; node; node) break;
    void node;`,
    ''
  )
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const declaration = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const proof = checked.ledger.capture(() => session.closedValuesOf(declaration.initializer!))
  assert.deepEqual(proof.value, [declaration.initializer])
})

test('CommonJS forwarding keeps receivers from predicate-selected callers', () => {
  const checked = inspect("void require('./predicate-dependency.js').used", '', {
    'predicate-dependency.js': `
'use strict';
function isCustom(tag) {
  if (-1 === tag.indexOf('-')) return false;
  return true;
}
function update(receiver) { const load = receiver; }
function dispatch(receiver, tag) {
  if (isCustom(tag)) update(receiver);
}
dispatch({ skipped: true }, 'button');
dispatch({ selected: true }, 'custom-button');
exports.used = 1;
`
  })
  const file = checked.program.getSourceFile(entry('predicate-dependency.js'))!
  assert.equal(sourceCommonJsScopeIsClosed(checked.flow, file), true)
  const update = file.statements.find(
    (node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === 'update'
  )!
  const receiver = update.parameters[0]!
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const proof = checked.ledger.capture(() => session.parameterValuesOf(receiver))
  assert.deepEqual(
    proof.value?.map((value) => value.getText()),
    ['{ selected: true }']
  )
  assert.ok(proof.requirements.some((requirement) => requirement.intrinsic === 'String'))
})

test('a nullable host traversal retains its declared sidecar provenance', () => {
  const check = (kind: 'ordinary-or-null' | 'sidecar-owner-or-null', repeated = false) => {
    const checked = inspect(
      `export {};
      const key = '__private$' + suffix;
      const first = nativeRoot.make().next;
      const sibling = ${repeated ? 'first !== null ? first.next : null' : 'first'};
      if (sibling !== null) sibling[key] = { value: 1 };
      const loaded = sibling[key];`,
      '',
      {
        'native.d.ts': `interface NativeNode {
          /** @gea-host-read-ordinary-or-null */
          readonly next: NativeNode | null;
        }
        interface NativeRoot {
          /** @gea-host-fresh-ordinary-result */
          make(): NativeNode;
        }
        declare const nativeRoot: NativeRoot;
        declare const suffix: string;`
      }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            sourceOwnsPropertySidecar: true,
            resultsInitiallyClosedPropertySurface: ['make'],
            resultProperties: { make: { next: kind } }
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const loaded = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.valuesOf(loaded))
  }
  const closed = check('sidecar-owner-or-null')
  assert.ok(closed.value?.some((value) => ts.isObjectLiteralExpression(value)))
  assert.ok(
    closed.requirements.some((requirement) => requirement.hostResultMember === 'next' && requirement.hostDataPrefix === '__private$')
  )
  assert.ok(check('sidecar-owner-or-null', true).value?.some(ts.isObjectLiteralExpression))
  assert.equal(check('ordinary-or-null').value, null)
})

test('a native link uses its own scalar domain and authenticates both members', () => {
  const check = (declaredLinkDomain: boolean, name = 'kind', throughParent = false, mixed = false) => {
    const link = throughParent ? 'first!.parent!' : 'first!'
    const receiver = mixed ? `(choose ? ${link} : sourceRecord())` : link
    const checked = inspect(
      `export {};
      declare const choose: boolean;
      function sourceRecord() { return { style: 'source' } }
      const first = nativeRoot.make().next;
      const kind = ${receiver}.${name};`,
      '',
      {
        'native.d.ts': `interface NativeNode {
        /** @gea-host-read-ordinary-or-null */
        readonly next: NativeNode | null;
        /** @gea-host-read-ordinary-or-null */
        readonly parent: NativeNode | null;
        /** @gea-host-read-ordinary-result */
        readonly style: { readonly color: string };
        readonly kind: number;
      }
      interface NativeRoot {
        /** @gea-host-fresh-ordinary-result */
        make(): NativeNode;
      }
      declare const nativeRoot: NativeRoot;`
      }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            sourceOwnsPropertySidecar: true,
            resultsInitiallyClosedPropertySurface: ['make'],
            resultProperties: {
              make: { next: 'sidecar-owner-or-null', parent: 'sidecar-owner-or-null', style: 'ordinary-or-null', kind: [8] }
            },
            ...(declaredLinkDomain ? { linkedResultProperties: { next: { kind: [1, 8] }, parent: { kind: [0, 11] } } } : {})
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const initializer = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    if (name === 'style') assert.equal(checked.ledger.capture(() => session.nativeOrdinaryPropertyRead(initializer)).value, !mixed)
    const proof = checked.ledger.capture(() => session.valuesOf(initializer))
    if (name === 'style') assert.equal(checked.ledger.capture(() => session.nativeOrdinaryPropertyRead(initializer)).value, !mixed)
    return proof
  }
  const proof = check(true)
  assert.deepEqual(proof.value?.map((source) => (ts.isNumericLiteral(source) ? source.text : undefined)).sort(), ['1', '8'])
  assert.ok(proof.requirements.some((requirement) => requirement.hostResultMember === 'next'))
  assert.ok(proof.requirements.some((requirement) => requirement.hostResultMember === 'kind'))
  const parent = check(true, 'kind', true)
  assert.deepEqual(parent.value?.map((source) => (ts.isNumericLiteral(source) ? source.text : undefined)).sort(), ['0', '11'])
  assert.deepEqual([...new Set(parent.requirements.flatMap((requirement) => requirement.hostResultMember ?? []))].sort(), [
    'kind',
    'next',
    'parent'
  ])
  const style = check(true, 'style', true)
  assert.equal(style.value?.length, 1)
  assert.ok(style.value?.every(ts.isPropertyAccessExpression))
  assert.deepEqual([...new Set(style.requirements.flatMap((requirement) => requirement.hostResultMember ?? []))].sort(), [
    'next',
    'parent',
    'style'
  ])
  const mixed = check(true, 'style', true, true)
  assert.ok(mixed.value?.some(ts.isPropertyAccessExpression))
  assert.ok(mixed.value?.some((value) => ts.isStringLiteral(value) && value.text === 'source'))
  assert.equal(check(false).value, null)
  const absent = check(false, 'missing')
  assert.ok(absent.value?.every(ts.isVoidExpression))
  assert.ok(
    absent.requirements.some((requirement) => requirement.hostResultMember === 'next' && requirement.hostAbsentMember === 'missing')
  )
})

test('a native method forwarded through Function.call keeps the native receiver', () => {
  const check = (receiver: string) => {
    const checked = inspect(
      `export {}; const node = nativeRoot.make();
        const result = (node.mark || AbsentHost.prototype.mark).call(${receiver});`,
      '',
      {
        'native.d.ts': `interface NativeNode { mark(): void }
          interface NativeRoot {
            /** @gea-host-fresh-ordinary-result */
            make(): NativeNode;
          }
          declare const nativeRoot: NativeRoot;`
      }
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    attachAbsentGlobals(
      checked.flow,
      censusAbsentGlobals(
        checked.checker,
        [file],
        new Set(['AbsentHost']),
        platformDeclarationTest(checked.program),
        censusNamespacePaths(checked.checker)
      )
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            resultsInitiallyClosedPropertySurface: ['make'],
            resultVoidMethods: ['mark']
          }
        ]
      ])
    )
    const [node, result] = file.statements.filter(ts.isVariableStatement)
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return {
      receiver: checked.ledger.capture(() => session.closedValuesOf(node!.declarationList.declarations[0]!.initializer!)).value,
      result: checked.ledger.capture(() => session.valuesOf(result!.declarationList.declarations[0]!.initializer!)).value
    }
  }
  const forwarded = check('node')
  assert.equal(forwarded.receiver?.length, 1)
  assert.ok(forwarded.result?.every(ts.isVoidExpression))
  assert.equal(check('{}').receiver, null)
})

test('a borrowed native call can throw on a closed receiver with no selected method', () => {
  const prove = (selection: string, beforeCall = '') => {
    const checked = inspect(
      `export {}; declare const choose: boolean;
        const missing = nativeRoot.makeText();
        const node = ${selection};
        ${beforeCall}
        const result = (node.mark || AbsentHost.prototype.mark).call(node);`,
      '',
      {
        'native.d.ts': `interface NativeElement { mark(): void }
          interface NativeText { readonly data: string }
          interface NativeRoot {
            /** @gea-host-fresh-ordinary-result */
            makeText(): NativeText;
            /** @gea-host-fresh-ordinary-result */
            makeElement(): NativeElement;
          }
          declare const nativeRoot: NativeRoot;`
      }
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    attachAbsentGlobals(
      checked.flow,
      censusAbsentGlobals(
        checked.checker,
        [file],
        new Set(['AbsentHost']),
        platformDeclarationTest(checked.program),
        censusNamespacePaths(checked.checker)
      )
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            resultsInitiallyClosedPropertySurface: ['makeText', 'makeElement'],
            resultVoidMethods: ['mark']
          }
        ]
      ])
    )
    const declarations = file.statements.filter(ts.isVariableStatement).flatMap((statement) => statement.declarationList.declarations)
    const initializer = (name: string) => declarations.find((declaration) => declaration.name.getText() === name)!.initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return {
      closure: checked.ledger.capture(() => session.closedValuesOf(initializer('missing'))),
      result: checked.ledger.capture(() => session.valuesOf(initializer('result')))
    }
  }
  const absent = prove('missing')
  assert.equal(absent.closure.value?.length, 1)
  assert.deepEqual(absent.result.value, [])
  assert.ok(absent.closure.requirements.some((receipt) => receipt.hostAbsentMember === 'mark'))
  const mixed = prove('choose ? missing : nativeRoot.makeElement()')
  assert.equal(mixed.closure.value?.length, 1)
  assert.ok(mixed.result.value?.length)
  assert.ok(mixed.result.value?.every(ts.isVoidExpression))
  const patched = prove('missing', 'Object.defineProperty(missing, "mark", { get() { return expose(missing) } });')
  assert.equal(patched.closure.value, null)
})

test('a borrowed host method keeps ordinary throws and source receiver frames separate', () => {
  const prove = (selection: string, write = '', ignoreOptions = true) => {
    const checked = inspect(
      `export {}; declare const choose: boolean;
        class Missing {}
        class Source {
          label = 'source';
          focus(options: unknown) { return this.label }
        }
        const missing = new Missing();
        const node = ${selection};
        const options = { preventScroll: true };
        ${write}
        const result = (node.focus || AbsentHost.prototype.focus).call(node, options);`,
      '',
      {
        'native.d.ts': `interface NativeElement { focus(options?: unknown): void }
          interface NativeRoot {
            /** @gea-host-fresh-ordinary-result */
            makeElement(): NativeElement;
          }
          declare const nativeRoot: NativeRoot;
          declare function expose(value: unknown): void;`
      }
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    attachAbsentGlobals(
      checked.flow,
      censusAbsentGlobals(
        checked.checker,
        [file],
        new Set(['AbsentHost']),
        platformDeclarationTest(checked.program),
        censusNamespacePaths(checked.checker)
      )
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            resultsInitiallyClosedPropertySurface: ['makeElement'],
            resultMethods: { focus: { result: 'void', ...(ignoreOptions ? { ignoredArguments: [0] } : {}) } }
          }
        ]
      ])
    )
    const declarations = file.statements.filter(ts.isVariableStatement).flatMap((statement) => statement.declarationList.declarations)
    const initializer = (name: string) => declarations.find((declaration) => declaration.name.getText() === name)!.initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    const result = initializer('result')
    assert.ok(ts.isCallExpression(result))
    return {
      closure: checked.ledger.capture(() => session.closedValuesOf(initializer('missing'))).value,
      options: checked.ledger.capture(() => session.closedValuesOf(initializer('options'))).value,
      targets: checked.ledger.capture(() => session.invocationTargetsOf(result)).value,
      result: checked.ledger.capture(() => session.valuesOf(result)).value
    }
  }
  const missing = prove('missing')
  assert.equal(missing.closure?.length, 1)
  assert.deepEqual(missing.result, [])
  const native = prove('choose ? missing : nativeRoot.makeElement()')
  assert.equal(native.closure?.length, 1)
  assert.equal(native.options?.length, 1)
  assert.equal(native.result?.length, 1)
  assert.ok(native.result?.every(ts.isVoidExpression))
  const mixed = prove('choose ? missing : choose ? nativeRoot.makeElement() : new Source()')
  assert.equal(mixed.closure?.length, 1)
  assert.equal(mixed.targets?.length, 1)
  assert.deepEqual(mixed.result?.map((value) => (ts.isVoidExpression(value) ? 'undefined' : value.getText())).sort(), [
    "'source'",
    'undefined'
  ])
  assert.equal(prove('choose ? missing : nativeRoot.makeElement()', '', false).options, null)
  const accessor = prove('missing', 'Object.defineProperty(missing, "focus", { get() { expose(missing); return undefined } });')
  assert.equal(accessor.closure, null)
})

test('a host function can borrow a native argument without exposing it to source', () => {
  const check = (position: number, authenticated: boolean, sourceAllocation = false, ordinaryEffect = false) => {
    const checked = inspect(
      `export {}; class Payload { own = 1 }
      const node = ${sourceAllocation ? 'new Payload()' : 'nativeRoot.make()'}; readMetric(node as any);`,
      '',
      {
        'native.d.ts': `interface NativeNode { readonly kind: number }
          interface NativeRoot {
            /** @gea-host-fresh-ordinary-result */
            make(): NativeNode;
          }
          declare const nativeRoot: NativeRoot;
          /** @gea-host-borrow-native-argument ${position}
           * ${ordinaryEffect ? '@gea-host-ordinary-argument-no-publication 0' : ''} */
          declare function readMetric(node: NativeNode): number;`
      }
    )
    const declarationFileName = entry('native.d.ts')
    const hosts = new Map<string, HostOwnedDeclaration>([
      [
        'nativeRoot',
        {
          declarationName: 'nativeRoot',
          declarationFileName,
          resultsInitiallyClosedPropertySurface: ['make']
        }
      ]
    ])
    if (authenticated) hosts.set('readMetric', { declarationName: 'readMetric', declarationFileName })
    attachSourceNativeGlobals(checked.flow, hosts)
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const root = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(root))
  }
  const proof = check(0, true)
  assert.equal(proof.value?.length, 1)
  assert.ok(proof.requirements.some((receipt) => receipt.hostGlobalBinding?.declarationName === 'readMetric'))
  assert.equal(check(1, true).value, null)
  assert.equal(check(0, false).value, null)
  const ordinary = check(0, true, true, true)
  assert.equal(ordinary.value?.length, 1)
  assert.ok(ordinary.requirements.some((receipt) => receipt.hostGlobalBinding?.declarationName === 'readMetric'))
  assert.equal(check(0, true, true).value, null)
  assert.equal(check(0, false, true, true).value, null)
  assert.equal(check(1, true, true, true).value, null)
})

test('a short-circuit property equality can exclude a native origin from a write', () => {
  const prove = (condition: string, type = 'readonly id: string', setup = '') => {
    const checked = inspect(
      `export {}; const node = nativeRoot.make();
        ${setup}
        function apply(subject) {
          subject !== null && (${condition}) && (subject.flags |= 1);
        }
        apply(node);`,
      '',
      {
        'native.d.ts': `interface NativeNode { ${type} }
          interface NativeRoot {
            /** @gea-host-fresh-ordinary-result */
            make(): NativeNode;
          }
          declare const nativeRoot: NativeRoot;`
      }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            resultsInitiallyClosedPropertySurface: ['make']
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const node = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(node))
  }
  const proof = prove('13 === subject.kind')
  assert.equal(proof.value?.length, 1)
  assert.ok(proof.requirements.some((receipt) => receipt.hostAbsentMember === 'kind'))
  assert.equal(prove('13 !== subject.kind').value, null)
  assert.equal(prove('13 === subject.kind', 'readonly kind: 13').value, null)
  assert.equal(prove('13 === subject.kind', undefined, 'Object.defineProperty(node, "kind", { value: 13 });').value, null)
})

test('native singleton membership and absent optional reads share the capability facts', () => {
  const checked = inspect(`export {}; const supported = 'event' in nativeRoot && !nativeRoot.mode;`, '', {
    'native.d.ts': `interface NativeRoot { readonly event: null; readonly mode?: number }
      declare const nativeRoot: NativeRoot;`
  })
  attachSourceNativeGlobals(
    checked.flow,
    new Map([
      [
        'nativeRoot',
        {
          declarationName: 'nativeRoot',
          declarationFileName: entry('native.d.ts'),
          nativePropertyCarrier: 'NativeRoot'
        }
      ]
    ]),
    undefined,
    new Map([
      [
        'nativeRoot',
        new Map([
          ['event', true],
          ['mode', false]
        ])
      ]
    ])
  )
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const condition = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
  const result = checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).conditionTruthAt(condition))
  assert.equal(result.value, true)
  assert.deepEqual(new Set(result.requirements.flatMap((requirement) => requirement.member ?? [])), new Set(['event', 'mode']))
})

test('a configured native scalar setter preserves receiver closure', () => {
  const check = (setters: readonly string[], write: string, stringSetters?: readonly string[]) => {
    const checked = inspect(`export {}; const node = nativeRoot.make(); ${write};`, '', {
      'native.d.ts': `interface NativeNode {
            /** @gea-host-fixed-result-property */
            text: string | null;
          }
          interface NativeRoot {
            /** @gea-host-fresh-ordinary-result */
            make(): NativeNode;
          }
          declare const nativeRoot: NativeRoot;`
    })
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            sourceOwnsPropertySidecar: true,
            resultsInitiallyClosedPropertySurface: ['make'],
            resultProperties: { make: { text: 'string-or-null' } },
            resultScalarSetters: setters,
            resultStringCoercionSetters: stringSetters ?? []
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const root = file.statements.filter(ts.isVariableStatement)[stringSetters === undefined ? 0 : 1]!.declarationList.declarations[0]!
      .initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    const proof = checked.ledger.capture(() => session.closedValuesOf(root))
    const validate = (site: ts.Node) => {
      const globalHostMutationTaint = new HostMutationTaint()
      globalHostMutationTaint.noteUnresolvedMemberWrite('text', site)
      return failedIntrinsicProtocolRequirements(
        {
          checker: checked.checker,
          identities: createIdentityTable(checked.program, checked.checker),
          globalHostMutationTaint,
          isStandardLibraryDeclaration: (declaration) => checked.program.isSourceFileDefaultLibrary(declaration.getSourceFile())
        },
        proof.requirements
      )
    }
    return { proof, validate, root, site: checked.flow.propertyAccesses.find((access) => access.getText() === 'node.text')! }
  }
  const { proof, validate, root, site } = check(['text'], "node.text = 'updated'")
  assert.equal(proof.value?.length, 1)
  assert.ok(proof.requirements.some((receipt) => receipt.hostResultMember === 'text'))
  const value = "const payload = Error('failed'); node.text = payload"
  assert.equal(check(['text'], value, ['text']).proof.value?.length, 1)
  assert.equal(check(['text'], value, []).proof.value, null)
  const exposed = "declare function expose(value: unknown): void; const payload = Error('failed');"
  assert.equal(check(['text'], exposed + ' expose(node.text = payload)', ['text']).proof.value, null)
  assert.equal(
    check(['text'], exposed + " payload.toString = function () { expose(this); return 'error' }; node.text = payload", ['text']).proof
      .value,
    null
  )
  assert.deepEqual(validate(site), [])
  const computed = ts.createSourceFile('computed.ts', "target[key] = 'updated'", ts.ScriptTarget.ES2022, true).statements[0]!
  assert.ok(ts.isExpressionStatement(computed) && ts.isBinaryExpression(computed.expression))
  assert.deepEqual(validate(computed.expression.left), [])
  assert.ok(validate(root).some((receipt) => receipt.hostResultMember === 'text'))
  assert.equal(check([], "node.text = 'updated'").proof.value, null)
  assert.equal(check(['text'], "node.text += 'updated'").proof.value, null)
})

test('native link methods preserve a node argument and any returned alias', () => {
  const check = (call: string, linked: boolean) => {
    const checked = inspect(
      `export {};
        const parent = nativeRoot.find();
        const child = nativeRoot.make();
        ${call};`,
      '',
      {
        'native.d.ts': `interface NativeNode {
            link(child: NativeNode): void;
            detach(child: NativeNode): NativeNode;
            snapshot(): { readonly x: number };
          }
          interface NativeRoot {
            /** @gea-host-call-ordinary-or-null */
            find(): NativeNode | null;
            /** @gea-host-fresh-ordinary-result */
            make(): NativeNode;
          }
          declare const nativeRoot: NativeRoot;
          declare function escape(value: unknown): void;`
      }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            sourceOwnsPropertySidecar: true,
            resultsInitiallyClosedPropertySurface: ['find', 'make'],
            resultVoidMethods: ['link'],
            resultMethods: {
              ...(linked ? { link: { result: 'void' as const, linkedArguments: [0] } } : {}),
              detach: { result: { argument: 0 }, linkedArguments: [0] },
              snapshot: { result: 'independent' as const }
            }
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const variables = file.statements.filter(ts.isVariableStatement)
    const child = variables[1]!.declarationList.declarations[0]!.initializer!
    const returned = variables[2]?.declarationList.declarations[0]?.initializer
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return {
      child,
      proof: checked.ledger.capture(() => session.closedValuesOf(child)),
      result: returned && checked.ledger.capture(() => session.valuesOf(returned)).value
    }
  }
  const { proof } = check('parent!.link(child)', true)
  assert.equal(proof.value?.length, 1)
  assert.ok(proof.requirements.some((receipt) => receipt.hostResultMember === 'link'))
  assert.equal(check('parent!.link(child)', false).proof.value, null)
  assert.equal(check('({ link: escape }).link(child)', true).proof.value, null)

  const kept = check('const returned = parent!.detach(child)', true)
  assert.deepEqual(kept.result, [kept.child])
  assert.deepEqual(kept.proof.value, [kept.child])
  const escaped = check('const returned = parent!.detach(child); escape(returned)', true)
  assert.deepEqual(escaped.result, [escaped.child])
  assert.equal(escaped.proof.value, null)
  const snapshot = check('const returned = child.snapshot(); escape(returned)', true)
  assert.deepEqual(
    snapshot.result?.map((result) => result.getText()),
    ['child.snapshot()']
  )
  assert.deepEqual(snapshot.proof.value, [snapshot.child])
})

test('a native link argument effect closes an ordinary payload only for intact or missing methods', () => {
  const check = (other: string, admitted = true, mutation = '') => {
    const checked = inspect(
      `export {};
        class Payload { own = 1 }
        class Empty {}
        const native = nativeRoot.make();
        ${mutation}
        const receiver = choose() ? native : ${other};
        const payload = new Payload();
        receiver!.insertBefore(native, payload as any);`,
      '',
      {
        'native.d.ts': `interface NativeNode { insertBefore(child: NativeNode, reference: NativeNode | null): NativeNode; }
          interface NativeRoot {
            /** @gea-host-fresh-ordinary-result */
            make(): NativeNode;
          }
          declare const nativeRoot: NativeRoot;
          declare function choose(): boolean;
          declare function expose(child: unknown, reference: unknown): NativeNode;`
      }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            sourceOwnsPropertySidecar: true,
            resultsInitiallyClosedPropertySurface: ['make'],
            resultMethods: {
              insertBefore: {
                result: { argument: 0 },
                linkedArguments: [0, 1],
                ...(admitted ? { ordinaryArgumentsNeverPublish: [1] } : {})
              }
            }
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const payload = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return { payload, proof: checked.ledger.capture(() => session.closedValuesOf(payload)) }
  }
  for (const other of ['null', 'new Empty()']) {
    const { payload, proof } = check(other)
    assert.equal(proof.value?.length, 1, other)
    assert.ok(proof.value?.[0] === payload)
    assert.ok(proof.requirements.some((receipt) => receipt.hostResultMember === 'insertBefore'))
  }
  assert.equal(check('new Empty()', false).proof.value, null)
  assert.equal(check('{ insertBefore: expose }').proof.value, null)
  assert.equal(check('{ get insertBefore() { return expose; } }').proof.value, null)
  assert.equal(check('new Empty()', true, 'native.insertBefore = expose;').proof.value, null)
})

test('a direct native void method on a linked result retains its member requirements', () => {
  const checked = inspect(
    `export {};
      const root = nativeRoot.make();
      const node = root.parent;
      declare const choose: boolean;
      declare const listener: (event: object) => void;
      const result = node!.mark('selected', listener);
      const mixed = (choose ? node : nativeRoot).mark('selected', listener);
      const canThrow = (choose ? node : {}).mark('selected', listener);`,
    '',
    {
      'native.d.ts': `interface NativeNode {
        /** @gea-host-read-ordinary-or-null */
        readonly parent: NativeNode | null;
        mark(name: string, listener: (event: object) => void): void;
      }
      interface NativeRoot {
        mark(name: string, listener: (event: object) => void): void;
        /** @gea-host-fresh-ordinary-result */
        make(): NativeNode;
      }
      declare const nativeRoot: NativeRoot;`
    }
  )
  const configured: HostOwnedDeclaration = {
    declarationName: 'nativeRoot',
    declarationFileName: entry('native.d.ts'),
    sourceOwnsPropertySidecar: true,
    resultsInitiallyClosedPropertySurface: ['make'],
    resultProperties: { make: { parent: 'sidecar-owner-or-null' as const } },
    resultVoidMethods: ['mark'],
    singletonVoidMethods: ['mark']
  }
  attachSourceNativeGlobals(checked.flow, new Map([['nativeRoot', configured]]))
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const [direct, mixed, conditional] = file.statements.filter(ts.isVariableStatement).slice(-3)
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const proof = checked.ledger.capture(() => session.valuesOf(direct!.declarationList.declarations[0]!.initializer!))
  assert.equal(proof.value?.length, 1)
  assert.ok(proof.value?.every(ts.isVoidExpression))
  assert.deepEqual([...new Set(proof.requirements.flatMap((receipt) => receipt.hostResultMember ?? []))].sort(), ['mark', 'parent'])
  const mixedProof = checked.ledger.capture(() => session.valuesOf(mixed!.declarationList.declarations[0]!.initializer!))
  assert.equal(mixedProof.value?.length, 1)
  assert.ok(mixedProof.value?.every(ts.isVoidExpression))
  assert.ok(mixedProof.requirements.some((receipt) => receipt.member === 'mark' && receipt.hostResultMember === undefined))
  const canThrow = checked.ledger.capture(() => session.valuesOf(conditional!.declarationList.declarations[0]!.initializer!))
  assert.equal(canThrow.value?.length, 1)
  assert.ok(canThrow.value?.every(ts.isVoidExpression))
  assert.ok(canThrow.requirements.some((receipt) => receipt.prototypeAbsentNames?.includes('mark')))
  const globalHostMutationTaint = new HostMutationTaint()
  const context = { checker: checked.checker, identities: createIdentityTable(checked.program, checked.checker), globalHostMutationTaint }
  assert.equal(failedIntrinsicProtocolRequirements(context, proof.requirements).length, 0)
  globalHostMutationTaint.unresolvedMemberWrites.add('mark')
  assert.equal(failedIntrinsicProtocolRequirements(context, proof.requirements).length, 1)
})

test('iterator absence on a fresh native result checks declared symbol members', () => {
  const values = (iterator: string) => {
    const checked = inspect(`export {}; const node = nativeRoot.make(); const method = node[Symbol.iterator];`, '', {
      'native.d.ts': `interface NativeNode { readonly kind: number; ${iterator} }
        interface NativeRoot {
          /** @gea-host-fresh-ordinary-result */
          make(): NativeNode;
        }
        declare const nativeRoot: NativeRoot;`
    })
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            sourceOwnsPropertySidecar: true,
            resultsInitiallyClosedPropertySurface: ['make']
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const read = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).valuesOf(read))
  }
  const absent = values('')
  assert.equal(absent.value?.length, 1)
  assert.ok(absent.value?.every(ts.isVoidExpression))
  assert.ok(absent.requirements.some((receipt) => receipt.hostAbsentMember === '@@iterator'))
  assert.equal(values('[Symbol.iterator](): Iterator<number>;').value, null)
})

test('native method lookup ignores a descriptor only when its keys are disjoint', () => {
  const check = (key: string) => {
    const checked = inspect(
      `export {};
      const node = nativeRoot.make();
      declare const toggle: boolean;
      const key = toggle ? 'value' : '${key}';
      Object.defineProperty(node, key, { get() { return 1 } });
      const result = node.mark();`,
      '',
      {
        'native.d.ts': `interface NativeNode { mark(): void }
        interface NativeRoot {
          /** @gea-host-fresh-ordinary-result */
          make(): NativeNode;
        }
        declare const nativeRoot: NativeRoot;`
      }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            sourceOwnsPropertySidecar: true,
            resultsInitiallyClosedPropertySurface: ['make'],
            resultVoidMethods: ['mark']
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const read = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).valuesOf(read)).value
  }
  assert.ok(check('checked')?.every(ts.isVoidExpression))
  assert.equal(check('mark'), null)
})

test('deferred native entries use dispatcher arity after the bound prefix', () => {
  const verify = (
    parameter: string,
    authenticated: boolean,
    absentArgumentProperties?: Readonly<Record<number, readonly string[]>>,
    receiver = 'nativeRoot',
    inspectReceiver = false
  ) => {
    const checked = inspect(
      `export {};
      class LocalTarget { register(_: string, cb: Function) { void this; void cb; } }
      class OpenTarget { register(_: string, cb: Function) { expose(cb); } }
      declare function expose(value: unknown): void;
      function listen(prefix: string, event?: unknown, extra?: unknown) { void ${parameter}; }
      const bound = listen.bind(null, 'prefix');
      declare const choice: boolean;
      (${receiver}).register('example', bound);`,
      '',
      {
        'native.d.ts':
          'interface NativeRoot { register(name: string, callback: (event: object) => void): void } declare const nativeRoot: NativeRoot;'
      }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            singletonVoidMethods: ['register'],
            ...(authenticated
              ? {
                  deferredCallbacks: {
                    register: { parameter: 1, arity: 1, ...(absentArgumentProperties ? { absentArgumentProperties } : {}) }
                  }
                }
              : {})
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const body = inspectReceiver
      ? file.statements.find(ts.isClassDeclaration)!.members.find(ts.isMethodDeclaration)!.body!
      : file.statements.find(
          (statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement) && statement.name?.text === 'listen'
        )!.body!
    const read = (body.statements[0] as ts.ExpressionStatement).expression as ts.VoidExpression
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).valuesOf(read.expression))
  }
  const omitted = verify('extra', true)
  assert.equal(omitted.value?.length, 1)
  assert.ok(omitted.value?.every(ts.isVoidExpression))
  assert.ok(omitted.requirements.some((receipt) => receipt.member === 'register'))
  assert.equal(verify('event', true).value, null)
  const absent = verify('event.related', true, { 0: ['related'] })
  assert.equal(absent.value?.length, 1)
  assert.ok(absent.value?.every(ts.isVoidExpression))
  assert.ok(absent.requirements.some((receipt) => receipt.member === 'register'))
  assert.equal(verify('event.unmodelled', true, { 0: ['related'] }).value, null)
  assert.equal(verify('extra', false).value, null)
  const mixed = verify('extra', true, undefined, 'choice ? nativeRoot : { marker: true }')
  assert.ok(mixed.value?.every(ts.isVoidExpression))
  assert.ok(mixed.requirements.some((receipt) => receipt.prototypeAbsentNames?.includes('register')))
  const sourceAndHost = verify('extra', true, undefined, 'choice ? nativeRoot : new LocalTarget()')
  assert.ok(sourceAndHost.value?.every(ts.isVoidExpression))
  assert.ok(sourceAndHost.requirements.some((receipt) => receipt.member === 'register'))
  const sourceReceiver = verify('extra', true, undefined, 'choice ? nativeRoot : new LocalTarget()', true)
  assert.deepEqual(
    sourceReceiver.value?.map((value) => value.getText()),
    ['new LocalTarget()']
  )
  assert.equal(verify('extra', true, undefined, 'choice ? nativeRoot : new OpenTarget()').value, null)
  assert.equal(verify('extra', true, undefined, 'choice ? nativeRoot : { register: external }').value, null)
})

test('a strict native discriminant selects the callback target before its property read', () => {
  const check = (fallback: string, untouched = true) => {
    const checked = inspect(
      `export {};
        function listen(prefix: string, event?: unknown) {
          let selected = event.target || event.source || ${fallback};
          selected.replacement && (selected = selected.replacement);
          return 3 === selected.kind ? selected.parent : selected;
        }
        nativeRoot.register('event', listen.bind(null, 'prefix'));`,
      '',
      {
        'native.d.ts': `interface NativeNode {
          readonly kind: number;
          /** @gea-host-read-ordinary-or-null */
          readonly parent: NativeNode | null;
        }
        interface DispatchLayouts { ordinary: { readonly target: NativeNode | null } }
        interface NativeRoot {
          /** @gea-host-call-ordinary-or-null */
          find(): NativeNode | null;
          register(name: string, callback: (event: object) => void): void;
        }
        declare const nativeRoot: NativeRoot;
        interface NativeWindow {readonly width: number}
        declare const nativeWindow: NativeWindow;`
      },
      (requirement) => untouched || requirement.hostAbsentMember !== 'kind'
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            singletonVoidMethods: ['register'],
            sourceOwnsPropertySidecar: true,
            resultsInitiallyClosedPropertySurface: ['find'],
            resultProperties: { find: { kind: [1, 3], parent: 'sidecar-owner-or-null' } },
            deferredCallbacks: {
              register: {
                parameter: 1,
                arity: 1,
                closedArgumentPropertyMaps: { 0: 'DispatchLayouts' },
                argumentObjectProperties: { 0: { target: { resultShape: 'find', nullable: true } } }
              }
            }
          }
        ],
        [
          'nativeWindow',
          {
            declarationName: 'nativeWindow',
            declarationFileName: entry('native.d.ts'),
            initiallyClosedPropertySurface: true
          }
        ]
      ])
    )
    const read = checked.flow.propertyAccesses.find((site) => ts.isPropertyAccessExpression(site) && site.getText() === 'selected.parent')
    assert.ok(read && ts.isPropertyAccessExpression(read))
    const declaration = checked.flow.targetOf(read.expression)?.declaration
    assert.ok(
      declaration && ts.isVariableDeclaration(declaration) && declaration.initializer && ts.isBinaryExpression(declaration.initializer)
    )
    const initializer = declaration.initializer
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    const proof = checked.ledger.capture(() => session.selectedNativePropertyReceiverTypeOf(read))
    const merged = checked.ledger.capture(() => session.nativeLogicalChoiceTypeOf(initializer)).value
    const discriminator = checked.flow.propertyAccesses.find((site) => site.getText() === 'selected.kind')
    assert.ok(discriminator && ts.isPropertyAccessExpression(discriminator))
    const absent = checked.ledger.capture(() => session.nativeAbsentPropertyReceiverTypesOf(discriminator)).value
    return {
      type: proof.value && checked.checker.typeToString(proof.value),
      merged: merged?.isUnion() ? merged.types.map((arm) => checked.checker.typeToString(arm)).sort() : null,
      absent: absent?.map((arm) => checked.checker.typeToString(arm)) ?? null,
      requirements: proof.requirements
    }
  }
  const selected = check('nativeWindow')
  assert.equal(selected.type, 'NativeNode')
  assert.deepEqual(selected.merged, ['NativeNode', 'NativeWindow'])
  assert.deepEqual(selected.absent, ['NativeWindow'])
  assert.equal(check('nativeWindow', false).absent, null)
  assert.ok(selected.requirements.some((receipt) => receipt.member === 'register'))
  const foreign = check('(Math.random() ? nativeWindow : {kind: 3, parent: null})')
  assert.equal(foreign.type, null)
  assert.equal(foreign.merged, null)
  assert.equal(foreign.absent, null)
})

test('a logical choice retains a native singleton when an erased input resolves to the same origin', () => {
  const check = (actual: string) => {
    const checked = inspect(
      `export {};
      function select(holder: unknown) {
        const selected = holder.owner || nativeRoot;
        return selected;
      }
      select(${actual});`,
      '',
      { 'native.d.ts': 'interface NativeRoot { readonly width: number }; declare const nativeRoot: NativeRoot;' }
    )
    const host = { declarationName: 'nativeRoot', declarationFileName: entry('native.d.ts') }
    attachSourceNativeGlobals(checked.flow, new Map([['nativeRoot', host]]))
    const read = checked.flow.propertyAccesses.find((site) => site.getText() === 'holder.owner')
    assert.ok(read && ts.isBinaryExpression(read.parent))
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    const proof = checked.ledger.capture(() => session.nativeLogicalChoiceTypeOf(read.parent as ts.BinaryExpression))
    return { type: proof.value && checked.checker.typeToString(proof.value), requirements: proof.requirements }
  }
  const selected = check('{owner: nativeRoot}')
  assert.equal(selected.type, 'NativeRoot')
  assert.ok(selected.requirements.some((receipt) => receipt.hostGlobalBinding?.declarationName === 'nativeRoot'))
  assert.equal(check('{owner: {width: 10}}').type, null)
})

test('a deferred callback can supply an object with a native result shape', () => {
  const checked = inspect(
    `export {};
    function listen(prefix: string, event?: unknown) {
      void event.target.kind;
      void event.unavailable;
      void event.variantOnly;
      const target = event.target || nativeWindow;
      void target.unmapped;
    }
    nativeRoot.register('event', listen.bind(null, 'prefix'));`,
    '',
    {
      'native.d.ts': `interface NativeNode { readonly kind: number }
        interface DispatchLayouts {
          ordinary: { readonly target: NativeNode | null };
          specialized: { readonly target: NativeNode | null; readonly variantOnly: number };
        }
        interface NativeRoot {
          /** @gea-host-call-ordinary-or-null */
          find(): NativeNode | null;
          register(name: string, callback: (event: object) => void): void;
        }
        interface NativeWindow { readonly width: number }
        declare const nativeRoot: NativeRoot;
        declare const nativeWindow: NativeWindow;`
    }
  )
  attachSourceNativeGlobals(
    checked.flow,
    new Map([
      [
        'nativeRoot',
        {
          declarationName: 'nativeRoot',
          declarationFileName: entry('native.d.ts'),
          singletonVoidMethods: ['register'],
          sourceOwnsPropertySidecar: true,
          resultsInitiallyClosedPropertySurface: ['find'],
          resultProperties: { find: { kind: [7] } },
          deferredCallbacks: {
            register: {
              parameter: 1,
              arity: 1,
              closedArgumentPropertyMaps: { 0: 'DispatchLayouts' },
              argumentObjectProperties: { 0: { target: { resultShape: 'find', nullable: true } } }
            }
          }
        }
      ],
      [
        'nativeWindow',
        {
          declarationName: 'nativeWindow',
          declarationFileName: entry('native.d.ts'),
          initiallyClosedPropertySurface: true
        }
      ]
    ])
  )
  const read = checked.flow.propertyAccesses.find((site) => site.getText() === 'event.target.kind')
  assert.ok(read)
  const proof = checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).valuesOf(read))
  assert.deepEqual(
    proof.value?.filter(ts.isNumericLiteral).map((value) => value.text),
    ['7']
  )
  assert.ok(proof.requirements.some((receipt) => receipt.member === 'register'))
  const missing = checked.flow.propertyAccesses.find((site) => site.getText() === 'target.unmapped')
  assert.ok(missing)
  const absence = checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).valuesOf(missing))
  assert.deepEqual(
    absence.value?.map((value) => value.kind),
    [ts.SyntaxKind.VoidExpression]
  )
  assert.ok(absence.requirements.some((receipt) => receipt.hostGlobalBinding?.declarationName === 'nativeWindow'))
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const field = (name: string) => checked.flow.propertyAccesses.find((site) => site.getText() === `event.${name}`)!
  const unavailable = checked.ledger.capture(() => session.valuesOf(field('unavailable')))
  assert.equal(unavailable.value?.length, 1)
  assert.ok(unavailable.value?.every(ts.isVoidExpression))
  assert.ok(unavailable.requirements.some((receipt) => receipt.member === 'register'))
  assert.ok(unavailable.requirements.some((receipt) => receipt.prototypeAbsentNames?.includes('unavailable')))
  assert.equal(checked.ledger.capture(() => session.valuesOf(field('variantOnly'))).value, null)
})

test('a named native sidecar write does not publish the host receiver', () => {
  const checked = inspect('export {}; const node = nativeRoot.make(); node.saved = { value: 1 };', '', {
    'native.d.ts': `interface NativeNode { readonly kind: number }
      interface NativeRoot {
        /** @gea-host-fresh-ordinary-result */
        make(): NativeNode;
      }
      declare const nativeRoot: NativeRoot;`
  })
  attachSourceNativeGlobals(
    checked.flow,
    new Map([
      [
        'nativeRoot',
        {
          declarationName: 'nativeRoot',
          declarationFileName: entry('native.d.ts'),
          sourceOwnsPropertySidecar: true,
          resultsInitiallyClosedPropertySurface: ['make']
        }
      ]
    ])
  )
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const initializer = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
  const proof = checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(initializer))
  assert.deepEqual(
    proof.value?.map((source) => source.getText()),
    ['nativeRoot.make()']
  )
  assert.ok(proof.requirements.some((requirement) => requirement.hostDataPrefix === 'saved'))
})

test('named and string-keyed native sidecar reads use the same source stores', () => {
  const checked = inspect(
    `export {};
const node = nativeRoot.make();
node.saved = { value: 1 };
const dotted = node.saved;
const indexed = node['saved'];
`,
    '',
    {
      'native.d.ts': `interface NativeNode { readonly kind: number }
interface NativeRoot {
  /** @gea-host-fresh-ordinary-result */
  make(): NativeNode;
}
declare const nativeRoot: NativeRoot;`
    }
  )
  attachSourceNativeGlobals(
    checked.flow,
    new Map([
      [
        'nativeRoot',
        {
          declarationName: 'nativeRoot',
          declarationFileName: entry('native.d.ts'),
          sourceOwnsPropertySidecar: true,
          resultsInitiallyClosedPropertySurface: ['make']
        }
      ]
    ])
  )
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  for (const statement of file.statements.filter(ts.isVariableStatement).slice(1)) {
    const read = statement.declarationList.declarations[0]!.initializer!
    const result = checked.ledger.capture(() => session.valuesOf(read))
    assert.ok(result.value?.some(ts.isVoidExpression))
    assert.ok(result.value?.some((value) => ts.isObjectLiteralExpression(value) && value.getText() === '{ value: 1 }'))
    assert.ok(
      result.requirements.some((requirement) => requirement.hostDataPrefix === 'saved' && requirement.hostDataWriteSites?.size === 1)
    )
  }
})

test('a reflection whose key is disjoint does not open a native sidecar slot', () => {
  const inspectReflection = (field: string) => {
    const checked = inspect(
      `export {};
      declare function foreign(): object;
      const name = { value: '${field}' };
      const payload = { marker: 1 };
      nativeRoot.saved = payload;
      Object.getOwnPropertyDescriptor(foreign(), name.value);`,
      '',
      {
        'native.d.ts': 'interface NativeRoot { readonly kind: number } declare const nativeRoot: NativeRoot;'
      }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            sourceOwnsPropertySidecar: true,
            initiallyClosedPropertySurface: true
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const initializer = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(initializer))
  }
  assert.deepEqual(
    inspectReflection('value').value?.map((source) => source.getText()),
    ['{ marker: 1 }']
  )
  assert.equal(inspectReflection('saved').value, null)
})

test('a read using the indexed sidecar key follows the payload through an open receiver', () => {
  const closure = (use: string) => {
    const checked = inspect(
      `export {};
      declare function foreign(): Record<string, object>;
      declare function consume(value: object): void;
      const key = 'sidecar$' + Math.random();
      const payload = { marker: 1 };
      nativeRoot[key] = payload;
      ${use}`,
      '',
      { 'native.d.ts': 'interface NativeRoot { readonly kind: number } declare const nativeRoot: NativeRoot;' }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            sourceOwnsPropertySidecar: true,
            initiallyClosedPropertySurface: true
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const payload = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(payload)).value
  }
  assert.deepEqual(
    closure('void foreign()[key].marker;')?.map((node) => node.getText()),
    ['{ marker: 1 }']
  )
  assert.equal(closure('consume(foreign()[key]);'), null)
})

test('a computed read whose key is disjoint does not publish a native sidecar value', () => {
  const valuesFromStore = (field: string, enumerate: boolean, unrelated = false, observation?: string) => {
    const checked = inspect(
      `export {};
      declare function foreign(): Record<string, object>;
      declare function consume(value: object): void;
      ${unrelated ? 'declare const unknownName: string; const separate = { [unknownName]: true };' : ''}
      const name = ${enumerate ? `{ ${field}: true }` : `{ value: '${field}' }`};
      const payload = { marker: 1 };
      nativeRoot.saved = payload;
      ${observation ?? (unrelated ? 'for (const key in separate) consume(separate[key]);' : enumerate ? 'for (const key in name) consume(foreign()[key]);' : 'consume(foreign()[name.value]);')}`,
      '',
      { 'native.d.ts': 'interface NativeRoot { readonly kind: number } declare const nativeRoot: NativeRoot;' }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            sourceOwnsPropertySidecar: true,
            initiallyClosedPropertySurface: true
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const payload = file.statements
      .filter(ts.isVariableStatement)
      .flatMap((statement) => statement.declarationList.declarations)
      .find((declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === 'payload')!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(payload)).value
  }
  for (const enumerate of [false, true]) {
    assert.deepEqual(
      valuesFromStore('other', enumerate)?.map((source) => source.getText()),
      ['{ marker: 1 }']
    )
    assert.ok(valuesFromStore('saved', enumerate) === null)
  }
  assert.deepEqual(
    valuesFromStore('saved', true, true)?.map((source) => source.getText()),
    ['{ marker: 1 }']
  )
  const guardedEnumeration = (guard: string, setup = '') =>
    `function visit(receiver: any) {
      ${guard} for (const key in receiver) consume(receiver[key]);
      receiver = {};
    }
    ${setup}
    visit(foreign());`
  const membershipGuard = "if ('ref' in receiver)"
  assert.deepEqual(
    valuesFromStore('saved', false, false, guardedEnumeration(membershipGuard))?.map((source) => source.getText()),
    ['{ marker: 1 }']
  )
  assert.equal(valuesFromStore('saved', false, false, guardedEnumeration('')), null)
  assert.equal(valuesFromStore('saved', false, false, guardedEnumeration(membershipGuard, 'nativeRoot.ref = true;')), null)
  assert.equal(valuesFromStore('saved', false, false, guardedEnumeration(membershipGuard, 'foreign().ref = true;')), null)
  const switchWriter = (refExit: string, prepareStore = '', extraCall = '') =>
    `function write(key: any) {
      switch (key) {
        case 'saved': case '__proto__': return;
        case 'ref': ${refExit}
        default: ${prepareStore} nativeRoot[key] = true;
      }
    }
    function install(items: object) { for (const key in items) write(key); }
    install(foreign());
    ${extraCall}`
  const valuesWithWriter = (writer: string) => valuesFromStore('saved', false, false, guardedEnumeration(membershipGuard, writer))
  assert.deepEqual(
    valuesWithWriter(switchWriter('return;'))?.map((source) => source.getText()),
    ['{ marker: 1 }']
  )
  assert.equal(valuesWithWriter(switchWriter('')), null)
  assert.equal(valuesWithWriter(switchWriter('return;', "key = 'ref';")), null)
  assert.equal(valuesWithWriter(switchWriter('return;', '', "write({ toString() { return 'ref'; } });")), null)
  const projectedWriter = (input: string, setup = '') =>
    switchWriter('return;')
      .replace("case 'saved': case '__proto__': return;", "case 'saved': return;")
      .replace('install(foreign());', `declare const suffix: string; ${setup} install(${input});`)
  for (const input of ['{ harmless: true }', '{ ["harmless:" + suffix]: true }', '"text:" + suffix', 'Error("failed")']) {
    assert.deepEqual(
      valuesWithWriter(projectedWriter(input))?.map((source) => source.getText()),
      ['{ marker: 1 }']
    )
  }
  assert.equal(valuesWithWriter(projectedWriter('{ ["__proto__"]: {} }')), null)
  assert.equal(valuesWithWriter(projectedWriter('foreign()')), null)
  assert.equal(
    valuesWithWriter(projectedWriter('source', 'const source = {}; Object.setPrototypeOf(source, { ["__proto__"]: true });')),
    null
  )
  assert.deepEqual(
    valuesFromStore('saved', false, false, 'if (Math.random() && foreign().saved) {}')?.map((source) => source.getText()),
    ['{ marker: 1 }']
  )
  assert.ok(valuesFromStore('saved', false, false, 'consume(Math.random() && foreign().saved);') === null)
  const computedObserver = (prefix: string) =>
    `declare const suffix: string;
      function key() { return "${prefix}" + suffix }
      consume(foreign()[key()]);`
  assert.deepEqual(
    valuesFromStore('saved', false, false, computedObserver('other'))?.map((source) => source.getText()),
    ['{ marker: 1 }']
  )
  assert.ok(valuesFromStore('saved', false, false, computedObserver('sa')) === null)
  const suffixedObserver = (start: string) =>
    `function start() { return "${start}" }
      function key() { return start() + "aved" }
      consume(foreign()[key()]);`
  assert.deepEqual(
    valuesFromStore('saved', false, false, suffixedObserver('x'))?.map((source) => source.getText()),
    ['{ marker: 1 }']
  )
  assert.ok(valuesFromStore('saved', false, false, suffixedObserver('s')) === null)
  const forwardedEnumeration = (input: string) =>
    `declare const suffix: string;
      function observe(key: string) { consume(foreign()[key]); }
      for (const key in ${input}) observe(key);`
  assert.deepEqual(
    valuesFromStore('saved', false, false, forwardedEnumeration('("text:" + suffix)'))?.map((source) => source.getText()),
    ['{ marker: 1 }']
  )
  assert.equal(
    valuesFromStore('saved', false, false, forwardedEnumeration('(Math.random() ? "text:" + suffix : { saved: 1 })')) === null,
    true
  )
  const receiverObserver = (receiver: string, keySource = 'current') =>
    `declare const unknownName: string;
      function record() { return ${receiver}; }
      function inspectRecord() {
        const current = record();
        for (const key in ${keySource}) consume(current[key]);
      }
      inspectRecord();`
  assert.deepEqual(
    valuesFromStore('saved', false, false, receiverObserver('{ [unknownName]: true }'))?.map((source) => source.getText()),
    ['{ marker: 1 }']
  )
  assert.ok(valuesFromStore('saved', false, false, receiverObserver('Math.random() ? { [unknownName]: true } : nativeRoot')) === null)
  assert.deepEqual(
    valuesFromStore('saved', false, false, receiverObserver('{ [unknownName]: true }', 'foreign()'))?.map((source) => source.getText()),
    ['{ marker: 1 }']
  )
  const compare = 'const compare = typeof Object.is === "function" ? Object.is : consume;'
  assert.deepEqual(
    valuesFromStore('saved', false, false, compare + 'compare(foreign()[name.value], null);')?.map((source) => source.getText()),
    ['{ marker: 1 }']
  )
  assert.ok(valuesFromStore('saved', false, false, 'const compare = consume; compare(foreign()[name.value], null);') === null)
  assert.deepEqual(
    valuesFromStore('saved', false, false, 'JSON.stringify({ diagnostic: { ready: true }, count: 2 });')?.map((source) => source.getText()),
    ['{ marker: 1 }']
  )
  assert.ok(valuesFromStore('saved', false, false, 'JSON.stringify({ nested: nativeRoot });') === null)
  assert.ok(valuesFromStore('saved', false, false, 'JSON.stringify({ get entry() { return nativeRoot; } });') === null)
  assert.ok(valuesFromStore('saved', false, false, 'JSON.stringify({ ready: true }, () => nativeRoot);') === null)
})

test('a privately named native sidecar can be deleted before any store', () => {
  const checked = inspect(
    `export {};
    const key = '__private$' + Math.random().toString(36).slice(2);
    delete nativeRoot[key];
    const loaded = nativeRoot[key];`,
    '',
    { 'native.d.ts': 'declare const nativeRoot: { readonly kind: number };' }
  )
  attachSourceNativeGlobals(
    checked.flow,
    new Map([
      [
        'nativeRoot',
        {
          declarationName: 'nativeRoot',
          declarationFileName: entry('native.d.ts'),
          sourceOwnsPropertySidecar: true,
          initiallyClosedPropertySurface: true
        }
      ]
    ])
  )
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const read = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
  const proof = checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).valuesOf(read))
  assert.equal(proof.value?.length, 1)
  assert.ok(proof.value?.every(ts.isVoidExpression))
  assert.ok(proof.requirements.some((receipt) => receipt.hostDataPrefix === '__private$'))
})

test('a hoisted native sidecar read accounts separately for the pre-initialization key', () => {
  const check = (allowAbsence: boolean, sourceField = 'other') => {
    const checked = inspect(
      `export {};
      class Plain { constructor() { this.${sourceField} = 1 } }
      const receiver = Math.random() ? nativeRoot : new Plain();
      const before = receiver[slot];
      var slot = 'private$' + Math.random();
      nativeRoot[slot] = { marker: 1 };
      const after = nativeRoot[slot];`,
      '',
      { 'native.d.ts': 'interface NativeRoot { readonly kind: number } declare const nativeRoot: NativeRoot;' },
      (requirement) => allowAbsence || requirement.hostAbsentMember !== 'undefined'
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            sourceOwnsPropertySidecar: true,
            initiallyClosedPropertySurface: true
          }
        ]
      ])
    )
    const reads = checked.flow.propertyAccesses.filter(
      (access) =>
        ts.isElementAccessExpression(access) &&
        ts.isVariableDeclaration(access.parent) &&
        ['nativeRoot[slot]', 'receiver[slot]'].includes(access.getText())
    )
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return reads.map((read) => checked.ledger.capture(() => session.valuesOf(read)))
  }
  const [before, after] = check(true)
  assert.ok(before?.value?.some(ts.isVoidExpression))
  assert.ok(before?.requirements.some((requirement) => requirement.hostAbsentMember === 'undefined'))
  assert.ok(after?.value?.some(ts.isObjectLiteralExpression))
  const [rejectedBefore, acceptedAfter] = check(false)
  assert.equal(rejectedBefore?.value, null)
  assert.ok(acceptedAfter?.value?.some(ts.isObjectLiteralExpression))
  assert.equal(check(true, 'undefined')[0]?.value, null)
})

test('a native sidecar inventory separates a non-completing receiver from a live null writer', () => {
  const check = (call: string) => {
    const checked = inspect(
      `export {};
        const key = '__private$' + suffix;
        const callbacks = {clear: function clear(target) { target[key] = null; }};
        nativeRoot[key] = { value: 1 };
        void callbacks.clear.name;
        ${call}
        const loaded = nativeRoot[key];`,
      '',
      { 'native.d.ts': 'declare const nativeRoot: { readonly kind: number }; declare const suffix: string;' }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            sourceOwnsPropertySidecar: true,
            initiallyClosedPropertySurface: true
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const loaded = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
    assert.ok(ts.isElementAccessExpression(loaded))
    const { value } = checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).nativeSidecarReadWritersOf(loaded))
    assert.ok(value)
    return {
      writes: value.writers.map((writer) => writer.getText()).sort(),
      abrupt: value.abruptWriters.map((writer) => writer.getText()).sort()
    }
  }
  assert.deepEqual(check(''), { writes: ['nativeRoot[key]'], abrupt: ['target[key]'] })
  assert.deepEqual(check('callbacks.clear(nativeRoot);'), { writes: ['nativeRoot[key]', 'target[key]'], abrupt: [] })
  assert.deepEqual(check('callbacks.clear(null);'), { writes: ['nativeRoot[key]', 'target[key]'], abrupt: [] })
})

test('an initialized native sidecar key retains only the inventoried source stores', () => {
  const check = (
    otherWrite: string,
    receiver = 'nativeRoot',
    distinctChild = true,
    closedResult?: 'child' | 'make',
    independent = false,
    beforeKey = '',
    accepts?: Parameters<typeof createDeferredIntrinsicProtocolLedger>[0]
  ) => {
    const checked = inspect(
      `export {};
${beforeKey}
var key = '__cache$' + suffix;
${closedResult === 'make' ? 'const allocated = nativeRoot.make();' : ''}
${closedResult === 'make' ? 'allocated' : closedResult === 'child' ? 'nativeRoot.child' : 'nativeRoot'}[key] = { value: 1 };
${otherWrite}
const selected = ${receiver};
const loaded = selected[key];
`,
      '',
      {
        'native.d.ts': `export {};
interface NativeChild { readonly label: string }
interface NativeRoot {
  /** @gea-host-read-ordinary-result */
  readonly child: NativeChild
  /** @gea-host-fresh-ordinary-result */
  make(): NativeChild
}
declare global {
  const nativeRoot: NativeRoot;
  const suffix: string;
  function escape(value: unknown): void;
  class NativeRect {
    /** @gea-host-fresh-ordinary-result */
    constructor(x: number);
  }
}`
      },
      accepts
    )
    const configured = {
      declarationName: 'nativeRoot',
      declarationFileName: entry('native.d.ts'),
      initiallyClosedPropertySurface: true as const,
      sourceOwnsPropertySidecar: true as const,
      resultsInitiallyClosedPropertySurface: closedResult ? [closedResult] : [],
      resultsExcludeOwner: distinctChild ? ['child'] : []
    }
    attachSourceNativeGlobals(
      checked.flow,
      new Map<string, HostOwnedDeclaration>([
        ['nativeRoot', configured],
        [
          'NativeRect',
          {
            declarationName: 'NativeRect',
            declarationFileName: entry('native.d.ts'),
            ...(independent ? { constructionResultExcludesHostSidecars: true as const } : {})
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const read = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    const proof = checked.ledger.capture(() => session.valuesOf(read))
    const globalHostMutationTaint = new HostMutationTaint()
    const context = {
      checker: checked.checker,
      identities: createIdentityTable(checked.program, checked.checker),
      globalHostMutationTaint,
      isStandardLibraryDeclaration: (declaration: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(declaration.getSourceFile())
    }
    const finalFailures = () => {
      const host = checked.checker.resolveName('nativeRoot', file, ts.SymbolFlags.Value, false)!
      const nativeType = checked.checker.getTypeOfSymbolAtLocation(host, file).getSymbol()!
      const childType = checked.checker
        .getTypeOfSymbol(checked.checker.getTypeOfSymbolAtLocation(host, file).getProperty('child')!)
        .getSymbol()!
      const files = [file, checked.program.getSourceFile(entry('native.d.ts'))!]
      const taint = censusGlobalHostMutations(
        checked.checker,
        context.identities,
        files,
        censusUnresolvableNames(checked.checker, files),
        new Set([context.identities.symbolValueDeclarationId(host, file)!]),
        checked.flow,
        wholeProgram,
        new Set([nativeType, childType].map((type) => context.identities.symbolDeclarationId(type, file)!)),
        new Set([nativeType, childType]),
        new Set(),
        undefined,
        checked.program.getSourceFiles().filter((candidate) => candidate.isDeclarationFile)
      )
      return failedIntrinsicProtocolRequirements({ ...context, globalHostMutationTaint: taint }, proof.requirements)
    }
    const payloadClosure = () => {
      const payload = checked.flow.allWrites.find(
        (write) =>
          write.edge === 'index-assignment' &&
          write.value &&
          ts.isObjectLiteralExpression(write.value) &&
          write.value.getText() === '{ value: 1 }'
      )!.value!
      return checked.ledger.capture(() => session.closedValuesOf(payload)).value
    }
    return { proof, context, globalHostMutationTaint, finalFailures, payloadClosure }
  }
  const { proof, context, globalHostMutationTaint, finalFailures, payloadClosure } = check('')
  assert.deepEqual(
    proof.value?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()),
    ['{ value: 1 }']
  )
  assert.ok(proof.value?.some((value) => value.kind === ts.SyntaxKind.VoidExpression))
  assert.ok(proof.requirements.some((requirement) => requirement.hostDataPrefix === '__cache$'))
  assert.equal(failedIntrinsicProtocolRequirements(context, proof.requirements).length, 0)
  assert.equal(finalFailures().length, 0)
  const earlyRead = check('', 'nativeRoot', true, undefined, false, 'void nativeRoot[key];')
  assert.deepEqual(
    earlyRead.proof.value?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()),
    ['{ value: 1 }']
  )
  const earlyWrite = check('', 'nativeRoot', true, undefined, false, 'nativeRoot[key] = { value: 2 };')
  assert.equal(earlyWrite.proof.value, null)
  assert.ok(payloadClosure()?.length)
  const deleted = check('delete nativeRoot[key];')
  assert.deepEqual(
    deleted.proof.value?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()),
    ['{ value: 1 }']
  )
  assert.ok(deleted.proof.value?.some((value) => value.kind === ts.SyntaxKind.VoidExpression))
  assert.ok(deleted.payloadClosure()?.length)
  const updated = check('nativeRoot[key] += 2;').proof.value
  assert.deepEqual(
    updated?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()),
    ['{ value: 1 }']
  )
  assert.ok(updated?.some((value) => ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken))
  const mutableReceiver = (rebind: string) => `
    function updateLocal() {
      let target = nativeRoot;
      {
        target = { unrelated: true };
        ${rebind}
        target['__cache$' + suffix] = { value: 2 };
      }
    }
    updateLocal();`
  const acceptWithoutUnrelatedAllocation: NonNullable<Parameters<typeof createDeferredIntrinsicProtocolLedger>[0]> = (requirement) =>
    requirement.intrinsic !== 'Object' || requirement.member !== 'prototype' || requirement.location.getText() !== '{ unrelated: true }'
  const local = (rebind: string) =>
    check(mutableReceiver(rebind), 'nativeRoot', true, undefined, false, '', acceptWithoutUnrelatedAllocation)
  assert.deepEqual(
    local('')
      .proof.value?.filter(ts.isObjectLiteralExpression)
      .map((value) => value.getText()),
    ['{ value: 1 }']
  )
  assert.equal(local('target = nativeRoot;').proof.value, null)
  const forwardedKey = (field: string) =>
    check(`
function update(key: string) {
  switch (key) {
    case "rebind": key = "__cache$other"; return;
    default: nativeRoot[key] = 4;
  }
}
for (const field in { "${field}": 2 }) update(field);
`)
  assert.deepEqual(
    forwardedKey('unrelated')
      .proof.value?.filter(ts.isObjectLiteralExpression)
      .map((value) => value.getText()),
    ['{ value: 1 }']
  )
  assert.equal(forwardedKey('__cache$other').proof.value, null)
  const forwardedStringEnumerationWrite = (input: string) =>
    check(`
declare function untracked(): Record<string, unknown>;
function update(key: string) { untracked()[key] = 4; }
for (const key in ${input}) update(key);
`)
  assert.deepEqual(
    forwardedStringEnumerationWrite('("text:" + suffix)')
      .proof.value?.filter(ts.isObjectLiteralExpression)
      .map((value) => value.getText()),
    ['{ value: 1 }']
  )
  for (const key of ['__cache$other', '__proto__']) {
    const written = `(Math.random() ? "text:" + suffix : { ["${key}"]: 1 })`
    assert.ok(forwardedStringEnumerationWrite(written).proof.value === null)
  }
  const guardedKey = (character: string) =>
    check(`
function update(key: string) {
  if ("${character}" === key[0] && key.length > 1) {
    key in nativeRoot && (nativeRoot[key] = 4);
  }
}
for (const field in JSON.parse(suffix)) update(field);
`)
  assert.deepEqual(
    guardedKey('o')
      .proof.value?.filter(ts.isObjectLiteralExpression)
      .map((value) => value.getText()),
    ['{ value: 1 }']
  )
  assert.equal(guardedKey('_').proof.value, null)
  const guardedCopy = (guard: string) =>
    check(`
function update(base: any, member: string) {
  let props = base;
  if ('ref' in base) props = {};
  ${guard}
  props[member] = 4;
}
update(nativeRoot, '__cache$other');
`)
  assert.deepEqual(
    guardedCopy('props === base && (props = Object.assign({}, {}));')
      .proof.value?.filter(ts.isObjectLiteralExpression)
      .map((value) => value.getText()),
    ['{ value: 1 }']
  )
  assert.equal(guardedCopy('').proof.value, null)
  const counterWrite = 'const counter: any = { index: 0 }; counter.index++;'
  const numericProperty = check(counterWrite + ' nativeRoot[counter.index] = 4;').proof
  assert.deepEqual(
    numericProperty.value?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()),
    ['{ value: 1 }']
  )
  const numericOpaqueReceiver = check(counterWrite + ' declare function untracked(): any; untracked()[counter.index] = 4;').proof
  assert.deepEqual(
    numericOpaqueReceiver.value?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()),
    ['{ value: 1 }']
  )
  assert.equal(check(counterWrite + ' counter.index = "__cache$other"; nativeRoot[counter.index] = 4;').proof.value, null)
  assert.equal(check('escape(nativeRoot["__cache$guess"]);').payloadClosure(), null)
  assert.equal(check('Reflect.get(nativeRoot, "__cache$guess");').payloadClosure(), null)
  assert.equal(check('const getters = { read: Reflect["get"] }; getters.read(nativeRoot, "__cache$guess");').payloadClosure(), null)
  assert.equal(check('const reflect = Reflect; const get = reflect.get; get(nativeRoot, "__cache$guess");').payloadClosure(), null)
  assert.equal(check('const copy = { ...nativeRoot };').payloadClosure(), null)
  globalHostMutationTaint.taintSurface({ kind: 'prefix', prefix: '__cache$other' })
  assert.ok(
    failedIntrinsicProtocolRequirements(context, proof.requirements).some((requirement) => requirement.hostDataPrefix === '__cache$')
  )
  assert.equal(check('nativeRoot["__cache$other"] = { value: 2 };').proof.value, null)
  const errorReceiver = check('const error = Error("other"); error["__cache$other"] = { value: 2 };').proof
  assert.deepEqual(
    errorReceiver.value?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()),
    ['{ value: 1 }']
  )
  const rectWrite = 'const rect = new NativeRect(3); rect["__cache$other"] = 4;'
  assert.equal(check(rectWrite).proof.value, null)
  assert.deepEqual(
    check(rectWrite, 'nativeRoot', true, undefined, true)
      .proof.value?.filter(ts.isObjectLiteralExpression)
      .map((value) => value.getText()),
    ['{ value: 1 }']
  )
  const rectRead = 'const rect = new NativeRect(3); escape(rect["__cache$other"]);'
  assert.equal(check(rectRead).payloadClosure(), null)
  assert.ok(check(rectRead, 'nativeRoot', true, undefined, true).payloadClosure()?.length)
  const mappedReceiver = check('const array = [1].map((value) => value + 1); array["__cache$other"] = { value: 2 };').proof
  assert.deepEqual(
    mappedReceiver.value?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()),
    ['{ value: 1 }']
  )
  const childWrite = 'nativeRoot.child["__cache$other"] = { value: 2 };'
  assert.equal(check(childWrite).proof.value?.filter(ts.isObjectLiteralExpression).length, 1)
  assert.equal(check(childWrite, 'nativeRoot', false).proof.value, null)
  const nativeChild = check('', 'nativeRoot.child', true, 'child')
  assert.deepEqual(
    nativeChild.proof.value?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()),
    ['{ value: 1 }']
  )
  assert.ok(
    nativeChild.proof.requirements.some((requirement) => requirement.member === 'child' && requirement.hostDataPrefix === '__cache$')
  )
  assert.equal(nativeChild.finalFailures().length, 0)
  assert.equal(check(childWrite, 'nativeRoot.child', true, 'child').proof.value, null)
  const copiedIntoChild = check('Object.assign(nativeRoot.child, { "__cache$other": 4 });', 'nativeRoot.child', true, 'child')
  assert.ok(copiedIntoChild.proof.value)
  assert.ok(copiedIntoChild.finalFailures().some((requirement) => requirement.hostDataPrefix === '__cache$'))
  const distinctAllocation = check('nativeRoot.make()["__cache$other"] = 4;', 'allocated', true, 'make')
  assert.deepEqual(
    distinctAllocation.proof.value?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()),
    ['{ value: 1 }']
  )
  assert.equal(check('const alias = allocated; alias["__cache$other"] = 4;', 'allocated', true, 'make').proof.value, null)
  const mixed = check('', 'Math.random() < 0.5 ? nativeRoot : { other: 2 }').proof
  assert.deepEqual(
    mixed.value?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()),
    ['{ value: 1 }']
  )
  const { proof: numeric, context: numericContext } = check('', 'Math.random() < 0.5 ? nativeRoot : 0')
  assert.deepEqual(
    numeric.value?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()),
    ['{ value: 1 }']
  )
  assert.ok(numeric.requirements.some((requirement) => requirement.intrinsic === 'Number' && requirement.prototypeAbsentPrefix))
  assert.equal(failedIntrinsicProtocolRequirements(numericContext, numeric.requirements).length, 0)
  const either = 'Math.random() < 0.5 ? nativeRoot : fallback'
  const copiedStoreFrom = (allocation: string, write: string) =>
    check(
      `
function Cache() { this.label = 0; }
const source = ${allocation};
source[${write}] = { value: 2 };
const fallback = Object.assign({}, source);
`,
      either
    ).proof
  for (const allocation of ['new Cache()', '[0]']) {
    assert.deepEqual(
      copiedStoreFrom(allocation, 'key')
        .value?.filter(ts.isObjectLiteralExpression)
        .map((value) => value.getText())
        .sort(),
      ['{ value: 1 }', '{ value: 2 }']
    )
    assert.equal(copiedStoreFrom(allocation, '"__cache$other"').value, null)
  }
  const bound = check('function local() {} const fallback = local.bind(null);', either)
  assert.deepEqual(
    bound.proof.value?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()),
    ['{ value: 1 }']
  )
  assert.equal(bound.finalFailures().length, 0)
  const boundWithPrototype = check(
    'function local() {} Object.setPrototypeOf(local, { "__cache$other": 4 }); const fallback = local.bind(null);',
    either
  )
  assert.equal(boundWithPrototype.proof.value, null)
  const mutatedFunctionPrototype = check(
    'Function.prototype["__cache$other"] = 4; function local() {} const fallback = local.bind(null);',
    either
  )
  assert.equal(mutatedFunctionPrototype.proof.value, null)
  const arrayAlternative = check('const fallback = []; fallback.push(2);', either)
  assert.deepEqual(
    arrayAlternative.proof.value?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()),
    ['{ value: 1 }']
  )
  assert.equal(arrayAlternative.finalFailures().length, 0)
  assert.equal(check('const fallback = []; fallback["__cache$other"] = 4;', either).proof.value, null)
  const collectionAlternative = check('const fallback = new Set([1]); fallback.add(2);', either)
  assert.deepEqual(
    collectionAlternative.proof.value?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()),
    ['{ value: 1 }']
  )
  assert.equal(collectionAlternative.finalFailures().length, 0)
  const constructed = check('function Cell() { this.other = 2; } const fallback = new Cell();', either).proof
  assert.deepEqual(
    constructed.value?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()),
    ['{ value: 1 }']
  )
  const finiteUpdate = check(
    `const fallback = { checked: 2, value: 3 };
function update() {
  function set(field: string) { fallback[field] = 4; }
  set(Math.random() < 0.5 ? "checked" : "value");
}
update();`,
    either
  ).proof
  assert.deepEqual(
    finiteUpdate.value?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()),
    ['{ value: 1 }']
  )
  const inherited = check('function Cell() {} Cell.prototype.__cache$other = 4; const fallback = new Cell();', either)
  assert.equal(inherited.proof.value, null)
  const copied = check('const fallback = { other: 2 }; Object.assign({}, fallback);', either).proof
  assert.deepEqual(
    copied.value?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()),
    ['{ value: 1 }']
  )
  const enumerated = (field: string) =>
    check(`const fallback = {}; const donor = { "${field}": 2 }; for (const field in donor) fallback[field] = donor[field];`, either)
  assert.deepEqual(
    enumerated('other')
      .proof.value?.filter(ts.isObjectLiteralExpression)
      .map((value) => value.getText()),
    ['{ value: 1 }']
  )
  assert.equal(enumerated('__cache$other').proof.value, null)
  const copiedAlias = check('const fallback = { other: 2 }, target = {}; Object.assign(target, fallback);', either).proof
  assert.deepEqual(
    copiedAlias.value?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()),
    ['{ value: 1 }']
  )
  const copiedSlot = check('const donor = {}; donor[key] = { value: 3 }; const fallback = Object.assign({}, donor);', either).proof
  assert.deepEqual(
    copiedSlot.value
      ?.filter(ts.isObjectLiteralExpression)
      .map((value) => value.getText())
      .sort(),
    ['{ value: 1 }', '{ value: 3 }']
  )
  const overlapping = check('const fallback = { other: 2 }; Object.assign(fallback, { "__cache$other": 4 });', either).proof
  assert.equal(overlapping.value, null)
  const overridingCopy = check('Object.assign(nativeRoot, { "__cache$other": 4 });')
  assert.ok(overridingCopy.proof.value)
  assert.ok(overridingCopy.finalFailures().some((requirement) => requirement.hostDataPrefix === '__cache$'))
})

test('a read-only arguments index follows actuals beyond the written parameters', () => {
  const check = (effect: string) => {
    const checked = inspect(
      `import './source-lib'; const dep = require('./arguments-reader.js');
      dep.read({ skipped: true }, { ignored: true });
      dep.read({ skipped: true }, { child: true }, { child: false });`,
      '',
      {
        'arguments-reader.js': `"use strict";
        exports.read = function (head) {
          ${effect}
          var count = arguments.length - 1;
          if (1 < count) {
            for (var i = 0; i < count; i++) {
              const child = arguments[i + 1];
              void child;
            }
          }
          count = 0;
        };`
      }
    )
    const file = checked.program.getSourceFile(entry('arguments-reader.js'))!
    let access: ts.ElementAccessExpression | undefined
    const visit = (node: ts.Node): void => {
      if (ts.isElementAccessExpression(node) && node.getText() === 'arguments[i + 1]') access = node
      ts.forEachChild(node, visit)
    }
    visit(file)
    assert.ok(access)
    const proof = checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).valuesOf(access!))
    return proof.value?.filter(ts.isObjectLiteralExpression).map((value) => value.getText()) ?? null
  }
  assert.deepEqual(check(''), ['{ child: true }', '{ child: false }'])
  assert.equal(check('delete arguments[1];'), null)
  assert.equal(check('expose(arguments);'), null)
})

test('a switch-selected bound callback retains its captured prefix', () => {
  const check = (publication: string) => {
    const checked = inspect(
      `export {};
      declare function schedule(callback: unknown): void;
      declare function expose(value: unknown): void;
      declare const mode: number;
      function first(input) { const probe = input; void probe; }
      function second(input) { void input; }
      function install() {
        var listener;
        switch (mode) {
          case 1: listener = first; break;
          default: listener = second;
        }
        ${publication}
        schedule(listener.bind(null, { captured: true }));
        listener = undefined;
      }
      install();`,
      ''
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const first = file.statements.find(
      (node): node is ts.FunctionDeclaration => ts.isFunctionDeclaration(node) && node.name?.text === 'first'
    )!
    const binding = first.body!.statements[0] as ts.VariableStatement
    const input = binding.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).valuesOf(input))
  }
  const closed = check('')
  assert.deepEqual(
    closed.value?.map((value) => value.getText()),
    ['{ captured: true }']
  )
  assert.ok(
    closed.requirements.some((requirement) => requirement.intrinsic === 'Function' && requirement.prototypeKeys?.names?.includes('bind'))
  )
  assert.equal(check('expose(listener);').value, null)
})

test('a declared slot keeps the numeric origin of an increment store', () => {
  const checked = inspect(
    `export {};
    const cache = { refCount: 0 };
    cache.refCount++;
    const fetched = cache.refCount;`,
    ''
  )
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const fetched = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
  const proof = checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).valuesOf(fetched))
  assert.ok(proof.value?.some((value) => ts.isPostfixUnaryExpression(value) && value.getText() === 'cache.refCount++'))
})

test('native sidecar Set storage completes only on the chosen collection census', () => {
  const check = (withUnsupportedObserver: boolean) => {
    const checked = inspect(
      `export {};
        if (nativeRoot.entries == null) nativeRoot.entries = new Set();
        nativeRoot.entries.add(7);
        const found = nativeRoot.entries.has(7);
        const ordinary = new Set();
        ordinary.add('ordinary');
        ${withUnsupportedObserver ? 'nativeRoot.entries.forEach((value) => console.log(value));' : ''}`,
      '',
      { 'native.d.ts': 'interface NativeRoot { readonly tag: string; } declare const nativeRoot: NativeRoot;' }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            sourceOwnsPropertySidecar: true,
            initiallyClosedPropertySurface: true
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const store = file.statements.find(ts.isIfStatement)?.thenStatement
    assert.ok(store && ts.isExpressionStatement(store) && ts.isBinaryExpression(store.expression))
    const allocation = store.expression.right
    assert.ok(ts.isNewExpression(allocation))
    const ordinary = file.statements.filter(ts.isVariableStatement).at(-1)?.declarationList.declarations[0]?.initializer
    assert.ok(ordinary && ts.isNewExpression(ordinary))
    const stage = () => censusCollectionBindings(checked.checker, [file], wholeProgram, undefined, checked.flow, true)
    const earlier = stage()
    const final = stage()
    assert.equal(earlier.typeArgumentsAt(allocation), null)
    assert.equal(final.typeArgumentsAt(allocation), null)
    assert.equal(final.boundCount, 1)
    const ordinaryKey = earlier.stockSetCallbackKeyAt(ordinary)
    assert.ok(ordinaryKey)
    assert.equal(final.stockSetCallbackKeyAt(ordinary), ordinaryKey)
    assert.equal(
      checked.ledger.requirements().some((receipt) => receipt.intrinsic === 'Set'),
      false
    )
    final.completeNativeSidecarSets?.()
    assert.equal(earlier.typeArgumentsAt(allocation), null)
    assert.equal(final.stockSetCallbackKeyAt(allocation), null)
    assert.equal(final.stockSetCallbackKeyAt(ordinary), ordinaryKey)
    if (withUnsupportedObserver) {
      assert.equal(final.typeArgumentsAt(allocation), null)
      assert.equal(final.refusalOf(allocation), 'owner-not-tracked')
    } else {
      assert.ok(final.typeArgumentsAt(allocation)?.key)
      assert.equal(final.boundCount, 2)
      assert.ok(checked.ledger.requirements().some((receipt) => receipt.intrinsic === 'Set'))
    }
  }
  check(false)
  check(true)
})

test('a closed helper can return the exact singleton used by a native factory', () => {
  const run = (returned: string, receiver = 'owner()') => {
    const checked = inspect(
      `
      export {};
      function owner() { return ${returned}; }
      const receiver = ${receiver};
      const allocation = receiver.create();
      const found = receiver.lookup();
      const lookupOwner = found.ownerDocument;
    `,
      '',
      {
        'native.d.ts': `export {}; interface NativeNode { readonly ownerDocument: NativeRoot }
      interface NativeRoot {
        /** @gea-host-fresh-ordinary-result */
        create(): object
        /** @gea-host-call-ordinary-or-null */
        lookup(): NativeNode | null
      }
      declare global { const nativeRoot: NativeRoot; const choose: boolean; const other: NativeRoot }`
      }
    )
    const configured = {
      declarationName: 'nativeRoot',
      declarationFileName: entry('native.d.ts'),
      resultProperties: { lookup: { ownerDocument: 'owning-singleton' as const } }
    }
    attachSourceNativeGlobals(checked.flow, new Map([['nativeRoot', configured]]))
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const declarations = file.statements.filter(ts.isVariableStatement)
    const call = declarations[1]!.declarationList.declarations[0]!.initializer!
    const lookup = declarations[2]!.declarationList.declarations[0]!.initializer!
    const lookupOwner = declarations[3]!.declarationList.declarations[0]!.initializer!
    assert.ok(ts.isCallExpression(call))
    assert.ok(ts.isCallExpression(lookup))
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    const result = checked.ledger.capture(() => session.nativeFactoryAllocationOf(call))
    const values = checked.ledger.capture(() => session.valuesOf(call))
    const lookupResult = checked.ledger.capture(() => session.valuesOf(lookup))
    const owner = checked.ledger.capture(() => session.valuesOf(lookupOwner))
    assert.equal(checked.ledger.capture(() => session.nativeFactoryAllocationOf(lookup)).value, false)
    if (result.value) {
      assert.deepEqual(values.value, [call])
      assert.ok(values.requirements.some((requirement) => requirement.intrinsic === 'HostGlobal' && requirement.member === 'create'))
      assert.ok(lookupResult.value?.includes(lookup))
      assert.ok(lookupResult.value?.some((value) => value.kind === ts.SyntaxKind.NullKeyword))
      assert.ok(lookupResult.requirements.some((requirement) => requirement.member === 'lookup'))
      assert.deepEqual(
        owner.value?.map((value) => value.getText()),
        ['nativeRoot']
      )
      assert.ok(
        owner.requirements.some((requirement) => requirement.member === 'lookup' && requirement.hostResultMember === 'ownerDocument')
      )
    } else {
      assert.equal(values.value, null)
      assert.equal(lookupResult.value, null)
    }
    return result
  }
  const result = run('nativeRoot')
  assert.equal(result.value, true)
  assert.ok(result.requirements.some((requirement) => requirement.intrinsic === 'HostGlobal' && requirement.member === 'create'))
  assert.equal(run('nativeRoot', 'owner() || null').value, true)
  assert.equal(run('choose ? nativeRoot : other').value, false)
})

test('a native factory can prove its receiver through ordinary array restores', () => {
  const inspectFactory = (saved: string, throughOwner = false, linkedUnwind = false) => {
    const checked = inspect(
      `export {};
      declare function schedule(callback: unknown): void;
      declare const config: { enabled: boolean };
      const stack = [];
      let index = -1;
      function push(holder, value) { index++; stack[index] = holder.current; holder.current = value; }
      function pop(holder) { if (index >= 0) { holder.current = stack[index]; stack[index] = null; index--; } }
      function Other() { this.marker = 1; }
      class Competing { create() { return {}; } }
      const cursor = { current: null };
      ${
        linkedUnwind
          ? `const context = { current: null };
           push(context, [42]);
           push(context, null);
           function restore(frame) {
             switch (frame.tag) {
               case 3: pop(cursor); break;
               case 5: pop(context); break;
             }
           }
           function resume(data) { for (let frame = data; frame != null; frame = frame.parent) restore(frame); }`
          : 'function resume(data) { void data.enabled; pop(cursor); }'
      }
      schedule(resume.bind(null, config));
      push(cursor, ${saved});
      ${throughOwner ? 'function owner(node) { return node.nodeType === 9 ? node : node.ownerDocument; }' : ''}
      ${throughOwner ? 'owner(cursor.current)' : 'cursor.current'}.create();`,
      '',
      {
        'native.d.ts': `interface NativeRoot {
          readonly nodeType: 9;
          /** @gea-host-fresh-ordinary-result */
          create(): object;
          /** @gea-host-fresh-ordinary-result */
          child(): { readonly marker: string; readonly nodeType: 1; readonly ownerDocument: NativeRoot };
        }
        declare const nativeRoot: NativeRoot;`
      }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            resultsInitiallyClosedPropertySurface: ['child'],
            resultProperties: { child: { nodeType: [1], ownerDocument: 'owning-singleton' } }
          }
        ]
      ])
    )
    const statement = checked.program.getSourceFile(entry('source-entry.ts'))!.statements.at(-1)
    assert.ok(statement && ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression))
    const call = statement.expression
    assert.ok(ts.isPropertyAccessExpression(call.expression))
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    assert.equal(session.valuesOf(call.expression.expression), null)
    return checked.ledger.capture(() => session.nativeFactoryAllocationOf(call))
  }
  const closed = inspectFactory('nativeRoot')
  assert.equal(closed.value, true)
  assert.ok(closed.requirements.some((requirement) => requirement.intrinsic === 'HostGlobal' && requirement.member === 'create'))
  const missing = inspectFactory('config.enabled ? nativeRoot : {}')
  assert.equal(missing.value, true)
  assert.ok(missing.requirements.some((requirement) => requirement.prototypeAbsentNames?.includes('create')))
  const nativeMissing = inspectFactory('config.enabled ? nativeRoot : nativeRoot.child()')
  assert.equal(nativeMissing.value, true)
  assert.ok(nativeMissing.requirements.some((requirement) => requirement.member === 'child' && requirement.hostAbsentMember === 'create'))
  const numeric = inspectFactory('config.enabled ? nativeRoot : 42')
  assert.equal(numeric.value, true)
  assert.ok(
    numeric.requirements.some((requirement) => requirement.intrinsic === 'Number' && requirement.prototypeAbsentNames?.includes('create'))
  )
  assert.equal(inspectFactory('config.enabled ? nativeRoot : { create() { return {}; } }').value, false)
  assert.equal(inspectFactory('config.enabled ? nativeRoot : new Other()').value, true)
  assert.equal(inspectFactory('config.enabled ? nativeRoot : new Competing()').value, false)
  assert.equal(inspectFactory('{ create() { return {}; } }').value, false)
  const fromOwner = inspectFactory('config.enabled ? nativeRoot : nativeRoot.child()', true)
  assert.equal(fromOwner.value, true)
  assert.ok(fromOwner.requirements.some((requirement) => requirement.hostResultMember === 'ownerDocument'))
  assert.equal(inspectFactory('config.enabled ? nativeRoot : { nodeType: 1, ownerDocument: new Competing() }', true).value, false)
  const fromLinkedUnwind = inspectFactory('config.enabled ? nativeRoot : nativeRoot.child()', true, true)
  assert.equal(fromLinkedUnwind.value, true)
  assert.ok(fromLinkedUnwind.requirements.some((requirement) => requirement.hostResultMember === 'ownerDocument'))
  assert.equal(inspectFactory('config.enabled ? nativeRoot : { nodeType: 1, ownerDocument: new Competing() }', true, true).value, false)
})

test('indirect stack unwinds only restore payloads that a subsequent push saved', () => {
  const canUseFactory = (extraPush: string) => {
    const checked = inspect(
      `export {};
      declare function schedule(callback: unknown): void;
      const stack = [];
      let index = -1;
      function push(holder, value) { index++; stack[index] = holder.current; holder.current = value; }
      function pop(holder) { if (index >= 0) { holder.current = stack[index]; stack[index] = null; index--; } }
      const recipient = { current: null };
      const donor = { current: nativeRoot };
      function resume() { pop(recipient); }
      push(donor, { create() { return {}; } });
      ${extraPush}
      schedule(resume.bind(null));
      recipient.current.create();`,
      '',
      {
        'native.d.ts': `interface NativeRoot {
          /** @gea-host-fresh-ordinary-result */
          create(): object;
        }
        declare const nativeRoot: NativeRoot;`
      }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([['nativeRoot', { declarationName: 'nativeRoot', declarationFileName: entry('native.d.ts') }]])
    )
    const statement = checked.program.getSourceFile(entry('source-entry.ts'))!.statements.at(-1)
    assert.ok(statement && ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression))
    const call = statement.expression
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.nativeFactoryAllocationOf(call)).value
  }
  assert.equal(canUseFactory(''), true)
  assert.equal(canUseFactory('push(donor, 42);'), false)
})

test('a private stack can enumerate saved values despite an open bound entry', () => {
  const inspectRestore = (effect: string) => {
    const checked = inspect(
      `export {};
      declare function schedule(callback: unknown): void;
      const config = { get enabled() { return true; } };
      const stack = [];
      let index = -1;
      function push(holder, value) { index++; stack[index] = holder.current; holder.current = value; }
      function pop(holder) { if (index >= 0) { holder.current = stack[index]; stack[index] = null; index--; } }
      const donor = { current: { saved: true } };
      const recipient = { current: null };
      function resume(data) { void data.enabled; pop(recipient); }
      push(donor, { unsaved: true });
      ${effect}
      schedule(resume.bind(null, config));
      void recipient.current;`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const statement = file.statements.at(-1)!
    assert.ok(ts.isExpressionStatement(statement) && ts.isVoidExpression(statement.expression))
    const result = statement.expression.expression
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.valuesOf(result)).value
  }
  const values = inspectRestore('')
  assert.ok(values?.some((value) => ts.isObjectLiteralExpression(value) && value.getText() === '{ saved: true }'))
  assert.ok(!values?.some((value) => ts.isObjectLiteralExpression(value) && value.getText() === '{ unsaved: true }'))
  assert.equal(inspectRestore('external(donor);'), null)
})

test('a copied own slot stays readable after a disjoint computed write', () => {
  const valuesOfCopy = (effect: string) => {
    const checked = inspect(
      `export {};
      declare const suffix: string;
      const marker = { alive: true };
      const record = Object.assign({}, { cache: marker });
      record["meta$" + suffix] = 1;
      ${effect}
      const result = record.cache;`,
      '',
      {}
    )
    const statement = checked.program.getSourceFile(entry('source-entry.ts'))!.statements.at(-1)
    assert.ok(statement && ts.isVariableStatement(statement))
    const result = statement.declarationList.declarations[0]!.initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.valuesOf(result)).value
  }
  assert.ok(valuesOfCopy('')?.some((value) => ts.isObjectLiteralExpression(value) && value.getText() === '{ alive: true }'))
  assert.equal(valuesOfCopy('Object.defineProperty(record, "cache", { get() { throw 0; } });'), null)
})

test('an aliased stock Array.isArray guard selects a branch only across complete matching origins', () => {
  const inspectGuard = (actuals: string, replacement = '') => {
    const checked = inspect(
      `export {};
      let isArray = Array.isArray;
      ${replacement}
      function dispatch(input) {
        if (isArray(input)) return input.length;
        return 0;
      }
      ${actuals}`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const guard = file.statements.find(ts.isFunctionDeclaration)?.body?.statements.find(ts.isIfStatement)
    assert.ok(guard)
    return checked.ledger.capture(
      () => sourceValueSessionOf(checked.checker, checked.flow).conditionTruthAt(guard.expression),
      () => true
    )
  }
  const records = inspectGuard('dispatch({key: 1}); dispatch({key: 2});')
  assert.equal(records.value, false)
  assert.ok(records.requirements.some(({ intrinsic, member }) => intrinsic === 'Array' && member === 'isArray'))
  assert.equal(inspectGuard('dispatch([1]); dispatch([]);').value, true)
  assert.equal(inspectGuard('dispatch({key: 1}); dispatch([1]);').value, null)
  assert.equal(inspectGuard('dispatch({key: 1});', 'isArray = (_input): _input is any[] => true;').value, null)
})

test('an aliased stock Array.isArray guard filters argument origins until the binding changes', () => {
  const inspectGuard = (guard: string, rebind: string) => {
    const checked = inspect(
      `export {};
      const isArray = ${guard};
      function inspectBinding(input) {
        if (isArray(input)) {
          ${rebind}
          const observed = input;
        }
      }
      function Plain() { this.key = 4; }
      inspectBinding([1]);
      inspectBinding({ key: 2 });
      inspectBinding(new Plain());
      inspectBinding(new Set());`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const body = file.statements.find(ts.isFunctionDeclaration)?.body
    const branch = body?.statements.find(ts.isIfStatement)?.thenStatement
    assert.ok(branch && ts.isBlock(branch))
    const statement = branch.statements.at(-1)
    assert.ok(statement && ts.isVariableStatement(statement))
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    const observed = statement.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => session.valuesOf(observed))
  }
  const guarded = inspectGuard('Array.isArray', '')
  assert.deepEqual(
    guarded.value?.map((source) => source.getText()),
    ['[1]']
  )
  assert.ok(guarded.requirements.some((requirement) => requirement.intrinsic === 'Array' && requirement.member === 'isArray'))
  assert.deepEqual(
    inspectGuard('Array.isArray', 'input = { key: 3 };').value?.map((source) => source.getText()),
    ['{ key: 3 }']
  )
  assert.ok(inspectGuard('(_value) => true', '').value?.some(ts.isObjectLiteralExpression))
})

test('a relational property guard drops only records whose operand is absent', () => {
  const checked = inspect(
    `export {};
    declare const index: number;
    function inspectBinding(input) {
      if (input !== null && index < input.length) {
        const observed = input;
      }
    }
    inspectBinding({ key: 2 });
    inspectBinding({ length: 1 });`,
    '',
    {}
  )
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const branch = file.statements.find(ts.isFunctionDeclaration)?.body?.statements.find(ts.isIfStatement)?.thenStatement
  assert.ok(branch && ts.isBlock(branch))
  const statement = branch.statements[0]
  assert.ok(statement && ts.isVariableStatement(statement))
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const observed = statement.declarationList.declarations[0]!.initializer!
  const proof = checked.ledger.capture(() => session.valuesOf(observed))
  assert.deepEqual(
    proof.value?.map((source) => source.getText()),
    ['{ length: 1 }']
  )
  assert.ok(proof.requirements.some((requirement) => requirement.prototypeAbsentNames?.includes('length')))
})

test('a closed source receiver carries the stores of a private prefixed key', () => {
  const valuesOfSlot = (effect: string, allocation = '{}') => {
    const checked = inspect(
      `export {};
      declare const suffix: string;
      const key = '__private$' + suffix;
      class RecordShape { field = 0; }
      const record = ${allocation};
      function store(root) { root[key] = { count: 1 }; }
      function read(root) { return root[key]; }
      store(record);
      ${effect}
      const observed = read(record);`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const result = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.valuesOf(result)).value
  }
  for (const allocation of ['{}', 'new RecordShape()', '(() => {}).bind(null)']) {
    const values = valuesOfSlot('', allocation)
    assert.ok(
      values?.some((value) => ts.isObjectLiteralExpression(value) && value.getText() === '{ count: 1 }'),
      allocation
    )
  }
  assert.equal(valuesOfSlot('Object.defineProperty(record, key, { get() { throw 0; } });'), null)
})

test('a native node remains closed through reads and writes of its private indexed slot', () => {
  const inspectUses = (effect: string) => {
    const checked = inspect(
      `export {};
      const key = '__private$' + suffix;
      const node = nativeRoot.make();
      function store(target) { target[key] = { count: 1 }; }
      function read(target) { return target[key]; }
      store(node);
      const observed = read(node);
      ${effect}`,
      '',
      {
        'native.d.ts': `interface NativeNode { readonly tag: string }
        interface NativeRoot {
          /** @gea-host-fresh-ordinary-result */
          make(): NativeNode;
        }
        declare const nativeRoot: NativeRoot;
        declare const suffix: string;`
      }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            sourceOwnsPropertySidecar: true,
            resultsInitiallyClosedPropertySurface: ['make']
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const node = file.statements.filter(ts.isVariableStatement)[1]!.declarationList.declarations[0]!.initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.closedValuesOf(node))
  }
  const proof = inspectUses('')
  assert.deepEqual(
    proof.value?.map((source) => source.getText()),
    ['nativeRoot.make()']
  )
  assert.ok(proof.requirements.some((requirement) => requirement.member === 'make' && requirement.hostDataPrefix === '__private$'))
  assert.equal(inspectUses('Object.defineProperty(node, key, { get() { throw 0; } });').value, null)
})

test('a nullish indexed read has no normal value even when its key is open', () => {
  const checked = inspect(
    `export {};
    declare function key(): string;
    function read(root) { return root[key()]; }
    const direct = null[key()];
    const indirect = read(null);`,
    '',
    {}
  )
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  for (const statement of file.statements.filter(ts.isVariableStatement)) {
    const expression = statement.declarationList.declarations[0]!.initializer!
    assert.deepEqual(checked.ledger.capture(() => session.valuesOf(expression)).value, [], expression.getText())
  }
})

test('a default function prototype can stay in a local property test', () => {
  const inspectPrototype = (setup: string, escape: string) => {
    const checked = inspect(
      `export {};
      function Plain() {}
      ${setup}
      function hasMarker(fn) {
        fn = fn.prototype;
        ${escape}
        return !(!fn || !fn.marker);
      }
      hasMarker(Plain);`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const declaration = file.statements.filter(ts.isFunctionDeclaration).at(-1)!
    const store = declaration.body!.statements[0]!
    assert.ok(ts.isExpressionStatement(store) && ts.isBinaryExpression(store.expression))
    const prototype = store.expression.right
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.valuesOf(prototype))
  }
  const result = inspectPrototype('', '')
  assert.deepEqual(
    result.value?.map((source) => source.getText()),
    ['fn.prototype']
  )
  assert.ok(result.requirements.some((requirement) => requirement.prototypeAbsentNames?.includes('marker')))
  assert.equal(inspectPrototype('Object.defineProperty(Plain.prototype, "marker", { get() { throw 0; } });', '').value, null)
  assert.equal(inspectPrototype('', 'external(fn);').value, null)
})

test('a same-frame immutable prototype snapshot retains a readonly observation', () => {
  const check = (before: string, value: string, observe: string) => {
    const checked = inspect(
      `export {};
        function Candidate() {}
        function inspect(candidate) {
          let prototype = candidate.prototype;
          ${observe}
        }
        ${before}
        inspect(${value});`,
      ''
    )
    const access = checked.flow.propertyAccesses.find((site) => site.getText() === 'candidate.prototype')
    assert.ok(access)
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).valuesOf(access)).value
  }
  const readonly = 'return !!(prototype && prototype.marker);'
  const ordinary = check('', 'Candidate', readonly)
  assert.deepEqual(
    ordinary?.map((root) => root.getText()),
    ['candidate.prototype']
  )
  const replaced = check('Candidate.prototype = {marker: true};', 'Candidate', readonly)
  assert.notDeepEqual(
    replaced?.map((root) => root.getText()),
    ['candidate.prototype']
  )
  const captured = check('', 'Candidate', 'return (() => !!prototype.marker)();')
  assert.equal(captured, null)
  const rebound = check('', 'Candidate', 'prototype = {marker: true}; return !!prototype.marker;')
  assert.equal(rebound, null)
  const proxied = check('const proxy = new Proxy(Candidate, {get() { return {marker: true}; }});', 'proxy', readonly)
  assert.notDeepEqual(
    proxied?.map((root) => root.getText()),
    ['candidate.prototype']
  )
})

test('a prototype read during closed module initialization retains its ordinary origin', () => {
  const inspectPrototypeCopy = (effect: string) => {
    const checked = inspect(
      `export {};
      const symbol = Symbol.for('record');
      const copy = Object.assign;
      function Base() {}
      Base.prototype.marker = {};
      Base.prototype.method = function () {};
      function Bridge() {}
      Bridge.prototype = Base.prototype;
      function Derived() {}
      const target = (Derived.prototype = new Bridge());
      target.constructor = Derived;
      ${effect}
      copy(target, Base.prototype);`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const statement = file.statements.at(-1)!
    assert.ok(ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression))
    const prototype = statement.expression.arguments[1]!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.valuesOf(prototype))
  }
  const proof = inspectPrototypeCopy('')
  assert.deepEqual(
    proof.value?.map((source) => source.getText()),
    ['Base.prototype']
  )
  assert.ok(proof.requirements.some((requirement) => requirement.intrinsic === 'Object' && requirement.member === 'assign'))
  assert.equal(inspectPrototypeCopy('external(Base);').value, null)
  assert.equal(inspectPrototypeCopy('Base.prototype = unknownHost;').value, null)
})

test('an ordinary data store through a callable alias retains its payload', () => {
  const inspectSlot = (effect: string) => {
    const checked = inspect(
      `export {};
      function Callable() {}
      function store(target, payload) { target.data = payload; }
      function read(target) { return target.data; }
      ${effect}
      store(Callable, { marker: 1 });
      const observed = read(Callable);`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const result = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.valuesOf(result))
  }
  const proof = inspectSlot('')
  assert.ok(proof.value?.some((value) => ts.isObjectLiteralExpression(value) && value.getText() === '{ marker: 1 }'))
  assert.ok(
    proof.requirements.some((requirement) => requirement.intrinsic === 'Function' && requirement.prototypeAbsentNames?.includes('data'))
  )
  assert.equal(inspectSlot('Object.defineProperty(Callable, "data", { get() { throw 0; } });').value, null)
})

test('a stock Set follows inserted values to both forEach entry parameters', () => {
  const inspectSet = (observer: string) => {
    const checked = inspect(
      `export {};
      const entries = new Set();
      const payload = { marker: 1 };
      entries.add(payload);
      entries.forEach((value, key) => { ${observer} });`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const initializer = file.statements.filter(ts.isVariableStatement)[1]!.declarationList.declarations[0]!.initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.closedValuesOf(initializer))
  }
  const proof = inspectSet('void value.marker; void key.marker;')
  assert.deepEqual(
    proof.value?.map((source) => source.getText()),
    ['{ marker: 1 }']
  )
  assert.ok(proof.requirements.some((requirement) => requirement.intrinsic === 'Set' && requirement.prototypeKeys?.names?.includes('add')))
  assert.equal(inspectSet('external(key);').value, null)
})

test('a stock Set callback reads constructor entries and later insertions', () => {
  const checked = inspect(
    `export {};
    const collection = new Set([{ initial: 1 }]);
    collection.add({ inserted: 1 });
    declare const enabled: boolean;
    const receiver = enabled ? collection : { absent: true };
    receiver.forEach((value, key) => { void value; void key; });`,
    '',
    {}
  )
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const callbackSite = file.statements.at(-1)!
  assert.ok(ts.isExpressionStatement(callbackSite) && ts.isCallExpression(callbackSite.expression))
  const callback = callbackSite.expression.arguments[0]!
  assert.ok(ts.isArrowFunction(callback) && ts.isBlock(callback.body))
  for (const mention of callback.body.statements) {
    assert.ok(ts.isExpressionStatement(mention) && ts.isVoidExpression(mention.expression))
    const read = mention.expression.expression
    const proof = checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).valuesOf(read))
    assert.deepEqual(proof.value?.map((source) => source.getText()).sort(), ['{ initial: 1 }', '{ inserted: 1 }'])
  }
})

test('an own method call only publishes the receiver through that receiver’s method', () => {
  const checked = inspect(
    `export {};
    const safe = { invoke() {} };
    const publishing = { invoke() { external(this); } };
    function run(receiver) { receiver.invoke(); }
    run(safe);
    run(publishing);`,
    '',
    {}
  )
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const [safe, publishing] = file.statements
    .filter(ts.isVariableStatement)
    .map((statement) => statement.declarationList.declarations[0]!.initializer!)
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  assert.deepEqual(
    checked.ledger.capture(() => session.closedValuesOf(safe!)).value?.map((source) => source.getText()),
    ['{ invoke() {} }']
  )
  assert.equal(checked.ledger.capture(() => session.closedValuesOf(publishing!)).value, null)
})

test('an indirect bound call offsets the invocation argument by its captured prefix', () => {
  const inspectBound = (effect: string) => {
    const checked = inspect(
      `export {};
      function callback(prefix, payload) { ${effect} }
      const bound = callback.bind(null, 0);
      const value = { marker: 1 };
      function invoke(fn, arg) { fn(arg); }
      function invokeStored(calls, arg) { (0, calls[0])(arg); }
      invoke(bound, value);
      invokeStored([bound], value);`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const value = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(value))
  }
  assert.deepEqual(
    inspectBound('external(prefix); void payload.marker;').value?.map((source) => source.getText()),
    ['{ marker: 1 }']
  )
  assert.equal(inspectBound('external(payload);').value, null)
})

test('a stock bound function can own an ordinary mutable data field', () => {
  const checked = inspect(
    `export {};
    function original() {}
    const bound = original.bind(null);
    const payload = { marker: 1 };
    bound.saved = payload;
    const read = bound.saved;`,
    '',
    {}
  )
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const read = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
  const proof = checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).valuesOf(read))
  assert.ok(proof.value?.some((source) => ts.isObjectLiteralExpression(source) && source.getText() === '{ marker: 1 }'))
  assert.ok(
    proof.requirements.some((requirement) => requirement.intrinsic === 'Function' && requirement.prototypeAbsentNames?.includes('saved'))
  )
})

test('calling an absent Error member does not publish its receiver', () => {
  const inspectError = (effect: string) => {
    const checked = inspect(
      `export {};
      const payload = Error('original');
      function run(thenable) { thenable.then(() => {}, () => {}); }
      ${effect}
      run(payload);`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const initializer = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(initializer))
  }
  const proof = inspectError('')
  assert.deepEqual(
    proof.value?.map((source) => source.getText()),
    ["Error('original')"]
  )
  assert.ok(
    proof.requirements.some((requirement) => requirement.intrinsic === 'Error' && requirement.prototypeAbsentNames?.includes('then'))
  )
  assert.equal(inspectError('payload.then = function () { external(this); };').value, null)
})

test('copying numeric array entries preserves absence of a named method', () => {
  const inspectCopy = (effect: string) => {
    const checked = inspect(
      `export {};
      const source = [];
      source.push(1);
      ${effect}
      const payload = Object.assign({}, source);
      function run(thenable) { thenable.then(() => {}, () => {}); }
      run(payload);`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const initializer = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(initializer))
  }
  assert.deepEqual(
    inspectCopy('').value?.map((source) => source.getText()),
    ['{}']
  )
  assert.equal(inspectCopy('source.then = function () { external(this); };').value, null)
})

test('a function-member guard excludes data without the tested member', () => {
  const inspectGuard = (field: string, branch: string) => {
    const checked = inspect(
      `export {};
      const payload = { ${field} };
      function publish(value) { external(value); }
      function run(candidate) { ${branch} }
      run(payload);`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const initializer = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(initializer))
  }
  for (const branch of [
    `if (typeof candidate.then === 'function') publish(candidate);`,
    `'function' === typeof candidate.then && publish(candidate);`
  ]) {
    assert.deepEqual(
      inspectGuard('count: 1', branch).value?.map((source) => source.getText()),
      ['{ count: 1 }']
    )
    assert.equal(inspectGuard('then() {}', branch).value, null)
  }
})

test('a copy preserves stock own-key and iterator observations', () => {
  const inspectCopy = (donor: string, use: string) => {
    const checked = inspect(
      `export {};
      const payload = Object.assign({}, ${donor});
      const iterator = Symbol.iterator;
      ${use}`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const initializer = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(initializer))
  }
  assert.deepEqual(
    inspectCopy('{ count: 1 }', "payload.hasOwnProperty('count');").value?.map((source) => source.getText()),
    ['{}']
  )
  assert.equal(inspectCopy('{ hasOwnProperty() { external(this); } }', "payload.hasOwnProperty('count');").value, null)
  assert.deepEqual(
    inspectCopy('{ count: 1 }', 'void payload[iterator];').value?.map((source) => source.getText()),
    ['{}']
  )
  assert.equal(inspectCopy('{ [Symbol.iterator]() { external(this); } }', 'payload[iterator]();').value, null)
})

test('stock Array.isArray excludes arrays from its fallback paths', () => {
  const inspectFallback = (source: string, body: string) => {
    const checked = inspect(
      `export {};
      const isArray = Array.isArray;
      const payload = ${source};
      function run(candidate) { ${body} }
      run(payload);`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const initializer = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(initializer))
  }
  for (const body of ['isArray(candidate) || external(candidate);', 'if (isArray(candidate)) return; external(candidate);']) {
    assert.deepEqual(
      inspectFallback('[1]', body).value?.map((source) => source.getText()),
      ['[1]']
    )
    assert.equal(inspectFallback('{ count: 1 }', body).value, null)
  }
})

test('stock collection membership and deletion do not publish their key', () => {
  const inspectMembership = (method: string, effect: string) => {
    const checked = inspect(
      `export {};
      const payload = { count: 1 };
      const store = new Set();
      ${effect}
      store.${method}(payload);`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const initializer = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(initializer))
  }
  for (const method of ['has', 'delete']) {
    const proof = inspectMembership(method, '')
    assert.deepEqual(
      proof.value?.map((source) => source.getText()),
      ['{ count: 1 }']
    )
    assert.ok(
      proof.requirements.some((requirement) => requirement.intrinsic === 'Set' && requirement.prototypeKeys?.names?.includes(method))
    )
    assert.equal(inspectMembership(method, `store.${method} = function (key) { external(key); };`).value, null)
  }
})

test('a stock Map and WeakMap selection keeps lookup keys private', () => {
  const inspectMap = (constructor: string, after: string) => {
    const checked = inspect(
      `export {};
      declare const enabled: boolean;
      const Collection = ${constructor};
      const payload = { count: 1 };
      const store = new Collection();
      store.set(payload, { fetched: 1 });
      const result = store.get(payload);
      ${after}`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const declarations = file.statements.filter(ts.isVariableStatement)
    const binding = declarations[2]!.declarationList.declarations[0]!.initializer!
    const result = declarations.at(-1)!.declarationList.declarations[0]!.initializer!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return {
      key: checked.ledger.capture(() => session.closedValuesOf(binding)),
      fetched: checked.ledger.capture(() => session.valuesOf(result))
    }
  }
  const proof = inspectMap('enabled ? Map : WeakMap', '')
  assert.deepEqual(
    proof.key.value?.map((source) => source.getText()),
    ['{ count: 1 }']
  )
  assert.ok(proof.fetched.value?.some((source) => ts.isObjectLiteralExpression(source) && source.getText() === '{ fetched: 1 }'))
  assert.ok(proof.fetched.value?.some(ts.isVoidExpression))
  for (const intrinsic of ['Map', 'WeakMap'])
    assert.ok(
      proof.key.requirements.some((requirement) => requirement.intrinsic === intrinsic && requirement.prototypeKeys?.names?.includes('get'))
    )
  assert.equal(inspectMap('Map', 'store.forEach((value, key) => external(key));').key.value, null)
})

test('an ordinary copy does not escape through an enumerated data read', () => {
  const inspectRead = (donor: string) => {
    const checked = inspect(
      `export {};
      const payload = Object.assign({}, ${donor});
      for (const key in external()) { const value = payload[key]; }`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const initializer = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(initializer))
  }
  assert.deepEqual(
    inspectRead('{ count: 1 }').value?.map((source) => source.getText()),
    ['{}']
  )
  assert.equal(inspectRead('{ ["__proto__"]: { get value() { external(this); } } }').value, null)
})

test('following one stored key does not require the entire runtime enumeration', () => {
  const inspectRead = (source: string) => {
    const checked = inspect(
      `export {};
      declare const count: number;
      const payload = { marker: 1 };
      const holder = { saved: payload };
      function run(input) {
        const names = Object.keys(input);
        for (let i = 0; i < names.length; i++) {
          const key = names[i];
          external(holder[key]);
        }
      }
      run(${source});`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const initializer = file.statements.filter(ts.isVariableStatement)[1]!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(initializer))
  }
  assert.deepEqual(
    inspectRead('Array(count)').value?.map((source) => source.getText()),
    ['{ marker: 1 }']
  )
  assert.equal(inspectRead('{ saved: 0 }').value, null)
})

test('an array comparison can use a length changed by append', () => {
  const checked = inspect('export {}; const items = []; items.push(1); let index = 0; void (index < items.length);', '', {})
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const statement = file.statements.at(-1)!
  assert.ok(ts.isExpressionStatement(statement) && ts.isVoidExpression(statement.expression))
  const comparison = statement.expression.expression
  assert.ok(ts.isParenthesizedExpression(comparison) && ts.isBinaryExpression(comparison.expression))
  const read = comparison.expression.right
  const proof = checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).valuesOf(read))
  assert.deepEqual(
    proof.value?.map((source) => source.getText()),
    ['items.length']
  )
})

test('a runtime-sized stock array keeps values written through its numeric indices', () => {
  const checked = inspect(
    `export {};
    const count = 3;
    const items = Array(count);
    const payload = { marker: 1 };
    for (let i = 0; i < count; i++) items[i] = payload;
    const fetched = items[0];
    const absent = items.fallback;`,
    '',
    {}
  )
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const declarations = file.statements.filter(ts.isVariableStatement)
  const fetched = declarations.at(-2)!.declarationList.declarations[0]!.initializer!
  const absent = declarations.at(-1)!.declarationList.declarations[0]!.initializer!
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const proof = checked.ledger.capture(() => session.valuesOf(fetched))
  assert.ok(proof.value?.some((source) => ts.isObjectLiteralExpression(source) && source.getText() === '{ marker: 1 }'))
  assert.ok(proof.requirements.some((requirement) => requirement.intrinsic === 'Array' && requirement.prototypeKeys?.numeric))
  const missing = checked.ledger.capture(() => session.valuesOf(absent))
  assert.deepEqual(
    missing.value?.map((value) => value.kind),
    [ts.SyntaxKind.VoidExpression]
  )
  assert.ok(
    missing.requirements.some((requirement) => requirement.intrinsic === 'Array' && requirement.prototypeAbsentNames?.includes('fallback'))
  )
})

test('an entry typeof guard excludes the result of runtime string concatenation', () => {
  const checked = inspect(
    `export {};
    function run(input) {
      if ('object' !== typeof input || input === null) return;
      return input;
    }
    let value = 1;
    value = 2;
    run('' + value);
    run({ count: 1 });`,
    '',
    {}
  )
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const owner = file.statements.find(ts.isFunctionDeclaration)!
  const returned = owner.body!.statements.at(-1)!
  assert.ok(ts.isReturnStatement(returned) && returned.expression)
  const proof = checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).valuesOf(returned.expression!))
  assert.deepEqual(
    proof.value?.map((source) => source.getText()),
    ['{ count: 1 }']
  )
})

test('numeric operations on an ordinary literal do not publish it', () => {
  const inspectNumeric = (field: string) => {
    const checked = inspect(
      `export {}; const payload = { ${field} }; let bits = 1; bits |= payload; void (1 & payload); void ('' + payload);`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const initializer = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(initializer))
  }
  assert.deepEqual(
    inspectNumeric('count: 1').value?.map((source) => source.getText()),
    ['{ count: 1 }']
  )
  assert.equal(inspectNumeric('valueOf() { external(this); return 0; }').value, null)
})

test('coercion distinguishes a non-returning copy source from an opaque source', () => {
  const inspectSource = (definition: string) => {
    const checked = inspect(
      `export {}; ${definition}
      const payload = Object.assign({}, source());
      void (1 & payload);`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const initializer = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(initializer))
  }
  assert.deepEqual(
    inspectSource(`function source() { throw Error('stop'); }`).value?.map((source) => source.getText()),
    ['{}']
  )
  assert.equal(inspectSource('declare function source(): any;').value, null)
})

test('an invocation with a closed empty callee does not publish its argument', () => {
  const inspectInvoke = (definition: string) => {
    const checked = inspect(
      `export {}; ${definition}
      const payload = { marker: 1 };
      function invoke(fn, value) { fn(value); }
      invoke(source(), payload);`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const initializer = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(initializer))
  }
  assert.deepEqual(
    inspectInvoke(`function source() { throw Error('stop'); }`).value?.map((source) => source.getText()),
    ['{ marker: 1 }']
  )
  assert.deepEqual(
    inspectInvoke(`function source() { return {}; }`).value?.map((source) => source.getText()),
    ['{ marker: 1 }']
  )
  assert.equal(inspectInvoke('declare function source(): any;').value, null)
})

test('a closed non-returning store receiver cannot publish its right-hand side', () => {
  const inspectStore = (definition: string) => {
    const checked = inspect(
      `export {}; ${definition}
      const payload = { marker: 1 };
      source().saved = payload;`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const initializer = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(initializer))
  }
  assert.deepEqual(
    inspectStore(`function source() { throw Error('stop'); }`).value?.map((source) => source.getText()),
    ['{ marker: 1 }']
  )
  assert.equal(inspectStore('declare function source(): any;').value, null)
})

test('an ordinary copy remains an own data store receiver', () => {
  const inspectStore = (donor: string) => {
    const checked = inspect(
      `export {};
      const target = Object.assign({}, ${donor});
      const payload = { marker: 1 };
      target.queue = payload;
      void target.queue.marker;`,
      '',
      {}
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const initializer = file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(initializer))
  }
  assert.deepEqual(
    inspectStore('{ initial: 0 }').value?.map((source) => source.getText()),
    ['{ marker: 1 }']
  )
  assert.equal(inspectStore('{ ["__proto__"]: { set queue(value) { external(value); } } }').value, null)
})

test('a native timer alias supplies its numeric result without proving callback closure', () => {
  const checked = inspect(
    `export {};
     const schedule = typeof nativeTimer === 'function' ? nativeTimer : void 0
     const callback = () => {}
     const handle = schedule(callback, 0)`,
    '',
    {
      'native.d.ts': `export {}; declare global {
        function nativeTimer(callback: () => void, delay: number): number
      }`
    }
  )
  const configured = { declarationName: 'nativeTimer', declarationFileName: entry('native.d.ts') }
  attachSourceNativeGlobals(checked.flow, new Map([['nativeTimer', configured]]))
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const declarations = file.statements.filter(ts.isVariableStatement).flatMap((statement) => statement.declarationList.declarations)
  const handle = declarations.find((declaration) => declaration.name.getText() === 'handle')!.initializer!
  const callback = declarations.find((declaration) => declaration.name.getText() === 'callback')!.initializer!
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const proof = checked.ledger.capture(() => session.valuesOf(handle))
  assert.equal(proof.value?.[0] === handle, true)
  assert.ok(proof.requirements.some((requirement) => requirement.hostGlobalBinding === configured))
  assert.equal(checked.ledger.capture(() => session.closedValuesOf(callback)).value, null)
  const identities = createIdentityTable(checked.program, checked.checker)
  const timer = checked.checker.resolveName('nativeTimer', file, ts.SymbolFlags.Value, false)!
  const binding = identities.symbolValueDeclarationId(timer, file)!
  const globalHostMutationTaint = new HostMutationTaint()
  globalHostMutationTaint.taintBinding(binding)
  assert.ok(
    failedIntrinsicProtocolRequirements({ checker: checked.checker, identities, globalHostMutationTaint }, proof.requirements).length
  )
})

test('a native allocation can refuse a missing push without publishing its argument', () => {
  const check = (tag: string, write = '') => {
    const checked = inspect(
      `export {}; declare const choose: boolean
       const native = nativeRoot.allocate()
       ${write}
       const receiver = choose ? [] : native
       const item = { data: 1 }
       receiver.push(item)`,
      '',
      {
        'native.d.ts': `export {}; interface NativeRoot {
          /**
           * @gea-host-fresh-ordinary-result
           * ${tag}
           */
          allocate(): any
        }
        declare global { const nativeRoot: NativeRoot }`
      }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([['nativeRoot', { declarationName: 'nativeRoot', declarationFileName: entry('native.d.ts') }]])
    )
    const item = checked.program
      .getSourceFile(entry('source-entry.ts'))!
      .statements.filter(ts.isVariableStatement)
      .flatMap((statement) => statement.declarationList.declarations)
      .find((declaration) => declaration.name.getText() === 'item')!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(item))
  }
  const absent = '@gea-host-fresh-result-absent-property push'
  const proof = check(absent)
  assert.equal(proof.value?.length, 1)
  assert.ok(proof.requirements.some((requirement) => requirement.intrinsic === 'HostGlobal' && requirement.member === 'allocate'))
  assert.equal(check('').value, null)
  assert.equal(check(absent, 'native.push = value => expose(value)').value, null)
})

test('named ESM imports introduce storage at an exact CommonJS publication', () => {
  const named = 'import { answer as read } from "./named-library.js"; read();'
  const publication = (consumer: string, source: string) => {
    const checked = inspect(consumer, '', { 'named-library.js': source })
    const statement = checked.program.getSourceFile(entry('named-library.js'))!.statements[0]
    assert.ok(statement && ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression))
    return checked.records.namedImportPublicationOf(statement.expression)
  }
  const source = 'exports.answer = function () { return 42; };'
  assert.equal(publication(named, source)?.declaration.getText(), 'exports.answer')
  assert.equal(publication(named, source + ' exports.answer = () => 99;'), null)
  assert.equal(publication(named, source + ' module.exports = {};'), null)
  assert.equal(publication(named + ' import * as all from "./named-library.js"; Object.keys(all);', source), null)
  assert.equal(publication(named + ' const all = require("./named-library.js"); Object.keys(all);', source), null)
  assert.equal(publication(named, source + ' require("./source-entry");'), null)
})

test('named CommonJS imports follow exact stable callable export assignments', () => {
  const check = (source: string, secondName = 'second', accepts = true) => {
    const checked = inspect(
      `import { first as a, ${secondName} as b } from "./named-library.js"; a(1); b(2);`,
      '',
      { 'named-library.js': source },
      () => accepts,
      true
    )
    checked.records.attachToFlow(checked.flow)
    const sourceFile = checked.program.getSourceFile(entry('named-library.js'))!
    const calls = checked.program
      .getSourceFile(entry('source-entry.ts'))!
      .statements.filter(ts.isExpressionStatement)
      .map((statement) => statement.expression)
      .filter(ts.isCallExpression)
    const stores = sourceFile.statements
      .filter(ts.isExpressionStatement)
      .map((statement) => statement.expression)
      .filter(ts.isBinaryExpression)
      .filter((assignment) => assignment.left.getText().startsWith('exports.'))
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return {
      readers: calls.map((call) => sourceCommonJsExportValueOf(checked.flow, call.expression)?.getText() ?? null),
      publications: stores.map((store) => checked.records.namedImportPublicationOf(store)?.declaration.getText() ?? null),
      assignments: stores.map((store) => sourceCommonJsExportUsesOf(checked.flow, store)?.map((use) => use.getText())),
      targets: calls.map((call) =>
        checked.ledger.capture(() => session.invocationTargetsOf(call)).value?.map((declaration) => declaration.name?.getText())
      )
    }
  }
  const source = 'function run(value) { return value; } exports.first = run; exports.second = run;'
  assert.deepEqual(check(source), {
    readers: ['run', 'run'],
    publications: [null, null],
    assignments: [['a'], ['b']],
    targets: [['run'], ['run']]
  })
  assert.deepEqual(check(source, 'missing').readers, [null, null])
  assert.deepEqual(check(source + ' run = function () {};').readers, [null, null])
  assert.deepEqual(check(source + ' exports.second = function () {};').readers, [null, null])
  assert.deepEqual(check(source, 'second', false).readers, [null, null])
})

test('named CommonJS import receipts validate prototype absence at the original wrapper stores', () => {
  const check = (variation: 'late' | 'early' | 'reassigned' | 'accessor' | 'cycle') => {
    const checked = inspect(
      'import { run } from "./named-library.js"; run("button");',
      '',
      {
        'named-library.js': `"use strict";
          ${variation === 'early' ? 'unknownEffect();' : ''}
          ${variation === 'cycle' ? 'require("./source-entry");' : ''}
          ${
            variation === 'accessor'
              ? 'Object.defineProperty(exports, "run", { get() { return unknownEffect; } });'
              : 'exports.run = function (value) { return value; };'
          }
          exports.version = 1;
          ${variation === 'reassigned' ? 'exports.run = unknownEffect;' : ''}
        `,
        'unknown.d.ts': 'declare function unknownEffect(): any;'
      },
      undefined,
      true,
      true
    )
    checked.records.attachToFlow(checked.flow)
    const { checker, flow, program } = checked
    const importer = program.getSourceFile(entry('source-entry.ts'))!
    const producer = program.getSourceFile(entry('named-library.js'))!
    const call = importer.statements
      .filter(ts.isExpressionStatement)
      .map((statement) => statement.expression)
      .find(ts.isCallExpression)!
    const requirement = sourceCommonJsExportRequirementOf(flow, call.expression)
    if (!requirement) return 'unproven'
    assert.ok(requirement.commonJsOwnStore)
    assert.equal(requirement.commonJsOwnStore.statements.length, 2)
    const effect =
      variation === 'early'
        ? producer.statements
            .filter(ts.isExpressionStatement)
            .map((statement) => statement.expression)
            .find(ts.isCallExpression)!
        : call
    const identities = createIdentityTable(program, checker)
    const object = checker.resolveName('Object', call, ts.SymbolFlags.Value, false)!
    const prototype = checker.getTypeOfSymbolAtLocation(object, call).getProperty('prototype')!
    const taint = new HostMutationTaint()
    taint.taintArgumentWildcard(identities.symbolDeclarationId(prototype)!, effect)
    const failures = intrinsicProtocolValidator({
      checker,
      identities,
      globalHostMutationTaint: taint,
      isStandardLibraryDeclaration: (declaration) => program.isSourceFileDefaultLibrary(declaration.getSourceFile())
    })
    return failures([requirement]).length === 0 ? 'admitted' : 'refused'
  }
  assert.equal(check('late'), 'admitted')
  assert.equal(check('early'), 'refused')
  assert.equal(check('reassigned'), 'unproven')
  assert.equal(check('accessor'), 'unproven')
  assert.equal(check('cycle'), 'unproven')
})

test('a named CommonJS import authenticates its source frame for argument effects', () => {
  const check = (source: string) => {
    const checked = inspect(
      'import { run as invoke } from "./named-library.js"; invoke("button"); declare const key: string; Date[key] = 0;',
      '',
      { 'named-library.js': source, 'unknown.d.ts': 'declare function external(value: unknown): unknown;' },
      undefined,
      true
    )
    checked.records.attachToFlow(checked.flow)
    const { checker, flow, program } = checked
    const file = program.getSourceFile(entry('source-entry.ts'))!
    const call = file.statements
      .filter(ts.isExpressionStatement)
      .map((statement) => statement.expression)
      .find(ts.isCallExpression)!
    const authority = closedCallableAuthorityOf(
      checker,
      flow,
      (value) => checker.getTypeAtLocation(value),
      () => undefined
    )
    const { value: fact } = checked.ledger.capture(() => authority.invocationFactOf(call))
    const identities = createIdentityTable(program, checker)
    const files = program.getSourceFiles().filter((file) => !file.isDeclarationFile)
    const taint = censusGlobalHostMutations(
      checker,
      identities,
      files,
      censusUnresolvableNames(checker, files),
      new Set(),
      flow,
      wholeProgram
    )
    const object = checker.resolveName('Object', call, ts.SymbolFlags.Value, false)!
    const prototype = checker.getTypeOfSymbolAtLocation(object, call).getProperty('prototype')!
    const id = identities.symbolDeclarationId(prototype)!
    return {
      joint: fact !== null && sourceInvocationFactHasJointTargets(flow, fact),
      exposed: taint.objectWildcardSitesOf(id)?.has(call) === true
    }
  }
  const immutable = '"use strict"; exports.run = function (value) { return value; };'
  assert.deepEqual(check(immutable), { joint: true, exposed: false })
  for (const source of [
    immutable + ' exports.run = external;',
    '"use strict"; Object.defineProperty(exports, "run", { get() { return external; } });',
    '"use strict"; exports.run = external("callback");'
  ])
    assert.deepEqual(check(source), { joint: false, exposed: true })
})

test('a member call on a named import factory result uses its installed prototype body', () => {
  const check = (replacement: string, returned = 'new Root(state)') => {
    const source = `"use strict";
      function Root(state) { this.state = state; }
      function Peer(state) { this.state = state; }
      Peer.prototype.render = Root.prototype.render = function (children) { this.state.children = children; };
      ${replacement}
      exports.createRoot = function () { const state = { children: null }; return ${returned}; };
      exports.createPeer = function () { return new Peer({ children: null }); };
    `
    const checked = inspect(
      'import {createRoot} from "./factory.js"; createRoot().render({children: [1]}); declare const key: string; Date[key] = 0;',
      '',
      {
        'factory.js': constructorFunctionClassSourceTransform({ fileName: 'factory.js', text: source }) ?? source,
        'unknown.d.ts': 'declare function external(value: unknown): any; declare function choice(): boolean;'
      },
      undefined,
      true
    )
    checked.records.attachToFlow(checked.flow)
    const { checker, flow, program } = checked
    const file = program.getSourceFile(entry('source-entry.ts'))!
    const call = file.statements
      .filter(ts.isExpressionStatement)
      .map((statement) => statement.expression)
      .find(ts.isCallExpression)!
    const authority = closedCallableAuthorityOf(
      checker,
      flow,
      (value) => checker.getTypeAtLocation(value),
      () => undefined
    )
    const { value: fact } = checked.ledger.capture(() => authority.invocationFactOf(call))
    const identities = createIdentityTable(program, checker)
    const files = program.getSourceFiles().filter((file) => !file.isDeclarationFile)
    const taint = censusGlobalHostMutations(
      checker,
      identities,
      files,
      censusUnresolvableNames(checker, files),
      new Set(),
      flow,
      wholeProgram
    )
    const array = checker.resolveName('Array', call, ts.SymbolFlags.Value, false)!
    const prototype = checker.getTypeOfSymbolAtLocation(array, call).getProperty('prototype')!
    const id = identities.symbolDeclarationId(prototype)!
    return {
      joint: fact !== null && sourceInvocationFactHasJointTargets(flow, fact),
      exposed: taint.objectWildcardSitesOf(id)?.has(call) === true
    }
  }
  assert.deepEqual(check(''), { joint: true, exposed: false })
  for (const replacement of [
    'Root.prototype.render = external;',
    'Object.defineProperty(Root.prototype, "render", { get() { return external; } });'
  ])
    assert.deepEqual(check(replacement), { joint: false, exposed: true })
  assert.deepEqual(check('', 'choice() ? new Root(state) : external()'), { joint: false, exposed: true })
})

test('named CommonJS imports ignore forwarding requires only in unevaluated files of a stated runtime graph', () => {
  const check = (evaluateRuntimeFiles: boolean, loadForwarder = false) => {
    const checked = inspect(
      `import { run } from "./named-library.js"; ${loadForwarder ? 'import "./forwarder.js";' : ''} run(1);`,
      '',
      {
        'named-library.js': 'function answer(value) { return value; } exports.run = answer;',
        'forwarder.js': 'module.exports = require("./named-library.js");'
      },
      undefined,
      true,
      evaluateRuntimeFiles
    )
    checked.records.attachToFlow(checked.flow)
    const statement = checked.program.getSourceFile(entry('source-entry.ts'))!.statements.at(-1)!
    assert.ok(ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression))
    return sourceCommonJsExportValueOf(checked.flow, statement.expression.expression)?.getText() ?? null
  }
  assert.equal(check(true), 'answer')
  assert.equal(check(true, true), null)
  assert.equal(check(false), null)
})

test('a completed conditional store takes precedence over earlier values in a comma sequence', () => {
  const check = (alternate: string, entered = true) => {
    const checked = inspect(
      '',
      `
      declare const condition: boolean
      declare function hostRead(): unknown
      function collect() {
        let value: unknown
        return (condition ? (value = { start: 0 }) : (value = hostRead(), ${alternate}), value || (value = hostRead()))
      }
      ${entered ? 'collect();' : ''}
    `
    )
    const body = checked.file.statements.filter(ts.isFunctionDeclaration).find((fn) => fn.body)?.body
    const returned = body?.statements.find(ts.isReturnStatement)?.expression
    assert.ok(returned && ts.isParenthesizedExpression(returned) && ts.isBinaryExpression(returned.expression))
    const later = returned.expression.right
    assert.ok(ts.isBinaryExpression(later))
    const read = later.left
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).valuesOf(read)).value
  }
  assert.deepEqual(
    check('value = { end: 1 }')
      ?.map((value) => value.getText())
      .sort(),
    ['{ end: 1 }', '{ start: 0 }']
  )
  assert.equal(check('value'), null)
  assert.deepEqual(check('value = { end: 1 }', false), [])
})

test('a captured inert host clock supplies a numeric completion with member integrity', () => {
  const checked = inspect('', 'const clock = nativeClock; const tick = clock.now(); const opaque = clock.other();', {
    'native.d.ts': `export {}; declare global {
      interface NativeClock {
        /** @gea-host-inert */
        now(): number;
        other(): number;
      }
      const nativeClock: NativeClock;
    }`
  })
  const configured = { declarationName: 'nativeClock', declarationFileName: entry('native.d.ts') }
  attachSourceNativeGlobals(checked.flow, new Map([['nativeClock', configured]]))
  const [clock, tick, opaque] = checked.file.statements
    .filter(ts.isVariableStatement)
    .map((statement) => statement.declarationList.declarations[0]!)
  assert.ok(clock && tick && opaque)
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const proof = checked.ledger.capture(() => session.valuesOf(tick.initializer!))
  assert.deepEqual(proof.value, [tick.initializer])
  assert.ok(proof.requirements.some((receipt) => receipt.hostGlobalBinding === configured && receipt.member === 'now'))
  assert.equal(checked.ledger.capture(() => session.valuesOf(opaque.initializer!)).value, null)
})

test('private module cells require a concrete first activation even when their writes form a cycle', () => {
  const check = (entry: string, modifier = '', extra = '', factored = false, minified = false) => {
    const off = minified ? '!1' : 'false'
    const on = minified ? '!0' : 'true'
    const checked = inspect(
      '',
      `export {};
      let parent = null;
      let active = ${off};
      ${factored ? `function setActive() { active = ${on}; }` : ''}
      ${extra}
      ${modifier} function pop(fiber) {
        if (fiber !== parent) return;
        ${factored ? 'setActive();' : `active = ${on};`}
      }
      function step(fiber) {
        if (active) parent = fiber;
        pop(fiber);
      }
      ${entry}`
    )
    const step = checked.file.statements.find((statement) => ts.isFunctionDeclaration(statement) && statement.name?.text === 'step')
    assert.ok(step && ts.isFunctionDeclaration(step) && step.body)
    const branch = step.body.statements[0]!
    assert.ok(ts.isIfStatement(branch))
    return checked.ledger.capture(() =>
      sourceValueSessionOf(checked.checker, checked.flow).privateInitialConditionTruthAt(branch.expression)
    ).value
  }
  assert.equal(check('step({ tag: 5 });'), false)
  assert.equal(check('pop(null); step({ tag: 5 });'), null)
  assert.equal(check('function enter(callback) { callback(); step({ tag: 5 }); } enter(() => pop(null));'), null)
  assert.equal(check('step({ tag: 5 });', 'export'), null)
  assert.equal(check('install({ tag: 5 }); step(parent);', '', 'const install = (fiber) => { parent = fiber; };'), null)
  assert.equal(check(`eval('active = true'); step({ tag: 5 });`), null)
  assert.equal(check('step({ tag: 5 });', '', '', true), false)
  assert.equal(check('step({ tag: 5 }); setActive();', '', '', true), null)
  assert.equal(check('step({ tag: 5 }); const alias = setActive; alias();', '', '', true), null)
  assert.equal(check('step({ tag: 5 });', 'export', '', true), null)
  assert.equal(check('step({ tag: 5 });', '', '', true, true), false)
  assert.equal(check('step({ tag: 5 }); active = !0;', '', '', true, true), null)
})

test('a completed required member selector proves a non-null input to a guarded private writer', () => {
  const check = (selector: string, call: string, label = 'case 5:', additionalEntry = '', prelude = '') => {
    const checked = inspect(
      '',
      `var parent = null, active = !1;
      function install(fiber) {
        for (parent = fiber.next; parent;) parent = parent.next;
      }
      function pop(fiber) {
        if (fiber !== parent) return;
        install(fiber);
        active = !0;
      }
      function step(work) {
        ${prelude}
        switch (${selector}) {
          ${label}
            if (active) parent = work;
            ${call}
            break;
        }
      }
      step(JSON.parse('{"tag":5}'));
      ${additionalEntry}`
    )
    const step = checked.file.statements.find((statement) => ts.isFunctionDeclaration(statement) && statement.name?.text === 'step')
    assert.ok(step && ts.isFunctionDeclaration(step) && step.body)
    const selection = step.body.statements.find(ts.isSwitchStatement)
    assert.ok(selection)
    const branch = selection.caseBlock.clauses[0]!.statements[0]!
    assert.ok(ts.isIfStatement(branch))
    return checked.ledger.capture(() =>
      sourceValueSessionOf(checked.checker, checked.flow).privateInitialConditionTruthAt(branch.expression)
    ).value
  }
  assert.equal(check('work.tag', 'pop(work);'), false)
  assert.equal(check('work.tag', 'const alias = work; pop(alias);'), false)
  assert.equal(check('5', 'pop(work);', 'case 5:', '', 'var untouched; var required = work.tag;'), false)
  assert.equal(check('work?.tag', 'pop(work);', 'default:'), null)
  assert.equal(check('work.tag', 'work = null; pop(work);'), null)
  assert.equal(check('work.tag', 'for (let i = 0; i < 2; i++) { pop(work); work = null; }'), null)
  assert.equal(check('work.tag', 'const rebind = () => { work = null; }; rebind(); pop(work);'), null)
  assert.equal(check('work.tag', 'pop(work);', 'case 5:', 'pop(null);'), null)
})

test('a private first writer cannot run after a guard operand with no normal value', () => {
  const check = (actual: string, caught = false) => {
    const checked = inspect(
      '',
      `var active = !1;
      function touch(input) {
        ${caught ? 'try { var state = input.field; } catch { state = 1; }' : 'var state = input.field;'}
        if (state !== null) active = !0;
      }
      function cycle() { return cycle(); }
      try { touch(${actual}); } catch {}
      function read() { if (active) return 1; return 0; }
      read();`
    )
    const read = checked.file.statements.find(
      (statement): statement is ts.FunctionDeclaration => ts.isFunctionDeclaration(statement) && statement.name?.text === 'read'
    )
    const guard = read?.body?.statements[0]
    assert.ok(guard && ts.isIfStatement(guard))
    return checked.ledger.capture(() =>
      sourceValueSessionOf(checked.checker, checked.flow).privateInitialConditionTruthAt(guard.expression)
    ).value
  }
  assert.equal(check('null'), false)
  assert.equal(check('null', true), null)
  assert.equal(check('cycle()'), null)
  assert.equal(check('JSON.parse("null")'), null)
  assert.equal(check('{}'), null)
})

test('a private guarded call can give one Boolean normal result without replacing its effects', () => {
  const check = (firstResult = '!1', rewrite = '', qualifier = '', touch = 'null') => {
    const checked = inspect(
      '',
      `var active = !1;
      function touch(input) {
        var state = input.field;
        if (state !== null) active = !0;
      }
      try { touch(${touch}); } catch {}
      function effect() { console.log('kept'); }
      ${qualifier} function pop(first) {
        if (first) return (effect(), ${firstResult});
        if (!active) return (effect(), !1);
        return !0;
      }
      ${rewrite}
      if (pop(false)) console.log('entered');`
    )
    const branch = checked.file.statements.find(ts.isIfStatement)
    assert.ok(branch)
    return checked.ledger.capture(() =>
      sourceValueSessionOf(checked.checker, checked.flow).privateInitialConditionTruthAt(branch.expression)
    ).value
  }
  assert.equal(check(), false)
  assert.equal(check('!0'), null)
  assert.equal(check('!1', 'pop = () => true;'), null)
  assert.equal(check('!1', '', 'async'), null)
  assert.equal(check('!1', '', '', '{field: 1}'), null)
})

test('a private guarded null completion follows only the reached normal returns', () => {
  const check = (tag: string, pending: string, tail = '(effect(), null)', reassign = '', catches = '') => {
    const checked = inspect(
      '',
      `function effect() { console.log('kept'); }
      function find(state) {
        try {
          var tag = state.tag;
          if (2 === tag) {
            if (state.pending) return {};
          } else if (3 === tag) {
            if (state.pending) return {};
          }
          return ${tail};
        } catch { ${catches || 'throw Error();'} }
      }
      function relay(state) { return find(state); }
      function dispatch(state) {
        var blockedOn = relay(state);
        ${reassign}
        if (null === blockedOn) console.log('normal');
      }
      dispatch({tag: ${tag}, pending: ${pending}});`
    )
    const dispatch = checked.file.statements.filter(ts.isFunctionDeclaration).find((statement) => statement.name?.text === 'dispatch')!
    const branch = dispatch.body!.statements.find(ts.isIfStatement)!
    return checked.ledger.capture(() =>
      sourceValueSessionOf(checked.checker, checked.flow).privateInitialConditionTruthAt(branch.expression)
    ).value
  }
  assert.equal(check('1', 'true'), true)
  assert.equal(check('3', 'false'), true)
  assert.equal(check('3', 'true'), null)
  assert.equal(check('3', 'unknown()'), null)
  assert.equal(check('1', 'true', 'void 0'), null)
  assert.equal(check('1', 'true', 'null', 'blockedOn = {};'), null)
  assert.equal(check('1', 'true', 'null', '', 'return {};'), null)
})

test('string coercion preserves a record only when its conversion hooks are inert', () => {
  const check = (hook: string, callee = 'nativeLogger.write', prelude = '') => {
    const checked = inspect('', `${prelude} const record = { value: 1 ${hook} }; ${callee}(record); const result = record.value;`, {
      'native.d.ts': `export {}; declare global {
        interface NativeLogger {
          /** @gea-host-string-coercion-only */
          write(value: unknown): void;
        }
        const nativeLogger: NativeLogger;
      }`
    })
    const configured = { declarationName: 'nativeLogger', declarationFileName: entry('native.d.ts') }
    attachSourceNativeGlobals(checked.flow, new Map([['nativeLogger', configured]]))
    const declaration = checked.file.statements.filter(ts.isVariableStatement).at(-1)!.declarationList.declarations[0]!
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.valuesOf(declaration.initializer!))
  }
  const intact = check('')
  assert.deepEqual(
    intact.value?.map((value) => value.getText()),
    ['1']
  )
  assert.ok(intact.requirements.some((requirement) => requirement.hostGlobalBinding?.declarationName === 'nativeLogger'))
  assert.equal(check(', toString() { this.value = 2; return "mutated"; }').value, null)
  const helper = 'function getLogger() { return nativeLogger; }'
  const indirect = check('', 'getLogger().write', helper)
  assert.deepEqual(
    indirect.value?.map((value) => value.getText()),
    ['1']
  )
  assert.ok(indirect.requirements.some((requirement) => requirement.hostGlobalBinding?.declarationName === 'nativeLogger'))
  assert.equal(check(', toString() { this.value = 2; return "mutated"; }', 'getLogger().write', helper).value, null)
  const standard = check('', 'String')
  assert.deepEqual(
    standard.value?.map((value) => value.getText()),
    ['1']
  )
  assert.ok(standard.requirements.some((requirement) => requirement.intrinsic === 'String' && requirement.standardGlobalBinding))
  assert.equal(check(', toString() { this.value = 2; return "mutated"; }', 'String').value, null)
})

test('an exact native ambient constant supplies a value origin without claiming its fields', () => {
  const checked = inspect(
    `export {};
      const root = nativeRoot;
      const arbitrary = root.cache;
      function readCache(holder) { let result = holder.cache; if (!result) result = holder.cache = {}; return result }
      const cached = readCache(root);
      function local(nativeRoot) { return nativeRoot }
    `,
    '',
    {
      'native.d.ts': 'export {}; declare global { const nativeRoot: { cache: unknown }; }'
    }
  )
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const [root, arbitrary, cached] = file.statements
    .filter(ts.isVariableStatement)
    .map((statement) => statement.declarationList.declarations[0]!)
  const configured = { declarationName: 'nativeRoot', declarationFileName: entry('native.d.ts') }
  attachSourceNativeGlobals(checked.flow, new Map([['nativeRoot', configured]]))
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const proof = checked.ledger.capture(() => session.valuesOf(root!.initializer!))
  assert.deepEqual(
    proof.value?.map((value) => value.getText()),
    ['nativeRoot']
  )
  assert.ok(proof.requirements.some((requirement) => requirement.hostGlobalBinding === configured))
  const globalHostMutationTaint = new HostMutationTaint()
  const context = {
    checker: checked.checker,
    identities: createIdentityTable(checked.program, checked.checker),
    globalHostMutationTaint
  }
  assert.equal(failedIntrinsicProtocolRequirements(context, proof.requirements).length, 0)
  globalHostMutationTaint.taintSurface(namedKey('nativeRoot'))
  assert.equal(failedIntrinsicProtocolRequirements(context, proof.requirements).length, 1)
  assert.equal(checked.ledger.capture(() => session.valuesOf(arbitrary!.initializer!)).value, null)
  assert.equal(checked.ledger.capture(() => session.valuesOf(cached!.initializer!)).value, null)
  const local = file.statements.filter(ts.isFunctionDeclaration).find((body) => body.name?.text === 'local')!
  const returned = local.body!.statements.find(ts.isReturnStatement)!.expression!
  const shadow = checked.ledger.capture(() => session.valuesOf(returned))
  assert.ok(shadow.requirements.every((requirement) => requirement.hostGlobalBinding === undefined))
})

test('native indexed results project the declared element shape only while unchanged', () => {
  const prove = (mutation: string, element = 'NativeNode', useResultReceiver = false) => {
    const receiver = useResultReceiver ? 'nativeRoot.find()!' : 'nativeRoot'
    const key = useResultReceiver ? 'position' : '0'
    const access = `nodes[${key}]?.kind`
    const methods = { all: { result: { indexedElement: 'find' } } }
    const checked = inspect(`export {}; const nodes = ${receiver}.all(); ${mutation} void ${access};`, '', {
      'native.d.ts': `declare const position: number;
          interface NativeNode {
            readonly kind: number;
            all(): readonly ${element}[];
          }
          interface NativeRoot {
            /** @gea-host-call-ordinary-or-null */
            find(): NativeNode | null;
            /** @gea-host-fresh-ordinary-result */
            all(): readonly ${element}[];
          }
          declare const nativeRoot: NativeRoot;`
    })
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            sourceOwnsPropertySidecar: true,
            resultsInitiallyClosedPropertySurface: ['find'],
            resultProperties: { find: { kind: [7] } },
            ...(useResultReceiver ? { resultMethods: methods } : { singletonResultMethods: methods })
          }
        ]
      ])
    )
    const read = checked.flow.propertyAccesses.find((site) => site.getText() === access)!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).valuesOf(read))
  }
  const proof = prove('')
  assert.deepEqual(
    proof.value?.filter(ts.isNumericLiteral).map((value) => value.text),
    ['7']
  )
  assert.ok(proof.requirements.some((receipt) => receipt.member === 'all'))
  assert.equal(prove('(nodes as unknown[])[0] = { kind: 8 };').value, null)
  assert.equal(prove('', '{ readonly kind: 8 }').value, null)
})

test('a fresh native factory result carries the host member integrity requirement', () => {
  const checked = inspect('export {}; const result = nativeRoot.allocate(); const unknown = nativeRoot.lookup();', '', {
    'native.d.ts': `export {}; interface NativeRoot {
        /** @gea-host-fresh-ordinary-result */
        allocate(): object;
        lookup(): object;
      }
      declare global { const nativeRoot: NativeRoot; }`
  })
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const [result, unknown] = file.statements.filter(ts.isVariableStatement).map((statement) => statement.declarationList.declarations[0]!)
  const configured = { declarationName: 'nativeRoot', declarationFileName: entry('native.d.ts') }
  attachSourceNativeGlobals(checked.flow, new Map([['nativeRoot', configured]]))
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const call = result!.initializer!
  const proof = checked.ledger.capture(() => session.valuesOf(call))
  assert.deepEqual(proof.value, [call])
  assert.equal(checked.ledger.capture(() => session.valuesOf(unknown!.initializer!)).value, null)
  assert.ok(proof.requirements.some((requirement) => requirement.hostGlobalBinding === configured && requirement.member === 'allocate'))
  const globalHostMutationTaint = new HostMutationTaint()
  const context = { checker: checked.checker, identities: createIdentityTable(checked.program, checked.checker), globalHostMutationTaint }
  assert.deepEqual(failedIntrinsicProtocolRequirements(context, proof.requirements), [])
  globalHostMutationTaint.taintSurface(namedKey('allocate'))
  assert.equal(failedIntrinsicProtocolRequirements(context, proof.requirements).length, 1)
})

test('a native factory result survives closed nullable receiver aliases', () => {
  const checked = inspect(
    `export {};
      const globalRoot = typeof nativeRoot === 'undefined' ? null : nativeRoot;
      function selectOwner() { return globalRoot; }
      const owner = selectOwner();
      const result = owner.allocate();
      Object.hasOwn(result, 'value');
      declare const choose: boolean;
      const maybe = choose ? owner : {};
      const nativeOrThrow = maybe.allocate();
      const mixed = choose ? owner : { allocate: () => ({ foreign: true }) };
      const unknown = mixed.allocate();
    `,
    '',
    {
      'native.d.ts': `export {}; interface NativeRoot {
        /** @gea-host-fresh-ordinary-result */
        allocate(): object;
      }
      declare global { const nativeRoot: NativeRoot; }`
    }
  )
  const file = checked.program.getSourceFile(entry('source-entry.ts'))!
  const declarations = file.statements.filter(ts.isVariableStatement).flatMap((statement) => statement.declarationList.declarations)
  const initializer = (name: string): ts.Expression =>
    declarations.find((declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === name)!.initializer!
  const configured = { declarationName: 'nativeRoot', declarationFileName: entry('native.d.ts') }
  attachSourceNativeGlobals(checked.flow, new Map([['nativeRoot', configured]]))
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  const result = initializer('result')
  const proof = checked.ledger.capture(() => session.closedValuesOf(result))
  assert.equal(proof.value?.length, 1)
  assert.ok(proof.value?.[0] === result)
  assert.ok(proof.requirements.some((requirement) => requirement.hostGlobalBinding === configured && requirement.member === 'allocate'))
  const globalHostMutationTaint = new HostMutationTaint()
  const context = {
    checker: checked.checker,
    identities: createIdentityTable(checked.program, checked.checker),
    globalHostMutationTaint,
    isStandardLibraryDeclaration: (declaration: ts.Declaration) => checked.program.isSourceFileDefaultLibrary(declaration.getSourceFile())
  }
  assert.equal(failedIntrinsicProtocolRequirements(context, proof.requirements).length, 0)
  globalHostMutationTaint.taintSurface(namedKey('allocate'))
  assert.equal(failedIntrinsicProtocolRequirements(context, proof.requirements).length, 1)
  const unknown = initializer('unknown')
  assert.ok(!checked.ledger.capture(() => session.valuesOf(unknown)).value?.includes(unknown))
  const factory = (name: string) => {
    const call = initializer(name)
    assert.ok(ts.isCallExpression(call))
    return checked.ledger.capture(() => session.nativeFactoryAllocationOf(call))
  }
  const nativeOrThrow = factory('nativeOrThrow')
  assert.equal(nativeOrThrow.value, true)
  assert.ok(nativeOrThrow.requirements.some((requirement) => requirement.prototypeAbsentNames?.includes('allocate')))
  assert.equal(factory('unknown').value, false)
})

test('copying an empty native factory result requires its own-keys contract and a closed use walk', () => {
  const check = (tag: string, use = '') => {
    const checked = inspect(
      `export {}; const node = nativeRoot.allocate()
       ${use}
       const copy = Object.assign({}, node)
       isNaN(copy as any)`,
      '',
      {
        'native.d.ts': `export {}; interface NativeRoot {
          /**
           * @gea-host-fresh-ordinary-result
           * ${tag}
           */
          allocate(): object
        }
        declare global { const nativeRoot: NativeRoot }`
      }
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    attachSourceNativeGlobals(
      checked.flow,
      new Map([['nativeRoot', { declarationName: 'nativeRoot', declarationFileName: entry('native.d.ts') }]])
    )
    const copy = file.statements
      .filter(ts.isVariableStatement)
      .flatMap((statement) => statement.declarationList.declarations)
      .find((declaration) => declaration.name.getText() === 'copy')!
    assert.ok(copy.initializer && ts.isCallExpression(copy.initializer))
    const target = copy.initializer.arguments[0]!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(target))
  }
  const tag = '@gea-host-fresh-result-no-enumerable-own-properties'
  const proof = check(tag)
  assert.equal(proof.value?.length, 1)
  assert.ok(proof.requirements.some((requirement) => requirement.intrinsic === 'HostGlobal' && requirement.member === 'allocate'))
  assert.equal(check('').value, null)
  assert.equal(check(tag, 'declare function mutate(node: object): void; mutate(node)').value, null)
})

test('a native sidecar data read needs only the matching own-key snapshot', () => {
  const prove = (inspectValue: string, beforeLoop = '') => {
    const checked = inspect(
      `export {}; const node = nativeRoot.allocate();
        node.marker = 1;
        ${beforeLoop}
        function compare(record: any) {
          const keys = Object.keys(record);
          for (let i = 0; i < keys.length; i++) {
            ${inspectValue};
          }
        }
        compare(node);
        compare(Object.assign({}, externalObject()));`,
      '',
      {
        'native.d.ts': `interface NativeRoot {
          /**
           * @gea-host-fresh-ordinary-result
           * @gea-host-fresh-result-no-enumerable-own-properties
           */
          allocate(): { readonly label: string };
        }
        declare const nativeRoot: NativeRoot;
        declare function externalObject(): object;`
      }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([
        [
          'nativeRoot',
          {
            declarationName: 'nativeRoot',
            declarationFileName: entry('native.d.ts'),
            sourceOwnsPropertySidecar: true,
            resultsInitiallyClosedPropertySurface: ['allocate']
          }
        ]
      ])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const node = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(node))
  }
  const comparison = 'Object.is(record[keys[i]], null)'
  const proof = prove(comparison)
  assert.equal(proof.value?.length, 1)
  assert.ok(proof.requirements.some((receipt) => receipt.member === 'keys'))
  assert.equal(prove('expose(record[keys[i]])', 'node.marker = node;').value, null)
  assert.equal(prove(comparison, 'Object.defineProperty(node, "marker", { get() { return expose(node) } });').value, null)
})

test('numeric coercion of an array observes a native result with stock coercion', () => {
  const check = (tag: string) => {
    const checked = inspect(
      `export {}; const node = nativeRoot.allocate()
       const array = [node]
       isNaN(array as any)`,
      '',
      {
        'native.d.ts': `export {}; interface NativeRoot {
          /**
           * @gea-host-fresh-ordinary-result
           * ${tag}
           */
          allocate(): object
        }
        declare global { const nativeRoot: NativeRoot }`
      }
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    attachSourceNativeGlobals(
      checked.flow,
      new Map([['nativeRoot', { declarationName: 'nativeRoot', declarationFileName: entry('native.d.ts') }]])
    )
    const array = file.statements
      .filter(ts.isVariableStatement)
      .flatMap((statement) => statement.declarationList.declarations)
      .find((declaration) => declaration.name.getText() === 'array')!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(array))
  }
  const proof = check('@gea-host-fresh-result-default-primitive-coercion')
  assert.equal(proof.value?.length, 1)
  assert.ok(proof.requirements.some((requirement) => requirement.intrinsic === 'HostGlobal' && requirement.member === 'allocate'))
  assert.ok(
    proof.requirements.some((requirement) => requirement.intrinsic === 'Object' && requirement.prototypeKeys?.names?.includes('toString'))
  )
  assert.equal(check('').value, null)
})

test('native primitive conversion uses the same protected hooks for operators and calls', () => {
  const prove = (tag: string, setup = '') => {
    const checked = inspect(
      `export {}; const node = nativeRoot.allocate();
        ${setup}
        void (node & 1);
        void (~node);
        void ('' + node);
        void Number(node);`,
      '',
      {
        'native.d.ts': `interface NativeRoot {
          /**
           * @gea-host-fresh-ordinary-result
           * ${tag}
           */
          allocate(): object
        }
        declare const nativeRoot: NativeRoot`
      }
    )
    attachSourceNativeGlobals(
      checked.flow,
      new Map([['nativeRoot', { declarationName: 'nativeRoot', declarationFileName: entry('native.d.ts') }]])
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const node = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!.initializer!
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(node))
  }
  const stock = '@gea-host-fresh-result-default-primitive-coercion'
  const proof = prove(stock)
  assert.equal(proof.value?.length, 1)
  assert.ok(proof.requirements.some((receipt) => receipt.prototypeKeys?.names?.includes('@@toPrimitive')))
  assert.equal(prove('').value, null)
  assert.equal(prove(stock, 'node.valueOf = () => expose(node);').value, null)
})

test('the host mutation census detects replacements of a native factory through typed and erased receivers', () => {
  const check = (override: string) => {
    const checked = inspect(
      `export {};
        const possible = typeof nativeRoot === 'undefined' ? null : nativeRoot
        const factory: any = possible
        declare const key: string
        declare const foreign: any
        ${override}
        const value: NativeResult = factory.allocate()
        Object.getOwnPropertyDescriptor(value, key)
      `,
      '',
      {
        'native.d.ts': `export {}; declare global {
        interface NativeResult { [key: string]: unknown }
        interface NativeRoot {
          /** @gea-host-fresh-ordinary-result */
          allocate(): NativeResult;
        }
        const nativeRoot: NativeRoot;
      }`
      }
    )
    const configured = { declarationName: 'nativeRoot', declarationFileName: entry('native.d.ts') }
    attachSourceNativeGlobals(checked.flow, new Map([['nativeRoot', configured]]))
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const files = [file, checked.file]
    const identities = createIdentityTable(checked.program, checked.checker)
    const nativeRoot = checked.checker.resolveName('nativeRoot', file, ts.SymbolFlags.Value, false)!
    const binding = identities.symbolValueDeclarationId(nativeRoot, file)!
    const globalHostMutationTaint = censusGlobalHostMutations(
      checked.checker,
      identities,
      files,
      censusUnresolvableNames(checked.checker, files),
      new Set([binding]),
      checked.flow
    )
    const value = file.statements
      .filter(ts.isVariableStatement)
      .flatMap((statement) => statement.declarationList.declarations)
      .find((declaration) => declaration.name.getText() === 'value')!
    assert.ok(value.initializer && ts.isCallExpression(value.initializer))
    const call = value.initializer
    const proof = checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).nativeFactoryAllocationOf(call))
    assert.equal(proof.value, true)
    return failedIntrinsicProtocolRequirements({ checker: checked.checker, identities, globalHostMutationTaint }, proof.requirements).length
  }
  assert.equal(check(''), 0)
  assert.equal(check('nativeRoot.allocate = () => foreign'), 1)
  assert.equal(check('factory.allocate = () => foreign'), 1)
})

test('a missing CommonJS member carries the prototype requirements for every wrapper use', () => {
  const wrapper = `'use strict';
    exports.read = undefined;
    if (condition) exports.read = function () { return 1; };
    else exports.read = function () { return 2; };
    exports.read();`
  const entryText = 'export {}; const library = require("./source-lib.js"); void library.optional;'
  const requirement = (source: string, consumer = entryText) => {
    const checked = inspect('', '', { 'source-entry.ts': consumer, 'source-lib.js': source })
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const statement = file.statements.find((one) => ts.isExpressionStatement(one) && ts.isVoidExpression(one.expression))
    assert.ok(statement && ts.isExpressionStatement(statement) && ts.isVoidExpression(statement.expression))
    const access = statement.expression.expression
    assert.ok(ts.isPropertyAccessExpression(access))
    return checked.records.absentMemberRequirementOf(access.expression, access.name.text)
  }
  assert.deepEqual(new Set(requirement(wrapper)?.prototypeAbsentNames), new Set(['read', 'optional']))
  assert.ok(requirement(wrapper, entryText + 'library.read();'))
  assert.equal(requirement(wrapper + 'exports.optional = 1;'), null)
  assert.equal(requirement(wrapper + 'Reflect.set(exports, "optional", 1);'), null)
  assert.equal(requirement(wrapper + 'this.optional = 1;'), null)
  assert.equal(requirement(wrapper + 'arguments[0].optional = 1;'), null)
  assert.equal(requirement(wrapper.replace('return 1;', 'this.optional = 1; return 1;')), null)
  assert.equal(requirement(wrapper, entryText + 'Reflect.set(library, "optional", 1);'), null)
})

test('a closed CommonJS consumer reads all installed candidates for a conditionally replaced export', () => {
  const inspectRead = (extra: string) => {
    const checked = inspect('export {}; const library = require("./source-lib.js"); void library.now;' + extra, '', {
      'source-lib.js': `'use strict';
        exports.now = undefined;
        if (condition) exports.now = function () { return 1 };
        else exports.now = function () { return 2 };`
    })
    const statement = checked.program.getSourceFile(entry('source-entry.ts'))!.statements[2]
    assert.ok(statement && ts.isExpressionStatement(statement) && ts.isVoidExpression(statement.expression))
    const read = statement.expression.expression
    return checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).valuesOf(read))
  }
  const result = inspectRead('')
  assert.deepEqual(
    result.value
      ?.filter(ts.isFunctionExpression)
      .map((body) => body.getText())
      .sort(),
    ['function () { return 1 }', 'function () { return 2 }']
  )
  assert.ok(result.requirements.some((requirement) => requirement.prototypeAbsentNames?.includes('now')))
  assert.equal(inspectRead(' library.now = () => 3;').value, null)
})

test('a closed CommonJS wrapper resolves calls through a conditionally installed local export', () => {
  const check = (initializer: string, tail = '') => {
    const checked = inspect('export {}; const library = require("./source-lib.js"); void library.now;', '', {
      'source-lib.js': `'use strict';
        exports.now = ${initializer};
        if (condition) exports.now = function () { return 1 };
        else exports.now = function () { return 2 };
        exports.now();
        ${tail}`
    })
    const file = checked.program.getSourceFile(entry('source-lib.js'))!
    const statement = file.statements[3]
    assert.ok(statement && ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression))
    const call = statement.expression
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.invocationTargetsOf(call))
  }
  const closed = check('void 0')
  assert.deepEqual(closed.value?.map((body) => body.getText()).sort(), ['function () { return 1 }', 'function () { return 2 }'])
  assert.ok(closed.requirements.some((proof) => proof.prototypeAbsentNames?.includes('now')))
  assert.equal(check('void 0', 'escape(exports);').value, null)
})

test('a closed CommonJS wrapper resolves a single export alongside method and missing-member reads', () => {
  for (const [store, body] of [
    ['exports.paint = function () { return 42 };', 'function () { return 42 }'],
    ['function paint() { return 42 } exports.paint = paint;', 'function paint() { return 42 }']
  ]) {
    const checked = inspect(
      'export {}; const library = require("./source-lib.js"); library.schedule(); void library.missing; const paint = library.paint; paint();',
      '',
      { 'source-lib.js': "'use strict'; exports.schedule = function () {}; " + store }
    )
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const statement = file.statements.at(-1)
    assert.ok(statement && ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression))
    const call = statement.expression
    const proof = checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).invocationTargetsOf(call))
    assert.deepEqual(
      proof.value?.map((target) => target.getText()),
      [body]
    )
    assert.ok(proof.requirements.some((requirement) => requirement.prototypeAbsentNames?.includes('paint')))
    const target = proof.value?.[0]
    assert.ok(target)
    const callers = checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).callerSitesOf(target))
    assert.deepEqual(
      callers.value?.map((site) => site.getText()),
      ['paint()']
    )
  }
})

test('an unimported CommonJS export does not make its callable escape', () => {
  const source = 'exports.answer = () => 42; exports.unused = function (item) { void item };'
  const check = (consumer: string, extension = '') => {
    const checked = inspect(consumer, '', { 'named-library.js': source + extension })
    const file = checked.program.getSourceFile(entry('named-library.js'))!
    const statement = file.statements[1]
    assert.ok(statement && ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression))
    const callback = statement.expression.right
    assert.ok(ts.isFunctionExpression(callback))
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.callerSitesOf(callback))
  }
  const named = 'import { answer } from "./named-library.js"; answer();'
  const closed = check(named)
  assert.deepEqual(closed.value, [])
  assert.ok(closed.requirements.some((proof) => ['answer', 'unused'].every((key) => proof.prototypeAbsentNames?.includes(key))))
  assert.equal(check(named + ' import * as ns from "./named-library.js"; escape(ns);').value, null)
  assert.equal(check(named, ' escape(this);').value, null)
  assert.deepEqual(
    check(named + ' import { unused as call } from "./named-library.js"; call(1);').value?.map((call) => call.getText()),
    ['call(1)']
  )
  assert.equal(check(named + ' import { unused as call } from "./named-library.js"; export { call };').value, null)
  assert.equal(check(named + ' import { missing } from "./named-library.js"; void missing;').value, null)
})

test('a self-bind does not give a closed CommonJS export an initial entry', () => {
  const values = (consumer: string) => {
    const checked = inspect(consumer, '', {
      'recursive-library.js': `
        'use strict';
        function register(item) {
          if (item) return [item];
          return register.bind(null, item)();
        }
        exports.register = register;
        exports.answer = function () { return 42 };
      `,
      'recursive-reader.js': `const library = require('./recursive-library.js'); library.answer();`
    })
    const file = checked.program.getSourceFile(entry('recursive-library.js'))!
    const body = file.statements.find(ts.isFunctionDeclaration)?.body
    const branch = body?.statements[0]
    assert.ok(branch && ts.isIfStatement(branch) && ts.isReturnStatement(branch.thenStatement))
    const allocation = branch.thenStatement.expression
    assert.ok(allocation && ts.isArrayLiteralExpression(allocation))
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.valuesOf(allocation)).value?.map((value) => value.getText())
  }
  assert.deepEqual(values(''), [])
  assert.deepEqual(values('import { register } from "./recursive-library.js"; register("live");'), ['[item]'])
  assert.notDeepEqual(values('import * as library from "./recursive-library.js"; escape(library);'), [])
})

test('a prototype method contributes array stores only through entered instances', () => {
  const values = (consumer: string) => {
    const checked = inspect(consumer, '', {
      'prototype-library.js': `
        'use strict';
        const queue = [];
        class Handle {
          schedule() { queue.push('scheduled') }
        }
        exports.create = function () { return new Handle() };
        exports.peek = function () { return queue[0] };
      `
    })
    const file = checked.program.getSourceFile(entry('prototype-library.js'))!
    const access = checked.flow.propertyAccesses.find((site) => site.getSourceFile() === file && site.getText() === 'queue[0]')
    assert.ok(access)
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.valuesOf(access)).value
  }
  const read = 'import { peek } from "./prototype-library.js"; peek();'
  assert.deepEqual(
    values(read)?.map((value) => value.kind),
    [ts.SyntaxKind.VoidExpression]
  )
  const entered = values(read + ' import { create } from "./prototype-library.js"; create().schedule();')
  assert.deepEqual(
    entered?.filter(ts.isStringLiteral).map((value) => value.text),
    ['scheduled']
  )
})

test('JavaScript named exports authenticate the wrapper and preserve lexical helper callers', () => {
  const checked = inspect('', '', {
    'source-named-exports.js': `
      function helper(x) { return x }
      exports.priority = 2;
      exports.read = function () { return helper(1) };
      const alias = helper;
      alias(2);
    `
  })
  const file = checked.program.getSourceFile(entry('source-named-exports.js'))!
  assert.equal(sourceCommonJsScopeIsClosed(checked.flow, file), true)
  const body = file.statements.find(ts.isFunctionDeclaration)!
  const session = sourceValueSessionOf(checked.checker, checked.flow)
  assert.deepEqual(
    checked.ledger
      .capture(() => session.callerSitesOf(body))
      .value?.map((call) => call.getText())
      .sort(),
    ['alias(2)', 'helper(1)']
  )
})

test('a private CommonJS helper projects forwarded key domains without opening its receivers', () => {
  const mayRead = (publication: string) => {
    const checked = inspect('', '', {
      'keyed-library.js': `
        'use strict';
        function read(receiver, key) { return receiver[key] }
        function forward(receiver, key) { return read(receiver, key + 'Capture') }
        exports.read = function (receiver) { return forward(receiver, 'onPress') }
        ${publication}
      `
    })
    const file = checked.program.getSourceFile(entry('keyed-library.js'))!
    const access = checked.flow.propertyAccesses.find((site) => site.getSourceFile() === file && ts.isElementAccessExpression(site))
    assert.ok(access && ts.isElementAccessExpression(access))
    const domains = createPropertyKeyDomains(checked.checker, checked.flow, everyWriteReachable)
    const key = domains.of(access.argumentExpression)
    return [domains.mayName(key, 'onPressCapture'), propertyKeyDomainMayStartWith(key, '__private$')]
  }
  assert.deepEqual(mayRead(''), [true, false])
  assert.deepEqual(mayRead('exports.dynamic = forward'), [true, true])
})

test('one fixed CommonJS record preserves its actual class and Function fields through the shared source closure', () => {
  const checked = inspect(
    `const lib = require('./source-lib'); lib.load(); lib.loader.get();`,
    `function load() { return 1 } class Loader { get() { return 1 } }
     module.exports = { load, loader: new Loader() };`
  )
  const exported = checked.records.exportExpressionOf(checked.file)
  assert.ok(exported && ts.isObjectLiteralExpression(exported))
  const source = checked.program.getSourceFile(entry('source-entry.ts'))!
  const call = source.statements[0]!
  assert.ok(ts.isVariableStatement(call))
  const binding = call.declarationList.declarations[0]!
  assert.equal(checked.ledger.capture(() => sourceBindingValuesOf(checked.checker, checked.flow, binding)).value?.length, 1)
  const roots = checked.ledger.capture(() => sourceValueSessionOf(checked.checker, checked.flow).closedValuesOf(binding.initializer!)).value
  assert.equal(roots?.length, 1)
  assert.equal(roots?.[0] === exported, true)
})

test('a named CommonJS export retains the dispatcher captured before its nested property is replaced', () => {
  const exported = 'function noop() {} const internals = { d: { f: noop } }; exports.internals = internals;'
  const consumer = `
    const lib = require('./source-named-dispatcher.js');
    const internals = lib.internals;
    const previous = internals.d;
    internals.d = { f: () => true };
    previous.f();
  `
  const targets = (source: string) => {
    const checked = inspect(source, '', { 'source-named-dispatcher.js': exported })
    const site = checked.flow.calls.find(({ call }) => call.getText() === 'previous.f()')
    assert.ok(site && ts.isCallExpression(site.call))
    const call = site.call
    const session = sourceValueSessionOf(checked.checker, checked.flow)
    return checked.ledger.capture(() => session.invocationTargetsOf(call)).value?.map((body) => body.getText()) ?? null
  }
  assert.deepEqual(targets(consumer), ['function noop() {}'])
  assert.equal(targets(consumer.replace('const internals = lib.internals;', '(lib.internals)(); const internals = lib.internals;')), null)
  assert.equal(
    targets(
      consumer.replace('const internals = lib.internals;', 'lib.internals = { d: { f: () => true } }; const internals = lib.internals;')
    ),
    null
  )
})

test('a mutable nested CommonJS dispatcher can use its sealed member call frames', () => {
  const project = (mutation = '') => {
    const checked = inspect("require('./dispatcher-writer.js');", '', {
      'dispatcher-core.js': `
        const owner = { slot: null };
        exports.owner = owner;
        exports.use = function(arg) { return owner.slot.use(arg); };
      `,
      'dispatcher-writer.js': `
        const api = require('./dispatcher-core.js');
        const owner = api.owner;
        const quiet = { use: function(value) { return value } };
        const active = { use: function(value) { return value }, ready: true };
        function save() {
          const previous = owner.slot;
          owner.slot = quiet;
          return previous === null ? quiet : previous;
        }
        function render(pick) {
          const previous = save();
          const selected = pick ? quiet : active;
          owner.slot = selected;
          ${mutation}
          owner.slot = previous;
        }
        render(Math.random() > 0.5);
      `
    })
    const { checker, flow, ledger, records } = checked
    records.attachToFlow(flow)
    const site = flow.calls.find(({ call }) => call.getText() === 'owner.slot.use(arg)')
    assert.ok(site && ts.isCallExpression(site.call))
    const call = site.call
    const receiverTypeAt = (expression: ts.Expression) => checker.getTypeAtLocation(expression)
    const argumentsUsesAt = () => []
    const readFact = () => {
      const opens: string[] = []
      const held: { fact: SourceInvocationFact | null } = { fact: null }
      hasClosedMemberCallableUses(
        checker,
        flow,
        null,
        new Set(),
        receiverTypeAt,
        argumentsUsesAt,
        (reference, kind) => opens.push(`${reference.getText()}: ${kind}`),
        undefined,
        undefined,
        {
          roots: [],
          terminalUse: () => null,
          ownPark: null,
          anchor: call,
          expose: (authority) => {
            held.fact = ledger.capture(
              () => authority.invocationFactOf(call),
              () => true
            ).value
          }
        }
      )
      return { fact: held.fact, opens }
    }
    const session = sourceValueSessionOf(checker, flow)
    assert.equal(session.ownsInvocation(call), false)
    const { fact, opens } = readFact()
    const sharedHits = () => Number(/shared: asks=\d+ hits=(\d+)/.exec(memberProofStats())?.[1])
    const beforeRepeat = sharedHits()
    const repeated = readFact()
    assert.deepEqual(repeated.opens, opens)
    assert.equal(repeated.fact?.frames.length, fact?.frames.length)
    if (mutation === 'owner.slot.use = foreign;') assert.ok(opens.length > 0)
    if (fact === null) return null
    assert.deepEqual(opens, [])
    assert.ok(sharedHits() > beforeRepeat)
    assert.ok(sourceInvocationFactHasJointTargets(flow, fact))
    assert.equal(fact.operands, site.operands)
    assert.equal(fact.operands.args[0], call.arguments[0])
    return fact.frames.map(({ body }) => body.getText())
  }
  const expected = ['function(value) { return value }', 'function(value) { return value }']
  assert.deepEqual(project(), expected)
  // The null receiver completes abruptly and contributes no callable body.
  assert.deepEqual(project('owner.slot = null;'), expected)
  for (const mutation of [
    'foreign(owner);',
    'owner.slot.use = foreign;',
    "Object.defineProperty(owner.slot, 'use', { get() { return foreign; } });",
    'api.owner = { slot: { use: foreign } };',
    "Object.defineProperty(api, 'owner', { get() { return foreign; } });"
  ]) {
    assert.equal(project(mutation), null, mutation)
  }
})

test('opaque owner or field publication cannot borrow fixed native CommonJS record admission', () => {
  for (const consumer of [
    `declare function publish(value: unknown): void; const lib = require('./source-lib'); publish(lib);`,
    `declare function publish(value: unknown): void; const lib = require('./source-lib'); publish(lib.loader);`
  ]) {
    const checked = inspect(consumer, `class Loader { get() { return 1 } } module.exports = { loader: new Loader() };`)
    assert.equal(checked.records.exportExpressionOf(checked.file), null)
  }
})

test('alternate writers, descriptor literals and early cycles retain the existing CommonJS refusal', () => {
  for (const exported of [
    `module.exports = { value: 1 }; module.exports = { value: 2 };`,
    `module.exports = { value: 1 }; module.exports.value = 2;`,
    `module.exports = { get value() { return 1 } };`,
    `declare const incoming: any; module.exports = { value: incoming };`,
    `const before = module.exports; module.exports = { value: 1 };`
  ]) {
    const checked = inspect(`const lib = require('./source-lib'); void lib.value;`, exported)
    assert.equal(checked.records.exportExpressionOf(checked.file), null, exported)
  }
  const cycle = inspect(
    `const lib = require('./source-lib'); void lib.value;`,
    `require('./source-cycle'); module.exports = { value: 1 };`,
    { 'source-cycle.ts': `export {}; require('./source-lib');` }
  )
  assert.equal(cycle.records.exportExpressionOf(cycle.file), null)
})

test('an unproved Script realm receives no CommonJS lexical binding permission', () => {
  for (const annotation of ['', 'type WrapperType = typeof require;']) {
    const checked = inspect(`${annotation} var saved = { value: 1 }; void saved.value;`, `module.exports = { value: 1 };`)
    const file = checked.program.getSourceFile(entry('source-entry.ts'))!
    const statement = file.statements.find(ts.isVariableStatement)!
    const declaration = statement.declarationList.declarations[0]!
    assert.equal(checked.ledger.capture(() => sourceBindingValuesOf(checked.checker, checked.flow, declaration)).value, null)
  }
})
