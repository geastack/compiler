import assert from 'node:assert/strict'
import { runLuaPython } from '../scripts/lua-test-runtime.mjs'
import { resolve } from 'node:path'
import test from 'node:test'
import ts from 'typescript'
import { compile } from '../dist/compiler.js'

const entry = resolve(import.meta.dirname, 'lua-mapping.ts')
const dependency = resolve(import.meta.dirname, 'lua-dependency.ts')
const source = [
  'import { add } from "./lua-dependency"',
  'export const text = "\\0" + "123" + "\\0"',
  'export function run() {',
  '  return add(40)',
  '}'
].join('\r\n')
const extra = 'export function add(x: number) {\n  return x + 2\n}'
const request = {
  target: 'lua',
  rootFileNames: [entry],
  projectFileName: null,
  sourceOverlay: new Map([
    [entry, source],
    [dependency, extra]
  ])
}

test('Lua source positions survive nested functions, separate files, prelude text and export tables', () => {
  const plain = compile(request)
  const mapped = compile({ ...request, luaSourceMap: true })
  assert.ok(mapped.luaSource, JSON.stringify(mapped.refusals.slice(0, 3)))
  assert.equal(plain.luaSource, mapped.luaSource)
  assert.equal(plain.luaMappings, undefined)
  assert.ok(mapped.luaMappings?.length)
  const lines = mapped.luaSource.split('\n')
  const at = (m) => lines[m.generatedLine - 1].slice(m.generatedColumn)
  const mappings = mapped.luaMappings
  for (const [i, m] of mappings.entries()) {
    assert.ok(at(m).length)
    if (i) {
      const previous = mappings[i - 1]
      assert.ok(
        m.generatedLine > previous.generatedLine ||
          (m.generatedLine === previous.generatedLine && m.generatedColumn > previous.generatedColumn)
      )
    }
    const original = request.sourceOverlay.get(m.file).split(/\r?\n/)[m.line - 1]
    assert.ok(m.column >= 0 && m.column < original.length, JSON.stringify(m))
  }
  const has = (file, line, column, prefix) =>
    mappings.some((m) => m.file === file && m.line === line && m.column === column && at(m).startsWith(prefix))
  assert.ok(has(entry, 4, 2, 'do return'))
  assert.ok(has(dependency, 2, 2, 'do return'))
  assert.ok(has(entry, 2, 13, 'cells['))
  assert.ok(has(entry, 2, 13, '["text"]'))
  assert.ok(has(entry, 3, 0, 'function('))
  assert.ok(mappings.some((m) => m.name === 'run' && m.line === 3 && m.column === 16))
  assert.ok(mappings.some((m) => m.name === 'text' && m.line === 2 && m.column === 13))
  assert.ok(mappings.some((m) => m.name === 'x' && m.file === dependency && m.line === 1 && m.column === 20))
  runLuaPython(
    [
      'import sys;from lupa.lua54 import LuaRuntime;m=LuaRuntime().execute(sys.stdin.read());assert m.run()==42 and m.text=="\\x00123\\x00"'
    ],
    { input: mapped.luaSource }
  )
})

test('Debug names preserve closures and avoid reserved words and shadowing', () => {
  const code = [
    'export function read() {',
    '  function abc() {',
    '    return "foo"',
    '  }',
    '  /** @customName debugLabel **/',
    '  function other() { return abc() }',
    '  function v0() { return other() }',
    '  function and() { return v0() }',
    '  /** @customName DebugClass **/',
    '  class Example { read() { return and() } }',
    '  return new Example().read()',
    '}'
  ].join('\n')
  const result = compile({
    ...request,
    sourceOverlay: new Map([[entry, code]]),
    luaTstlSyntax: true,
    luaSourceMap: true,
    luaDebugNames: true
  })
  assert.ok(result.luaSource, JSON.stringify(result.refusals.slice(0, 3)))
  const lines = result.luaSource.split('\n')
  assert.match(result.luaSource, /local function debugLabel\(/)
  assert.match(result.luaSource, /local DebugClass = /)
  assert.doesNotMatch(result.luaSource, /local function (?:and|v0)\(/)
  for (const [generated, original] of [
    ['debugLabel', 'other'],
    ['DebugClass', 'Example']
  ]) {
    const point = result.luaMappings.find((m) => lines[m.generatedLine - 1].slice(m.generatedColumn).startsWith(generated))
    assert.equal(point?.name, original)
    assert.ok(code.split('\n')[point.line - 1].slice(point.column).startsWith(original))
  }
  for (const [pattern, expected] of [
    ['function abc(', 2],
    ['return "foo"', 3]
  ]) {
    const index = lines.findIndex((line) => line.includes(pattern))
    assert.ok(index >= 0, pattern)
    assert.ok(result.luaMappings.some((m) => m.file === entry && m.generatedLine === index + 1 && m.line === expected))
  }
  runLuaPython(['import sys;from lupa.lua54 import LuaRuntime;m=LuaRuntime().execute(sys.stdin.read());assert m.read()=="foo"'], {
    input: result.luaSource
  })
})

test('JSDoc follows live declarations and survives pruning without becoming Lua code', () => {
  const code = [
    '/** A pruned constant. */',
    'const pruned = 7',
    '/** A live function.',
    ' * @returns the answer',
    ' ]] error("not code") --',
    ' */',
    'export function answer() { return 42 }'
  ].join('\r\n')
  const input = {
    ...request,
    closedScriptScope: true,
    sourceOverlay: new Map([[entry, code]]),
    luaTstlSyntax: true,
    luaSourceMap: true
  }
  const result = compile({ ...input, luaPreserveComments: true })
  assert.ok(result.luaSource, JSON.stringify(result.refusals.slice(0, 3)))
  const lines = result.luaSource.split('\n')
  assert.equal(lines.filter((line) => line.includes('A pruned constant.')).length, 1)
  const first = lines.findIndex((line) => line.includes('A live function.'))
  assert.ok(first > 0)
  assert.match(lines[first + 4], /= function\(/)
  for (let i = 0; i < 4; i++) {
    assert.ok(lines[first + i].startsWith('-- '))
    assert.ok(result.luaMappings.some((m) => m.generatedLine === first + i + 1 && m.line === i + 3 && m.column === 0))
  }
  assert.doesNotMatch(compile(input).luaSource, /A live function|A pruned constant/)
  runLuaPython(['import sys;from lupa.lua54 import LuaRuntime;m=LuaRuntime().execute(sys.stdin.read());assert m.answer()==42'], {
    input: result.luaSource
  })
})

test('Private entry roots retain script bindings and initializer locations only on request', () => {
  const code = ['const abc = "foo";', 'const and = "bar";', 'const $$$ = "baz";', 'function inspect() { return abc; }'].join('\n')
  const input = {
    ...request,
    sourceOverlay: new Map([[entry, code]]),
    luaSourceMap: true,
    luaDebugNames: true,
    closedScriptScope: true
  }
  const ordinary = compile(input)
  assert.ok(ordinary.luaSource)
  assert.doesNotMatch(ordinary.luaSource, /"foo"|"bar"|"baz"/)
  const result = compile({ ...input, luaPreserveLocals: true })
  assert.ok(result.luaSource, JSON.stringify(result.refusals.slice(0, 3)))
  const lines = result.luaSource.split('\n')
  for (const [index, name] of ['abc', 'and', '$$$'].entries()) {
    const line = index + 1
    const location = result.luaMappings.find((m) => m.line === line && m.name === name)
    assert.equal(location?.column, 6)
    const value = ['"foo"', '"bar"', '"baz"'][index]
    const generatedLine = lines.findIndex((l) => l.includes(value)) + 1
    assert.ok(result.luaMappings.some((m) => m.line === line && m.column === 12 && m.generatedLine === generatedLine))
  }
  assert.match(result.luaSource, /local abc = /)
  assert.match(result.luaSource, /local function inspect\(/)
  assert.doesNotMatch(result.luaSource, /local (?:and|\$\$\$) = /)
  runLuaPython(
    [
      'import sys;from lupa.lua54 import LuaRuntime;m=LuaRuntime().execute(sys.stdin.read());assert m.abc is None and m.inspect is None and m["and"] is None'
    ],
    { input: result.luaSource }
  )
})

test('An unresolved class base throws at its mapped GetValue before class initialization', () => {
  const code = [
    'declare function observe(this: void, n: number): void',
    'observe(1)',
    '// @ts-ignore',
    'class Derived extends Missing { constructor() { super() } }',
    'observe(2)'
  ].join('\n')
  const result = compile({
    ...request,
    sourceOverlay: new Map([[entry, code]]),
    closedScriptScope: true,
    luaTstlSyntax: true,
    luaReceiverCheck: {},
    luaSourceMap: true,
    luaPreserveLocals: true
  })
  assert.ok(result.luaSource, JSON.stringify(result.refusals.slice(-3)))
  const lines = result.luaSource.split('\n')
  assert.ok(
    result.luaMappings.some((m) => m.line === 4 && m.column === 22 && lines[m.generatedLine - 1].includes('error(jsError.ReferenceError('))
  )
  runLuaPython(
    [
      'import sys;from lupa.lua54 import LuaRuntime;lua=LuaRuntime();lua.execute("calls=0;function observe(n) calls=calls+n end");ok,name=lua.eval("function(f) local ok,e=pcall(f);return ok,e.name end")(lua.compile(sys.stdin.read()));assert not ok and name=="ReferenceError" and lua.globals().calls==1'
    ],
    { input: result.luaSource }
  )
})

test('Debug namespace getters preserve live exports, private bindings and receiver reads', () => {
  const code = [
    '/** @customName Test2 **/',
    'namespace Test {',
    '  /** @customName Func2 **/',
    '  export function Func() { return "hi" }',
    '}',
    'export namespace View { export let n=1; export function increment() { ++n } }',
    'const foo = { bar() { this; } };',
    'export const result=Test.Func()'
  ].join('\n')
  const result = compile({
    ...request,
    sourceOverlay: new Map([[entry, code]]),
    closedScriptScope: true,
    luaTstlSyntax: true,
    luaSourceMap: true,
    luaDebugNames: true,
    luaPreserveLocals: true
  })
  assert.ok(result.luaSource, JSON.stringify(result.refusals.slice(-3)))
  assert.match(result.luaSource, /local Test2 = /)
  assert.match(result.luaSource, /Test2.Func2 = /)
  for (const [name, line] of [
    ['Test', 2],
    ['Func', 4],
    ['this', 7]
  ]) {
    assert.ok(
      result.luaMappings.some((m) => m.name === name && m.line === line && m.column === code.split('\n')[line - 1].indexOf(name)),
      name
    )
  }
  runLuaPython(
    [
      'import sys;from lupa.lua54 import LuaRuntime;m=LuaRuntime().execute(sys.stdin.read());assert m.Test is None and m.Test2 is None and m.result=="hi" and m.View.n==1;m.View.increment();assert m.View.n==2'
    ],
    { input: result.luaSource }
  )
})

test('Ambient @customName selects the real host binding with debug output off or on', () => {
  const code = [
    '/** @customName hostCall **/',
    'declare function callback(this: void, n: number): number',
    '/** @customName hostInput **/',
    'declare const value: number',
    'export function read() { return callback(value) }'
  ].join('\n')
  for (const enabled of [false, true]) {
    const result = compile({
      ...request,
      sourceOverlay: new Map([[entry, code]]),
      closedScriptScope: true,
      luaTstlSyntax: true,
      luaReceiverCheck: {},
      luaSourceMap: enabled,
      luaDebugNames: enabled,
      luaPreserveLocals: enabled
    })
    assert.ok(result.luaSource, JSON.stringify(result.refusals.slice(-3)))
    runLuaPython(
      [
        'import sys;from lupa.lua54 import LuaRuntime;lua=LuaRuntime();lua.execute("value=0;hostInput=40;function hostCall(n) return n+2 end");m=lua.execute(sys.stdin.read());assert m.read()==42;lua.execute("hostInput=1;function hostCall(n) return n+5 end");assert m.read()==6'
      ],
      { input: result.luaSource }
    )
  }
})

test('debug entry roots do not require a fictitious generic specialization', () => {
  const input = {
    ...request,
    closedScriptScope: true,
    luaSourceMap: true,
    luaPreserveLocals: true,
    luaTstlSyntax: true,
    strictNullChecks: true
  }
  const unused = compile({ ...input, sourceOverlay: new Map([[entry, 'function test<T>(it:Iterator<T>){it.return?.()}']]) })
  assert.ok(unused.luaSource, JSON.stringify(unused.refusals))
  const live = compile({
    ...input,
    sourceOverlay: new Map([[entry, 'function identity<T>(v:T){return v} export const result=identity(42)']])
  })
  assert.ok(live.luaSource, JSON.stringify(live.refusals))
  runLuaPython(['import sys;from lupa.lua54 import LuaRuntime;assert LuaRuntime().execute(sys.stdin.read()).result==42'], {
    input: live.luaSource
  })
})

test('Visitor comments surround the complete operation group and retain their statement coordinates', () => {
  const code = [
    'export function run(){',
    '  let foo = "bar";',
    '  foo = "baz";',
    '  return foo;',
    '}',
    'export function spin(){',
    '  while (true) {}',
    '}'
  ].join('\n')
  const groups = new Map([
    [
      ts.SyntaxKind[ts.SyntaxKind.VariableStatement],
      [{ leading: ['before declaration', '- second line'], trailing: [' after declaration'] }]
    ],
    [
      ts.SyntaxKind[ts.SyntaxKind.ExpressionStatement],
      [{ leading: ['-@param p T'], trailing: ['[[ line', '\r\nerror("must stay in comment")', ']]'] }]
    ],
    [
      ts.SyntaxKind[ts.SyntaxKind.WhileStatement],
      [{ leading: [['before loop', 'second line']], trailing: ['after loop', [], ['single line'], [']] error("not code") ]=]', 'last']] }]
    ]
  ])
  const options = {
    ...request,
    sourceOverlay: new Map([[entry, code]]),
    closedScriptScope: true,
    luaSourceMap: true,
    luaTstlSyntax: true,
    luaPreserveLocals: true,
    luaStatementComments: new Map([[entry, groups]])
  }
  const result = compile({ ...options, luaPreserveComments: true })
  assert.ok(result.luaSource, JSON.stringify(result.refusals.slice(-3)))
  const lines = result.luaSource.split('\n')
  function at(fragment, line, column = 2) {
    const matches = lines.flatMap((text, i) => (text.includes(fragment) ? [i] : []))
    assert.equal(matches.length, 1, fragment + ' in ' + result.luaSource)
    const index = matches[0]
    assert.ok(
      result.luaMappings.some((m) => m.generatedLine === index + 1 && m.generatedColumn === 0 && m.line === line && m.column === column),
      fragment
    )
    return index
  }
  const variable = at('--before declaration', 2)
  assert.equal(at('--- second line', 2), variable + 1)
  assert.ok(at('= "bar"', 2, 6) > variable)
  const trailing = at('-- after declaration', 2)
  assert.match(lines[trailing - 1], /^c\d+_\d+ = v\d+$/)
  const assignment = at('---@param p T', 3)
  assert.ok(assignment > trailing && at('= "baz"', 3) > assignment)
  assert.match(lines[at('-- [[ line', 3) - 1], /^c\d+_\d+ = v\d+$/)
  at('--error("must stay in comment")', 3)
  const loop = at('--[[before loop', 7)
  assert.equal(at('second line]]', 7), loop + 1)
  assert.match(lines[loop + 2], /^goto /)
  assert.match(lines[at('--after loop', 7) - 1], /^goto /)
  at('--[[]]', 7)
  at('--[[single line]]', 7)
  at('--[==[]] error("not code") ]=]', 7)
  assert.doesNotMatch(compile(options).luaSource, /before declaration|after loop/)
  runLuaPython(['import sys;from lupa.lua54 import LuaRuntime;m=LuaRuntime().execute(sys.stdin.read());assert m.run()=="baz"'], {
    input: result.luaSource
  })
})
