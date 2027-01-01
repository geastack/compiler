import assert from 'node:assert/strict'
import test from 'node:test'
import type { DeclarationId, FunctionId, IrValueId, SemanticResultId } from '../identity/ids.js'
import type { ClassLayout } from '../projection/classes.js'
import type { Representation } from '../representation/model.js'
import type { IrOperation } from './model.js'
import { nativeClassOriginsOf } from './native-class-origins.js'

test('shared local origins are recomputed when another round introduces cyclic writes', () => {
  const declaration = 'Owner' as DeclarationId
  const initializer = 'initialize' as FunctionId
  const lineage = 'site' as SemanticResultId
  const cell = 'cell' as DeclarationId
  const layout: ClassLayout = {
    declaration,
    base: null,
    nativeBase: null,
    constructor: null,
    construct: null,
    instance: null,
    fields: [
      { key: 'value', declaration: 'field' as DeclarationId, initializer, representation: null, syntheticSubclassMemberOverlay: false }
    ],
    fieldOwnership: [],
    methods: [],
    accessors: [],
    staticFields: [],
    staticMethods: [],
    staticAccessors: [],
    name: null,
    length: null
  }
  const representation: Representation = { kind: 'dynamic', reason: 'untyped-callable' }
  const result = { id: 'value' as IrValueId, representation }
  const read = { id: 'read' as IrValueId, representation }
  const write = (value: IrValueId): IrOperation => ({ kind: 'binding-write', lineage, declaration: cell, value: { value, representation } })
  const load: IrOperation = { kind: 'binding-read', lineage, declaration: cell, result: read }
  const escaped: IrOperation = { kind: 'return', lineage, value: { value: read.id, representation } }
  const allocations: IrOperation[] = [
    { kind: 'allocate-constructor', declaration, captures: [], lineage, result },
    { kind: 'allocate-callable', functionId: initializer, captures: [], lineage, result }
  ]
  for (const allocation of allocations) {
    const producers = new Map<IrValueId, IrOperation>([
      [result.id, allocation],
      [read.id, load]
    ])
    const closed = (...extra: IrOperation[]): boolean =>
      nativeClassOriginsOf(
        [],
        [allocation, write(result.id), load, ...extra],
        producers,
        new Map([[cell, { storage: { kind: 'local', owner: initializer }, representation }]]),
        new Map([[declaration, layout]]),
        () => null
      ).closedInitializer(initializer)
    assert.equal(closed(), true)
    assert.equal(closed(escaped, escaped), false)
    assert.equal(closed(write(read.id)), false)
    assert.equal(closed(), true)
  }
})
