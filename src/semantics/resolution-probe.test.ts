import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { createProgram, defaultCompilerOptions } from './program.js'

test('resolution probes include the absent file that can shadow an index module', () => {
  const root = mkdtempSync(join(tmpdir(), 'gea-resolution-probe-'))
  try {
    const entry = join(root, 'entry.ts')
    const folder = join(root, 'helpers')
    const index = join(folder, 'index.ts')
    const shadow = join(root, 'helpers.ts')
    mkdirSync(folder)
    writeFileSync(entry, "import { value } from './helpers'\nexport const answer = value\n")
    writeFileSync(index, 'export const value = 42\n')
    const build = () => {
      const files = new Map<string, boolean>()
      const directories = new Map<string, boolean>()
      const program = createProgram({
        rootFileNames: [entry],
        projectFileName: null,
        options: { ...defaultCompilerOptions, types: [] },
        resolutionProbe(kind, path, exists) {
          const probes = kind === 'file' ? files : directories
          probes.set(resolve(path), exists)
        }
      })
      assert.deepEqual(program.program.getSemanticDiagnostics(), [])
      return { program, files, directories }
    }
    const first = build()
    assert.ok(first.program.sourceFileOf(index))
    assert.equal(first.files.get(index), true)
    assert.equal(first.directories.get(folder), true)
    assert.equal(first.files.get(shadow), false)
    writeFileSync(shadow, 'export const value = 7\n')
    const second = build()
    assert.equal(second.files.get(shadow), true)
    assert.ok(second.program.sourceFileOf(shadow))
    assert.equal(second.program.sourceFileOf(index), null)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
