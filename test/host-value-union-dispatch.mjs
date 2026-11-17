import { nativeOptimization } from '../scripts/native-optimization.mjs'
import { executableSuffix } from './executable-suffix.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '../dist/compiler.js'
import { noPluginCapabilities } from '../dist/plugins/model.js'

const root = resolve(import.meta.dirname, '..')
const directory = resolve(root, 'measurements/host-value-union-dispatch')
const entry = resolve(directory, 'entry.ts')
const host = `#include <cstdio>
namespace gea::union_dispatch_test {
inline std::string describe(const std::string& value) { return "string:" + value; }
inline std::string describe(double value) { return "number:" + std::to_string(static_cast<int>(value)); }
inline std::string describe(bool value) { return value ? "boolean:true" : "boolean:false"; }
inline void record(const std::string& value) { std::printf("record string %s\\n", value.c_str()); }
inline void record(double value) { std::printf("record number %d\\n", static_cast<int>(value)); }
inline void record(bool value) { std::printf("record boolean %d\\n", value ? 1 : 0); }
}`
const source = `declare function describe(value: string | number | boolean): string
declare function record(value: string | number | boolean): void
const describeValue: (value: string | number | boolean) => string = describe
const recordValue: (value: string | number | boolean) => void = record
console.log(describeValue('a'), describeValue(2), describeValue(true))
recordValue('b')
recordValue(3)
recordValue(false)
export {}
`
const plugin = {
  name: 'host-value-union-dispatch-fixture',
  instantiate: () => ({
    producers: () => [],
    lower: () => false,
    capabilities: {
      ...noPluginCapabilities,
      hostFunctions: new Map([
        ['describe', 'gea::union_dispatch_test::describe'],
        ['record', 'gea::union_dispatch_test::record']
      ]),
      hostPreambles: new Map([
        ['gea::union_dispatch_test::describe', [host]],
        ['gea::union_dispatch_test::record', []]
      ])
    }
  })
}

test('a host function read as a value returns from each union arm instead of assigning into a temporary', () => {
  mkdirSync(directory, { recursive: true })
  writeFileSync(entry, source)
  const result = compile({ rootFileNames: [entry], projectFileName: null, plugins: [plugin] })
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.deepEqual(result.emissionRefusals, [])
  assert.ok(result.source)
  const thunks = result.source.match(/\+\[\]\(void\*, [^)]*\) -> (?:std::string|void) \{[^\n]*?\}, nullptr\)/g) ?? []
  const describeThunk = thunks.find((thunk) => thunk.includes('describe('))
  const recordThunk = thunks.find((thunk) => thunk.includes('record('))
  assert.ok(describeThunk, result.source)
  assert.ok(recordThunk, result.source)
  for (const thunk of [describeThunk, recordThunk]) {
    assert.doesNotMatch(thunk, /\[&\]\(\)/)
    assert.doesNotMatch(thunk, /gea_host_value_result/)
  }
  assert.equal(describeThunk.match(/return gea::union_dispatch_test::describe\(gea_host_arg_0\.get<\d>\(\)\);/g)?.length, 3)
  assert.equal(recordThunk.match(/ gea::union_dispatch_test::record\(gea_host_arg_0\.get<\d>\(\)\);/g)?.length, 3)
  assert.doesNotMatch(recordThunk, /return/)
  const binary = resolve(directory, `program${executableSuffix}`)
  execFileSync(
    'clang++',
    [
      '-std=c++20',
      ...nativeOptimization('correctness'),
      '-fsanitize=address,undefined',
      `-I${resolve(root, 'src/targets/cpp/runtime')}`,
      '-x',
      'c++',
      '-',
      '-o',
      binary
    ],
    { input: `${result.source}\nint main() { __gea_top_level(); }\n`, timeout: 900_000 }
  )
  assert.equal(
    execFileSync(binary, { encoding: 'utf8' }).replaceAll('\r\n', '\n'),
    'string:a number:2 boolean:true\nrecord string b\nrecord number 3\nrecord boolean 0\n'
  )
})
