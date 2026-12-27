import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../compiler.js'
import { denseLoopConversionsOf, denseLoopPlanMatches } from './dense-loops.js'

test('final dense windows cite the operations and conversions supplied to certification', () => {
  const entry = resolve('test/runtime/module-loop-beside-a-function-takes-dense-windows.runtime.ts')
  const result = compile({ rootFileNames: [entry], projectFileName: null, includeIr: true })
  assert.ok(result.certificate && result.irBodies && result.source, JSON.stringify(result.refusals))
  assert.ok(result.source.includes('gea_dense_ok_'))
  let accesses = 0
  for (const body of result.irBodies) {
    const plan = body.denseLoopPlan
    assert.ok(plan)
    assert.ok(denseLoopPlanMatches(body, plan, result.projection.placements, result.conversionCensus))
    for (const node of denseLoopConversionsOf(plan)) assert.equal(result.conversionCensus.nodeById(node.id), node)
    accesses += plan.accesses.size
  }
  assert.ok(accesses > 0)
})
