import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import test from 'node:test'

test('only a full gate defers the clean compiler build to release:check', async (t) => {
  const calls = []
  const exists = fs.existsSync
  let built = false
  const previous = process.env.GEA_RELEASE_CHECK_FOLLOWS
  t.after(() => {
    if (previous === undefined) delete process.env.GEA_RELEASE_CHECK_FOLLOWS
    else process.env.GEA_RELEASE_CHECK_FOLLOWS = previous
    t.mock.restoreAll()
    syncBuiltinESMExports()
  })
  t.mock.method(fs, 'existsSync', (file) => (file === 'dist/cli.js' ? built : exists(file)))
  t.mock.method(childProcess, 'execFileSync', (command, args) => {
    if (command === 'npm') calls.push(args)
  })
  syncBuiltinESMExports()

  process.env.GEA_RELEASE_CHECK_FOLLOWS = '1'
  await import('../scripts/prepare-host.mjs?gate')
  assert.deepEqual(calls, [])
  process.env.GEA_RELEASE_CHECK_FOLLOWS = '0'
  await import('../scripts/prepare-host.mjs?prepare-only')
  assert.deepEqual(calls, [['run', 'build']])
  delete process.env.GEA_RELEASE_CHECK_FOLLOWS
  await import('../scripts/prepare-host.mjs?standalone')
  assert.deepEqual(calls, [
    ['run', 'build'],
    ['run', 'build']
  ])
  built = true
  await import('../scripts/prepare-host.mjs?existing')
  assert.equal(calls.length, 2)
})
