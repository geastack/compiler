import assert from 'node:assert/strict'
import test from 'node:test'
import type { Representation } from '../../../representation/model.js'
import type { RecordLayoutPolicy } from '../../../representation/policies.js'
import { hostArgumentText, hostResultText } from './emit-host-arity.js'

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

const dynamicHostCall = { kind: 'path', text: 'host.evaluate', result: 'dynamic' } as const
const emptyLayouts: RecordLayoutPolicy = {
  forShape: () => null,
  indexesForShape: () => [],
  accessorsForShape: () => null
}

test('a dynamic host Promise<number> result adopts its settled value', () => {
  const promise: Representation = { kind: 'promise', value: { kind: 'scalar', domain: 'number' } }
  const result = hostResultText(promise, 'host.evaluate()', dynamicHostCall, emptyLayouts)
  assert.match(result, /gea::detail::promiseFromDynamic<double>/)
  assert.match(result, /gea_settled/)
})

test('a dynamic host Promise<string> result adopts its settled value', () => {
  const promise: Representation = { kind: 'promise', value: { kind: 'string' } }
  const result = hostResultText(promise, 'host.evaluate()', dynamicHostCall, emptyLayouts)
  assert.match(result, /gea::detail::promiseFromDynamic<std::string>/)
  assert.match(result, /gea_settled/)
})

test('a dynamic host Promise<Record> result rebuilds the declared record', () => {
  const fields = [{ key: 'count', value: { kind: 'scalar', domain: 'number' } as const, required: true }]
  const record: Representation = {
    kind: 'native-record-ref',
    shapeId: 'HostResult',
    ownership: 'shared-refcount',
    native: null
  }
  const layouts: RecordLayoutPolicy = {
    forShape: (shapeId) => (shapeId === 'HostResult' ? fields : null),
    indexesForShape: () => [],
    accessorsForShape: () => []
  }
  const promise: Representation = { kind: 'promise', value: record }
  const result = hostResultText(promise, 'host.evaluate()', dynamicHostCall, layouts)
  assert.match(result, /gea::detail::promiseFromDynamic</)
  assert.match(result, /gea_settled/)
  assert.match(result, /count/)
  assert.match(
    result,
    /payloadTypeTagFor<Ref<gea_record_HostResult>>\(\)\) return gea::detail::unboxValue<Ref<gea_record_HostResult>>\(/
  )
})

test('a dynamic host Promise<Record> preserves exact shared records nested in the declared record', () => {
  const childFields = [{ key: 'count', value: { kind: 'scalar', domain: 'number' } as const, required: true }]
  const outerFields = [{
    key: 'child',
    value: { kind: 'native-record-ref', shapeId: 'HostChild', ownership: 'shared-refcount', native: null } as const,
    required: true
  }]
  const record: Representation = {
    kind: 'native-record-ref',
    shapeId: 'HostOuter',
    ownership: 'shared-refcount',
    native: null
  }
  const layouts: RecordLayoutPolicy = {
    forShape: (shapeId) => shapeId === 'HostOuter' ? outerFields : shapeId === 'HostChild' ? childFields : null,
    indexesForShape: () => [],
    accessorsForShape: () => []
  }
  const promise: Representation = { kind: 'promise', value: record }
  const result = hostResultText(promise, 'host.evaluate()', dynamicHostCall, layouts)
  assert.match(result, /child/)
  assert.match(result, /count/)
  assert.match(
    result,
    /payloadTypeTagFor<Ref<gea_record_HostOuter>>\(\)\) return gea::detail::unboxValue<Ref<gea_record_HostOuter>>\(/
  )
  assert.match(
    result,
    /payloadTypeTagFor<Ref<gea_record_HostChild>>\(\)\) return gea::detail::unboxValue<Ref<gea_record_HostChild>>\(/
  )
})
