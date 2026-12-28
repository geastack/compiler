import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../../compiler.js'

const inspect = (setup: string) => {
  const entry = resolve('test/fixtures/literal-array-concat.ts')
  const source = `export function build() {
    const values: any[] = [1, 2]
    ${setup}
    return values.concat([3])
  }
  console.log(JSON.stringify(build()))`
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    sourceOverlay: new Map([[entry, source]]),
    includeIr: true
  })
  const array = result.irBodies?.find((body) => body.functionName === 'build')?.abi?.result
  assert.ok(array?.kind === 'array-object', JSON.stringify(result.refusals.slice(0, 1)))
  return array.element.kind
}

test('concat keeps a closed literal native and does not infer a scalar result for alias writes or replaced methods', () => {
  assert.equal(inspect(''), 'scalar')
  for (const setup of [
    "const alias = values; alias[0] = 'changed'",
    "values.concat = () => ['other']",
    "Array.prototype.concat = () => ['other']"
  ]) {
    assert.notEqual(inspect(setup), 'scalar', setup)
  }
})

test('map on an asserted fresh array stores the actual callback result without boxing', () => {
  const entry = resolve('test/fixtures/literal-array-map.ts')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    strictNullChecks: true,
    sourceOverlay: new Map([
      [
        entry,
        `export function build() {
      const values = [1,2,3] as any[]|undefined
      return values?.map(x=>x+1)
    }
    console.log(JSON.stringify(build()))`
      ]
    ]),
    includeIr: true
  })
  const array = result.irBodies?.find((body) => body.functionName === 'build')?.abi?.result
  assert.ok(result.source, JSON.stringify(result.refusals.slice(0, 2)))
  assert.ok(array?.kind === 'optional' && array.payload.kind === 'array-object' && array.payload.element.kind === 'scalar')
  assert.doesNotMatch(result.source, /gea::Value/)
})
