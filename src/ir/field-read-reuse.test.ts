import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { compile } from '../compiler.js'

test('a loop rereading a field its guard read takes the guard read, not a merge of itself', () => {
  const result = compile({ rootFileNames: [resolve('test/fixtures/field-read-reuse-loop-reread.ts')], projectFileName: null })
  assert.deepEqual(result.refusals, [])
  assert.ok(result.source !== null)
  assert.doesNotMatch(result.source, /\b(v\d+) = std::move\(\1\);/)
})
