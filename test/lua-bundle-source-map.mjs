import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import test from 'node:test'
import { SourceMapConsumer, SourceMapGenerator } from 'source-map-js'
import { compile } from '../dist/compiler.js'
import { mapLua } from '../scripts/tstl-source-map.mjs'

test('A Lua bundle has one traceback table with source-relative rows from both files', () => {
  const entry = resolve(import.meta.dirname, 'index.ts')
  const dependency = resolve(import.meta.dirname, 'calculator.ts')
  const destination = resolve(import.meta.dirname, 'output/bundle.lua')
  const code = [
    'import { product } from "./calculator"',
    'export const myNumber = product(12, 11)',
    'export const sourceMap = (globalThis as any).__TS__sourcemap'
  ].join('\n')
  const library = [
    '/** A typed dependency. */',
    'abstract class Calculator { abstract mul(x:number,y:number):number }',
    'class Multiply extends Calculator {',
    '  mul(x:number,y:number) {',
    '    if (x < 0) throw new Error("Unsupported operand")',
    '    return x*y',
    '  }',
    '}',
    'function createCalculator() { return new Multiply() }',
    'export function product(a:number,b:number) {',
    '  return createCalculator().mul(a,b)',
    '}'
  ].join('\n')
  const files = new Map([
    [entry, '/// <reference lib="esnext" />\n' + code],
    [dependency, library]
  ])
  const result = compile({
    target: 'lua',
    rootFileNames: [entry],
    projectFileName: null,
    sourceOverlay: files,
    closedScriptScope: true,
    luaTstlSyntax: true,
    luaTstlTables: true,
    luaReceiverCheck: {},
    luaBundle: true,
    luaSourceMap: true,
    luaDebugNames: true,
    luaPreserveLocals: true,
    luaHostSourceMap: true
  })
  assert.ok(result.luaSource, JSON.stringify(result.refusals.slice(-3)))
  const { luaSource, luaSourceMap } = mapLua(
    SourceMapGenerator,
    { sourceMapTraceback: true, inlineSources: true },
    entry,
    files,
    result.luaMappings,
    'do\nend\n',
    result.luaSource,
    code,
    destination
  )
  const json = JSON.parse(luaSourceMap)
  assert.equal(json.file, 'bundle.lua')
  const consumer = new SourceMapConsumer(json)
  assert.equal(consumer.sourceContentFor('../index.ts'), code)
  assert.equal(consumer.sourceContentFor('../calculator.ts'), library)
  const lines = luaSource.split('\n')
  const rows = []
  for (const [needle, file, line, column] of [
    ['local myNumber =', '../index.ts', 2, 13],
    ['local Calculator =', '../calculator.ts', 2, 15],
    ['local Multiply =', '../calculator.ts', 3, 6],
    ['local function createCalculator(', '../calculator.ts', 9, 9],
    ['local function product(', '../calculator.ts', 10, 16]
  ]) {
    const index = lines.findIndex((l) => l.includes(needle))
    assert.ok(index >= 0, needle)
    const name = needle
      .split(' ')
      .at(needle.startsWith('local function') ? 2 : 1)
      .replace('(', '')
    const position = consumer.originalPositionFor({ line: index + 1, column: lines[index].indexOf(name) })
    assert.deepEqual(position, { source: file, line, column, name })
    rows.push([index + 1, file, line])
  }
  const message = lines.findIndex((l) => l.includes('"Unsupported operand"'))
  assert.ok(message >= 0)
  const error = consumer.originalPositionFor({ line: message + 1, column: lines[message].indexOf('"Unsupported operand"') })
  assert.equal(error.source, '../calculator.ts')
  assert.equal(error.line, 5)
  rows.push([message + 1, error.source, error.line])
  execFileSync(
    'uv',
    [
      'run',
      '--no-project',
      '--with',
      'lupa==2.9',
      'python',
      '-I',
      '-c',
      [
        'import sys,json',
        'from lupa.lua54 import LuaRuntime',
        'result=LuaRuntime().execute(sys.stdin.read())',
        'assert result.myNumber==132',
        'assert list(result.sourceMap)==["bundle.lua"]',
        'for n,file,line in json.loads(sys.argv[1]):',
        '    row=result.sourceMap["bundle.lua"][str(n)]',
        '    assert (row.file,row.line)==(file,line)'
      ].join('\n'),
      JSON.stringify(rows)
    ],
    { input: luaSource }
  )
})

test('A real file-backed traceback maps both anonymous function locations and caller lines', () => {
  const entry = resolve(import.meta.dirname, 'main.ts')
  const code = [
    'export function trace() {',
    '  return (() => {',
    '    return (() => {',
    '      return (debug.traceback as (this:void) => string)()',
    '    })()',
    '  })()',
    '}'
  ].join('\n')
  const files = new Map([[entry, code]])
  const result = compile({
    target: 'lua',
    projectFileName: null,
    rootFileNames: [entry],
    sourceOverlay: files,
    luaSourceMap: true,
    luaTstlSyntax: true,
    luaHostSourceMap: true,
    luaDebugNames: true
  })
  assert.ok(result.luaSource, JSON.stringify(result.refusals.slice(-3)))
  const { luaSource } = mapLua(
    SourceMapGenerator,
    { sourceMapTraceback: true },
    entry,
    files,
    result.luaMappings,
    '',
    result.luaSource,
    code
  )
  const trace = execFileSync(
    'uv',
    [
      'run',
      '--no-project',
      '--with',
      'lupa==2.9',
      'python',
      '-I',
      '-c',
      'import sys;from lupa.lua54 import LuaRuntime;m=LuaRuntime().execute(sys.stdin.read(),name="@main.lua");print(m.trace())'
    ],
    { input: luaSource, encoding: 'utf8' }
  )
  assert.doesNotMatch(trace, /main\.lua/)
  for (const line of [4, 3, 2]) assert.ok(trace.includes('\tmain.ts:' + line + ': in function <main.ts:' + (line - 1) + '>'), trace)
})
