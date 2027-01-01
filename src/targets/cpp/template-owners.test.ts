import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../../compiler.js'

test('balanced field tables and document view conversions have exactly one definition', () => {
  const entry = resolve('test/runtime/optional-document-record-dictionary.runtime.ts')
  const result = compile({ rootFileNames: [entry], projectFileName: null, translationUnits: 'balanced' })
  assert.ok(result.certificate && result.units.length > 0, JSON.stringify([result.diagnostics, result.refusals]))
  const header = result.units.find((unit) => unit.role === 'header')?.source
  assert.ok(header)
  const definitions = result.units
    .filter((unit) => unit.role === 'module' || unit.role === 'program')
    .flatMap((unit) => unit.source.split('\n'))
  const tables = header.split('\n').filter((line) => line.startsWith('extern template const gea::detail::NativeFieldOps*'))
  assert.ok(tables.length > 0)
  for (const table of tables) assert.equal(definitions.filter((line) => line === table.slice('extern '.length)).length, 1)
  const views = header.split('\n').filter((line) => line.includes(' gea_document_view') && line.endsWith(');'))
  assert.ok(views.length > 0)
  for (const view of views) {
    assert.ok(!view.startsWith('inline '))
    const opening = view.slice(0, -1) + ' {'
    assert.ok(!header.includes(opening))
    assert.equal(definitions.filter((line) => line.startsWith(opening)).length, 1)
  }
})
