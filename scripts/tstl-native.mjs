// Native execution path for the upstream TestBuilder suite. The driver is a
// regular import in the source overlay. It observes the exports through TS,
// so the compiler must actually implement the import, call and serialization.
import { nativeLuaPlugin } from './tstl-lua-modules.mjs'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { compile } from '../dist/compiler.js'
import { installedPlugins } from '../dist/plugins/installed.js'
import { noPluginCapabilities } from '../dist/plugins/model.js'
import * as luaOperators from '../dist/semantics/normalize/lua-operators.js'
import { compilerRuntime, writeIfChanged } from '../dist/cli-runtime.js'
import { buildNative, nativeProgramName, runtimePchExcluded } from './native-build-cache.mjs'
import { lockNativeOutput } from './native-output-lock.mjs'

const root = resolve(import.meta.dirname, '..')
const out = join(root, 'measurements/cxx')
const execute =
  process.env.GEA_TSTL_TARGET === 'cpp' || (process.env.GEA_TSTL_TARGET !== 'cpp-emit' && process.env.GEA_TSTL_COMPARE !== '1')
const nativeHostIncludes = execute ? (await import('./native-host-includes.mjs')).nativeHostIncludes : []
if (execute) {
  mkdirSync(out, { recursive: true })
  // One serial Jest worker owns the standard output through its last run.
  await lockNativeOutput(out)
}
const runtime = compilerRuntime(root)
const program = join(out, 'tstl.cpp')
const shim = join(out, 'main_shim.cpp')
const marker = '__GEATSC_RESULT__'

// Restrict the host switch to the driver's declaration. It is invoked
// after evaluation so a subject's own JSON.stringify keeps JS semantics.
function observerPlugin(driver) {
  return {
    name: 'upstream-result-reader',
    instantiate: () => ({
      producers: () => [],
      lower: () => false,
      capabilities: {
        ...noPluginCapabilities,
        hostFunctionsByDeclaration: new Map([[driver, new Map([['__geaObserveErrors', 'gea::json::observeErrors']])]])
      }
    })
  }
}

// Materialize the visible values when a test returns the entire module.
// Use the original builder's checker so aliases, type-only exports and
// re-exports have the same meaning on both sides of the comparison.
function observeExports(entry, context) {
  const { program, ts } = context
  const file = program.getSourceFiles().find((file) => resolve(file.fileName) === entry)
  if (!file) throw Error('Missing native entry in upstream program')
  const checker = program.getTypeChecker()
  if (!ts.isExternalModule(file)) return null
  if (file.statements.some((s) => ts.isExportAssignment(s) && s.isExportEquals)) return 'subject'
  const module = checker.getSymbolAtLocation(file)
  // Module namespace objects have live member bindings. Read those
  // bindings at observation time, including nested export-star namespaces.
  const active = new Set()
  function namespaceValues(module, location, path) {
    if (active.has(module)) throw Error('Circular namespace cannot be serialized')
    active.add(module)
    const fields = []
    const namespace = checker.getTypeOfSymbolAtLocation(module, location)
    for (const symbol of checker.getExportsOfModule(module)) {
      if (!checker.getPropertyOfType(namespace, symbol.name)) continue
      const alias = symbol.flags & ts.SymbolFlags.Alias
      if (alias && checker.getTypeOnlyAliasDeclaration(symbol)) continue
      const value = alias ? checker.getAliasedSymbol(symbol) : symbol
      if (!(value.flags & ts.SymbolFlags.Value) || value.flags & ts.SymbolFlags.ConstEnum) continue
      const key = JSON.stringify(symbol.name)
      const source =
        value.declarations?.find(ts.isSourceFile) ??
        (value.flags & ts.SymbolFlags.ValueModule &&
        !(value.flags & (ts.SymbolFlags.Class | ts.SymbolFlags.Function | ts.SymbolFlags.Enum | ts.SymbolFlags.Variable))
          ? value.declarations?.find(ts.isModuleDeclaration)
          : undefined)
      const member = ts.isIdentifierText(symbol.name, ts.ScriptTarget.Latest) ? path + '.' + symbol.name : path + '[' + key + ']'
      fields.push(key + ': ' + (source ? namespaceValues(value, source, member) : member))
    }
    active.delete(module)
    return fields.length ? '{' + fields.join(', ') + '}' : '{}'
  }
  return module ? namespaceValues(module, file, 'subject') : '{}'
}

// The upstream function builder calls __main() in a single-value Lua
// context. Observe only slot zero of a proven multiple result at this
// boundary. Ordinary tuples and arrays remain single values.
function observeAccessor(entry, accessor, context) {
  const expression = 'subject' + accessor
  // setReturnExport can observe an undeclared field on a decorated
  // constructor. The external reader has no static contract for that key.
  // Keep the export typed and perform only that final lookup dynamically.
  if (context.program && accessor.startsWith('[')) {
    const { program, ts } = context
    const checker = program.getTypeChecker()
    const file = program.getSourceFiles().find((file) => resolve(file.fileName) === entry)
    const module = file && checker.getSymbolAtLocation(file)
    const keys = [...accessor.matchAll(/\[("(?:[^"\\]|\\.)*")\]/g)]
    // A JS observer may ask for a missing export. A closed ES module
    // namespace has no prototype or extensible properties. Evaluate the
    // module for its side effects and report the absent own key.
    if (module && keys.length === 1 && keys[0][0] === accessor && !file.statements.some(ts.isExportAssignment)) {
      const key = JSON.parse(keys[0][1])
      if (!checker.getPropertyOfType(checker.getTypeOfSymbolAtLocation(module, file), key)) return 'undefined'
    }
    if (module && keys.length === 2 && keys.map((m) => m[0]).join('') === accessor) {
      const symbol = checker.getExportsOfModule(module).find((s) => s.name === JSON.parse(keys[0][1]))
      const type = symbol && checker.getTypeOfSymbolAtLocation(symbol, file)
      if (type?.getConstructSignatures().length && !checker.getPropertyOfType(type, JSON.parse(keys[1][1])))
        return '(subject' + keys[0][0] + ' as any)' + keys[1][0]
    }
  }
  if (accessor !== '.__main()' || !context.program || !context.declarations?.length) return expression
  const checker = context.program.getTypeChecker()
  const file = context.program.getSourceFiles().find((file) => resolve(file.fileName) === entry)
  const module = file && checker.getSymbolAtLocation(file)
  const fn = module && checker.getExportsOfModule(module).find((s) => s.name === '__main')
  if (!fn) return expression
  const calls = checker.getTypeOfSymbolAtLocation(fn, file).getCallSignatures()
  if (calls.length !== 1) return expression
  let type = checker.getReturnTypeOfSignature(calls[0])
  const declaration = calls[0].declaration
  if (
    type.flags & context.ts.TypeFlags.Any &&
    declaration &&
    context.ts.isFunctionDeclaration(declaration) &&
    declaration.body?.statements.slice(0, -1).every((s) => context.ts.isFunctionDeclaration(s))
  ) {
    const statement = declaration.body.statements.at(-1)
    if (statement && context.ts.isReturnStatement(statement) && statement.expression && context.ts.isCallExpression(statement.expression))
      type = luaOperators.luaErasedMultiCall(checker, statement.expression)?.type ?? type
  }
  const payload = type.isIntersection() && luaOperators.luaMultiPayload(checker, type)
  if (!payload) return expression
  if (checker.isTupleType(payload) && !checker.getTypeArguments(payload).length) return '(' + expression + ', undefined)'
  return expression + '[0]'
}

// A module can expose an evolving "let" binding whose public type is
// any. A second implicit binding in the driver would introduce TS7034 and
// TS7005. Preserve that existing type only for a matching direct export.
function observationType(entry, accessor, { program, ts }) {
  if (!program || !ts || !accessor.startsWith('[')) return ''
  const checker = program.getTypeChecker()
  const file = program.getSourceFiles().find((file) => resolve(file.fileName) === entry)
  const module = file && checker.getSymbolAtLocation(file)
  const symbol = module && checker.getExportsOfModule(module).find((s) => accessor === '[' + JSON.stringify(s.name) + ']')
  if (!symbol) return ''
  const type = checker.getTypeOfSymbolAtLocation(symbol, file)
  return type.flags & ts.TypeFlags.Any && type.intrinsicName === 'any' ? ': any' : ''
}

// A side-effect script can own a writable Lua global shared by multiple
// imports. Materialize its declared optional storage once, in that script,
// only when the script initializes the binding itself. External globals
// provided by a header or a module stay under the host's control.
function bindScriptGlobals(sources, entry, { program, ts, luaModules }) {
  if (!program || luaModules || sources.size < 2) return
  for (const [path, src] of sources) {
    if (path === entry || path.endsWith('.d.ts') || !src.includes('declare')) continue
    const file = program.getSourceFile(path) ?? program.getSourceFiles().find((f) => resolve(f.fileName) === path)
    if (!file || ts.isExternalModule(file) || src !== file.text) continue
    const checker = program.getTypeChecker()
    const initialized = new Set()
    for (const statement of file.statements) {
      if (!ts.isExpressionStatement(statement)) continue
      const expr = statement.expression
      if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(expr.left))
        initialized.add(checker.getSymbolAtLocation(expr.left)?.valueDeclaration)
    }
    let text = src
    for (const statement of [...file.statements].reverse()) {
      if (!ts.isVariableStatement(statement) || statement.declarationList.flags & ts.NodeFlags.BlockScoped) continue
      const modifier = statement.modifiers?.find((m) => m.kind === ts.SyntaxKind.DeclareKeyword)
      if (
        !modifier ||
        !statement.declarationList.declarations.every(
          (d) =>
            initialized.has(d) &&
            d.type &&
            ts.isUnionTypeNode(d.type) &&
            d.type.types.some((t) => t.kind === ts.SyntaxKind.UndefinedKeyword)
        )
      )
        continue
      text = text.slice(0, modifier.getStart(file)) + text.slice(modifier.end)
    }
    if (text !== src) sources.set(path, text)
  }
}

export function emitNative(src, overlay, entry, accessor = '', context = {}) {
  try {
    const sources = new Map(overlay)
    if (!sources.has(entry)) sources.set(entry, src)
    bindScriptGlobals(sources, entry, context)
    if (context.luaModules?.linkEntry) sources.set(entry, context.luaModules.linkEntry(sources.get(entry)))
    const driver = join(dirname(entry), '__geatsc_tstl_driver.ts')
    if (sources.has(driver)) throw Error('Upstream fixture collides with native driver')
    const name = './' + basename(entry).replace(/\.[cm]?[jt]sx?$/, '')
    // TestBuilder uses .__main(), .__result, a chain of literal subscripts,
    // or an empty accessor for the whole exports object. Read exactly once.
    const json = entry.endsWith('.json')
    const value = json
      ? 'subject' + accessor
      : !accessor && context.program
        ? observeExports(entry, context)
        : observeAccessor(entry, accessor, context)
    // A Lua chunk may end in a top-level return, even though a TS script
    // normally rejects it. A native script initializer is void. Capture
    // just that final expression in a fresh script binding for the driver.
    // Keep the original global scope and evaluate it exactly once.
    const scriptOptions = value === null ? context.program?.getCompilerOptions() : undefined
    let scriptResult = '{}'
    if (value === null && context.program) {
      const file = context.program.getSourceFiles().find((f) => resolve(f.fileName) === entry)
      const tail = file?.statements.at(-1)
      if (tail && context.ts.isReturnStatement(tail)) {
        const input = sources.get(entry)
        if (!input.endsWith(file.text)) throw Error('Cannot bind script result after a source transform')
        let id = '__geaScriptResult'
        while (input.includes(id)) id += '_'
        const start = input.length - file.text.length
        const result = tail.expression?.getText(file) ?? 'undefined'
        sources.set(
          entry,
          input.slice(0, start + tail.getStart(file)) + 'const ' + id + ' = (' + result + ');' + input.slice(start + tail.end)
        )
        scriptResult = id
      }
    }
    // A script has no module namespace. Execute it as the first root and
    // have a separate module observe the result or the empty export object.
    const imports = json
      ? 'import subject from ' + JSON.stringify(name)
      : value === 'subject' && context.commonJs
        ? 'import subject = require(' + JSON.stringify(name) + ')'
        : value === null
          ? 'export {}'
          : (value === '{}' || value === 'undefined' ? 'import ' : 'import * as subject from ') + JSON.stringify(name)
    sources.set(
      driver,
      `
      ${imports}
      ${process.env.QUEUED_PROMISES ? '' : 'declare global { interface Promise<T> { readonly state: number; readonly value?: T; readonly rejectionReason?: unknown } }'}
      declare function __geaObserveErrors(this: void, enabled: boolean): void
      const observed${json ? '' : observationType(entry, accessor, context)} = ${value ?? scriptResult}
      __geaObserveErrors(true)
      console.log("${marker}", typeof observed === "number" ? String(observed) : JSON.stringify(observed))
      __geaObserveErrors(false)
    `
    )
    const result = compile({
      rootFileNames: [
        ...(value === null ? [entry] : []),
        driver,
        ...(context.declarations ?? []),
        ...[...sources.keys()].filter((path) => path.endsWith('.d.ts'))
      ],
      projectFileName: null,
      sourceOverlay: sources,
      moduleResolution: context.moduleResolution,
      ...(context.ambientRequire ? { ambientTypePackages: [] } : {}),
      plugins: [...(context.luaModules ? [nativeLuaPlugin(context.luaModules)] : installedPlugins), observerPlugin(driver)],
      classicJsx: context.classicJsx,
      experimentalDecorators: context.experimentalDecorators,
      ...(scriptOptions ? { alwaysStrict: scriptOptions.alwaysStrict ?? scriptOptions.strict ?? false } : {}),
      strictNullChecks: context.strictNullChecks,
      resolveJsonModule: context.resolveJsonModule,
      throwOnEmptyJson: true,
      jsonNamespaceAsDefault: !!context.resolveJsonModule,
      commonJs: context.commonJs,
      verbatimModuleSyntax: context.verbatimModuleSyntax,
      useDefineForClassFields: context.useDefineForClassFields,
      globalThisAliases: ['_G'],
      luaExtensions: context.declarations?.length ? true : undefined,
      luaModuleArguments: context.moduleArguments ? { entry, values: context.moduleArguments } : undefined,
      luaPromiseMode: process.env.QUEUED_PROMISES ? 'queued' : 'tstl',
      luaNativeTrace: !!context.luaTraceTarget,
      luaBundle: !!context.luaBundle,
      luaTstlTables: true,
      luaMergeScriptEnums: true,
      luaDecoratorClassNames: true,
      luaSetmetatable: context.luaSetmetatable,
      unboundScriptGlobals: context.unboundScriptGlobals,
      closedScriptScope: true
    })
    if (!result.source) {
      const issue =
        result.refusals.find((r) => r.stage === 'certify' || r.stage === 'lower' || r.stage === 'print' || r.stage === 'abi') ??
        result.diagnostics.diagnostics.find((d) => d.severity === 'root') ??
        result.refusals[0] ??
        result.diagnostics.diagnostics[0]
      throw Error(issue?.reason ?? issue?.message ?? 'No C++ emitted')
    }

    return result.source
  } catch (error) {
    throw Object.assign(new Error(error.message, { cause: error }), { stage: 'refused' })
  }
}

export function executeNative(src, overlay, entry, accessor, context = {}) {
  const source = emitNative(src, overlay, entry, accessor, context)
  let stage = 'build'
  try {
    if (!execute) throw Error('Execution disabled in cpp-emit mode')
    runtime.sync(out)
    // Distinguish an uncaught JS exception from a native crash. Read the
    // message before process exit just as the upstream JS oracle does.
    writeIfChanged(
      program,
      source +
        `
int gea_test_entry() {
  // Match the upstream library's synchronous scheduling through the native
  // host contract. Production hosts retain their normal queued dispatch.
  ${
    process.env.QUEUED_PROMISES
      ? ''
      : `gea::detail::setPromiseJobSink([](gea::detail::PromiseJob&& job) {
    // Drain synchronously, but let continuations append to the current
    // drain instead of growing the C++ stack once per settled await.
    struct RestoreSink {
      gea::detail::PromiseJobSink previous;
      ~RestoreSink() { gea::detail::setPromiseJobSink(previous); }
    } restore{gea::detail::promiseJobSink()};
    gea::detail::setPromiseJobSink(nullptr);
    gea::detail::queuePromiseJob(std::move(job));
    gea::detail::drainPromiseJobs();
  });`
  }
  try {
    ${context.luaTraceTarget === '5.0' ? 'gea::runtime::SourceFrame::legacy = true;' : ''}
    ${context.luaModules?.observeDebug ? 'gea::runtime::SourceFrame::enabled = fixtureLuaHost().hasTraceback();' : ''}
    __gea_top_level();
    return 0;
  }
  catch (const gea::Value& thrown) {
    auto error = gea::host::runtimeErrorOf(thrown);
    const auto message = error ? error->message : gea::dynamicToString(thrown);
    std::fwrite(message.data(), 1, message.size(), stderr);
    return 73;
  }
}
`
    )
    writeIfChanged(shim, 'extern int gea_test_entry();\nint main() { return gea_test_entry(); }\n')
    const prebuilt = !runtimePchExcluded(source)
    const luaFlags = (option) => execFileSync('pkg-config', [option, 'luajit'], { encoding: 'utf8' }).trim().split(/\s+/)
    buildNative({
      out,
      units: [program, shim],
      // This define participates in the PCH key and is passed to every unit.
      includes: [`-I${out}`, '-DGEA_TSTL_NATIVE_OBSERVER=1', ...nativeHostIncludes, ...(context.luaModules ? luaFlags('--cflags') : [])],
      ...(context.luaModules ? { libraries: luaFlags('--libs') } : {}),
      pchExcludedUnits: prebuilt ? [shim] : [shim, program],
      ...(prebuilt ? {} : { runtime: 'single' })
    })
    stage = 'runtime'
    const run = spawnSync(join(out, nativeProgramName), { encoding: 'utf8', timeout: 10000, killSignal: 'SIGKILL' })
    if (run.error) throw run.error
    if (run.status === 73) {
      stage = 'exception'
      throw Error(run.stderr)
    }
    if (run.status !== 0) throw Error(`Native exit ${run.signal ?? run.status} ${run.stderr}`)
    const line = run.stdout.split('\n').findLast((s) => s.startsWith(marker + ' '))
    if (!line) throw Error('Native executable did not print a result')
    const text = line.slice(marker.length + 1)
    if (text === 'undefined') return undefined
    if (['NaN', 'Infinity', '-Infinity'].includes(text)) return Number(text)
    return JSON.parse(text)
  } catch (error) {
    throw Object.assign(new Error(error.message, { cause: error }), { stage })
  }
}
