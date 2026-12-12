import assert from 'node:assert/strict'
import test from 'node:test'
import { compile } from '../../../compiler.js'
import type { Representation } from '../../../representation/model.js'
import { hostMemberOf, hostNumericIndexReadOf, type HostMember } from './host-members.js'

test('host numeric index reads require the exact native payload and a complete key protocol', () => {
  const nativeHandle = { kind: 'native-handle', version: 1, bases: [], call: null, construct: null } as const
  const receiver = { ...nativeHandle, native: 'Collection', protocol: 'Collection' } as const
  const element = { ...nativeHandle, native: 'ElementHandle', protocol: 'Element' } as const
  const result = { kind: 'optional', payload: element, absence: 'undefined' } as const
  const number = { kind: 'scalar', domain: 'number' } as const
  const string = { kind: 'string' } as const
  const member = 'Collection.[[NumericIndexGet]]'
  const row = {
    kind: 'property',
    emit: '({receiver}).lookup({arg0})',
    store: null,
    numericIndexRead: { payloadNative: 'ElementHandle' }
  } as const
  const lookup = (claim: HostMember, key: Representation, outcome: Representation, text: string | null) =>
    hostNumericIndexReadOf(new Map([[member, claim]]), receiver, key, outcome, text)

  assert.deepEqual(lookup(row, string, result, '4294967294')?.key, { kind: 'constant', index: '4294967294' })
  assert.equal(lookup(row, string, result, '4294967295'), null)
  assert.equal(lookup(row, string, result, '01'), null)
  assert.equal(lookup(row, number, result, null), null)
  const withNamed = {
    ...row,
    numericIndexRead: { ...row.numericIndexRead, namedFallback: '({receiver}).lookupName({arg0})' }
  }
  assert.deepEqual(lookup(withNamed, number, result, null)?.key, {
    kind: 'number',
    named: '({receiver}).lookupName({arg0})'
  })
  assert.deepEqual(lookup(withNamed, string, result, '1.5')?.key, {
    kind: 'name',
    text: '1.5',
    named: '({receiver}).lookupName({arg0})'
  })
  assert.equal(lookup(withNamed, string, result, '01'), null)
  assert.equal(lookup(withNamed, string, result, null), null)
  assert.equal(lookup(withNamed, { kind: 'dynamic', reason: 'declared-any-never-narrowed' }, result, null), null)
  assert.equal(lookup(withNamed, number, { ...result, absence: 'null' }, null), null)
  assert.equal(lookup(withNamed, number, { ...result, payload: { ...element, native: 'Other' } }, null), null)
  assert.equal(lookup({ ...withNamed, store: 'unsupported' }, number, result, null), null)
  assert.equal(hostMemberOf(new Map([[member, row]]), receiver.native, '[[NumericIndexGet]]'), undefined)
})

test('optional void methods retain a callable ABI compatible with their declared fields', () => {
  const result = compile({ rootFileNames: ['test/fixtures/optional-call.ts'], projectFileName: null })
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.ok(result.source)
})

test('intrinsic prototype reads use the carrier stated by their host template', () => {
  const result = compile({ rootFileNames: ['test/runtime/static-intrinsic-reflection.runtime.js'], projectFileName: null })
  assert.ok(result.certificate, JSON.stringify(result.diagnostics.diagnostics))
  assert.deepEqual(result.loweringBlockers, [])
  assert.deepEqual(result.emissionRefusals, [])
  assert.ok(result.source)
})

test('retaining a native superclass does not expose instance fields to boxed reflection', () => {
  const result = compile({
    rootFileNames: ['test/runtime/native-class-identity-upcast.ts'],
    projectFileName: 'test/runtime/tsconfig.json'
  })
  assert.ok(result.source, JSON.stringify(result.emissionRefusals))
  assert.ok(!result.source.includes('gea::Value::box'))
  assert.ok([...result.reflection!.classes.values()].every((demand) => demand.level === 'keys-only'))
})
