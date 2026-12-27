import assert from 'node:assert/strict'
import test from 'node:test'
import { KeySet } from './nullable-memo.js'

// Key numbers are handed out in first-held order across every set, so a set can
// meet its keys in any order. Each key here is 32 numbers apart: one word each.
const keysOneWordApart = (count: number): object[] => {
  const numbered = new KeySet<object>()
  const keys: object[] = []
  for (let index = 0; index < count * 32; index++) {
    const key = {}
    numbered.add(key)
    if (index % 32 === 0) keys.push(key)
  }
  return keys
}

test('a key set filled in falling number order stays as wide as the span it holds', () => {
  const keys = keysOneWordApart(40)
  const falling = new KeySet<object>()
  for (const key of [...keys].reverse()) falling.add(key)
  for (const key of keys) assert.equal(falling.has(key), true)
  // Measured before the fix: every step below the base re-sized from the
  // previous capacity, slack included, so 40 falling words asked for ~10^8
  // words, and the Copper Hollow build asked V8 for a 32 GB buffer.
  assert.ok(falling.capacity <= 2 * keys.length, `capacity ${falling.capacity} for a span of ${keys.length} words`)
})

test('a key set filled in alternating order stays as wide as the span it holds', () => {
  const keys = keysOneWordApart(64)
  const alternating = new KeySet<object>()
  for (let low = 31, high = 32; low >= 0; low--, high++) {
    alternating.add(keys[low]!)
    alternating.add(keys[high]!)
  }
  for (const key of keys) assert.equal(alternating.has(key), true)
  assert.ok(alternating.capacity <= 3 * keys.length, `capacity ${alternating.capacity} for a span of ${keys.length} words`)
})

test('a key set keeps its bits across growth in both directions and after delete and clear', () => {
  const keys = keysOneWordApart(20)
  const set = new KeySet<object>()
  set.add(keys[10]!)
  set.add(keys[19]!)
  set.add(keys[0]!)
  set.add(keys[5]!)
  assert.deepEqual(
    keys.map((key) => set.has(key)),
    keys.map((_, index) => [0, 5, 10, 19].includes(index))
  )
  set.delete(keys[5]!)
  assert.equal(set.has(keys[5]!), false)
  set.clear()
  assert.equal(set.has(keys[10]!), false)
  assert.equal(set.capacity, 0)
})
