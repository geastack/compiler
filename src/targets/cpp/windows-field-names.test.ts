import assert from 'node:assert/strict'
import test from 'node:test'
import { cppRecordFieldName, cppRecordFieldPresenceName } from './types.js'

test('Windows SDK macros cannot replace field names', () => {
  for (const key of ['near', 'far', 'small', 'hyper', 'cdecl', 'pascal', 'interface']) {
    const member = cppRecordFieldName(key)
    assert.equal(member, `gea_macro_${key}`)
    assert.equal(cppRecordFieldPresenceName(key), `gea_present_${member}`)
    assert.notEqual(cppRecordFieldName(member), member)
  }
  assert.equal(cppRecordFieldName('nearPlane'), 'nearPlane')
  assert.equal(cppRecordFieldName('smaller'), 'smaller')
})
