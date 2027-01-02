import '../scripts/host-toolchain.mjs'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { executableSuffix } from './executable-suffix.mjs'
import { sanitizerArguments, sanitizerEnvironment } from './sanitizer.mjs'

const root = resolve(import.meta.dirname, '..')
const output = resolve(root, 'measurements/discarded-rejection')
mkdirSync(output, { recursive: true })
const binary = resolve(output, `discarded-rejection${executableSuffix}`)
const env = { ...sanitizerEnvironment(), TMPDIR: output }
const run = (command, args) => {
  const result = spawnSync(command, args, { encoding: 'utf8', env })
  assert.equal(result.status, 0, `${result.error ?? ''}${result.stdout}${result.stderr}`)
}
run(process.env.CXX || 'clang++', [
  '-std=c++20',
  '-O1',
  '-fsanitize=address,undefined',
  '-fno-sanitize-recover=all',
  ...sanitizerArguments,
  '-I',
  resolve(root, 'src/targets/cpp/runtime'),
  resolve(root, 'test/runtime/discarded-rejection.cpp'),
  '-o',
  binary
])
run(binary, [])
console.log('PASS: a discarded promise reports its rejection only while nothing else consumes it')
