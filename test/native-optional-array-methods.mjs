import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { emitNative, executeNative } from '../scripts/tstl-native.mjs'

const entry = resolve(import.meta.dirname, 'optional-array-method.ts')

test('Optional array method calls preserve receiver evaluation and the native callback frame', () => {
  const source = `
    export function observe() {
      let next = 0
      let total = 0
      ;[++next, ++next].forEach?.((value, index) => { total = total * 10 + value + index })
      const object: { m?: (x: number) => void } = {}
      object.m?.(++next)
      return [next, total]
    }
  `
  assert.deepEqual(executeNative(source, new Map(), entry, '.observe()'), [2, 13])
})

test('An optional method deleted from Array.prototype cannot be assumed present', () => {
  const source = `
    export function observe() {
      delete (Array.prototype as any).forEach
      let total = 0
      ;[1].forEach?.(value => { total += value })
      return total
    }
  `
  assert.throws(() => emitNative(source, new Map(), entry, '.observe()'), /forEach/)
})

test('Detached forEach needs an intact prototype and a fresh receiver', () => {
  const subject = (body) => `export function observe() { ${body} }`
  const extract = (body) => emitNative(subject(body), new Map(), entry, '.observe()')
  assert.match(extract('function fresh(){return [1]}; return fresh()["forEach"].name'), /ForEachMethod<double>/)
  assert.throws(() => extract('delete (Array.prototype as any).forEach; return [1].forEach.name'), /forEach/)
  assert.throws(() => extract('const a=[1]; function shared(){return a}; return shared().forEach.name'), /forEach/)
})
