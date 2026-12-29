import assert from 'node:assert/strict'
import test from 'node:test'
import type { DeclarationId, IrValueId } from '../identity/ids.js'
import type { BindingPlacement } from '../projection/bindings.js'
import { propagateIgnoredReceivers } from './callable-receiver-flow.js'
import type { IrOperation } from './model.js'

const value = (name: string) => name as IrValueId
const operand = (name: string) => ({ value: value(name), representation: { kind: 'string' as const } })
const result = (name: string) => ({ id: value(name), representation: { kind: 'string' as const } })
const lineage = 'receiver-test' as never
const phi = (name: string, ...inputs: string[]): IrOperation => ({
  kind: 'phi',
  lineage,
  result: result(name),
  incoming: inputs.map((input, index) => ({ block: String(index) as never, value: operand(input) }))
})

test('removing a receiver proof invalidates cycles and preserves independent chains', () => {
  const placements = new Map<DeclarationId, BindingPlacement>()
  const operations = [phi('end', 'b', 'b'), phi('b', 'a'), phi('a', 'b'), phi('other', 'seed')]
  const check = (seeds: string[], expected: string[]) => {
    const actual = new Set(seeds.map(value))
    propagateIgnoredReceivers(actual, operations, placements, undefined)
    assert.deepEqual(actual, new Set(expected))
    const cold = new Set(seeds.map(value))
    propagateIgnoredReceivers(cold, operations, new Map(placements), undefined)
    assert.deepEqual(actual, cold)
  }
  check(['seed', 'a'], ['seed', 'other', 'a', 'b', 'end'])
  check(['seed'], ['seed', 'other'])
  operations[2] = phi('a', 'seed')
  check(['seed'], ['seed', 'other', 'a', 'b', 'end'])
  operations[2] = phi('a', 'seed', 'unknown')
  check(['seed'], ['seed', 'other'])
  operations.pop()
  check(['seed'], ['seed'])
})

test('a binding depends on every current write and on its placement', () => {
  const declaration = 'cell' as DeclarationId
  const placements = new Map([[declaration, { storage: { kind: 'local' } } as BindingPlacement]])
  const write = (source: string): IrOperation => ({ kind: 'binding-write', lineage, declaration, value: operand(source) })
  const read: IrOperation = { kind: 'binding-read', lineage, declaration, result: result('read') }
  const check = (writes: IrOperation[], expected: boolean) => {
    const seeds = new Set([value('seed')])
    propagateIgnoredReceivers(seeds, [phi('end', 'read'), read, ...writes], placements, undefined)
    assert.equal(seeds.has(value('read')), expected)
    assert.equal(seeds.has(value('end')), expected)
  }
  check([write('seed')], true)
  check([write('seed'), write('other')], false)
  check([], false)
  check([write('seed')], true)
  placements.delete(declaration)
  check([write('seed')], false)
})
