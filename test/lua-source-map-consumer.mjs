import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { SourceMapConsumer, SourceMapGenerator } from 'source-map-js'
import { compile } from '../dist/compiler.js'
import { mapLua } from '../scripts/tstl-source-map.mjs'

// The upstream printer finds TSTL-specific helpers and expression spellings.
// Independently locate geatsc's instructions in the final chunk and compare
// the decoded positions with the original input, never with luaMappings.
const entry = resolve(import.meta.dirname, 'subject.ts')
function inspect(code, options = {}) {
  const preamble = '/// <reference lib="esnext" />\n'
  const files = new Map([[entry, code.startsWith('#!') ? code.replace('\n', '\n' + preamble) : preamble + code]])
  const result = compile({
    target: 'lua',
    projectFileName: null,
    rootFileNames: [entry],
    sourceOverlay: files,
    closedScriptScope: true,
    luaSourceMap: true,
    luaDebugNames: true,
    luaPreserveLocals: true,
    luaTstlSyntax: true,
    luaTstlTables: true,
    luaReceiverCheck: {},
    ...options
  })
  assert.ok(result.luaSource, JSON.stringify(result.refusals.slice(-3)))
  const { luaSource, luaSourceMap } = mapLua(
    SourceMapGenerator,
    { inlineSources: true },
    entry,
    files,
    result.luaMappings,
    result.luaShebang ? result.luaShebang + '\n' : '',
    result.luaSource,
    code
  )
  const consumer = new SourceMapConsumer(JSON.parse(luaSourceMap))
  assert.equal(consumer.sourceContentFor('subject.ts'), code)
  const original = code.split(/\r\n?|\n|\u2028|\u2029/)
  const lines = luaSource.split('\n')
  function check(pattern, line, token, name = null, occurrence = 0) {
    const found = lines.flatMap((text, index) => {
      const match = pattern.exec(text)
      return match ? [{ line: index + 1, column: match.index }] : []
    })
    const generated = found[occurrence]
    assert.ok(generated, String(pattern))
    const column = original[line - 1].indexOf(token)
    assert.ok(column >= 0, token)
    assert.deepEqual(consumer.originalPositionFor(generated), { source: 'subject.ts', line, column, name }, String(pattern))
  }
  return { check, luaSource, names: JSON.parse(luaSourceMap).names }
}

test('Lua entry interpreter lines precede the file prelude and keep source positions for LF and CRLF', () => {
  for (const newline of ['\n', '\r\n']) {
    const { luaSource, check } = inspect('#!/usr/bin/env lua' + newline + 'function abc() { return 42 }')
    assert.ok(luaSource.startsWith('#!/usr/bin/env lua\n'))
    assert.equal(luaSource.split('#!').length, 2)
    check(/function abc\(/, 2, 'function')
  }
})

test('Function starts, calls, returns and ends map independently across TS line separators', () => {
  const { check } = inspect('function abc() {\r  return def();\u2028}\u2029function def() {\r\n  return "foo";\n}')
  check(/function abc\(/, 1, 'function')
  check(/function def\(/, 4, 'function')
  check(/^v\d+ = v\d+\(\)$/, 2, 'def(')
  check(/do return v\d+ end/, 2, 'return')
  check(/do return "foo" end/, 5, 'return')
  check(/^end$/, 4, 'function', null, 2)
})

test('The enum read belongs to the access, distinct from its numeric initializer', () => {
  const { check } = inspect('const enum Letters { A = 2, B = 4 }\nconst result = Letters.A')
  check(/^v\d+ = 2\.0$/, 1, 'A =')
  check(/^v\d+ = v\d+\[v\d+\]$/, 2, 'Letters.A')
  check(/result = v\d+$/, 2, 'result', 'result')
})

for (const binding of ['{ Foo }', '* as Foo']) {
  test('External module call and binding retain their own coordinates for ' + binding, () => {
    const { check, names } = inspect('// @ts-ignore\nimport ' + binding + ' from "foo";\nFoo;', {
      luaExternalModules: new Set(['foo'])
    })
    check(/_ENV\["require"\]/, 2, '"foo"')
    check(/^v\d+ = "foo"$/, 2, '"foo"')
    check(/^v\d+ = (?:invokeReceiverless\(v\d+,|v\d+\()v\d+\)$/, 2, '"foo"')
    check(/Foo = v\d+$/, 2, 'Foo', 'Foo')
    assert.deepEqual(names, ['Foo'])
  })
}

test('Implicit constructors map to the class, explicit constructors and prototype links to their own syntax', () => {
  const { check } = inspect(
    [
      'class Empty {}',
      'class Base { value = "text" }',
      'class Child extends Base {',
      '  constructor() { super() }',
      '}',
      'export const instance = new Child()'
    ].join('\n')
  )
  for (const [i, token] of ['class Empty', 'class Base', 'constructor'].entries()) {
    const line = [1, 2, 4][i]
    check(/^local function initialize\(self,/, line, token, null, i)
    check(/^__call=function\(/, line, token, null, i)
  }
  check(/local Child = /, 3, 'class')
  check(/Child = /, 3, 'Child', 'Child')
  check(/^setmetatable\(class,/, 3, 'class', null, 2)
  check(/^setmetatable\(methods,\{__index=parent.methods/, 3, 'extends')
  check(/parent\.initialize\(self\)/, 4, 'super')
})

test('A missing superclass throws at its reference, before any constructor can be created', () => {
  for (const luaScriptGlobals of [false, true]) {
    const { check, luaSource } = inspect('// @ts-ignore\nclass Bar extends Foo { constructor(){ super() } }', { luaScriptGlobals })
    check(/error\(jsError.ReferenceError\("Unresolvable reference"/, 2, 'Foo')
    assert.doesNotMatch(luaSource, /local Bar = /)
  }
})

for (const [name, declaration, expression] of [
  ['arr', 'declare const arr: string[]', 'arr'],
  ['getArr', 'declare function getArr(this:void):string[]', 'getArr()']
]) {
  test('Iterator setup and loop binding retain distinct columns for ' + expression, () => {
    const { check } = inspect(declaration + '\nfor (const element of ' + expression + ') {}', { unboundScriptGlobals: new Set([name]) })
    check(/error\(jsError.ReferenceError\("Unresolvable reference"/, 2, expression)
    check(/array\.iterator\(v\d+\)/, 2, 'for')
    check(/^cells\[\d+\] = v\d+$/, 2, 'element', 'element')
  })
}

test('For-loop initialization, condition and increment point to the respective source operands', () => {
  const { check } = inspect('declare const arr: string[]\nfor (let i = 0; i < arr.length; ++i) {}', {
    unboundScriptGlobals: new Set(['arr'])
  })
  check(/^cells\[\d+\] = v\d+$/, 2, 'i = 0', 'i')
  check(/^v\d+ = v\d+ < v\d+$/, 2, 'i <')
  check(/^v\d+ = v\d+ \+ 1\.0$/, 2, '++i')
})
