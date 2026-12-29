import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const cwd = resolve(import.meta.dirname, '..')
const run = spawnSync(process.execPath, ['scripts/run-emitted.mjs', 'test/native-console.ts', '--project', 'test/runtime/tsconfig.json'], {
  cwd,
  encoding: 'utf8'
})
assert.equal(run.status, 0, run.stderr + run.stdout)
assert.equal(run.stdout.trim(), '2')
assert.doesNotMatch(run.stderr, /silent/)
assert.deepEqual(
  run.stderr.split(/\r?\n/).filter((line) => /^(Trace|Assertion failed)/.test(line)),
  [
    'Assertion failed',
    'Assertion failed: message 2',
    'Assertion failed: message %s info',
    'Trace',
    'Trace: Hello there',
    'Trace: Hello %s there'
  ]
)
if (['darwin', 'linux', 'win32'].includes(process.platform)) assert.match(run.stderr, /Trace: Hello there\r?\n(?!Trace)[^\n]+/)
console.log('PASS native console assertions, traces, and argument evaluation')
