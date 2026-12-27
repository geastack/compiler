import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../../compiler.js'

const inspect = (source: string) => {
  const entry = resolve('test/fixtures/numeric-array-storage.ts')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    sourceOverlay: new Map([[entry, source + '\nexport {}']]),
    includeIr: true
  })
  const parameter = result.irBodies?.find((body) => body.functionName === 'read')?.abi?.parameters[0]?.value
  assert.ok(parameter, JSON.stringify(result.refusals.filter((row) => row.stage !== 'census')))
  return { parameter, result }
}

test('all closed callers of a numeric array-like formal contribute their actual array representations', () => {
  const { parameter, result } = inspect(`
    function read(input: ArrayLike<number>) { return input.length + input[0]! }
    function forward(data: ArrayLike<number>) { return read(data) }
    console.log(read([4]), read(new Float32Array([3])), forward(new Uint16Array([2])))
  `)
  assert.ok(result.certificate && result.source, JSON.stringify(result.refusals.filter((row) => row.stage !== 'census')))
  assert.equal(parameter.kind, 'tagged-union')
  assert.deepEqual(parameter.arms.map((arm) => arm.value.kind).sort(), ['array-object', 'typed-array', 'typed-array'])
})

test('a numeric view with a byte span keeps the underlying typed array', () => {
  const { parameter, result } = inspect(`
    type View = ArrayLike<number> & { buffer: ArrayBufferLike, byteOffset: number, byteLength: number }
    function read(input: View) { return input.byteLength + input.byteOffset + input.length }
    console.log(read(new Uint16Array(6).subarray(2)))
  `)
  assert.ok(result.certificate && result.source, JSON.stringify(result.refusals.filter((row) => row.stage !== 'census')))
  assert.equal(parameter.kind, 'typed-array')
})

test('a numeric index signature and a length field alone are still a record', () => {
  const { parameter, result } = inspect(`
    function read(input: ArrayLike<number>) { return input.length + input[0]! }
    const record: ArrayLike<number> = { length: 1, 0: 7 }
    console.log(read(record))
  `)
  assert.ok(result.certificate && result.source, JSON.stringify(result.refusals.filter((row) => row.stage !== 'census')))
  assert.equal(parameter.kind, 'native-record-ref')
})

test('a record written after entry prevents specializing the formal to its incoming array', () => {
  const { parameter } = inspect(`
    function read(input: ArrayLike<number>) {
      if (input.length === 0) input = { length: 1, 0: 7 }
      return input[0]
    }
    console.log(read(new Uint8Array(0)))
  `)
  assert.equal(parameter.kind, 'native-record-ref')
})

test('a shadowing user interface cannot nominate a built-in typed array', () => {
  const { parameter } = inspect(`
    interface Float32Array { length: number, [index: number]: number }
    function read(input: ArrayLike<number>) { return input[0] }
    const value: Float32Array = { length: 1, 0: 2 }
    console.log(read(value))
  `)
  assert.equal(parameter.kind, 'native-record-ref')
})
