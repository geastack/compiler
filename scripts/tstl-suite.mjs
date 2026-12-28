// Run the upstream Jest definitions, including test.each and test builder
// factories, without a second checkout or a compiler dependency on TSTL.
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { resolve, posix } from 'node:path'
import { compile } from '../dist/compiler.js'
import { fileIdentityOf } from '../dist/identity/ids.js'
import { mapLua } from './tstl-source-map.mjs'
import { linkLuaModules, linkLuaHeader, linkExternalEntry } from './tstl-lua-modules.mjs'
const target = process.env.GEA_TSTL_TARGET ?? 'lua'
if (!['lua', 'cpp', 'cpp-emit'].includes(target)) throw Error('Expected lua, cpp or cpp-emit')
const native = target === 'lua' ? null : await import('./tstl-native.mjs')
const compare = target === 'lua' && process.env.GEA_TSTL_COMPARE === '1' ? await import('./tstl-native.mjs') : null
const nativeInputs = new WeakMap()
const nativeLuaSource = new WeakMap()
const projectRoots = new WeakMap()
const projectBundlePaths = new WeakMap()
const projectBundles = new Map()
const projectObservations = new WeakMap()
const comparisonCache = new Map()
const comparisonTotals = {}
function compareProgram(builder, args, fingerprint) {
  const key = JSON.stringify([fingerprint, builder.options, builder.accessor])
  let observation = comparisonCache.get(key)
  if (!observation) {
    try {
      const program = builder.getProgram()
      const errors = ts.getPreEmitDiagnostics(program).filter((d) => d.category === ts.DiagnosticCategory.Error)
      if (errors.length) observation = { kind: 'checker-error', code: errors[0].code }
      else {
        args[4].program = program
        if (!compare.emitNative(...args)) throw Error('Missing native output')
        observation = { kind: 'emitted' }
      }
    } catch (error) {
      observation = { kind: error.stage === 'refused' ? 'refused' : 'error', reason: error.message.slice(0, 170) }
    }
    comparisonCache.set(key, observation)
  }
  projectObservations.set(builder, observation)
  ;(state.observations ??= []).push(observation)
}
const req = createRequire(resolve(process.argv[2]))
const ts = req('typescript'),
  tstl = req('typescript-to-lua'),
  jest = req('jest-circus')
if (req('./package.json').version !== '1.37.6' || ts.version !== '6.0.2')
  throw Error('Expected TypeScriptToLua 1.37.6 and TypeScript 6.0.2')
const commit = '5a4b7c6637a1d75adcaa332a7ea66fe3d0b15848'
const input = execFileSync(
  'curl',
  ['--retry', '3', '-fsSL', 'https://codeload.github.com/TypeScriptToLua/TypeScriptToLua/tar.gz/' + commit],
  { maxBuffer: 16000000 }
)
if (createHash('sha256').update(input).digest('hex') !== '4b9cb9b79615851e11c5eef89b83ce107831d07b04cac789977d6d672d0a8ef1')
  throw Error('Upstream archive differs')
const files = JSON.parse(
  execFileSync(
    'python3',
    [
      '-c',
      `import sys,json,tarfile
files={}
with tarfile.open(fileobj=sys.stdin.buffer,mode='r|gz') as archive:
 for member in archive:
  path=member.name.split('/',1)[-1]
  if path.startswith('test/') and member.isfile() and path.endswith(('.ts','.lua','.json','.snap','.js')):
   files[path]=archive.extractfile(member).read().decode('utf8')
print(json.dumps(files))`
    ],
    { input, maxBuffer: 16000000 }
  )
)
const modules = new Map()
function load(file) {
  if (modules.has(file)) return modules.get(file)
  const contents = files[file]
  if (!contents) throw Error('Missing fixture ' + file)
  const dir = posix.dirname(file)
  const dependency = (id) => {
    if (id === 'fs')
      return {
        ...req(id),
        readdirSync: (path) => [
          ...new Set(
            Object.keys(files)
              .filter((f) => f.startsWith(path + '/'))
              .map((f) => f.slice(path.length + 1).split('/')[0])
          )
        ],
        readFileSync: (path, ...args) => files[path] ?? req('fs').readFileSync(path, ...args)
      }
    if (!id.startsWith('.')) return req(id)
    const name = posix.join(dir, id)
    if (name === 'src')
      return {
        ...tstl,
        // A library build in describe() normally writes into node_modules.
        // Expose its original TS at the configured virtual output paths.
        // Both geatsc targets compile the dependency from that same source.
        transpileProject(config) {
          if (jest.getState().currentlyRunningTest) throw Error('TSTL disk build ' + config)
          const dir = posix.dirname(resolve(config))
          const source = fixturePaths.get(resolve(config))
          const cfg = source && ts.parseConfigFileTextToJson(config, source).config
          if (!cfg?.compilerOptions?.outDir || cfg.tstl?.buildMode !== 'library') throw Error('Unsupported dependency project ' + config)
          const root = resolve(dir, cfg.compilerOptions.rootDir ?? '.')
          const out = resolve(dir, cfg.compilerOptions.outDir)
          const inputs = {}
          for (const [file, text] of [...fixturePaths]) {
            if (!file.startsWith(root + '/') || file.startsWith(out + '/') || !file.endsWith('.ts') || file.endsWith('.d.ts')) continue
            const target = resolve(out, posix.relative(root, file))
            if (fixturePaths.has(target) && fixturePaths.get(target) !== text) throw Error('Conflicting virtual dependency ' + file)
            fixturePaths.set(target, text)
            librarySources.add(target)
            inputs[file] = text
          }
          if (cfg.compilerOptions.declaration) {
            const dependency = tstl.createVirtualProgram(inputs, {
              declaration: true,
              emitDeclarationOnly: true,
              rootDir: root,
              outDir: out,
              target: ts.ScriptTarget.ESNext,
              module: ts.ModuleKind.ESNext,
              moduleResolution: ts.ModuleResolutionKind.Bundler,
              types: []
            })
            const built = dependency.emit(undefined, (name, content) => fixturePaths.set(resolve(name), content), undefined, true)
            if (built.emitSkipped) throw Error('Could not emit dependency declarations ' + config)
          }
        }
      }
    if (name.startsWith('src/')) return req('./dist/' + name.slice(4))
    return load(name + '.ts')
  }
  const js = ts.transpileModule(contents, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true }
  }).outputText
  const exports = {}
  modules.set(file, exports)
  new Function('require', 'exports', '__dirname', '__filename', js)(dependency, exports, dir, file)
  return exports
}
Object.assign(globalThis, {
  test: jest.test,
  it: jest.it,
  describe: jest.describe,
  expect: req('expect').expect,
  beforeAll: jest.beforeAll,
  afterAll: jest.afterAll,
  beforeEach: jest.beforeEach,
  afterEach: jest.afterEach
})
load('test/setup.ts')
const util = load('test/util.ts')
const { TestBuilder } = util
// ProjectTestBuilder calls the filesystem TSTL compiler directly. Supply
// the same fixture tree to the module builder instead, with no disk writes.
const librarySources = new Set()
const fixturePaths = new Map(Object.entries(files).map(([f, v]) => [resolve(f), v]))
util.testProject = (config) => {
  const dir = posix.dirname(resolve(config))
  const text = fixturePaths.get(resolve(config))
  if (!text) throw Error('Missing fixture ' + config)
  const cfg = ts.parseConfigFileTextToJson(config, text).config
  const project = util.testModule('')
  projectRoots.set(project, dir)
  // Resolve inherited paths and output roots relative to the config that
  // declared them. All reads, including extends, use the pinned project.
  if (cfg.compilerOptions?.paths || cfg.extends) {
    const { options } = ts.parseJsonConfigFileContent(
      cfg,
      {
        useCaseSensitiveFileNames: true,
        fileExists: (file) => fixturePaths.has(resolve(file)),
        readFile: (file) => fixturePaths.get(resolve(file)),
        readDirectory: () => []
      },
      dir,
      {},
      resolve(config)
    )
    if (options.paths) {
      const { paths, pathsBasePath, baseUrl, rootDir, outDir, ignoreDeprecations } = options
      project.setOptions({ paths, pathsBasePath, baseUrl, rootDir, outDir, ignoreDeprecations })
    }
  }
  if (cfg.tstl?.sourceMapTraceback) project.setOptions({ sourceMapTraceback: true })
  for (const [name, source] of fixturePaths) if (name.startsWith(dir + '/')) project.addExtraFile(name, source)
  project.setMainFileName(
    resolve(dir, cfg.tstl?.luaBundleEntry ?? cfg.files?.[0] ?? (fixturePaths.has(dir + '/main.ts') ? 'main.ts' : 'index.ts'))
  )
  project.getTsCode = function () {
    const source = fixturePaths.get(resolve(this.mainFileName))
    if (source === undefined) throw Error('Missing entry ' + this.mainFileName)
    return source
  }
  // TestBuilder's virtual readFile always returns an empty string. A
  // package exports map needs the actual package.json bytes. Use the
  // pinned checker with real directory entries for package index declarations too.
  if (
    project.options.paths ||
    cfg.compilerOptions?.moduleResolution?.toLowerCase() === 'node16' ||
    Object.keys(project.extraFiles).some((name) => name.includes('/node_modules/') && name.endsWith('/index.d.ts'))
  ) {
    let checked
    project.getProgram = function () {
      if (checked) return checked
      this.hasProgram = true
      const host = ts.createCompilerHost(this.options)
      const inputs = new Map(Object.entries(this.extraFiles).map(([name, value]) => [resolve(name), value]))
      inputs.set(resolve(this.mainFileName), this.getTsCode())
      if (this.options.paths) {
        const root = this.options.rootDir ?? this.options.baseUrl ?? this.options.pathsBasePath ?? dir
        for (const [name, source] of fixturePaths) if (name.startsWith(root + '/') && !inputs.has(name)) inputs.set(name, source)
      }
      const directories = new Set()
      for (const file of inputs.keys()) {
        for (let parent = posix.dirname(file); parent !== '/' && !directories.has(parent); parent = posix.dirname(parent))
          directories.add(parent)
      }
      const { fileExists, readFile, directoryExists } = host
      host.fileExists = (name) => inputs.has(resolve(name)) || fileExists(name)
      host.readFile = (name) => inputs.get(resolve(name)) ?? readFile(name)
      host.directoryExists = (name) => directories.has(resolve(name)) || directoryExists(name)
      const declarations = [...inputs.keys()].filter(
        (name) => name.startsWith(dir + '/') && name.endsWith('.d.ts') && !name.includes('/node_modules/')
      )
      checked = ts.createProgram([resolve(this.mainFileName), ...declarations], this.options, host)
      return checked
    }
  }
  if (cfg.tstl?.luaBundle) {
    const outPath = resolve(dir, cfg.tstl.luaBundle)
    projectBundlePaths.set(project, outPath)
    const compileProject = project.getLuaResult.bind(project)
    project.getLuaResult = () => {
      const result = compileProject()
      const file = result.transpiledFiles[0]
      const linked = file?.lua == null ? nativeLuaSource.get(project)?.() : undefined
      const lua = file?.lua ?? linked?.luaSource
      if (lua === undefined) return result
      projectBundles.set(lua, project)
      return { ...result, transpiledFiles: [{ ...file, lua, luaSourceMap: file?.luaSourceMap ?? linked?.luaSourceMap, outPath }] }
    }
  }
  return project
}
const languageTypes = posix.dirname(req.resolve('@typescript-to-lua/language-extensions/package.json'))
const snapshots = req('jest-snapshot')
expect.extend({ toMatchSnapshot: snapshots.toMatchSnapshot, toMatchInlineSnapshot: snapshots.toMatchInlineSnapshot })
const proto = TestBuilder.prototype,
  cache = new WeakMap()
let state
const results = new Map()
const receiverMessages = req('./dist/transformation/utils/diagnostics.js')
const preamble = '/// <reference lib="esnext" />\n'

// A custom Lua factory can supply the module's actual host arguments.
// Admit only direct variadic invocation with string literals whose Lua and
// JSON meanings coincide. Anything else requires a real Lua host.
function literalModuleArguments(builder) {
  if (!Object.hasOwn(builder, 'getLuaCodeWithWrapper')) return []
  const wrapper = builder.getLuaCodeWithWrapper('__module__')
  const call = /^\s*return\s*\(\s*function\s*\(\s*\.\.\.\s*\)\s*__module__\s*end\s*\)\s*\((.*)\)\s*$/s.exec(wrapper)
  if (!call || call[1].includes('\\')) return
  try {
    const values = JSON.parse('[' + call[1] + ']')
    if (values.every((value) => typeof value === 'string')) return values
  } catch {
    // A non-literal expression cannot be specialized.
  }
}

// This test VM has no external script linker. Ambient declarations in a
// script describe potential globals, but only a host or a header can install
// them. Leave modules, declaration files and supplied environments alone.
function unboundScriptGlobals(builder, entry, luaLinkage) {
  if (builder.luaHeader || builder.jsHeader) return undefined
  const file = builder
    .getProgram()
    .getSourceFiles()
    .find((file) => resolve(file.fileName) === entry)
  if (!file || file.isDeclarationFile || ts.isExternalModule(file)) return undefined
  const names = new Set()
  for (const statement of file.statements) {
    if (!(ts.getCombinedModifierFlags(statement) & ts.ModifierFlags.Ambient)) continue
    // A receiverless declaration may explicitly name a Lua environment
    // entry. Its link remains dynamic even if this VM supplied no header.
    // TestBuilder's unbound nodes can lack parent pointers. Read attached
    // declaration tags directly, before geatsc resolves the actual symbol.
    if (
      ts.isFunctionDeclaration(statement) &&
      statement.name &&
      statement.parameters[0]?.name.text === 'this' &&
      statement.parameters[0].type?.kind === ts.SyntaxKind.VoidKeyword &&
      statement.jsDoc?.some((doc) =>
        doc.tags?.some((tag) => tag.tagName.text.toLowerCase() === 'customname' && typeof tag.comment === 'string' && tag.comment.trim())
      )
    )
      luaLinkage.push(statement.name.text)
    if (
      (ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement) ||
        ts.isEnumDeclaration(statement) ||
        ts.isModuleDeclaration(statement)) &&
      statement.name &&
      ts.isIdentifier(statement.name)
    )
      names.add(statement.name.text)
    if (ts.isVariableStatement(statement))
      for (const declaration of statement.declarationList.declarations)
        if (ts.isIdentifier(declaration.name)) names.add(declaration.name.text)
  }
  return names
}

// Only execute TypeScript factories present in the pinned archive. Run them
// against the original checked nodes, then let both targets check and lower
// the transformed source. The upstream oracle retains the original program.
// Translate the literal/return subset of the pinned Lua visitor API back
// to TS nodes. Only the fixture supplies replacements. geatsc still owns
// checking, IR construction and code generation for both targets.
function visitorFactory(visitors) {
  return (context) => {
    const f = context.factory
    const originals = new WeakMap()
    function fromLua(node) {
      const original = originals.get(node)
      if (original) {
        const updated = f.cloneNode(original)
        for (const [comments, add] of [
          [node.leadingComments, ts.addSyntheticLeadingComment],
          [node.trailingComments, ts.addSyntheticTrailingComment]
        ]) {
          for (const comment of comments ?? [])
            add(
              updated,
              ts.SyntaxKind.MultiLineCommentTrivia,
              '* ' + (Array.isArray(comment) ? comment.join('\n') : comment).replaceAll('*/', '* /'),
              true
            )
        }
        return updated
      }
      if (tstl.isStringLiteral(node)) return f.createStringLiteral(node.value)
      if (tstl.isBooleanLiteral(node)) return node.kind === tstl.SyntaxKind.TrueKeyword ? f.createTrue() : f.createFalse()
      if (tstl.isNumericLiteral(node)) return f.createNumericLiteral(node.value)
      if (tstl.isReturnStatement(node) && node.expressions.length <= 1)
        return f.createReturnStatement(node.expressions.length ? fromLua(node.expressions[0]) : undefined)
      if (tstl.isTableExpression(node) && node.fields.every((field) => field.key && tstl.isStringLiteral(field.key)))
        return f.createObjectLiteralExpression(
          node.fields.map((field) => f.createPropertyAssignment(f.createStringLiteral(field.key.value), fromLua(field.value)))
        )
      throw Error('Unsupported Lua plugin replacement ' + node.kind)
    }
    const api = {
      superTransformStatements(node) {
        const item = {}
        originals.set(item, ts.visitEachChild(node, visit, context))
        return [item]
      },
      superTransformExpression(node) {
        if (ts.isStringLiteral(node)) return tstl.createStringLiteral(node.text, node)
        throw Error('Unsupported expression for Lua visitor ' + node.kind)
      }
    }
    function visit(node) {
      const visitor = visitors[node.kind]
      if (!visitor) return ts.visitEachChild(node, visit, context)
      const result = visitor(node, api)
      return Array.isArray(result) ? result.map(fromLua) : fromLua(result)
    }
    return (file) => ts.visitNode(file, visit)
  }
}

function fixtureHooks(builder) {
  const plugins = []
  for (const options of builder.options.luaPlugins ?? []) {
    const path = options.name && posix.relative(process.cwd(), resolve(options.name))
    const plugin = options.plugin ?? (path && files[path] ? load(path).default : undefined)
    if (plugin) plugins.push(typeof plugin === 'function' ? plugin(options) : plugin)
  }
  const diagnostics = []
  function run(phase, result) {
    for (const plugin of plugins) {
      if (!plugin[phase]) continue
      diagnostics.push(...(plugin[phase](builder.getProgram(), builder.options, ts.sys, result) ?? []))
    }
  }
  run('beforeTransform')
  const printers = plugins.filter((plugin) => plugin.printer)
  if (printers.length > 1) throw Error('Only one plugin can specify a printer')
  const sources =
    printers.length &&
    new Map(
      builder
        .getProgram()
        .getSourceFiles()
        .map((source) => [resolve(source.fileName), source])
    )
  // The host can wrap a rendered file. It has no TSTL statement tree:
  // pass the actual code as the file's opaque text, preserving geatsc's
  // operations and the bundle loader that ties the modules together.
  const printFile = printers.length
    ? (file, code) => {
        const program = builder.getProgram()
        const source = sources.get(resolve(file))
        if (!source) throw Error('Printer has no checked source for ' + file)
        const rendered = printers[0].printer(program, ts.sys, source.fileName, tstl.createFile([], new Set(), code))
        if (typeof rendered.code !== 'string' || !rendered.code.includes(code)) throw Error('A file wrapper must retain the emitted Lua')
        return rendered.code
      }
    : undefined
  return { plugins, diagnostics, run, printFile }
}

function transformInputs(builder, overlay, plugins) {
  const transforms = builder.options.plugins?.filter((p) => p.transform)
  const visitors = plugins.filter((p) => p.visitors).map((p) => visitorFactory(p.visitors))
  if (!transforms?.length && !visitors.length) return
  const program = builder.getProgram()
  const factories = []
  for (const { transform, type = 'program', import: member = 'default', ...options } of transforms ?? []) {
    const path = posix.relative(process.cwd(), resolve(transform))
    if (!files[path]) return req('./dist/transpilation/diagnostics.js').couldNotResolveFrom('transformer', transform, process.cwd())
    const factory = load(path)[member]
    switch (type) {
      case 'program':
        factories.push(factory(program, options))
        break
      case 'checker':
        factories.push(factory(program.getTypeChecker(), options))
        break
      case 'config':
        factories.push(factory(options))
        break
      case 'compilerOptions':
        factories.push(factory(program.getCompilerOptions(), options))
        break
      case 'raw':
        factories.push(factory)
        break
      default:
        throw Error('Unsupported transformer type ' + type)
    }
  }
  const sources = program.getSourceFiles().filter((f) => !f.isDeclarationFile && overlay.has(resolve(f.fileName)))
  const result = ts.transform(sources, [...factories, ...visitors], program.getCompilerOptions())
  try {
    const printer = ts.createPrinter()
    for (const file of result.transformed) overlay.set(resolve(file.fileName), printer.printFile(file))
  } finally {
    result.dispose()
  }
}

// Declaration output belongs to the source program, before runtime lowering
// or adding host bindings. Apply only the pinned declaration ABI annotation.
function publishDeclarations(builder, output) {
  const { declaration, composite, noImplicitSelf } = builder.options
  if (!declaration && !composite) return
  const bySource = new Map()
  for (const file of output.transpiledFiles) for (const source of file.sourceFiles) bySource.set(resolve(source.fileName), file)
  const afterDeclarations = noImplicitSelf ? [req('./dist/transpilation/transformers.js').noImplicitSelfTransformer] : []
  const write = (outPath, text, _bom, _onError, sourceFiles = []) => {
    if (!/\.d\.[cm]?ts(\.map)?$/.test(outPath)) return
    const key = resolve(sourceFiles[0]?.fileName ?? outPath.replace(/\.map$/, ''))
    let file = bySource.get(key)
    if (!file) {
      file = { sourceFiles, outPath }
      output.transpiledFiles.push(file)
      bySource.set(key, file)
    }
    file[outPath.endsWith('.map') ? 'declarationMap' : 'declaration'] = text
  }
  const result = builder.getProgram().emit(undefined, write, undefined, true, { afterDeclarations })
  if (result.diagnostics.length) output.diagnostics = ts.sortAndDeduplicateDiagnostics([...output.diagnostics, ...result.diagnostics])
}

// A Lua require uses dots as path separators. Check collisions with the
// same path mapping used when publishing files to the virtual project.
function luaOutputPaths(builder, entry) {
  const projectRoot = projectRoots.get(builder)
  const options = builder.options
  const configRoot = projectRoot ?? (options.configFilePath ? posix.dirname(resolve(options.configFilePath)) : undefined)
  const root = options.rootDir ? resolve(configRoot ?? '.', options.rootDir) : (configRoot ?? posix.dirname(entry))
  const dir = configRoot ? resolve(configRoot, options.outDir ?? '.') : (options.outDir ?? '.')
  const outputPath = (name) => (posix.isAbsolute(name) ? name : posix.join(dir, name))
  const destination = (file) => {
    const relative = posix
      .relative(root, file)
      .replace(/^(\.\.\/)+/, '')
      .replace(/^node_modules\//, 'lua_modules/')
    const stem = relative.slice(0, relative.length - posix.extname(relative).length)
    return outputPath(stem.replaceAll('.', '_') + '.' + (options.extension ?? 'lua').replace(/^\./, ''))
  }
  return { projectRoot, root, outputPath, destination }
}
function luaProjectDiagnostics(builder, overlay, paths) {
  const options = builder.options
  const diagnostics = []
  const factories = req('./dist/transpilation/diagnostics.js')
  if (options.luaBundle) {
    if (!options.luaBundleEntry) diagnostics.push(factories.luaBundleEntryIsRequired())
    if (options.buildMode === 'library') diagnostics.push(factories.cannotBundleLibrary())
    if (options.luaLibImport === 'inline') diagnostics.push(factories.usingLuaBundleWithInlineMightGenerateDuplicateCode())
  }
  if (!options.rootDir || paths.projectRoot) return diagnostics
  const program = builder.getProgram()
  const outputs = new Map()
  for (const file of program.getSourceFiles()) {
    const path = resolve(file.fileName)
    if (file.isDeclarationFile || !overlay.has(path)) continue
    if (!options.luaBundle) {
      const output = paths.destination(path)
      const previous = outputs.get(output)
      if (previous && previous !== path) diagnostics.push(factories.emitPathCollision(output, previous, path))
      outputs.set(output, path)
    }
    for (const statement of file.statements) {
      if (!ts.isImportDeclaration(statement) || statement.importClause?.isTypeOnly || !ts.isStringLiteral(statement.moduleSpecifier))
        continue
      const name = statement.moduleSpecifier.text
      if (!name.startsWith('.') || !posix.relative(paths.root, resolve(posix.dirname(path), name)).startsWith('../')) continue
      if (!program.getTypeChecker().getSymbolAtLocation(statement.moduleSpecifier))
        diagnostics.push(factories.couldNotResolveRequire(name, posix.relative(paths.root, path)))
    }
  }
  return diagnostics
}
proto.getLuaResult = function () {
  if (cache.has(this)) return cache.get(this)
  // Bundle tests execute a complete compiled project as the header of
  // an empty module. Its return must be the last statement. Observe the
  // project on both backends, not the unrelated empty module.
  const bundle = projectBundles.get(this.luaHeader)
  if (bundle && !this.getTsCode() && !Object.keys(this.extraFiles).length && !this.accessor) {
    state.attempts++
    const observation = projectObservations.get(bundle)
    if (observation) (state.observations ??= []).push(observation)
    if (nativeInputs.has(bundle)) nativeInputs.set(this, nativeInputs.get(bundle))
    state.emitted++
    const result = { diagnostics: [], transpiledFiles: [{ lua: '', outPath: 'main.lua' }] }
    cache.set(this, result)
    return result
  }
  if (this.options.types) this.options.types = this.options.types.map((t) => (t.endsWith('/language-extensions') ? languageTypes : t))
  const extensions = this.options.types?.includes(languageTypes)
  const luaSetmetatable = !this.luaHeader && !Object.keys(this.extraFiles).length ? true : undefined
  const moduleArguments = extensions && (native || compare) ? literalModuleArguments(this) : undefined
  const main = resolve(this.mainFileName)
  const overlay = new Map(Object.entries(this.extraFiles).map(([f, v]) => [resolve(f), v]))
  overlay.set(main, this.getTsCode())
  const mappedFiles = new Set()
  if (this.options.paths && projectRoots.has(this)) {
    for (const file of this.getProgram().getSourceFiles()) {
      const name = resolve(file.fileName)
      if (!fixturePaths.has(name)) continue
      if (!overlay.has(name)) overlay.set(name, fixturePaths.get(name))
      mappedFiles.add(name)
    }
  }
  const entry = this.options.luaBundleEntry ? resolve(this.options.luaBundleEntry) : main
  const src = overlay.get(entry)
  state.attempts++
  function diagnosed(builder, diagnostics) {
    state.diagnosed = true
    const output = { diagnostics, transpiledFiles: [] }
    cache.set(builder, output)
    return output
  }
  if (src === undefined && this.options.luaBundle && this.options.luaBundleEntry)
    return diagnosed(this, [req('./dist/transpilation/diagnostics.js').couldNotFindBundleEntryPoint(this.options.luaBundleEntry)])
  if (src === undefined) throw Error('Missing bundle entry ' + entry)
  const classicJsx =
    this.options.jsx === ts.JsxEmit.React
      ? {
          jsxFactory: this.options.jsxFactory,
          jsxFragmentFactory: this.options.jsxFragmentFactory
        }
      : undefined
  const experimentalDecorators = this.options.experimentalDecorators
  const strictNullChecks = this.options.strictNullChecks ?? this.options.strict
  const commonJs = this.options.module === ts.ModuleKind.CommonJS
  const verbatimModuleSyntax = this.options.verbatimModuleSyntax
  const useDefineForClassFields =
    this.options.useDefineForClassFields ?? (this.options.target ?? ts.ScriptTarget.ES5) >= ts.ScriptTarget.ES2022
  const luaLinkage = []
  const unbound = src.includes('declare') ? unboundScriptGlobals(this, entry, luaLinkage) : undefined
  state.input = src
  const hooks = fixtureHooks(this)
  const verbose = this.options.tstlVerbose ? (message) => console.log(message) : undefined
  verbose?.('Loaded ' + hooks.plugins.length + ' plugins')
  const fingerprint = JSON.stringify([
    entry,
    overlay.get(main),
    unbound && [...unbound],
    this.luaHeader,
    src,
    this.extraFiles,
    extensions,
    moduleArguments,
    classicJsx,
    experimentalDecorators,
    strictNullChecks,
    commonJs,
    verbatimModuleSyntax,
    useDefineForClassFields,
    this.options.baseUrl,
    this.options.paths,
    this.options.buildMode,
    this.options.noResolvePaths,
    this.options.removeComments,
    this.options.sourceMapTraceback,
    this.options.sourceMap,
    this.options.inlineSourceMap,
    this.options.inlineSources,
    this.options.sourceRoot,
    this.options.rootDir,
    this.options.outDir,
    this.options.luaLibImport,
    this.options.luaPlugins,
    this.options.plugins,
    this.options.resolveJsonModule,
    this.options.luaTarget,
    this.options.lua51AllowTryCatchInAsyncAwait,
    this.options.luaBundle,
    projectBundlePaths.get(this),
    this.options.noImplicitSelf,
    this.options.noImplicitGlobalVariables,
    this.ignoredDiagnostics
  ])
  // A JSON document must stay JSON, and a hashbang must stay on line one.
  const json = entry.endsWith('.json')
  const resolveJsonModule = json || !!this.options.resolveJsonModule || [...overlay.keys()].some((path) => path.endsWith('.json'))
  const transformError = transformInputs(this, overlay, hooks.plugins)
  if (transformError) {
    state.diagnosed = true
    const output = { diagnostics: [transformError], transpiledFiles: [] }
    cache.set(this, output)
    return output
  }
  const transformed = overlay.get(entry)
  overlay.set(
    entry,
    json
      ? transformed
      : transformed.startsWith('#!')
        ? transformed.replace(/^#![^\n]*\n?/, (line) => line.trimEnd() + '\n' + preamble)
        : preamble + transformed
  )
  // Only pinned, in-memory fixture plugins can contribute a resolver.
  const redirects = new Map()
  for (const plugin of this.options.luaPlugins ?? []) {
    if (!plugin.name) continue
    const name = posix.relative(process.cwd(), resolve(plugin.name))
    if (!files[name]?.includes('moduleResolution')) continue
    const redirect = load(name).default?.moduleResolution
    if (!redirect) continue
    const file = this.getProgram()
      .getSourceFiles()
      .find((f) => resolve(f.fileName) === entry)
    for (const statement of file?.statements ?? []) {
      if (!ts.isImportDeclaration(statement)) continue
      const id = statement.moduleSpecifier.text
      const path = redirect(id, entry, this.options, ts.sys)
      if (!path) continue
      const resolved = path.startsWith('.') ? resolve(posix.dirname(entry), path) : resolve(path)
      const lua = resolved.endsWith('.lua') ? resolved : resolved + '.lua'
      if (overlay.has(lua)) redirects.set(resolve(posix.dirname(entry), id), lua)
    }
  }
  // A TestBuilder can explicitly declare the Lua loader. Its ambient
  // contract belongs to the Lua host, independently of CommonJS wrappers.
  const ambientRequire =
    src.includes('require') &&
    this.getProgram()
      .getSourceFiles()
      .find((file) => resolve(file.fileName) === entry)
      ?.statements.some(
        (s) =>
          ts.isFunctionDeclaration(s) &&
          s.name?.text === 'require' &&
          !s.body &&
          s.parameters.length === 2 &&
          s.parameters[0].name.text === 'this' &&
          s.parameters[0].type?.kind === ts.SyntaxKind.VoidKeyword &&
          s.parameters[1].type?.kind === ts.SyntaxKind.StringKeyword &&
          s.type?.kind === ts.SyntaxKind.AnyKeyword
      )
  if (ambientRequire) unbound?.delete('require')
  // Handwritten input Lua may import its own upstream runtime. Link the
  // requested features and their transitive dependencies from that package,
  // independently of the array helpers emitted for geatsc-generated code.
  const runtimeRoot = resolve(posix.dirname(process.argv[2]), 'dist/lualib/universal')
  const readLibrary = (name) => req('fs').readFileSync(resolve(runtimeRoot, name + '.lua'), 'utf8')
  let linkedRuntime
  const hostLibrary = () => {
    if (this.options.luaLibImport !== 'require-minimal' || ambientRequire) return readLibrary('lualib_bundle')
    const manifest = JSON.parse(req('fs').readFileSync(resolve(runtimeRoot, 'lualib_module_info.json'), 'utf8'))
    const features = new Map()
    for (const [name, info] of Object.entries(manifest)) for (const key of info.exports) features.set(key, name)
    const needed = new Set()
    const collect = (name) => {
      if (needed.has(name)) return
      for (const dependency of manifest[name].dependencies ?? []) collect(dependency)
      needed.add(name)
    }
    for (const [file, source] of overlay) {
      if (!file.endsWith('.lua') || !source.includes('lualib_bundle')) continue
      const refs = source.match(/\b__TS__\w+/g)
      if (!refs || refs.some((key) => !features.has(key))) return readLibrary('lualib_bundle')
      for (const key of refs) collect(features.get(key))
    }
    if (!needed.size) return readLibrary('lualib_bundle')
    const keys = [...needed].flatMap((name) => manifest[name].exports)
    linkedRuntime = [...[...needed].map(readLibrary), 'return {' + keys.map((key) => key + '=' + key).join(',') + '}'].join('\n')
    return linkedRuntime
  }
  // Pass the upstream resolver's answer through the compiler's explicit
  // resolution map. Use the linked implementation for paired declarations.
  // Only hosts which explicitly ignore a missing Lua dependency may
  // supply the module at runtime. Resolved dependencies stay in the graph.
  const luaExternalModules = new Set()
  const externalDeclarations = []
  if (this.ignoredDiagnostics?.includes(req('./dist/transpilation/diagnostics.js').couldNotResolveRequire.code)) {
    const program = this.getProgram()
    const checker = program.getTypeChecker()
    for (const file of program.getSourceFiles()) {
      if (!overlay.has(resolve(file.fileName)) || file.isDeclarationFile) continue
      for (const statement of file.statements) {
        if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
        const name = statement.moduleSpecifier.text
        const symbol = checker.getSymbolAtLocation(statement.moduleSpecifier)
        if (!symbol) luaExternalModules.add(name)
        else if (resolve(file.fileName) === entry && name.startsWith('.')) {
          // A declaration can resolve in TS while its implementation is
          // provided only by the consuming Lua host. Retain the checked
          // contract when linking that external require.
          const stem = resolve(posix.dirname(entry), name)
          if (
            !overlay.has(stem + '.lua') &&
            !redirects.has(stem) &&
            overlay.has(stem + '.d.ts') &&
            symbol.declarations?.some((d) => ts.isSourceFile(d) && resolve(d.fileName) === stem + '.d.ts')
          )
            externalDeclarations.push(name)
        }
      }
    }
  }
  const moduleOptions = externalDeclarations.length
    ? { ...this.options, noResolvePaths: [...(this.options.noResolvePaths ?? []), ...externalDeclarations] }
    : this.options
  const luaModules =
    ambientRequire ||
    moduleOptions.noResolvePaths ||
    [...overlay].some(([path, text]) => path.endsWith('.lua') || (path.endsWith('.d.ts') && /@noResolution\b/i.test(text)))
      ? linkLuaModules(ts, overlay, entry, moduleOptions, redirects, hostLibrary, ambientRequire, () => this.getProgram())
      : undefined
  let nativeModules = native || compare ? linkLuaHeader(ts, this, entry, luaModules) : undefined
  if ((native || compare) && luaExternalModules.size) nativeModules = linkExternalEntry(this, entry, luaExternalModules, nativeModules)
  let moduleResolution
  if (this.options.paths || this.options.baseUrl || this.options.moduleResolution === ts.ModuleResolutionKind.Node16) {
    const program = this.getProgram()
    moduleResolution = new Map()
    for (const file of program.getSourceFiles()) {
      if (!overlay.has(resolve(file.fileName))) continue
      const targets = new Map()
      for (const statement of file.statements) {
        if (!(ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) || !statement.moduleSpecifier) continue
        const name = statement.moduleSpecifier.text
        const target = program.getTypeChecker().getSymbolAtLocation(statement.moduleSpecifier)
        const path = target?.declarations?.find(ts.isSourceFile)?.fileName
        if (!path) continue
        const implementation = resolve(path.replace(/\.d\.ts$/, '.ts'))
        if (overlay.has(implementation)) targets.set(name, implementation)
      }
      if (targets.size) moduleResolution.set(resolve(file.fileName), targets)
    }
  }
  if (luaModules?.resolution.size) {
    moduleResolution ??= new Map()
    moduleResolution.set(entry, new Map([...(moduleResolution.get(entry) ?? []), ...luaModules.resolution]))
  }
  if (compare)
    compareProgram(
      this,
      [
        src,
        overlay,
        entry,
        this.accessor,
        {
          ts,
          ambientRequire,
          luaModules: nativeModules,
          luaBundle: !!this.options.luaBundle,
          luaTraceTarget: this.options.luaTarget ?? 'universal',
          luaSetmetatable,
          moduleResolution,
          unboundScriptGlobals: unbound,
          classicJsx,
          experimentalDecorators,
          strictNullChecks,
          commonJs,
          resolveJsonModule,
          verbatimModuleSyntax,
          useDefineForClassFields,
          moduleArguments,
          declarations: extensions ? [resolve(languageTypes, 'index.d.ts')] : []
        }
      ],
      fingerprint
    )
  const shareArrays = !this.options.luaBundle && !luaModules && ['require', 'require-minimal'].includes(this.options.luaLibImport)
  const emitLua = () => {
    let r = hooks.printFile ? undefined : results.get(fingerprint)
    if (r) verbose?.('Reusing compiled ' + entry)
    if (!r) {
      verbose?.('Compiling ' + entry)
      const {
        luaSource: moduleSource,
        graph,
        sourceFileNames,
        luaMappings,
        luaArrayHelpers,
        refusals,
        diagnostics,
        luaReceiverDiagnostics,
        luaExtensionDiagnostics,
        luaSyntaxDiagnostics
      } = compile({
        rootFileNames: [
          entry,
          ...(extensions ? [resolve(languageTypes, 'index.d.ts')] : []),
          ...[...overlay.keys()].filter((f) => f.endsWith('.d.ts'))
        ],
        projectFileName: null,
        sourceOverlay: overlay,
        moduleResolution,
        globalThisAliases: ['_G'],
        target: 'lua',
        ...(ambientRequire ? { plugins: [], ambientTypePackages: [] } : {}),
        // Each TestBuilder execution owns a fresh VM with just this overlay.
        closedScriptScope: true,
        unboundScriptGlobals: luaLinkage.length ? new Set([...unbound].filter((name) => !luaLinkage.includes(name))) : unbound,
        classicJsx,
        experimentalDecorators,
        strictNullChecks,
        commonJs,
        resolveJsonModule,
        verbatimModuleSyntax,
        useDefineForClassFields,
        jsonNamespaceAsDefault: resolveJsonModule,
        luaLanguageVersion: this.options.luaTarget,
        lua51AllowTryCatchInAsyncAwait: this.options.lua51AllowTryCatchInAsyncAwait,
        luaSharedArrays: shareArrays,
        luaDebugNames: true,
        luaPreserveLocals: true,
        luaScriptGlobals: !this.options.noImplicitGlobalVariables,
        luaPreserveComments: this.options.removeComments !== true,
        luaHostSourceMap: !!this.options.sourceMapTraceback,
        luaSourceMap: !!(this.options.sourceMap || this.options.inlineSourceMap || this.options.sourceMapTraceback),
        luaTstlSyntax: true,
        luaBundle: !!this.options.luaBundle,
        luaBundlePrinter: hooks.printFile,
        luaExternalModules: luaExternalModules.size ? luaExternalModules : undefined,
        luaAllowedConstantDiagnostics: [2869, 2871, 2872].filter((code) => this.ignoredDiagnostics?.includes(code)),
        luaTstlTables: true,
        luaDecoratorClassNames: true,
        luaSetmetatable,
        luaReceiverCheck: { noImplicitSelf: !!this.options.noImplicitSelf },
        luaPromiseMode: process.env.QUEUED_PROMISES ? 'queued' : 'tstl'
      })
      const reason =
        refusals.find((x) => x.stage === 'certify' || x.stage === 'lower') ??
        diagnostics.diagnostics.find((d) => d.severity === 'root') ??
        diagnostics.diagnostics[0] ??
        refusals[0]
      const prefix = luaModules ? 'do\n' + luaModules.luaSource + 'end\n' : ''
      // The standalone compiler gives ambiguous inputs an ESM namespace.
      // A Lua script host has no namespace to return. Omit just that shell
      // for a certified, empty script. Explicit modules (even export {}),
      // linked loaders, comments and any executable operations stay intact.
      let luaSource = moduleSource
      if (moduleSource !== undefined && !graph.operations.size && !prefix && !this.options.luaBundle) {
        const source = this.getProgram()
          .getSourceFiles()
          .find((file) => resolve(file.fileName) === entry)
        if (
          source &&
          !ts.isExternalModule(source) &&
          !source.statements.length &&
          !ts.getShebang(source.text) &&
          (this.options.removeComments || !ts.getLeadingCommentRanges(source.text, 0)?.length)
        )
          luaSource = ''
      }
      // The project overlay can contain unrelated fixtures and packages.
      // Publish a local dependency only if this compilation linked its
      // executable region, including an otherwise empty side-effect module.
      let linkedFiles
      if (projectRoots.has(this) && !projectBundlePaths.has(this)) {
        linkedFiles = new Set()
        for (const region of graph.regions.values()) {
          if (region.role !== 'module-body') continue
          const file = sourceFileNames.get(fileIdentityOf(region.id))
          if (file) linkedFiles.add(resolve(file))
        }
      }
      r = {
        linkedFiles,
        luaArrayHelpers,
        ...(luaSource !== undefined && luaMappings
          ? mapLua(
              req('source-map').SourceMapGenerator,
              this.options,
              entry,
              overlay,
              luaMappings,
              prefix,
              luaSource,
              transformed,
              projectBundlePaths.get(this) ?? (this.options.luaBundle ? paths.outputPath(this.options.luaBundle) : undefined)
            )
          : { luaSource: luaSource === undefined ? undefined : prefix + luaSource }),
        luaReceiverDiagnostics: [...(luaReceiverDiagnostics ?? []), ...(luaExtensionDiagnostics ?? []), ...(luaSyntaxDiagnostics ?? [])],
        checkerCodes: diagnostics.diagnostics.flatMap((d) => {
          const m = /^checker\/(\d+)\//.exec(d.id)
          return d.severity === 'root' && m ? [Number(m[1])] : []
        }),
        reason: reason?.reason ?? reason?.message ?? JSON.stringify(reason) ?? 'no emit'
      }
      if (results.size > 500) results.clear()
      if (!hooks.printFile) results.set(fingerprint, r)
    }
    return r
  }
  const paths = luaOutputPaths(this, entry)
  if (!native && (this.options.rootDir || this.options.luaBundle)) {
    const diagnostics = luaProjectDiagnostics(this, overlay, paths)
    if (diagnostics.some((d) => d.category === ts.DiagnosticCategory.Error)) return diagnosed(this, diagnostics)
    hooks.diagnostics.push(...diagnostics)
  }
  // The execution VM consumes the linked entry. For project output also
  // publish the original Lua dependencies at their deployable module paths.
  const publishFiles = (r) => {
    const { projectRoot, root, outputPath, destination } = paths
    const helpers = new Map(r.luaArrayHelpers)
    const emitted = [
      {
        code: hooks.printFile && !this.options.luaBundle ? hooks.printFile(entry, r.luaSource) : r.luaSource,
        luaSourceMap: r.luaSourceMap,
        outPath: this.options.luaBundle ? outputPath(this.options.luaBundle) : destination(entry),
        sourceFiles: [{ fileName: this.mainFileName }]
      }
    ]
    if (!this.options.luaBundle) {
      for (const [file, code] of overlay) {
        if (file === entry || !file.startsWith(root + '/') || luaModules?.wrappers.has(file)) continue
        if (file.endsWith('.lua')) emitted.push({ code, outPath: destination(file), sourceFiles: [{ fileName: file }] })
        else if (
          file.endsWith('.ts') &&
          !file.endsWith('.d.ts') &&
          !overlay.has(file.slice(0, -3) + '.lua') &&
          (mappedFiles.has(file) ||
            librarySources.has(file) ||
            ((!projectRoot || r.linkedFiles?.has(file)) && !file.includes('/node_modules/')))
        ) {
          // A linked entry executes all dependencies. Preserve separately
          // importable source units for hosts requesting individual files.
          verbose?.('Compiling ' + file)
          const result = compile({
            rootFileNames: [file, ...[...overlay.keys()].filter((f) => f.endsWith('.d.ts'))],
            projectFileName: null,
            sourceOverlay: new Map([...overlay, [file, preamble + code]]),
            moduleResolution,
            target: 'lua',
            closedScriptScope: true,
            luaTstlSyntax: true,
            luaTstlTables: true,
            luaReceiverCheck: { noImplicitSelf: !!this.options.noImplicitSelf },
            luaSharedArrays: shareArrays || librarySources.has(file),
            luaSourceMap: !!this.options.sourceMap,
            luaDebugNames: true,
            luaPreserveComments: this.options.removeComments !== true,
            luaLanguageVersion: this.options.luaTarget,
            strictNullChecks,
            commonJs,
            resolveJsonModule,
            experimentalDecorators,
            useDefineForClassFields
          })
          if (result.luaSource === undefined)
            throw Error('Could not emit ' + file + ': ' + (result.refusals[0]?.reason ?? result.diagnostics.diagnostics[0]?.message))
          for (const [name, body] of result.luaArrayHelpers ?? []) helpers.set(name, body)
          emitted.push({
            code: hooks.printFile ? hooks.printFile(file, result.luaSource) : result.luaSource,
            outPath: destination(file),
            sourceFiles: [{ fileName: file }]
          })
        }
      }
    }
    if (linkedRuntime && !this.options.luaBundle)
      emitted.push({ code: linkedRuntime, outPath: outputPath('lualib_bundle.lua'), sourceFiles: [] })
    if (helpers.size) {
      const outPath = outputPath('lualib_bundle.lua')
      if (emitted.some((file) => file.outPath === outPath)) throw Error('Conflicting runtime module ' + outPath)
      const code = [...helpers.values(), 'return {' + [...helpers.keys()].map((k) => k + '=' + k).join(',') + '}'].join('\n')
      emitted.push({ code, outPath, sourceFiles: [] })
    }
    hooks.run('afterPrint', emitted)
    hooks.run('beforeEmit', emitted)
    if (verbose) for (const file of emitted) verbose('Emitting ' + file.outPath)
    const output = { diagnostics: hooks.diagnostics, transpiledFiles: emitted.map(({ code, ...file }) => ({ ...file, lua: code })) }
    publishDeclarations(this, output)
    hooks.run('afterEmit', emitted)
    verbose?.('Emit finished!')
    return output
  }
  if (native) {
    // Ask the pinned checker with the upstream options, even for printer
    // cases that explicitly disable semantic checking. Track these separately.
    const diagnostics = ts.getPreEmitDiagnostics(this.getProgram())
    const errors = diagnostics.filter((d) => d.category === ts.DiagnosticCategory.Error)
    if (errors.length) {
      state.invalid = errors.map((d) => d.code)
      state.reason = ts.flattenDiagnosticMessageText(errors[0].messageText, ' ')
    } else {
      const args = [
        src,
        overlay,
        entry,
        this.accessor,
        {
          program: this.getProgram(),
          ts,
          ambientRequire,
          luaModules: nativeModules,
          luaBundle: !!this.options.luaBundle,
          luaTraceTarget: this.options.luaTarget ?? 'universal',
          luaSetmetatable,
          moduleResolution,
          unboundScriptGlobals: unbound,
          classicJsx,
          experimentalDecorators,
          strictNullChecks,
          commonJs,
          resolveJsonModule,
          verbatimModuleSyntax,
          useDefineForClassFields,
          moduleArguments,
          declarations: extensions ? [resolve(languageTypes, 'index.d.ts')] : []
        }
      ]
      nativeInputs.set(this, args)
      // Some tests assert properties of the generated Lua before or after
      // executing the subject. Supply genuine source on demand, leaving
      // C++ emission, execution and accounting entirely independent.
      if (target === 'cpp') nativeLuaSource.set(this, emitLua)
      if (target === 'cpp-emit') {
        try {
          if (!native.emitNative(...args)) throw Error('No C++ emitted')
          state.emitted++
        } catch (e) {
          state.refusal = e.message
          throw e
        }
      }
    }
    const linked = target === 'cpp' && projectRoots.has(this) && !errors.length ? emitLua() : undefined
    const output = linked?.luaSource !== undefined ? { ...publishFiles(linked), diagnostics } : { diagnostics, transpiledFiles: [] }
    cache.set(this, output)
    return output
  }
  const r = emitLua()
  if (r.luaReceiverDiagnostics?.length) {
    // geatsc decides whether the assignment is invalid. The pinned upstream
    // factory supplies the wording, code and diagnostic source for Jest.
    const program = this.getProgram()
    const diagnostics = r.luaReceiverDiagnostics.map((d) => {
      const file = program.getSourceFiles().find((f) => resolve(f.fileName) === d.fileName)
      if (!file) throw Error('Missing diagnostic source ' + d.fileName)
      const start = d.start - (d.fileName === entry ? preamble.length : 0)
      if (d.kind === 'unsupportedJsxEmit') return req('./dist/transpilation/diagnostics.js').unsupportedJsxEmit()
      const message =
        d.kind === 'unsupportedProperty'
          ? receiverMessages[d.kind](file, d.name, d.property)
          : d.kind === 'annotationInvalidArgumentCount'
            ? receiverMessages[d.kind](file, d.name, d.got, d.expected)
            : d.kind === 'cannotAssignToNodeOfKind'
              ? receiverMessages[d.kind](file, req('./dist/LuaAST.js').SyntaxKind[d.name])
              : d.kind === 'unsupportedForTarget' || d.kind === 'unsupportedForTargetButOverrideAvailable'
                ? receiverMessages[d.kind](file, d.name, d.target ?? this.options.luaTarget, d.override)
                : receiverMessages[d.kind](file, d.kind === 'unsupportedNodeKind' ? ts.SyntaxKind[d.name] : d.name)
      return { ...message, start, length: d.length }
    })
    state.diagnosed = true
    const output = {
      diagnostics: ts.sortAndDeduplicateDiagnostics([...ts.getPreEmitDiagnostics(program), ...diagnostics]),
      transpiledFiles: []
    }
    cache.set(this, output)
    return output
  }
  if (r.luaSource === undefined) {
    // A checker error is a normal diagnostic result in TestBuilder. This
    // matters for expectNoTranspileException, which only checks for a crash.
    // Keep refusals when a test actually needs an emitted file.
    state.refusal = r.reason
    if (r.checkerCodes.length) {
      const diagnostics = ts.getPreEmitDiagnostics(this.getProgram())
      if (r.checkerCodes.every((code) => diagnostics.some((d) => d.code === code))) {
        state.diagnosed = true
        const output = { diagnostics, transpiledFiles: [] }
        cache.set(this, output)
        return output
      }
    }
    throw Error(state.refusal)
  }
  state.emitted++
  const output = publishFiles(r)
  cache.set(this, output)
  return output
}
proto.getMainLuaFileResult = function () {
  const file = this.getLuaResult().transpiledFiles[0]
  if (!file && nativeLuaSource.has(this)) {
    const { luaSource, luaSourceMap, reason } = nativeLuaSource.get(this)()
    if (luaSource === undefined) throw Error('Lua source assertion requires emitted Lua: ' + reason)
    return { lua: luaSource, luaSourceMap, outPath: 'main.lua', sourceFiles: [{ fileName: this.mainFileName }] }
  }
  if (!file) throw Error('geatsc stopped after diagnostics and did not publish Lua')
  return file
}
// TSTL's JSON adapter takes one-based Lua arrays. Only translate returned
// values at the host boundary. Code and indexing inside the module stay intact.
// The upstream JS oracle removes undefined fields, converts null to
// undefined and represents empty objects as [] for its table comparison. Apply the same rule to decoded
// native values only when the test compares to that JS oracle.
const nativeOracle = new WeakSet()
const matchJs = proto.expectToMatchJsResult
proto.expectToMatchJsResult = function (...args) {
  nativeOracle.add(this)
  return matchJs.apply(this, args)
}
function comparableNative(value) {
  if (Array.isArray(value)) return value.map(comparableNative)
  if (value === null) return undefined
  if (typeof value !== 'object') return value
  const entries = Object.entries(value).filter(([, v]) => v !== undefined)
  return entries.length ? Object.fromEntries(entries.map(([k, v]) => [k, comparableNative(v)])) : []
}
const execute = proto.executeLua
proto.executeLua = function () {
  if (native) {
    this.getLuaResult()
    if (!nativeInputs.has(this)) throw Error('Upstream checker rejected the source')
    if (target === 'cpp-emit') throw Error('Execution not requested in cpp-emit')
    try {
      const value = native.executeNative(...nativeInputs.get(this))
      state.executed++
      // TestBuilder.executeLua maps a top-level JSON null to undefined
      // before either explicit assertions or JS comparison.
      if (value === null) return undefined
      return nativeOracle.has(this) ? comparableNative(value) : value
    } catch (e) {
      if (e.stage === 'exception') {
        state.executed++
        return new util.ExecutionError(e.message)
      }
      if (e.stage === 'refused') state.refusal = e.message
      else if (e.stage === 'build') state.buildFailure = e.message
      else state.executed++
      throw e
    }
  }
  // Compile using the requested dialect before selecting our execution VM.
  this.getLuaResult()
  state.executed++
  const requestedTarget = this.options.luaTarget
  // The upstream universal VM defaults to 5.5. Older dialects cannot
  // parse every emitted 5.4 instruction, so run those on the target VM.
  this.options.luaTarget =
    requestedTarget === tstl.LuaTarget.Lua55 || requestedTarget === tstl.LuaTarget.Universal ? tstl.LuaTarget.Lua55 : tstl.LuaTarget.Lua54
  const wrap = this.getLuaCodeWithWrapper.bind(this)
  this.getLuaCodeWithWrapper = (code) => `
 if debug and debug.sethook then debug.sethook(function() error("instruction limit") end,"",500000000) end
 local function normalize(t)
   if type(t)~="table" then return t end
   if getmetatable(t) and getmetatable(t).__name=="null" then return nil end
   local r={}
   if rawget(t,"length")~=nil and getmetatable(t) and getmetatable(t).__newindex then
     for i=0,t.length-1 do r[i+1]=normalize(t[i]) end
   else
     for k,v in pairs(t) do r[k]=normalize(v) end
   end
   return r
 end
 local ok,result=pcall(function()
 ${wrap(code)}
 end)
 -- The upstream VM reads failures through lua_tostring, which cannot
 -- extract a JS error object's message. Preserve the thrown message.
 if not ok then
   if type(result)=="table" and type(result.message)=="string" then error(result.message,0) end
   error(result,0)
 end
 return normalize(result)`
  try {
    return execute.call(this)
  } finally {
    this.options.luaTarget = requestedTarget
    this.getLuaCodeWithWrapper = wrap
  }
}
const filter = new RegExp(process.argv[3] ?? '.')
const specs = Object.keys(files)
  .filter((f) => f.endsWith('.spec.ts') && filter.test(f))
  .sort()
const totals = {}
for (const file of specs) {
  // These specs invoke the TSTL CLI, watcher or resolver directly, without
  // any TestBuilder compilation. Do not start a watcher or modify fixtures.
  if (!file.startsWith('test/unit/') && !/util\.test(Module|Function|Bundle|Expression|Project)/.test(files[file])) {
    console.log(JSON.stringify({ file, outsideFile: true }))
    totals.outsideFiles = (totals.outsideFiles ?? 0) + 1
    continue
  }
  projectBundles.clear()
  jest.resetState()
  const snapshotPath = posix.join(posix.dirname(file), '__snapshots__', posix.basename(file) + '.snap')
  const snapshotState = new snapshots.SnapshotState(snapshotPath, {
    updateSnapshot: 'none',
    snapshotFormat: { escapeString: false, printBasicPrototype: false }
  })
  if (files[snapshotPath]) new Function('exports', files[snapshotPath])(snapshotState._snapshotData)
  // A later printer assertion can throw before Jest reports a suppressed
  // diagnostic mismatch. Report each original comparison independently.
  // Never update a snapshot or substitute the matcher's answer.
  if (process.env.GEA_TSTL_AUDIT_SNAPSHOTS === '1') {
    const match = snapshotState.match.bind(snapshotState)
    snapshotState.match = (...args) => {
      const result = match(...args)
      const diagnostic = /: diagnostics [0-9]+$/.test(result.key)
      const detail = diagnostic && !result.pass ? { actual: result.actual, expected: result.expected } : {}
      process.stdout.write(JSON.stringify({ file, snapshot: result.key, diagnostic, pass: result.pass, ...detail }) + '\n')
      return result
    }
  }
  expect.setState({ snapshotState })
  state = { attempts: 0, emitted: 0, executed: 0 }
  const rows = new Map(),
    counts = {}
  console.log(JSON.stringify({ running: file }))
  jest.beforeEach(() => {
    state = { attempts: 0, emitted: 0, executed: 0 }
    const path = []
    for (let n = jest.getState().currentlyRunningTest; n?.parent; n = n.parent) path.unshift(n.name)
    const queue = rows.get(path.join(' ')) ?? []
    queue.push(state)
    rows.set(path.join(' '), queue)
    expect.setState({ currentTestName: path.join(' '), suppressedErrors: [] })
  })
  jest.afterEach(() => {
    // A following describe block may compile a project in beforeAll.
    // Its diagnostics belong to setup, never to the last completed case.
    state = { attempts: 0, emitted: 0, executed: 0 }
    const errors = expect.getState().suppressedErrors
    if (errors?.length) throw errors[0]
  })
  try {
    load(file)
  } catch (e) {
    console.log(JSON.stringify({ file, error: 'load ' + e.stack }))
    totals.load = (totals.load ?? 0) + 1
    continue
  }
  if (state.attempts) console.log(JSON.stringify({ file, topLevelAttempts: state.attempts }))
  if (process.env.MATCH) jest.setState({ ...jest.getState(), testNamePattern: new RegExp(process.env.MATCH) })
  const log = console.log
  const { testResults, unhandledErrors } = await jest.run()
  console.log = log
  if (unhandledErrors.length) {
    console.log(JSON.stringify({ file, unhandledErrors }))
    totals.error = (totals.error ?? 0) + unhandledErrors.length
  }
  for (const t of testResults) {
    const name = t.testPath.slice(1).join(' ')
    const s = t.status === 'skip' || t.status === 'todo' ? null : rows.get(name)?.shift()
    const msg = t.errors.join(' ').replace(/\s+/g, ' ').slice(0, 320)
    const status =
      s === null
        ? 'skip'
        : !s
          ? 'unavailable'
          : !s.attempts
            ? 'outside'
            : native && s.invalid
              ? 'checker-error'
              : native && s.buildFailure
                ? 'build-failed'
                : native && s.refusal
                  ? 'refused'
                  : target === 'cpp-emit' && s.emitted
                    ? 'cpp-emitted'
                    : native && !s.executed
                      ? 'no-native-assertion'
                      : s.refusal && (msg || !s.diagnosed)
                        ? 'refused'
                        : msg
                          ? s.executed
                            ? 'failed'
                            : 'compile-only-failure'
                          : s.executed
                            ? 'passed'
                            : s.emitted || s.diagnosed
                              ? 'compile-only'
                              : 'error'
    if (compare && s?.observations?.length) {
      const samples = s.observations
      const cpp =
        samples.find((o) => o.kind === 'error') ??
        samples.find((o) => o.kind === 'checker-error') ??
        samples.find((o) => o.kind === 'refused') ??
        samples[0]
      const key = cpp.kind + '/' + status
      comparisonTotals[key] = (comparisonTotals[key] ?? 0) + 1
      if (cpp.kind !== 'emitted' || status !== 'passed') console.log(JSON.stringify({ file, caseName: name, lua: status, cpp }))
    }
    counts[status] = (counts[status] ?? 0) + 1
    totals[status] = (totals[status] ?? 0) + 1
    if (process.env.FAILURES && msg && s?.attempts && status !== 'cpp-emitted')
      console.log(JSON.stringify({ file, name, status, error: (s.refusal ?? s.buildFailure ?? s.reason ?? msg).slice(0, 180) }))
    else if (process.env.DETAIL && s && status !== 'passed' && status !== 'cpp-emitted' && status !== 'outside')
      console.log(
        JSON.stringify({
          file,
          name,
          status,
          error: msg ? (s.refusal ?? s.buildFailure ?? s.reason ?? msg) : '',
          input: s.input?.slice(0, 2000)
        })
      )
  }
  if ([...rows.values()].some((q) => q.length)) throw Error('Unmatched Jest results in ' + file)
  console.log(JSON.stringify({ file, ...counts }))
}
if (compare) console.log(JSON.stringify({ comparisonTotals }))
console.log(JSON.stringify({ commit, target, files: specs.length, ...totals }))

if (
  (compare && Object.keys(comparisonTotals).some((k) => /^(refused|error)\//.test(k))) ||
  !specs.length ||
  totals['build-failed'] ||
  totals.failed ||
  totals.refused ||
  totals.load ||
  totals.unavailable ||
  totals.error ||
  totals['compile-only-failure']
)
  process.exitCode = 1
