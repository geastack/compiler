import assert from 'node:assert/strict'
import { compareEmitted } from '../scripts/compare-emitted.mjs'

const before = new Map([
  ['a.ts.cpp', 'old'],
  ['removed.ts.cpp', 'old'],
  ['uncertified.txt', 'old']
])
const after = new Map([
  ['a.ts.cpp', 'new'],
  ['added.ts.cpp', 'new'],
  ['uncertified.txt', 'new']
])
const expectedRefusal = 'negative.ts\tuncertified\n'
const report = compareEmitted(before, after, expectedRefusal, false)
assert.deepEqual(report.moved, ['a.ts.cpp', 'uncertified.txt'])
assert.deepEqual(report.gained, ['added.ts.cpp'])
assert.deepEqual(report.lost, ['removed.ts.cpp'])
assert.equal(report.failed, false)
assert.equal(compareEmitted(before, after, expectedRefusal, true).failed, true)
assert.equal(compareEmitted(before, before, expectedRefusal, true).failed, false)

// A test removed from the suite and an input the compiler stopped emitting
// both lose a baseline row. Only the latter appears in the refusal report.
for (const error of ['removed.ts\tuncertified', 'removed.ts\temission refused: missing conversion', 'new.ts\tthrew compiler error']) {
  const result = compareEmitted(before, after, expectedRefusal + error + '\r\n', false)
  assert.equal(result.failed, true)
  assert.deepEqual(result.errors, [error])
}
assert.equal(compareEmitted(before, before, 'negative.ts\tthrew compiler error\n', false).failed, true)
