import assert from 'node:assert/strict'
import test from 'node:test'
import type { Representation } from '../../../representation/model.js'
import { hostArgumentText } from './emit-host-arity.js'

const textField: Representation = {
  kind: 'native-handle',
  protocol: 'NSTextField',
  version: 1,
  native: 'gea::apple::AppKit::NSTextField',
  bases: ['gea::apple::AppKit::NSControl', 'gea::apple::AppKit::NSView'],
  call: null,
  construct: null
}

test('a native handle held behind an absence reaches a host template as its checked payload', () => {
  // `let editorDate: NSTextField` at module scope, assigned in a builder and
  // passed to `stack.addArrangedSubview(editorDate)`: the template spells
  // `{arg0}.handle`, which only the payload has.
  const held: Representation = { kind: 'optional', payload: textField, absence: 'undefined' }
  assert.equal(hostArgumentText(held, 'editorDate'), '(*gea::host::presentOrThrow(editorDate))')
})

test('a present native handle reaches a host template untouched', () => {
  assert.equal(hostArgumentText(textField, 'editorDate'), 'editorDate')
})
