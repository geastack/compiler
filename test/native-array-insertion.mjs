import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { compile } from '../dist/compiler.js'

const projectFileName = resolve('test/runtime/tsconfig.json')
for (const name of ['class-trace-leaf-root.runtime.ts', 'for-let-per-iteration-binding-closures.runtime.ts'])
  test(`native array insertion retains callable source provenance in ${name}`, () => {
    const result = compile({ rootFileNames: [resolve('test/runtime', name)], projectFileName, closedScriptScope: true })
    const checkerErrors = result.diagnostics.diagnostics.filter(({ id }) => id.startsWith('checker/'))
    assert.equal(checkerErrors.length, 0, checkerErrors.map(({ id, message }) => `${id}: ${message}`).join('\n'))
    assert.ok(result.source !== null, result.refusals.map(({ key, reason }) => `${key}: ${reason}`).join('\n'))
    assert.ok(result.certificate !== null)
    assert.equal(result.slotDrift.length, 0)
    assert.equal(result.emissionRefusals.length, 0)
  })

test('flat uses the sized native range copy only for a single array layer with identity stores', () => {
  const entry = resolve('test/runtime/native-array-flat.ts')
  const result = compile({
    rootFileNames: [entry],
    projectFileName,
    sourceOverlay: new Map([
      [
        entry,
        `export {}
        function join<T>(parts: readonly (readonly T[])[]): T[] { return parts.flat() }
        const parts: number[][] = [[1, 2], [], [3]]
        const deep: number[][][] = [parts]
        console.log(join(parts).length, deep.flat(2).length)`
      ]
    ])
  })
  assert.ok(result.certificate && result.source, JSON.stringify(result.refusals))
  assert.equal(result.source.match(/gea::runtime::array::flat\(/g)?.length, 1)
  assert.match(result.source, /gea_slot_1/)
})
