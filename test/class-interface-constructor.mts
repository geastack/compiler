import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../dist/compiler.js'
import { arrayFieldStorageOf } from '../dist/representation/array-field-storage.js'

const entry = resolve('test/runtime/class-interface-constructor.ts')
const fixture = readFileSync(entry, 'utf8')

function project(extra: string) {
  const result = compile({
    rootFileNames: [entry],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    sourceOverlay: new Map([[entry, fixture + extra]])
  })
  assert.equal(result.diagnostics.diagnostics.length, 0, result.diagnostics.diagnostics.map((d) => d.message).join('\n'))
  return result
}

test('retained interface uses the class-backed array storage', () => {
  const result = project('')
  assert.equal(arrayFieldStorageOf(result.graph).size, 1)
  assert.ok(result.certificate, result.refusals.map((r) => r.reason).join('\n'))
  assert.ok(result.source, result.emissionRefusals.map((r) => r.reason).join('\n'))
})

test('different concrete classes cannot nominate one array element storage', () => {
  const result = project(`
class OtherRow implements Cell { label = ''; extra = 1 }
class OtherStore implements State { visible = false; fields: OtherRow[] = [new OtherRow()] }
openPanel(new OtherStore())
`)
  assert.equal(arrayFieldStorageOf(result.graph).size, 0)
})

test('a populated independent interface array keeps its original storage', () => {
  const result = project(`
const independent: Cell[] = [{label:'not a class'}]
openPanel({ visible: true, fields: independent })
`)
  assert.equal(arrayFieldStorageOf(result.graph).size, 0)
})

for (const statement of ["state.fields[0] = {label:'plain'}", "state.fields.push({label:'plain'})"]) {
  test('public array writes cannot assume class origin: ' + statement, () => {
    const result = project('function change(state: State) { ' + statement + ' } change(store)')
    assert.equal(arrayFieldStorageOf(result.graph).size, 0)
  })
}
