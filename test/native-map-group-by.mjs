import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { compile } from '../dist/compiler.js'
import { executeNative } from '../scripts/tstl-native.mjs'

const entry = resolve(import.meta.dirname, 'grouping.ts')
const source = `/// <reference lib="esnext" />
const values = [1,2,3]
const grouped = Map.groupBy(values, (value,index) => {
  if (index===0) {
    values[0]=10
    values.push(4)
  }
  return value % 2 === 0 ? 'even' : 'odd'
})
export const result = Object.fromEntries(grouped.entries())
if (result.odd===result.even) throw 'shared bucket'
`
const sourceOverlay = new Map([[entry, source]])

test('Map.groupBy preserves the value before callback mutation and advances a live iterator', () => {
  const result = compile({ rootFileNames: [entry], sourceOverlay, projectFileName: null })
  assert.ok(result.source, JSON.stringify([result.refusals.slice(0, 2), result.diagnostics.diagnostics.slice(0, 2)]))
  assert.equal(result.dynamicFallback.valueCount, 0)
  assert.deepEqual(executeNative(source, sourceOverlay, entry, '.result'), { odd: [1, 3], even: [2, 4] })
})

test('Map.groupBy respects SameValueZero, skips the callback on empty input and propagates an abrupt selector', () => {
  const program = `/// <reference lib="esnext" />
  const numbers = [NaN,NaN,-0,0]
  const groups = Map.groupBy(numbers, n=>n)
  const empty:number[] = []
  let calls=0
  Map.groupBy(empty, () => ++calls)
  try {
    Map.groupBy(numbers, (_,i) => {
      calls++
      if(i===1) throw "stop"
      return i
    })
  } catch { calls+=10 }
  export const result = [groups.size,calls]
  `
  assert.deepEqual(executeNative(program, new Map([[entry, program]]), entry, '.result'), [2, 12])
})
