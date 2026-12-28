import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { compile } from '../dist/compiler.js'

const entry = resolve(import.meta.dirname, 'exhaustive-parameter-reads.ts')
const source = `
  const enum Operation { ADD = 'ADD', MUL = 'MUL' }
  function compute(op: Operation) {
    if (op === Operation.ADD) return 'sum'
    if (op === Operation.MUL) return 'product'
    return \`Unknown operation \${op}\`
  }
  function numeric(op: 1 | 2) {
    if (op === 1) return 'one'
    if (op === 2) return 'two'
    return \`Unknown number \${op}\`
  }
  export const result = [
    compute(Operation.ADD), compute(Operation.MUL), compute('OTHER' as Operation),
    numeric(1), numeric(3 as 1 | 2)
  ].join('|')
`
const expected = 'sum|product|Unknown operation OTHER|one|Unknown number 3'
const sourceOverlay = new Map([[entry, source]])

test('Lua templates retain parameter values after exhaustive guards', () => {
  const result = compile({ target: 'lua', rootFileNames: [entry], projectFileName: null, sourceOverlay })
  assert.ok(result.luaSource, JSON.stringify(result.refusals.slice(0, 3)))
  assert.equal(result.dynamicFallback.valueCount, 0)
  const output = execFileSync(
    'uv',
    [
      'run',
      '--no-project',
      '--with',
      'lupa==2.9',
      'python',
      '-I',
      '-c',
      'import sys; from lupa.lua54 import LuaRuntime; print(LuaRuntime().execute(sys.stdin.read()).result)'
    ],
    { input: result.luaSource, encoding: 'utf8' }
  )
  assert.equal(output.trim(), expected)
})

test('C++ templates retain parameter values after exhaustive guards', async () => {
  const { executeNative } = await import('../scripts/tstl-native.mjs')
  assert.equal(executeNative(source, sourceOverlay, entry, '.result'), expected)
})
