import assert from 'node:assert/strict'
import { lstatSync, mkdirSync, mkdtempSync, readlinkSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installUnlessLinked } from '../scripts/linked-modules.mjs'

const installs = [
  ['npm', 'ci', '--no-audit', '--no-fund'],
  ['npm', 'install', '--no-package-lock', '--no-audit', '--no-fund']
]
const failure = (code) => Object.assign(new Error(`${code}: simulated`), { code })
const root = mkdtempSync(join(tmpdir(), 'release-setup-linked-modules-'))

try {
  const missing = join(root, 'missing')
  const normal = join(root, 'normal')
  const linked = join(root, 'linked')
  const other = join(root, 'other')
  mkdirSync(missing)
  mkdirSync(join(normal, 'node_modules'), { recursive: true })
  mkdirSync(join(other, 'node_modules'), { recursive: true })
  mkdirSync(linked)
  symlinkSync(join(other, 'node_modules'), join(linked, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir')

  for (const argv of installs) {
    const ran = []
    const run = (directory, command) => ran.push([directory, command])

    installUnlessLinked(missing, argv, run)
    installUnlessLinked(normal, argv, run)
    assert.deepEqual(ran, [
      [missing, argv],
      [normal, argv]
    ])

    assert.throws(() => installUnlessLinked(linked, argv, run), /node_modules is a link to .*other.*node_modules/)

    const lstatFails = {
      lstatSync: () => {
        throw failure('EACCES')
      },
      readlinkSync
    }
    assert.throws(() => installUnlessLinked(normal, argv, run, lstatFails), /cannot inspect .*node_modules.*EACCES/)

    const readlinkFails = {
      lstatSync,
      readlinkSync: () => {
        throw failure('EACCES')
      }
    }
    assert.throws(() => installUnlessLinked(linked, argv, run, readlinkFails), /node_modules is a link .*EACCES/)

    assert.equal(ran.length, 2)
  }
} finally {
  rmSync(root, { recursive: true, force: true })
}
