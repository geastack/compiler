import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../../compiler.js'
import { declarationId, functionId } from '../../identity/ids.js'
import {
  cppBodyName,
  cppCallableDeclarationTagName,
  cppClassName,
  cppConstructName,
  cppGlobalName,
  cppRecordStructName,
  withSplitLinkage
} from './types.js'

test('split linkage separates distinct identities and cannot leak from a failed render', () => {
  const first = declarationId('f1', 18, '0')
  const second = declarationId('f1', 18, '1')
  const ordinary = cppGlobalName(first)
  assert.throws(
    () =>
      withSplitLinkage(true, () => {
        const global = cppGlobalName(first)
        assert.notEqual(global, cppGlobalName(second))
        assert.notEqual(cppClassName(first), cppClassName(second))
        assert.notEqual(cppConstructName(first), cppConstructName(second))
        assert.notEqual(cppBodyName(functionId(first)), cppBodyName(functionId(second)))
        assert.equal(cppCallableDeclarationTagName(functionId(first)), cppCallableDeclarationTagName(functionId(second)))
        assert.notEqual(cppRecordStructName('shape_a'), cppRecordStructName('shape-a'))
        assert.equal(cppGlobalName(first), global)
        assert.equal(
          withSplitLinkage(false, () => cppGlobalName(first)),
          ordinary
        )
        throw new Error('test early termination')
      }),
    { message: 'test early termination' }
  )
  assert.equal(cppGlobalName(first), ordinary)
})

for (const layout of ['per-file', 'balanced'] as const) {
  test(`${layout} defines dictionary entries before their optional holder's trace signature`, () => {
    const entry = resolve('test/fixtures/entry.ts')
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      translationUnits: layout,
      stableSplitLinkage: true,
      sourceOverlay: new Map([
        [entry, 'type Holder = { eye?: Record<string, {value: unknown}> }; const a: Holder = {}; console.log(a.eye === undefined)']
      ])
    })
    assert.ok(result.certificate && result.units.length > 0, JSON.stringify([result.diagnostics, result.refusals]))
    const header = result.units.find((unit) => unit.role === 'header')?.source
    assert.ok(header)
    const holder = header.split('\n').find((line) => line.endsWith('>>> eye;'))
    assert.ok(holder)
    const prefix = 'gea::Optional<gea::Ref<gea::Dictionary<'
    assert.ok(holder.trimStart().startsWith(prefix))
    const value = holder.trimStart().slice(prefix.length, -'>>> eye;'.length)
    assert.ok(value.startsWith('gea_record_'))
    const definition = header.indexOf(`struct ${value} final {`)
    assert.ok(definition >= 0 && definition < header.indexOf(holder))
  })

  test(`${layout} linkage survives edits that shift the syntax and type ordinals`, () => {
    const entry = resolve('test/fixtures/entry.ts')
    const make = (statements: string) => {
      const source = `
        export function make(x: number) {
          ${statements}
          return () => ({ value: y })
        }
        export class Sequence { next(x: number) { return make(x)().value } }
        export const sequence = new Sequence()
      `
      const result = compile({
        rootFileNames: [entry],
        projectFileName: null,
        translationUnits: layout,
        stableSplitLinkage: true,
        sourceOverlay: new Map([
          [entry, "import { sequence } from './values.js'; console.log(sequence.next(4))"],
          [resolve('test/fixtures/values.ts'), source]
        ])
      })
      assert.ok(result.certificate && result.units.length > 0, JSON.stringify([result.diagnostics, result.refusals]))
      return result.units
    }
    const before = make('const y = x + 1')
    assert.ok(before.some((unit) => unit.role === 'header'))
    for (const edit of ['const y = x + 1 + 1', 'const offset = 3; const y = x + offset']) {
      const after = make(edit)
      assert.deepEqual(
        before.map((unit) => unit.fileName),
        after.map((unit) => unit.fileName)
      )
      const changes = after.filter((unit, i) => unit.source !== before[i]?.source)
      assert.deepEqual(
        changes.map((unit) => unit.role),
        ['module']
      )
    }
  })

  // Two modules start with the exact same closure text. Changing one of them
  // must leave both the other module and the shared header byte-identical.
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
