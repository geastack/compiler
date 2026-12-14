import assert from 'node:assert/strict'
import test from 'node:test'
import { weakCollectionFeatureSourceTransform } from './weak-collection-feature-source-transform.js'

const transform = (text: string) => weakCollectionFeatureSourceTransform({ fileName: 'fixture.js', text })

test('a weak collection feature selection records the exact standard global binding proof', () => {
  const result = transform('var C = "function" === typeof WeakMap ? WeakMap : Map, D = typeof WeakSet === "function" ? WeakSet : Set;')
  assert.ok(result && typeof result !== 'string')
  assert.equal(result.text, 'var C = WeakMap, D = WeakSet;')
  assert.deepEqual(result.protocols, [
    { intrinsic: 'WeakMap', standardGlobalBinding: true },
    { intrinsic: 'WeakSet', standardGlobalBinding: true }
  ])
})

test('shadowed constructors and other feature branches retain their original evaluation', () => {
  assert.equal(transform('const WeakMap = Other; const C = typeof WeakMap === "function" ? WeakMap : Map;'), null)
  assert.equal(transform('const C = typeof WeakMap === "function" ? alternate() : Map;'), null)
  assert.equal(transform('const C = typeof WeakMap === "function" ? WeakMap : Map();'), null)
  assert.equal(transform('function wrapper(WeakMap) { const C = typeof WeakMap === "function" ? WeakMap : Map; }'), null)
  assert.equal(transform('with (scope) { var C = typeof WeakMap === "function" ? WeakMap : Map; }'), null)
  assert.equal(transform('function wrapper() { eval(source); var C = typeof WeakMap === "function" ? WeakMap : Map; }'), null)
})

test('a lexical wrapper keeps the exact weak collection constructor', () => {
  const result = transform('const load = () => { var C = typeof WeakSet === "function" ? WeakSet : Set; return new C(); };')
  assert.ok(result && typeof result !== 'string')
  assert.equal(result.text, 'const load = () => { var C = WeakSet; return new C(); };')
  assert.deepEqual(result.protocols, [{ intrinsic: 'WeakSet', standardGlobalBinding: true }])
})
