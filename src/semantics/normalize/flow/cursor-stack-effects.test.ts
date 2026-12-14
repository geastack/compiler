import assert from 'node:assert/strict'
import test from 'node:test'
import { CursorStackEffects } from './cursor-stack-effects.js'

test('a retained suffix exposes its source frames above an unknown caller', () => {
  const caller = new CursorStackEffects<string>('caller')
  const retained = caller.clone()
  retained.push(new Set(['provider']))
  retained.push(new Set(['visibility']))

  const callback = retained.clone()
  assert.deepEqual(callback.pop(), new Set(['visibility']))
  assert.deepEqual(callback.pop(), new Set(['provider']))
  assert.equal(callback.pop(), null)
  assert.ok(callback.same(caller))
  assert.equal(callback.hasKnownEmptyFloor, false)
  assert.equal(retained.isEmpty, false)

  const later = new CursorStackEffects<string>()
  assert.equal(later.hasKnownEmptyFloor, true)
  assert.deepEqual(later.pop(), new Set())
})

test('a maybe-empty retained suffix cannot partially pop an unknown caller', () => {
  const callback = new CursorStackEffects<string>('caller')
  const branch = callback.clone()
  branch.push(new Set(['provider']))
  callback.join(branch)

  const before = callback.clone()
  assert.equal(callback.pop(), null)
  assert.ok(callback.same(before))
})
