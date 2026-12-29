import assert from 'node:assert/strict'
import { runLuaPython } from '../scripts/lua-test-runtime.mjs'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../dist/compiler.js'
import ts from 'typescript'
import { linkLuaModules } from '../scripts/tstl-lua-modules.mjs'

const entry = resolve(import.meta.dirname, 'lua-external-imports.ts')
const host = { luaTstlSyntax: true, luaExternalModules: new Set(['foo', 'bar']) }
function build(source, options = host, files = []) {
  return compile({
    target: 'lua',
    rootFileNames: [entry],
    projectFileName: null,
    sourceOverlay: new Map([[entry, source], ...files]),
    ...options
  })
}

function run(source, checks, files, options = host) {
  const result = build(source, options, files)
  assert.ok(result.luaSource, JSON.stringify([result.refusals.slice(0, 3), result.diagnostics.diagnostics.slice(0, 3)]))
  runLuaPython(['import sys;from lupa.lua54 import LuaRuntime;LuaRuntime().execute(sys.stdin.read())'], {
    input: 'local function loadEntry()\n' + result.luaSource + '\nend\n' + checks
  })
  return result.luaSource
}

test('A direct cyclic lexical read throws where evaluated and a delayed read sees the export', () => {
  const provider = resolve(import.meta.dirname, 'lua-cycle.ts')
  const main = 'import {early,lazy} from "./lua-cycle";export const value=true;export const result=[early,lazy()]'
  const dependency = 'import * as entry from "./lua-external-imports"; export const early=entry.value;export const lazy=()=>entry.value'
  run(main, 'local ok,e=pcall(loadEntry);assert(not ok and e.name=="ReferenceError")', [[provider, dependency]])
  run(main, 'local m=loadEntry();assert(m.result[0] and m.result[1])', [
    [
      provider,
      `import {value} from "./lua-external-imports";export let early=false
      try { early=value } catch(e) { early=e instanceof ReferenceError }
      export const lazy=()=>value`
    ]
  ])
})

test('A cyclic typeof read distinguishes a lexical declaration from a hoisted var', () => {
  const provider = resolve(import.meta.dirname, 'lua-cycle.ts')
  const main = 'import {early} from "./lua-cycle";export let value:number|undefined;export const result=early'
  const dependency = 'import {value} from "./lua-external-imports";export const early=typeof value'
  // Ordinary ES module mode. TSTL syntax independently diagnoses var.
  run(main, 'local ok,e=pcall(loadEntry);assert(not ok and e.name=="ReferenceError")', [[provider, dependency]], {})
  run(main.replace('let value', 'var value'), 'assert(loadEntry().result=="undefined")', [[provider, dependency]], {})
})

test('A verbatim specifier marked type still evaluates its module and exports no type binding', () => {
  const provider = resolve(import.meta.dirname, 'lua-types.ts')
  const lua = run(
    'import {type Type} from "./lua-types"; const unused:Type="bar"; export const loaded=(globalThis as any).moduleLoaded',
    'local m=loadEntry();assert(m.loaded==true and m.Type==nil)',
    [[provider, '(globalThis as any).moduleLoaded=true;export type Type=string;export const value=1']],
    { ...host, verbatimModuleSyntax: true, luaTstlTables: true, globalThisAliases: ['_G'] }
  )
  assert.doesNotMatch(lua, /function object\.defineProperty|local metadata =/)
})

test('Renamed Lua calls respect direct and aliased imports from source or external declarations', () => {
  const provider = resolve(import.meta.dirname, 'myimport.ts')
  const source = 'import {Test,Test as Aliased} from "./myimport";Test(); Aliased();'
  const declarations = '/** @customName Test2 **/\nexport declare function Test(this:void):void;'
  const options = { ...host, luaTstlTables: true, luaReceiverCheck: {} }
  const checks =
    'local calls=0;Test=function() error("wrong binding") end;Test2=function(...) assert(select("#",...)==0);calls=calls+1 end;'
  run(declarations.replace('export ', '') + '\nTest()', checks + 'loadEntry();assert(calls==1)', [], options)
  const implementation = '/** @customName Test2 **/\nexport function Test(this:void){calls++}\nexport let calls=0'
  run(source + 'export {calls} from "./myimport"', 'assert(loadEntry().calls==2)', [[provider, implementation]], options)
  run(implementation, 'local m=loadEntry();assert(m.Test==nil);m.Test2();assert(m.calls==1)', [], options)
  const overlay = new Map([
    [entry, source],
    [provider.replace(/\.ts$/, '.d.ts'), declarations]
  ])
  const linked = linkLuaModules(ts, overlay, entry, { noResolvePaths: ['./myimport'] }, new Map())
  run(
    source,
    checks +
      'require=function(name) assert(name=="./myimport");return {Test2=Test2} end;\n' +
      linked.luaSource +
      'loadEntry();assert(calls==2)',
    [...overlay],
    { ...options, moduleResolution: new Map([[entry, linked.resolution]]) }
  )
})

test('An explicit global declaration script supplies receiverless APIs across modules', () => {
  const api = resolve(import.meta.dirname, 'api.d.ts')
  const provider = resolve(import.meta.dirname, 'lua-api.ts')
  run(
    'import {read} from "./lua-api";setAPIValue(read()*5)',
    'local n;getAPIValue=function(...) assert(select("#",...)==0);return 8 end;setAPIValue=function(v) n=v end;loadEntry();assert(n==40)',
    [
      [api, '/** @noSelfInFile */\ndeclare function getAPIValue():number;declare function setAPIValue(n:number):void;'],
      [provider, 'export function read(){return getAPIValue()}']
    ],
    { ...host, rootFileNames: [entry, api], luaReceiverCheck: {}, luaTstlTables: true }
  )
})

test('Bundle file wrappers run on the actual module initializers and preserve order', () => {
  const provider = resolve(import.meta.dirname, 'lua-wrap.ts')
  const seen = new Set()
  run(
    'import {n} from "./lua-wrap"; export const result=n+1',
    'log="";local m=loadEntry();assert(log=="provider;entry;" and m.result==42)',
    [[provider, 'export const n=41']],
    {
      ...host,
      luaBundle: true,
      luaBundlePrinter(file, code) {
        assert.ok(!seen.has(file))
        seen.add(file)
        assert.ok(code.includes('run('))
        return 'log=log.."' + (file === entry ? 'entry;' : 'provider;') + '"\n' + code
      }
    }
  )
  assert.deepEqual(seen, new Set([entry, provider]))
})

test('A named import uses the VM loader once, even for an unused field', () => {
  run(
    `// @ts-ignore
    import { Foo, Bar as renamed } from 'foo'
    const __geaLuaExternal0 = 5
    export const result = renamed
    export const localValue = __geaLuaExternal0`,
    `local calls, reads = 0, ""
    require = function(name, ...)
      assert(name=="foo" and select("#",...)==0)
      calls = calls + 1
      return setmetatable({}, {__index=function(_, k) reads=reads..k return k.."!" end})
    end
    local entry = loadEntry()
    assert(calls==1 and reads=="FooBar" and entry.result=="Bar!" and entry.localValue==5)`
  )
})

test('External side effects retain order and a namespace is the real Lua module', () => {
  run(
    `import 'bar'
    // @ts-ignore
    import * as Foo from 'foo'
    export const result = Foo`,
    `local order, original = "", {}
    package.preload.bar = function() order=order.."bar" end
    package.preload.foo = function() order=order.."foo" return original end
    local entry = loadEntry()
    assert(order=="barfoo" and rawequal(entry.result,original))`
  )
})

test('Bare external keys pass unmodified to require in source order for named and renamed imports', () => {
  const keys = ['kebab-module', 'dollar$module', "singlequote'module", 'hash#module', 'space module']
  const imports = keys.map((key, index) => `import { ${index ? 'value as ' : ''}v${index} } from ${JSON.stringify(key)};`)
  run(
    imports.join('\n') + '\nexport const values = [v0,v1,v2,v3,v4];',
    `local keys = {${keys.map((key) => JSON.stringify(key)).join(',')}}
    local loads = 0
    require = function(key, ...)
      loads = loads + 1
      assert(key == keys[loads] and select("#",...) == 0)
      return { v0 = key, value = key }
    end
    local entry = loadEntry()
    assert(loads == #keys)
    for i, key in ipairs(keys) do assert(entry.values[i-1] == key) end`,
    [],
    { ...host, luaExternalModules: new Set(keys) }
  )
})

test('A combined external namespace import drops only a checker-erased default', () => {
  const source = 'import def, * as ns from "foo"; export const result=ns;'
  run(
    source,
    `local count, module = 0, setmetatable({}, {__index=function() error("unexpected field read") end})
    require = function(key) assert(key == "foo"); count = count + 1; return module end
    assert(rawequal(loadEntry().result, module) and count == 1)`
  )
  assert.ok(!build(source, { ...host, verbatimModuleSyntax: true }).luaSource)
  assert.ok(!build(source + ' export const other=def;').luaSource)
})

test('An ignored import still propagates a real require error', () => {
  for (const binding of ['{ Foo }', '* as Foo'])
    run(
      '// @ts-ignore\nimport ' + binding + ' from "foo"; Foo;',
      `package.preload.foo = function() error("loader failed",0) end
      local ok, err = pcall(loadEntry)
      assert(not ok and err=="loader failed")`
    )
})

test('A resolved checker dependency wins over the external loader', () => {
  const provider = resolve(import.meta.dirname, 'lua-external-provider.ts')
  run(
    'import { Foo } from "foo"; export const result=Foo',
    'require=function() error("unexpected loader") end; assert(loadEntry().result==42)',
    [[provider, 'export const Foo=42']],
    { ...host, moduleResolution: new Map([[entry, new Map([['foo', provider]])]]) }
  )
})

test('Default, unauthorized and relative imports still require normal module resolution', () => {
  const missing = '// @ts-ignore\nimport * as Foo from "foo"; Foo;'
  for (const options of [{}, { luaTstlSyntax: true }, { luaExternalModules: host.luaExternalModules }, { ...host, target: 'cpp' }]) {
    const result = build(missing, options)
    assert.ok(!result.luaSource && !result.source)
  }
  const invalid = ['./foo', '../foo', '/foo', 'a/../foo', 'a//foo', 'a\\foo', 'a\nfoo', 'c:/foo']
  const options = { ...host, luaExternalModules: new Set(invalid) }
  for (const name of [...invalid, 'other']) assert.ok(!build(missing.replace('"foo"', JSON.stringify(name)), options).luaSource)
})

test('External imports retain original specifier, binding and following statement coordinates', () => {
  const code = [
    '// @ts-ignore',
    'import { Value as first } from "foo";',
    '// @ts-ignore',
    'import * as other from "bar";',
    'export const pair = [first,other];'
  ]
  const options = { ...host, luaSourceMap: true, luaDebugNames: true, luaPreserveLocals: true, luaTstlTables: true, luaReceiverCheck: {} }
  const result = build(code.join('\r\n'), options)
  assert.ok(result.luaSource, JSON.stringify(result.refusals.slice(-3)))
  const generated = result.luaSource.split('\n')
  for (const [line, token] of [
    [2, '"foo"'],
    [2, 'Value'],
    [2, 'first'],
    [4, '"bar"'],
    [4, 'other'],
    [5, 'pair']
  ]) {
    const column = code[line - 1].indexOf(token)
    assert.ok(
      result.luaMappings.some(
        (p) => p.file === entry && p.line === line && p.column === column && generated[p.generatedLine - 1].includes(token)
      ),
      token
    )
  }
  for (const point of result.luaMappings) {
    assert.ok(point.line >= 1 && point.line <= code.length)
    assert.ok(point.column >= 0 && point.column < code[point.line - 1].length)
  }
})
