import assert from 'node:assert/strict'
import { test } from 'node:test'
import { replayMapObservations, replaySetObservations, sameReplayOrder } from './replay-input-observations.js'

test('replay can skip another solve after unrelated inputs change', () => {
  const reads = new Map([
    ['consulted', ['first', 'second']],
    ['other', ['old']]
  ])
  const assumptions = new Set(['used', 'unused'])
  let solves = 0
  const settle = () => {
    solves++
    const readInputs = replayMapObservations(reads, (left, right) => {
      if (!left || !right) return left === right
      return sameReplayOrder(left, right)
    })
    const shapeInputs = replaySetObservations(assumptions)
    assert.deepEqual(readInputs.get('consulted'), ['first', 'second'])
    assert.equal(readInputs.get('missing'), undefined)
    assert.equal(shapeInputs.has('used'), true)
    assert.equal(shapeInputs.has('missing'), false)
    const reuse = (nextReads: ReadonlyMap<string, string[]>, nextShapes: ReadonlySet<string>) => {
      if (!readInputs.matches(nextReads) || !shapeInputs.matches(nextShapes)) solves++
    }
    return reuse
  }
  const reuse = settle()
  reuse(new Map([...reads, ['other', ['new']], ['unobserved', ['new']]]), new Set(['used', 'new']))
  assert.equal(solves, 1)
  reuse(new Map([...reads, ['missing', ['new']]]), assumptions)
  reuse(new Map([...reads, ['consulted', ['second', 'first']]]), assumptions)
  reuse(reads, new Set(['used', 'missing']))
  reuse(reads, new Set(['unused']))
  assert.equal(solves, 5)
})

test('replay iteration tracks complete input order and values it yields', () => {
  const original = new Map([
    ['a', 1],
    ['b', 2]
  ])
  const keys = replayMapObservations(original, Object.is)
  assert.deepEqual([...keys.keys()], ['a', 'b'])
  assert.equal(
    keys.matches(
      new Map([
        ['a', 4],
        ['b', 3]
      ])
    ),
    true
  )
  assert.equal(
    keys.matches(
      new Map([
        ['b', 2],
        ['a', 1]
      ])
    ),
    false
  )
  assert.equal(
    keys.matches(
      new Map([
        ['a', 1],
        ['b', 2],
        ['c', 3]
      ])
    ),
    false
  )

  const entries = replayMapObservations(original, Object.is)
  assert.deepEqual([...entries], [...original])
  assert.equal(
    entries.matches(
      new Map([
        ['a', 1],
        ['b', 3]
      ])
    ),
    false
  )

  const shapes = replaySetObservations(new Set(['a', 'b']))
  assert.deepEqual([...shapes], ['a', 'b'])
  assert.equal(shapes.presentCount(), 2)
  assert.equal(shapes.matches(new Set(['b', 'a'])), false)
  assert.equal(shapes.matches(new Set(['a', 'b', 'c'])), false)
})
