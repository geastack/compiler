import assert from 'node:assert/strict'
import test from 'node:test'
import ts from 'typescript'
import { createStructuralTypeTable } from '../../model/structural-type-table.js'
import { producerTypeAt } from './producer-type-at.js'

test('producer reads share a completed answer only within one node and specialization', () => {
  const table = createStructuralTypeTable()
  const number = table.intern({ kind: 'primitive', primitive: 'number' })
  const string = table.intern({ kind: 'primitive', primitive: 'string' })
  const read = ts.factory.createIdentifier('value')
  let calls = 0
  const first = producerTypeAt(() => {
    calls++
    return number
  }, table)
  assert.equal(first(read), number)
  assert.equal(first(read), number)
  assert.equal(calls, 1)
  assert.equal(first(ts.factory.createIdentifier('value')), number)
  assert.equal(calls, 2)
  assert.equal(producerTypeAt(() => string, table)(read), string)
})

test('producer reads retry open answers and discard layouts citing abandoned anchors', () => {
  const table = createStructuralTypeTable()
  const anchor = table.anchor('recursive').id
  const number = table.intern({ kind: 'primitive', primitive: 'number' })
  const union = table.intern({ kind: 'union', members: [anchor, number] })
  const read = ts.factory.createIdentifier('value')
  let answer = anchor
  const typeAt = producerTypeAt(() => answer, table)
  assert.equal(typeAt(read), anchor)
  answer = union
  assert.equal(typeAt(read), union)
  table.abandon(anchor)
  answer = number
  assert.equal(typeAt(read), number)
})

test('a missing callee frame is retried and never replaces the optional expression value', () => {
  const table = createStructuralTypeTable()
  const frame = table.intern({ kind: 'signature', call: [], construct: [] })
  const absent = table.intern({ kind: 'primitive', primitive: 'undefined' })
  const optional = table.intern({ kind: 'union', members: [frame, absent] })
  const read = ts.factory.createIdentifier('callback')
  const valueAt = producerTypeAt(() => optional, table)
  let calls = 0
  const frameAt = producerTypeAt(() => (++calls === 1 ? null : frame), table)
  assert.equal(frameAt(read), null)
  assert.equal(frameAt(read), frame)
  assert.equal(valueAt(read), optional)
  assert.equal(frameAt(read), frame)
  assert.equal(calls, 2)
})

test('structural diagnostics receive every producer query', () => {
  const table = createStructuralTypeTable()
  const resolve = () => table.intern({ kind: 'primitive', primitive: 'number' })
  for (const flag of ['GEA_STRUCTURAL_DISAGREEMENT', 'GEA_STRUCTURAL_FORM_AUDIT']) {
    const previous = process.env[flag]
    try {
      process.env[flag] = '1'
      assert.equal(producerTypeAt(resolve, table), resolve)
    } finally {
      if (previous === undefined) delete process.env[flag]
      else process.env[flag] = previous
    }
  }
})
