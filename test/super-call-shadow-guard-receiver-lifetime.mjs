import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '../dist/compiler.js'
import { executableSuffix } from './executable-suffix.mjs'
import { sanitizerArguments, sanitizerEnvironment } from './sanitizer.mjs'

// A method a dynamic write may shadow is called inside a guard lambda. A
// `super.copy(source)` whose base body returns `this` answers a reference to
// its receiver parameter, which the base call binds to a converted temporary;
// handed out of the lambda by reference, it dangled before the caller copied
// it. Only AddressSanitizer at -O1 sees the read: the ordinary runtime suite
// prints the right chain either way.
test('a guarded super call returning its receiver keeps the receiver alive', () => {
  const root = resolve(import.meta.dirname, '..')
  const dir = resolve(root, 'measurements/super-call-shadow-guard-receiver-lifetime')
  mkdirSync(dir, { recursive: true })
  const program = resolve(root, 'test/runtime/super-call-returning-this-under-a-shadow-guard-keeps-its-receiver.runtime.ts')
  const result = compile({ rootFileNames: [program], projectFileName: null })
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.match(result.source, /gea_shadow_normal/)
  const binary = resolve(dir, `test${executableSuffix}`)
  execFileSync(
    'clang++',
    [
      '-std=c++20',
      '-O1',
      '-fsanitize=address,undefined',
      ...sanitizerArguments,
      `-I${resolve(root, 'src/targets/cpp/runtime')}`,
      '-x',
      'c++',
      '-',
      '-o',
      binary
    ],
    { input: result.source + '\nint main(){__gea_top_level();}\n' }
  )
  const output = execFileSync(binary, { encoding: 'utf8', env: { ...sanitizerEnvironment(), UBSAN_OPTIONS: 'halt_on_error=1' } })
  assert.equal(output.replaceAll('\r\n', '\n'), 'chain=3,4,7\nshadowed=own\n')
})
