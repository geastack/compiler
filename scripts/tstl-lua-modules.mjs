// The upstream overlay can contain real Lua dependencies alongside .d.ts
// files. Link those modules in the fixture VM, using the same loader for
// native calls. Declared scalar contracts and dynamic require use separate ABIs.
import { luaIterationAt } from '../dist/semantics/normalize/lua-operators.js'
import { luaExternalImports } from '../dist/semantics/lua-external-modules.js'
import { luaAmbientGlobals } from '../dist/semantics/lua-receiver-diagnostics.js'
import { dirname, matchesGlob, resolve } from 'node:path'
import { noPluginCapabilities } from '../dist/plugins/model.js'

// This test VM has no external script linker. Ambient declarations in a
// script describe potential globals, but only a host or a header can install
// them. Leave modules, declaration files and supplied environments alone.
export function unboundScriptGlobals(ts, builder, entry, luaLinkage, extensions) {
  if (builder.luaHeader || builder.jsHeader) return undefined
  const program = builder.getProgram()
  const file = program.getSourceFiles().find((file) => resolve(file.fileName) === entry)
  if (!file || file.isDeclarationFile || ts.isExternalModule(file)) return undefined
  const names = new Set()
  // An explicit Lua calling convention describes a host binding even
  // when the script is only printed and its host has no test header.
  // Follow the declared type so an annotation on a separate interface
  // doesn't make unrelated script globals available.
  const checker = /@noself\b/i.test(file.text) ? program.getTypeChecker() : undefined
  const extensionChecker = extensions ? program.getTypeChecker() : undefined
  function register(declaration) {
    const name = declaration.name
    names.add(name.text)
    // A stateless LuaIterable is itself a host function. It can also
    // be returned by a declared factory. Keep both linked to the Lua
    // environment without supplying a placeholder or changing native lookup.
    if (extensionChecker && declaration.type && (ts.isVariableDeclaration(declaration) || ts.isFunctionDeclaration(declaration))) {
      const iteration = luaIterationAt(extensionChecker, declaration.type)
      if (
        (iteration === 'Iterable' || iteration === 'MultiIterable') &&
        extensionChecker.getSymbolAtLocation(name)?.declarations?.length === 1
      ) {
        luaLinkage.push(name.text)
        return
      }
    }
    if (!checker) return
    const type = checker.getTypeAtLocation(name)
    const annotated = (symbol) => symbol?.getJsDocTags(checker).some((tag) => tag.name.toLowerCase() === 'noself')
    if (annotated(checker.getSymbolAtLocation(name)) || annotated(type.symbol) || type.getProperties().some(annotated))
      luaLinkage.push(name.text)
  }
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
      register(statement)
    if (ts.isVariableStatement(statement))
      for (const declaration of statement.declarationList.declarations) if (ts.isIdentifier(declaration.name)) register(declaration)
  }
  return names
}

function loader(files, library, requireLibrary, entry) {
  const sources = [...files].filter(([name]) => name.endsWith('.lua'))
  // Keep the module's public dot name separate from the path used for
  // relative resolution and cache identity. Only canonical package paths
  // admit this spelling; other names are left untouched.
  const moduleRoot = dirname(entry) + '/node_modules/'
  const factories = sources.map(([name, body]) => {
    const relative = name.startsWith(moduleRoot) ? name.slice(moduleRoot.length, -4) : ''
    const canonical = /^[\w-]+(?:\/[\w-]+)*$/.test(relative) ? 'lua_modules.' + relative.replaceAll('/', '.') : name
    const key = JSON.stringify(canonical)
    const original = JSON.stringify(name)
    return (
      'factories[' + key + '] = function(require, ...)\n' + body + '\nend' + (name === canonical ? '' : '\npaths[' + original + ']=' + key)
    )
  })
  if (requireLibrary || sources.some(([, body]) => body.includes('lualib_bundle'))) {
    factories.push('factories["lualib_bundle"] = function()\n' + library() + '\nend')
  }
  return `local externalRequire = require
local factories, cache, paths = {}, {}, {}
${factories.join('\n')}
local function loadModule(path)
  if cache[path] then return cache[path] end
  local factory = factories[paths[path] or path]
  if not factory then return externalRequire(path) end
  local dir = path:match("^(.*)/")
  local function require(name)
    if factories[name] then return loadModule(name) end
    local file = name:gsub("%.", "/")
    -- Published Lua packages name modules from their package root.
    -- A sibling with the same basename must not shadow a root import.
    local base = path:match("^(.*/node_modules/@[^/]+/[^/]+)/")
      or path:match("^(.*/node_modules/[^/]+)/") or dir
    repeat
      for _, prefix in ipairs({base.."/", base.."/node_modules/"}) do
        for _, suffix in ipairs({".lua", "/index.lua", "/init.lua"}) do
          local target = prefix..file..suffix
          if paths[target] or factories[target] then return loadModule(target) end
        end
      end
      base = base:match("^(.*)/")
    until not base
    error("unresolved Lua dependency "..name.." in "..path)
  end
  local result = factory(require,path)
  if result == nil then result = true end
  cache[path] = result
  return result
end\n`
}

function scalar(ts, type) {
  if (type?.kind === ts.SyntaxKind.UnknownKeyword) return 'unknown'
  if (type?.kind === ts.SyntaxKind.VoidKeyword) return 'void'
  if (type?.kind === ts.SyntaxKind.StringKeyword) return 'string'
  if (type?.kind === ts.SyntaxKind.NumberKeyword) return 'number'
  if (type?.kind === ts.SyntaxKind.BooleanKeyword) return 'boolean'
}

function contract(ts, file, text, members) {
  const exports = []
  for (const statement of members ?? ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true).statements) {
    if (!members && !(ts.getCombinedModifierFlags(statement) & ts.ModifierFlags.Export)) return
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      const parameters = statement.parameters.filter((p) => p.name.getText() !== 'this')
      if (parameters.some((p) => p.dotDotDotToken || p.questionToken || !scalar(ts, p.type))) return
      const self =
        !/@noSelfInFile\b/.test(text) &&
        !/@noSelf\b/.test(statement.getFullText()) &&
        !statement.parameters.some((p) => p.name.getText() === 'this' && p.type?.kind === ts.SyntaxKind.VoidKeyword)
      exports.push({
        name: statement.name.text,
        key: /@customName\s+(\w+)/.exec(statement.getFullText())?.[1],
        self,
        params: parameters.map((p) => scalar(ts, p.type)),
        type: scalar(ts, statement.type)
      })
    } else if (ts.isVariableStatement(statement) && statement.declarationList.flags & ts.NodeFlags.Const) {
      for (const d of statement.declarationList.declarations) {
        if (!ts.isIdentifier(d.name)) return
        exports.push({
          name: d.name.text,
          type:
            (d.type && ts.isArrayTypeNode(d.type) && scalar(ts, d.type.elementType) === 'string' ? 'string[]' : scalar(ts, d.type)) ??
            (d.initializer && ts.isNumericLiteral(d.initializer) ? 'number' : undefined)
        })
      }
    } else return
  }
  if ((members || exports.length) && exports.every((e) => e.type)) return exports
}

export function linkLuaModules(ts, files, entry, options, redirects, library, ambientRequire, checkedProgram) {
  const resolution = new Map()
  const external = (name) => options.noResolvePaths?.some((pattern) => matchesGlob(name, pattern))
  const bindings = []
  const wrappers = []
  function register(stem, path, specifier, exports, global = false) {
    if (specifier) resolution.set(specifier, stem + '.ts')
    const wrapper = ['export {}']
    const init = '__geaLuaHost' + bindings.length
    bindings.push({ id: init, path, type: 'void', init: true })
    wrapper.push('declare function ' + init + '(this: void): void', init + '()')
    for (const { name, key, params, type, self } of exports) {
      const id = '__geaLuaHost' + bindings.length
      if (type === 'string[]') {
        // Copy a dense one-based host sequence through typed scalar calls.
        // Allocate the target array in geatsc so all TS reads share it.
        const at = id + 'At'
        bindings.push(
          { id, path, name, type: 'number', size: true },
          { id: at, path, name, type: 'string', params: ['number'], element: true }
        )
        wrapper.push(`declare function ${id}(this:void):number
          declare function ${at}(this:void,i:number):string
          export const ${name}:string[]=[]
          for(let i=0,n=${id}();i<n;++i) ${name}.push(${at}(i))`)
        continue
      }
      const args = (params ?? []).map((t, i) => 'p' + i + ': ' + t).join(', ')
      const call = id + '(' + (params ?? []).map((_, i) => 'p' + i).join(', ') + ')'
      wrapper.push('declare function ' + id + '(this: void' + (args ? ', ' + args : '') + '): ' + type)
      const signature = self ? args : 'this: void' + (args ? ', ' + args : '')
      wrapper.push(params ? `export function ${name}(${signature}): ${type} { return ${call} }` : `export const ${name}: ${type} = ${call}`)
      bindings.push({ id, path, name: key ?? name, type, params, self, global })
    }
    wrappers.push([stem + '.ts', wrapper.join('\n')])
  }
  function luaDependency(name) {
    if (external(name)) return
    const base = name.startsWith('.') ? dirname(entry) : resolve(dirname(entry), 'node_modules')
    const stem = resolve(base, name)
    if (!name.startsWith('.') && !stem.startsWith(base + '/')) return
    if (files.has(stem + '.ts') || files.has(stem + '/index.ts') || files.has(stem + '.js')) return
    return [stem + '.lua', stem + '/index.lua', stem + '/init.lua'].find((path) => files.has(path))
  }
  for (const [file, text] of files) {
    if (!file.endsWith('.d.ts')) continue
    const stem = file.slice(0, -5)
    if (files.has(stem + '.ts') || files.has(stem + '.js')) continue
    let path = redirects.get(stem) ?? stem + '.lua'
    if (text.includes('module')) {
      const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
      if (
        source.statements.length &&
        source.statements.every((s) => ts.isModuleDeclaration(s) && ts.isStringLiteral(s.name) && s.body && ts.isModuleBlock(s.body))
      ) {
        // A single ambient script may describe several package entrypoints.
        // Merge repeated declarations only within the same specifier.
        const groups = new Map()
        for (const statement of source.statements) {
          const name = statement.name.text
          if (!groups.has(name)) groups.set(name, [])
          groups.get(name).push(statement)
        }
        for (const [name, declarations] of groups) {
          const target =
            (groups.size === 1 && files.has(path) ? path : luaDependency(name)) ??
            (external(name) || /@noResolution\b/i.test(declarations[0].getFullText()) ? name : undefined)
          if (!target) continue
          const members = declarations.flatMap((s) => s.body.statements)
          const exports = contract(ts, file, text, members)
          if (exports) {
            const unresolved = target === name && /@noResolution\b/i.test(declarations[0].getFullText())
            const runtimePath = unresolved && options.buildMode === 'library' ? '@NoResolution:' + name : target
            register(target === name ? stem : target.slice(0, -4), runtimePath, name, exports)
          }
        }
        continue
      }
    }
    let specifier
    if (!files.has(path)) {
      specifier = options.noResolvePaths?.find((name) => name.startsWith('.') && resolve(dirname(entry), name) === stem)
      if (!specifier) continue
      path = specifier
    }
    const exports = contract(ts, file, text)
    if (exports) register(stem, path, specifier, exports)
  }
  // Side-effect imports can install globals instead of returning a module
  // table. Link the actual Lua initializer in dependency order, then use
  // only global function declarations resolved by the original checker.
  if (checkedProgram && files.get(entry).includes('import')) {
    const program = checkedProgram()
    const source = program.getSourceFiles().find((file) => resolve(file.fileName) === entry)
    const checker = program.getTypeChecker()
    for (const statement of source?.statements ?? []) {
      if (!ts.isImportDeclaration(statement) || statement.importClause || !ts.isStringLiteral(statement.moduleSpecifier)) continue
      const name = statement.moduleSpecifier.text
      if (resolution.has(name)) continue
      const path = luaDependency(name)
      if (!path) continue
      const stem = path.slice(0, -4)
      if (wrappers.some(([file]) => file === stem + '.ts')) {
        resolution.set(name, stem + '.ts')
        continue
      }
      const declaration = [stem + '.d.ts', resolve(dirname(entry), name + '.d.ts')].find((file) => files.has(file))
      const owner = declaration && program.getSourceFile(declaration)
      const exports = []
      if (owner && !ts.isExternalModule(owner)) {
        for (const node of owner.statements) {
          if (!ts.isFunctionDeclaration(node) || !node.name) continue
          const symbol = checker.resolveName(node.name.text, source, ts.SymbolFlags.Value, false)
          if (symbol?.valueDeclaration !== node || symbol.declarations?.length !== 1) continue
          const signature = contract(ts, declaration, owner.text, [node])?.[0]
          if (signature?.params) exports.push(signature)
        }
      }
      register(stem, path, name, exports, true)
      if (exports.length)
        files.set(entry, files.get(entry) + '\nimport {' + exports.map((e) => e.name).join(',') + '} from ' + JSON.stringify(name) + ';')
    }
  }
  if (ambientRequire) bindings.push({ id: 'require', type: 'any', params: ['string'], require: true })
  if (!bindings.length) return
  for (const [path, src] of wrappers) files.set(path, src)
  const lua =
    loader(files, library, ambientRequire && files.get(entry).includes('lualib_bundle'), entry) +
    bindings
      .map(({ id, path, name, params, self, type, init, size, element, global, require: isRequire }) => {
        if (isRequire)
          return `_G.require = function(name)
          name = name:gsub("^@NoResolution:", "")
          local path = ${JSON.stringify(dirname(entry) + '/')}..name..".lua"
          return loadModule((paths[path] or factories[path]) and path or name)
        end`
        // External imports use the host require directly, preserving the
        // library-mode marker for the final consumer's resolver.
        const load = (files.has(path) ? 'loadModule' : 'require') + '(' + JSON.stringify(path) + ')'
        if (init) return `_G.${id} = function() ${load} end`
        const member = global ? `_G[${JSON.stringify(name)}]` : `${load}[${JSON.stringify(name)}]`
        if (size) return `_G.${id} = function() return #${member} end`
        if (element) return `_G.${id} = function(i) return ${member}[i+1] end`
        return `_G.${id} = function(...) ${type === 'void' ? '' : 'return '}${member}${params ? (self ? '(nil, ...)' : '(...)') : ''} end`
      })
      .join('\n') +
    '\n'
  const globalWrites =
    ambientRequire &&
    ts
      .createSourceFile(entry, files.get(entry), ts.ScriptTarget.Latest, true)
      .statements.some(
        (s) =>
          ts.isVariableStatement(s) &&
          ts.getCombinedModifierFlags(s) & ts.ModifierFlags.Ambient &&
          s.declarationList.declarations.some((d) => d.name.text === '_G' && d.type?.kind === ts.SyntaxKind.AnyKeyword)
      )
  // TSTL gives detached module functions an implicit nil receiver. geatsc
  // passes only the arguments of a free call. The native VM performs this
  // adaptation in LuaHost::apply instead. Preserve require identity.
  const luaSource = ambientRequire
    ? lua +
      `
local rawRequire, detached = require, {}
_G.require = function(name)
  local value = rawRequire(name)
  if type(value) ~= "function" then return value end
  if not detached[value] then detached[value] = function(...) return value(nil, ...) end end
  return detached[value]
end
`
    : lua
  return { lua, luaSource, bindings, resolution, globalWrites, wrappers: new Set(wrappers.map(([file]) => file)) }
}

// A single interpreter per test keeps require() caches and mutations live.
// The bridge is linked only for tests that actually ship Lua sources.
export function nativeLuaPlugin({ lua, bindings, globalWrites, globalTable, observeDebug }) {
  const types = { unknown: 'gea::Value', any: 'gea::Value', void: 'void', string: 'std::string', number: 'double', boolean: 'bool' }
  const header = resolve(import.meta.dirname, 'tstl-lua-host.h')
  const preamble = [
    `#include "${header}"`,
    `static gea_fixture::LuaHost& fixtureLuaHost() {
  static gea_fixture::LuaHost vm(${JSON.stringify(lua)});
  return vm;
}`
  ]
  // An explicit ambient any can escape in a shorthand property. Keep
  // a single identity and perform the actual lookup at each read, even
  // after an alias was created or a Lua function changed the environment.
  if (globalTable)
    preamble.push(`gea::Value _G = [] {
  using V = gea::Value;
  auto handler = V::object();
  handler.setProperty(gea::PropertyKey::string("get"), V::box(V::Tag::Function,
    gea::CallableObject<V(V,V,V)>(+[](void*, V, V key, V receiver) {
      auto& host = fixtureLuaHost();
      if (host.call<bool>("__geaReadGlobal", key)) return receiver;
      return host.call<V>("__geaTakeGlobal");
    }, nullptr)));
  handler.setProperty(gea::PropertyKey::string("set"), V::box(V::Tag::Function,
    gea::CallableObject<bool(V,V,V,V)>(+[](void*, V, V key, V value, V) {
      fixtureLuaHost().call<void>("__geaWriteGlobal",key,value);
      return true;
    }, nullptr)));
  return V::proxy(V::object(), handler);
}();`)
  else if (globalWrites) preamble.push('gea::Value _G = gea::Value::object();')
  const roots = new Set()
  const methods = new Map()
  const preambles = new Map()
  if (observeDebug || globalTable) preambles.set('gea::json::observeErrors', preamble)
  const functions = new Map()
  for (const { id, params, type, root, name: member, require: isRequire } of bindings) {
    const name = 'fixtureLua' + preambles.size
    const args = (params ?? []).map((t, i) => types[t] + ' p' + i).join(', ')
    const values = (params ?? []).map((_, i) => ', p' + i).join('')
    if (root) {
      roots.add(root)
      methods.set(root + '.' + member, { kind: 'path', text: name })
    } else functions.set(id, name)
    preambles.set(name, preamble)
    const sync = globalWrites && !globalTable && isRequire ? 'fixtureLuaHost().writeGlobals(_G); ' : ''
    const call = isRequire ? 'requireModule(p0)' : `call<${types[type]}>("${id}"${values})`
    preamble.push(`static ${types[type]} ${name}(${args}) { ${sync}return fixtureLuaHost().${call}; }`)
  }
  return {
    name: 'upstream-lua-modules',
    instantiate: () => ({
      producers: () => [],
      lower: () => false,
      capabilities: {
        ...noPluginCapabilities,
        hostFunctions: functions,
        hostPreambles: preambles,
        hostNamespaces: { ...noPluginCapabilities.hostNamespaces, roots, methods }
      }
    })
  }
}

// A Lua header may supply an ambient array with extra fields and methods.
// Bind each checked scalar access to the actual table. Never copy the
// elements into a second array: method calls must observe preceding writes.
// Reject aliases and unsupported uses as a unit.
function linkArray(ts, checker, file, declaration, bindings, adapters) {
  const symbol = checker.getSymbolAtLocation(declaration.name)
  const root = declaration.name.text
  if (!symbol || !/^[A-Za-z_][A-Za-z_0-9]*$/.test(root)) return
  const type = checker.getTypeAtLocation(declaration.name)
  const base = type.target ?? type
  if (!checker.isArrayType(type) && (!base.isClassOrInterface() || !checker.getBaseTypes(base).some((t) => checker.isArrayType(t)))) return
  const edits = []
  const declarations = []
  const local = []
  let invalid = false
  function visit(node) {
    if (invalid || node === declaration) return
    if (!ts.isIdentifier(node) || checker.getSymbolAtLocation(node) !== symbol) return ts.forEachChild(node, visit)
    const access = node.parent
    if (access.expression !== node || ts.isOptionalChain(access)) return (invalid = true)
    let site = access,
      args = [],
      params = [],
      expression
    if (ts.isElementAccessExpression(access) && ts.isNumericLiteral(access.argumentExpression)) {
      args = [access.argumentExpression.getText(file)]
      params = ['number']
      expression = root + '[p0+1]'
      const write = access.parent
      if (ts.isBinaryExpression(write) && write.left === access && write.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        if (!ts.isExpressionStatement(write.parent) || !ts.isLiteralExpression(write.right)) return (invalid = true)
        site = write
        args.push(write.right.getText(file))
        expression += '=p1'
      }
    } else if (ts.isPropertyAccessExpression(access)) {
      const key = access.name.text
      const call = access.parent
      const field = root + '[' + JSON.stringify(key) + ']'
      if (ts.isCallExpression(call) && call.expression === access && !call.arguments.length && !call.questionDotToken) {
        site = call
        expression = field + '(' + root + ')'
      } else expression = key === 'length' ? '#' + root : field
    } else return (invalid = true)
    const result = checker.typeToString(checker.getTypeAtLocation(ts.isBinaryExpression(site) ? access : site))
    if (!['number', 'string', 'boolean'].includes(result)) return (invalid = true)
    const write = ts.isBinaryExpression(site)
    if (write) params.push(result)
    const id = '__geaLuaHeader' + (bindings.length + local.length)
    if (file.text.includes(id)) return (invalid = true)
    const names = params.map((_, n) => 'p' + n)
    const output = write ? 'void' : result
    local.push({ id, type: output, params, adapter: `_G.${id} = function(${names.join(',')}) ${write ? '' : 'return '}${expression} end` })
    declarations.push(`declare function ${id}(this:void${params.map((t, i) => ',p' + i + ':' + t).join('')}):${output};`)
    edits.push({ start: site.getStart(file), end: site.end, text: id + '(' + args.join(',') + ')' })
  }
  visit(file)
  if (invalid || !edits.length) return
  for (const { adapter, ...binding } of local) {
    bindings.push(binding)
    adapters.push(adapter)
  }
  return { edits, declarations }
}

// The header, console and custom constructors run in one VM. Only
// checked scalar signatures cross this ABI.
function linkScalarHeader(ts, checker, source, header, bindings, adapters, noImplicitSelf) {
  const edits = []
  const declarations = []
  let unsupported
  function adapter(params, type, body) {
    const id = '__geaLuaScalar' + bindings.length
    if (source.text.includes(id) || header?.includes(id)) throw Error('Fixture scalar binding collision')
    const names = params.map((_, i) => 'p' + i)
    declarations.push(`declare function ${id}(this:void${params.map((t, i) => ',' + names[i] + ':' + t).join('')}):${type};`)
    adapters.push(`_G.${id} = function(${names.join(',')}) ${body} end`)
    bindings.push({ id, params, type })
    return id
  }
  function bind(node, params, type, body, read = false) {
    const id = adapter(params, type, body)
    edits.push({ start: node.getStart(source), end: node.end, text: id + (read ? '()' : '') })
  }
  const reads = new Map()
  const constructors = new Map()
  let ambient
  function bindScalarCall(call) {
    const callee = call.expression
    const member = ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.name)
    const root = member ? callee.expression : callee
    if (!ts.isIdentifier(root) || ts.isOptionalChain(callee) || call.typeArguments) return
    const symbol = checker.getSymbolAtLocation(root)
    const variable = symbol?.valueDeclaration
    if (
      !variable ||
      !ts.isVariableDeclaration(variable) ||
      variable.getSourceFile() !== source ||
      !ts.isVariableDeclarationList(variable.parent) ||
      !(variable.parent.flags & ts.NodeFlags.Const) ||
      !(ts.getCombinedModifierFlags(variable) & ts.ModifierFlags.Ambient)
    )
      return
    // Keep the receiver decision in the same checker authority as the Lua
    // target. A table lookup passes no table argument on this convention.
    ambient ??= luaAmbientGlobals(checker, [source], noImplicitSelf)
    if (ambient.get(symbol) !== 'absent') return
    const signatures = checker.getTypeAtLocation(callee).getCallSignatures()
    const signature = signatures.length === 1 && signatures[0].getDeclaration()
    if (!signature || !ts.isCallSignatureDeclaration(signature) || signature.typeParameters) return
    const args = signature.parameters.filter((p) => p.name.getText() !== 'this')
    if (args.length !== call.arguments.length || args.some((p) => p.dotDotDotToken || p.questionToken || p.initializer)) return
    const type = scalar(ts, signature.type)
    const params = args.map((p) => scalar(ts, p.type))
    if (!['number', 'string', 'boolean', 'void'].includes(type)) return
    // A native call evaluates its operands before entering the Lua VM.
    // Admit only inert arguments so this cannot move an effect past a
    // header-provided __index or change the value of the callee.
    if (
      !call.arguments.every((a, i) =>
        params[i] === 'string'
          ? ts.isStringLiteralLike(a)
          : params[i] === 'number'
            ? ts.isNumericLiteral(a)
            : params[i] === 'boolean' && (a.kind === ts.SyntaxKind.TrueKeyword || a.kind === ts.SyntaxKind.FalseKeyword)
      )
    )
      return
    const lookup = '_G[' + JSON.stringify(root.text) + ']' + (member ? '[' + JSON.stringify(callee.name.text) + ']' : '')
    bind(callee, params, type, 'return ' + lookup + '(' + params.map((_, i) => 'p' + i).join(',') + ')')
  }
  if (header)
    for (const statement of source.statements) {
      if (ts.isClassDeclaration(statement) && statement.name) {
        for (const tag of ts.getJSDocTags(statement)) {
          if (tag.tagName.text.toLowerCase() === 'customconstructor' && typeof tag.comment === 'string' && tag.comment.trim())
            constructors.set(statement, tag.comment.trim())
        }
      }
      if (!ts.isVariableStatement(statement) || !(ts.getCombinedModifierFlags(statement) & ts.ModifierFlags.Ambient)) continue
      for (const d of statement.declarationList.declarations) {
        const t = scalar(ts, d.type)
        if (!ts.isIdentifier(d.name) || !['number', 'string', 'boolean'].includes(t)) continue
        const name = d.name.text
        if (!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(name) || !new RegExp('\\blocal\\s+' + name + '\\s*=').test(header)) continue
        const symbol = checker.getSymbolAtLocation(d.name)
        if (symbol) reads.set(symbol, { name, t })
      }
    }
  function visit(node) {
    if (header && ts.isCallExpression(node) && !ts.isOptionalChain(node)) bindScalarCall(node)
    if (constructors.size && ts.isNewExpression(node)) {
      const owner = checker.getSymbolAtLocation(node.expression)?.valueDeclaration
      const factory = constructors.get(owner)
      if (factory) {
        // An immediate scalar read does not expose the table. Call the
        // factory once, then do the actual lookup (including __index) in
        // Lua. Preserve the argument expressions and their evaluation order.
        const access = node.parent
        const signature = checker.getResolvedSignature(node)?.declaration
        const field = ts.isPropertyAccessExpression(access) && checker.getSymbolAtLocation(access.name)?.valueDeclaration
        const params = signature?.parameters.map((p) => scalar(ts, p.type))
        const type = field && scalar(ts, field.type)
        const primitive = (t) => ['number', 'string', 'boolean'].includes(t)
        if (
          !ts.isIdentifier(node.expression) ||
          node.typeArguments ||
          !node.arguments ||
          node.arguments.some(ts.isSpreadElement) ||
          !signature ||
          signature.parent !== owner ||
          signature.parameters.some((p) => p.dotDotDotToken || p.questionToken || p.initializer) ||
          params.length !== node.arguments.length ||
          !params.every(primitive) ||
          !field ||
          field.parent !== owner ||
          !ts.isPropertyDeclaration(field) ||
          field.questionToken ||
          !ts.isIdentifier(field.name) ||
          !primitive(type) ||
          ts.isOptionalChain(access) ||
          ts.isWriteAccess(access) ||
          ts.isDeleteExpression(access.parent)
        ) {
          unsupported = 'Unsupported Lua custom constructor result or signature: ' + factory
          return
        }
        const args = params.map((_, i) => 'p' + i).join(',')
        const id = adapter(params, type, `return _G[${JSON.stringify(factory)}](${args})[${JSON.stringify(field.name.text)}]`)
        edits.push({ start: node.getStart(source), end: node.expression.end, text: id }, { start: node.end, end: access.end, text: '' })
      }
    }
    if (ts.isIdentifier(node) && reads.has(checker.getSymbolAtLocation(node)) && !ts.isDeclarationName(node)) {
      const parent = node.parent
      if (ts.isReturnStatement(parent) || (ts.isCallExpression(parent) && parent.arguments.includes(node))) {
        const { name, t } = reads.get(checker.getSymbolAtLocation(node))
        bind(node, [], t, 'return ' + name, true)
      }
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && !ts.isOptionalChain(node)) {
      const access = node.expression
      const root = access.expression
      if (
        ts.isIdentifier(root) &&
        root.text === 'console' &&
        checker
          .getSymbolAtLocation(root)
          ?.declarations?.some((d) => d.getSourceFile().hasNoDefaultLib || /(?:^|\/)lib\.dom\.d\.ts$/i.test(d.getSourceFile().fileName))
      ) {
        const method = access.name.text
        const params = node.arguments.map((arg) => checker.typeToString(checker.getBaseTypeOfLiteralType(checker.getTypeAtLocation(arg))))
        if (params.every((t) => ['number', 'boolean', 'string'].includes(t))) {
          const start = method === 'assert' ? 1 : 0
          const args = params.slice(start).map((_, i) => 'p' + (i + start))
          const message =
            args.length > 1 &&
            params[start] === 'string' &&
            ts.isStringLiteral(node.arguments[start]) &&
            node.arguments[start].text.includes('%')
              ? 'string.format(' + args.join(',') + ')'
              : args.map((p) => 'tostring(' + p + ')').join('.." "..') || '""'
          if (method === 'assert' && params[0] === 'boolean')
            bind(access, params, 'void', 'if not p0 then error(' + (args.length ? message : '"assertion failed!"') + ',0) end')
          else if (method === 'trace') bind(access, params, 'void', 'print(debug.traceback(' + message + '))')
          else if (header && ['log', 'info', 'debug', 'warn', 'error'].includes(method))
            bind(access, params, 'void', 'print(' + message + ')')
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return { edits, declarations, unsupported }
}

// A TestBuilder header can install a named table whose methods have scalar
// ambient contracts. Connect the table through the native host namespace
// registry, without replacing the declared functions with TS implementations.
export function linkLuaHeader(ts, builder, entry, modules) {
  const program = builder.getProgram()
  const source = program.getSourceFile(entry) ?? program.getSourceFiles().find((file) => resolve(file.fileName) === entry)
  if (!source || (!builder.luaHeader && !source.text.includes('console'))) return modules
  const checker = program.getTypeChecker()
  const bindings = []
  const adapters = []
  const accesses = [linkScalarHeader(ts, checker, source, builder.luaHeader, bindings, adapters, !!builder.options?.noImplicitSelf)]
  let globalTable = false
  for (const statement of source.statements) {
    if (ts.isVariableStatement(statement) && ts.getCombinedModifierFlags(statement) & ts.ModifierFlags.Ambient) {
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name)) continue
        if (
          builder.luaHeader &&
          declaration.name.text === '_G' &&
          declaration.type?.kind === ts.SyntaxKind.AnyKeyword &&
          statement.declarationList.flags & ts.NodeFlags.Const &&
          checker.getSymbolAtLocation(declaration.name)?.valueDeclaration === declaration
        )
          globalTable = true
        const plan = linkArray(ts, checker, source, declaration, bindings, adapters)
        if (plan) accesses.push(plan)
      }
    }
    if (
      !ts.isModuleDeclaration(statement) ||
      !ts.isIdentifier(statement.name) ||
      !(ts.getCombinedModifierFlags(statement) & ts.ModifierFlags.Ambient) ||
      !statement.body ||
      !ts.isModuleBlock(statement.body)
    )
      continue
    const root = statement.name.text
    if (!/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(root)) continue
    for (const fn of statement.body.statements) {
      if (
        !ts.isFunctionDeclaration(fn) ||
        !fn.name ||
        fn.parameters[0]?.name.text !== 'this' ||
        fn.parameters[0]?.type?.kind !== ts.SyntaxKind.VoidKeyword
      )
        continue
      const type = scalar(ts, fn.type)
      const args = fn.parameters.slice(1)
      if (!type || args.some((p) => p.dotDotDotToken || p.questionToken || !scalar(ts, p.type))) continue
      const id = '__geaLuaHeader' + bindings.length
      const name = fn.name.text
      adapters.push(`_G.${id} = function(...) return ${root}[${JSON.stringify(name)}](...) end`)
      bindings.push({ root, name, id, type, params: args.map((p) => scalar(ts, p.type)) })
    }
  }
  // Only the native link consumes these restrictions. The paired Lua
  // comparison still runs independently against the original source.
  const refusal = accesses.find((a) => a.unsupported)?.unsupported
  // A header can change the debug environment without defining a TS
  // binding. Query the actual VM after running it, before module evaluation.
  const observeDebug = /\bdebug\b/.test(builder.luaHeader ?? '')
  if (!bindings.length && !refusal && !observeDebug && !globalTable) return modules
  if (globalTable) {
    if (/__gea(?:Read|Take|Write)Global/.test(source.text + builder.luaHeader + (modules?.lua ?? '')))
      throw Error('Fixture global binding collision')
    // Never recursively copy the VM environment if a global points back
    // at it. Perform the lookup once, including any __index metamethod.
    adapters.push(`do
  local env, result = _G
  function __geaReadGlobal(key)
    result = env[key]
    return rawequal(result,env)
  end
  function __geaTakeGlobal()
    local value = result
    result = nil
    return value
  end
  function __geaWriteGlobal(key,value) env[key]=value end
end`)
  }
  return {
    observeDebug,
    globalTable,
    linkEntry(text) {
      if (refusal) throw Error(refusal)
      if (!accesses.some((a) => a.edits.length)) return text
      if (!text.endsWith(source.text)) throw Error('Cannot link Lua header after a source transform')
      let body = source.text
      for (const edit of accesses.flatMap((a) => a.edits).sort((a, b) => b.start - a.start))
        body = body.slice(0, edit.start) + edit.text + body.slice(edit.end)
      return text.slice(0, text.length - source.text.length) + accesses.flatMap((a) => a.declarations).join('\n') + '\n' + body
    },
    globalWrites: modules?.globalWrites,
    bindings: [...(modules?.bindings ?? []), ...bindings],
    lua: (modules?.lua ?? '') + '\n' + (builder.luaHeader ?? '') + '\n' + adapters.join('\n') + '\n'
  }
}

// Use the same checked import normalization as the Lua backend, but bind
// the fresh loader to the native host's Lua interpreter. With no provider,
// require raises the real module-not-found error during initialization.
export function linkExternalEntry(builder, entry, names, modules) {
  if (modules?.linkEntry) return modules
  const program = builder.getProgram()
  const file = program.getSourceFiles().find((f) => resolve(f.fileName) === entry)
  if (!file) return modules
  const prepared = luaExternalImports(program, names)
  const id = prepared.loaders.get(file.fileName)
  const source = prepared.sources.get(file.fileName)
  if (!id || !source) return modules
  return {
    ...modules,
    lua: (modules?.lua ?? '') + '\n' + (builder.luaHeader ?? ''),
    bindings: [...(modules?.bindings ?? []), { id, type: 'any', params: ['string'], require: true }],
    linkEntry(text) {
      if (!text.endsWith(file.text)) throw Error('Cannot link external module after a source transform')
      return text.slice(0, text.length - file.text.length) + source
    }
  }
}
