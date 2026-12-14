import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { createProgram, defaultCompilerOptions } from './program.js'
import type { HostMethodBindingTable } from './host-methods.js'

const host = resolve('test/fixtures/builtin-module-reachability-host.d.ts')
const entry = resolve('test/fixtures/builtin-module-reachability-entry.ts')
const builtin = resolve('test/fixtures/builtin-module-reachability-demo.ts')

const bindings: HostMethodBindingTable = new Map([
  [
    host,
    new Map([
      [
        'Host.getBuiltinModule',
        {
          protocol: 'test::Host',
          member: 'getBuiltinModule',
          builtinModuleLookup: true
        }
      ]
    ])
  ]
])

const compile = (source: string) =>
  createProgram({
    rootFileNames: [entry, host],
    options: defaultCompilerOptions,
    sourceOverlay: new Map([
      [host, 'interface Host { getBuiltinModule(id: string): object | undefined } declare const host: Host'],
      [entry, source],
      [builtin, 'export const retained = true']
    ]),
    hostMethodBindings: bindings,
    commonJsBuiltinModules: new Map([
      ['demo', 'demo'],
      ['node:demo', 'demo']
    ]),
    commonJsBuiltinModuleSources: new Map([['demo', builtin]])
  })

test('a literal host builtin lookup retains its exact runtime source record', () => {
  const program = compile(`host.getBuiltinModule('node:demo')`)
  assert.deepEqual(
    // The compiler spells a file name its own way; `builtin` is `resolve`d.
    program.commonJsSourceFiles.map((file) => resolve(file.fileName)),
    [builtin]
  )
})

test('nonliteral and unavailable host builtin lookups retain no guessed source', () => {
  const program = compile(`const name = 'demo'; host.getBuiltinModule(name); host.getBuiltinModule('v8')`)
  assert.deepEqual(program.commonJsSourceFiles, [])
})

test('stated runtime roots exclude CommonJS targets that only the checker reaches', () => {
  const wrapper = resolve('test/fixtures/runtime-roots-wrapper.d.ts')
  const start = resolve('test/fixtures/runtime-roots-entry.ts')
  const metadata = resolve('test/fixtures/runtime-roots-metadata.ts')
  const runtime = resolve('test/fixtures/runtime-roots-live.ts')
  const observer = resolve('test/fixtures/runtime-roots-observer.cjs')
  const required = resolve('test/fixtures/runtime-roots-required.cjs')
  const transitivelyRequired = resolve('test/fixtures/runtime-roots-transitive.cjs')
  const collect = (statedModuleSet: boolean, activateMetadata = false) => {
    const compiled = createProgram({
      rootFileNames: [start],
      options: { ...defaultCompilerOptions, allowJs: true, types: [] },
      statedModuleSet,
      sourceOverlay: new Map([
        [
          start,
          `import type { Metadata } from "./runtime-roots-metadata.js";
                 import "./runtime-roots-live.js";
                 ${activateMetadata ? 'import "./runtime-roots-metadata.js";' : ''}
                 export type Test = Metadata;`
        ],
        [wrapper, 'export {}; declare global { var require: (specifier: string) => any; }'],
        [metadata, 'require("./runtime-roots-observer.cjs"); export interface Metadata {}'],
        [runtime, 'require("./runtime-roots-required.cjs"); export {};'],
        [observer, 'module.exports = 1;'],
        [required, 'module.exports = require("./runtime-roots-transitive.cjs");'],
        [transitivelyRequired, 'module.exports = 2;']
      ]),
      commonJsGlobals: new Map([['require', { global: 'require', declarationName: 'require', declarationFileName: wrapper }]])
    })
    assert.ok(compiled.program.getSourceFile(metadata))
    assert.ok(compiled.program.getSourceFile(observer))
    return new Set(compiled.commonJsSourceFiles.map((file) => resolve(file.fileName)))
  }
  assert.deepEqual(collect(true), new Set([required, transitivelyRequired]))
  assert.deepEqual(collect(true, true), new Set([observer, required, transitivelyRequired]))
  assert.deepEqual(collect(false), new Set([observer, required, transitivelyRequired]))
})
