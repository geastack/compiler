import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluatedOnceText } from './evaluated-once.js'

const repeat = (operand: string): string => `inspect(${operand}, ${operand})`

test('a repeated checked projection owns its payload until the final read', () => {
  for (const helper of ['presentOrThrow', 'presentOrUndefined']) {
    for (const length of [0, 4200]) {
      const source = `(*gea::host::${helper}(readCell(${' '.repeat(length)})))`
      const rendered = evaluatedOnceText(source, repeat)
      assert.ok(rendered.includes(`auto gea_once_value = ${source};`))
      assert.ok(rendered.includes('inspect(gea_once, gea_once)'))
      assert.equal(rendered.split('readCell(').length, 2)
    }
  }
})

test('ordinary repeated expressions still bind without copying or evaluating twice', () => {
  const rendered = evaluatedOnceText('getRecord()', repeat)
  assert.ok(rendered.includes('auto&& gea_once_value = getRecord();'))
  assert.equal(rendered.split('getRecord(').length, 2)
  assert.equal(evaluatedOnceText('record.field', repeat), 'inspect(record.field, record.field)')
})
