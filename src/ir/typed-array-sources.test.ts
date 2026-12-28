import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../compiler.js'
import { allOperationsOf } from './model.js'

const check = (text: string) => {
  const entry = resolve('test/fixtures/typed-array-sources.ts')
  const result = compile({ rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, text]]), includeIr: true })
  assert.deepEqual(result.diagnostics.diagnostics, [])
  const calls = [...(result.irBodies ?? [])].flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  const claims = calls.filter((operation) => operation.kind === 'call' && operation.typedArrayFromLengthOnly)
  return { result, claims }
}

test('a mapper sees absent indices only when its input is a closed length literal', () => {
  const direct = check('const items = Int32Array.from({ length: 3 }, (_, i) => i); console.log(items[2]);')
  assert.ok(direct.result.source)
  assert.equal(direct.claims.length, 1)
  for (const body of [
    'const items = Int32Array.from({ length: 3, 0: 42 }, (x) => Number(x));',
    'const src = {length: 2, 1: 42}; const items = Int32Array.from(src, (x) => Number(x));',
    'const src: {length: number, [key: number]: number} = {length: 3}; src[0]=42; const items = Int32Array.from(src, (x) => x);'
  ]) {
    const indexed = check(body + ' console.log(items[0]);')
    assert.equal(indexed.claims.length, 0)
    assert.equal(indexed.result.source, null)
    assert.ok(indexed.result.refusals.some((row) => row.key === 'host-member-call:TypedArrayConstructor.from'))
  }
})

test('a real shared block is not treated as an ordinary DataView buffer', () => {
  const shared = check('const view = new DataView(new SharedArrayBuffer(8)); console.log(view.byteLength);')
  assert.equal(shared.result.source, null)
  assert.ok(shared.result.refusals.some((row) => row.key === 'call-abi:construct:data-view'))
})

test('Array.from reads fresh dense literal fields and refuses unproved numeric storage', () => {
  const dense = check('console.log(Array.from({1:5, length:2, 0:4}, (x:number) => x + 1).join(","))')
  assert.ok(dense.result.source)
  assert.ok(!dense.result.source.includes('::fromLength('))
  for (const body of [
    'const items = Array.from({ length: 2, 0: 3 }, (value: number) => value);',
    'const source = {length: 1, 0: 42}; const items = Array.from(source, (value: number) => value);'
  ]) {
    const indexed = check(body + ' console.log(items[0]);')
    assert.equal(indexed.result.source, null)
    assert.ok(indexed.result.refusals.some((row) => row.key === 'host-member-call:ArrayConstructor.from'))
  }
})
