import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../../compiler.js'

// Two modules start with the exact same closure text. Changing one of them
// must leave both the other module and the shared header byte-identical.
for (const layout of ['per-file', 'balanced'] as const) {
  test(`${layout} keeps function source in its own translation unit across a local edit`, () => {
    const entry = resolve('test/fixtures/entry.ts')
    const make = (constant: number) => {
      const result = compile({
        rootFileNames: [entry],
        projectFileName: null,
        translationUnits: layout,
        sourceOverlay: new Map([
          [entry, "import {left} from './left.js'; import {right} from './right.js'; console.log(left[0].toString(),right[0].toString())"],
          [resolve('test/fixtures/left.ts'), `export const left = [(x: number) => x + ${constant}]`],
          [resolve('test/fixtures/right.ts'), 'export const right = [(x: number) => x + 1]']
        ])
      })
      assert.ok(result.certificate && result.units.length > 0, JSON.stringify([result.diagnostics, result.refusals]))
      const header = result.units.find((unit) => unit.role === 'header')?.source
      assert.ok(header)
      const declarations = header.split('\n').filter((line) => line.startsWith('std::string_view ') && line.endsWith('_thunk_source();'))
      assert.equal(declarations.length, 2)
      assert.ok(!header.includes('(x: number)'))
      const modules = result.units
        .filter((unit) => unit.role === 'module')
        .map((unit) => unit.source)
        .join('\n')
      assert.equal(modules.split('(x: number) => x + 1').length - 1, constant === 1 ? 2 : 1)
      assert.ok(modules.includes(`(x: number) => x + ${constant}`))
      return result.units
    }
    const before = make(1)
    const after = make(2)
    assert.deepEqual(
      before.map((unit) => unit.fileName),
      after.map((unit) => unit.fileName)
    )
    const changed = after.filter((unit, i) => unit.source !== before[i]?.source)
    assert.equal(changed.length, 1)
    assert.equal(changed[0]?.role, 'module')
  })
}
