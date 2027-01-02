import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile, type CompilationResult } from '../dist/compiler.js'

const entry = resolve('test/runtime/union-array-nullish-projection.ts')
const program = readFileSync(entry, 'utf8')
// The base owns and reads the list, but its subclass assigns it.
const loader = program.slice(program.indexOf('  load(data:'), program.indexOf('  total():'))
assert.ok(loader.includes('this.points ='))
const inherited = program
  .replace('class Route {', 'class BaseRoute {')
  .replace(loader, '')
  .replace('const route =', 'class Route extends BaseRoute {\n' + loader + '}\nconst route =')

function project(source: string, closedScriptScope = false) {
  // Closing script scope can widen the field to a union. Keep the open ABI
  // so the declared Point[] field needs a conversion at the join.
  const result = compile({
    rootFileNames: [entry],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    closedScriptScope,
    includeIr: true,
    sourceOverlay: new Map([[entry, source]])
  })
  assert.equal(result.diagnostics.diagnostics.length, 0, result.diagnostics.diagnostics.map((d) => d.message).join('\n'))
  return result
}

function projections(result: CompilationResult) {
  const found = []
  for (const body of result.irBodies ?? []) {
    for (const block of body.blocks.values()) {
      for (const op of block.operations) {
        if (op.kind !== 'convert') continue
        const node = result.conversionCensus.nodeById(op.conversionUse)
        if (node?.capability.kind !== 'static' || !node.capability.materializer.readOnlyArrayArms) continue
        assert.equal(node.capability.materializer.readOnlyArrayArms.length, 2)
        found.push(op)
      }
    }
  }
  return found
}

for (const [label, source] of [
  ['declared', program],
  ['inherited', inherited]
] as const) {
  for (const use of ['console.log(alias[0]!.x)', 'alias[0]!.z += 1']) {
    test(label + ' widened storage keeps all array tags through an alias for ' + use, () => {
      const result = project(source.replace('route.load({ markers })', 'route.load({ markers })\nconst alias = route.points\n' + use), true)
      assert.ok(result.certificate, result.refusals.map((r) => r.reason).join('\n'))
      assert.ok(result.source, result.emissionRefusals.map((r) => r.reason).join('\n'))
      const [projection] = projections(result)
      assert.ok(projection)
      assert.equal(projection.readOnlyDictionaryProof?.root, projection.result.id)
    })
  }

  test(label + ' point list certifies both arms of a nullish projection', () => {
    const result = project(source)
    assert.ok(result.certificate, result.refusals.map((r) => r.reason).join('\n'))
    assert.ok(result.source, result.emissionRefusals.map((r) => r.reason).join('\n'))
    const matches = projections(result)
    assert.equal(matches.length, 1)
    const projection = matches[0]!
    assert.ok(result.certificate.conversionNodeIds.includes(projection.conversionUse))
    assert.equal(projection.readOnlyDictionaryProof?.root, projection.result.id)
    assert.match(result.source, /gea::makeNativeArrayView</)
  })

  for (const write of ['const alias = route.points\nalias.push({ x: 1, z: 2 })', 'route.points[0] = { x: 1, z: 2 }']) {
    test(label + ' point list refuses a read-only projection for ' + write.split('\n').at(-1), () => {
      const result = project(source.replace('route.load({ markers })', 'route.load({ markers })\n' + write))
      assert.equal(result.source === null, true, 'an unproved write through the array view was emitted')
      assert.equal(result.certificate, null)
      assert.match(result.refusals.map((r) => r.reason).join('\n'), /contextual array reader has an unproved mutation or escape/)
    })
  }
}
