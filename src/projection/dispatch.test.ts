import assert from 'node:assert/strict'
import test from 'node:test'
import type { DeclarationId, FunctionId } from '../identity/ids.js'
import type { CallableAbi, Representation } from '../representation/model.js'
import { createConversionNodes } from '../conversion/nodes.js'
import { createCppConversionRegistry } from '../targets/cpp/conversions.js'
import type { ClassLayout } from './classes.js'
import {
  classMethodValueArmsOf,
  classPrototypeMethodValueArmsOf,
  classPrototypeMethodKeysOf,
  virtualDispatchVerdictOf
} from './dispatch.js'

const base = 'dispatch-base' as DeclarationId
const derived = 'dispatch-derived' as DeclarationId
const baseMethod = 'dispatch-base-method' as FunctionId
const derivedMethod = 'dispatch-derived-method' as FunctionId
const number: Representation = { kind: 'scalar', domain: 'number' }
const instance = (declaration: DeclarationId): Representation => ({
  kind: 'class-ref',
  declaration,
  shapeId: declaration,
  ancestors: declaration === derived ? [base] : [],
  ownership: 'shared-refcount'
})
const layout = (declaration: DeclarationId, callable: FunctionId): ClassLayout => ({
  declaration,
  base: declaration === derived ? base : null,
  nativeBase: null,
  instance: instance(declaration),
  construct: null,
  constructor: null,
  fields: [],
  fieldOwnership: [],
  accessors: [],
  methods: [{ key: 'read', callable }],
  staticFields: [],
  staticMethods: [],
  staticAccessors: [],
  name: null,
  length: null
})
const classes = new Map([
  [base, layout(base, baseMethod)],
  [derived, layout(derived, derivedMethod)]
])
const abi = (declaration: DeclarationId, result: Representation = number): CallableAbi => ({
  receiver: instance(declaration),
  parameters: [{ value: number, passing: 'by-value', ownership: 'owned' }],
  result,
  restFrom: null
})
const verdict = (root = abi(base), override = abi(derived), capturing = false) =>
  virtualDispatchVerdictOf(
    classes,
    (id) => (id === baseMethod ? root : override),
    () => !capturing,
    createConversionNodes({ registry: createCppConversionRegistry(), nodes: new Map() })
  )

test('a shared generic root forwards an unambiguous override to a compatible nullable view only', () => {
  const narrow = 'dispatch-base-narrow' as DeclarationId
  const wide = 'dispatch-base-wide' as DeclarationId
  const wideMethod = 'dispatch-wide-method' as FunctionId
  const nullable: Representation = { kind: 'optional', payload: number, absence: 'null' }
  const probe = (wideAbi: CallableAbi, actual: CallableAbi = abi(derived)) => {
    const hierarchy = new Map(classes)
    hierarchy.set(base, {
      ...layout(base, baseMethod),
      copies: [narrow, wide],
      methods: [
        { key: 'read', callable: baseMethod, publishedBy: narrow },
        { key: 'read', callable: wideMethod, publishedBy: wide }
      ]
    })
    hierarchy.set(derived, { ...layout(derived, derivedMethod), baseCopies: new Map([[derived, narrow]]) })
    const verdict = virtualDispatchVerdictOf(
      hierarchy,
      (id) => (id === baseMethod ? abi(base) : id === wideMethod ? wideAbi : actual),
      () => true,
      createConversionNodes({ registry: createCppConversionRegistry(), nodes: new Map() })
    )
    return verdict.families.find((row) => row.family.implementors.some((member) => member.callable === wideMethod))
  }
  const wider = abi(base, nullable)
  const compatible = probe(wider)
  assert.ok(compatible)
  assert.ok(compatible.family.implementors.some((member) => member.callable === derivedMethod))
  for (const other of [
    abi(base, { kind: 'string' }),
    { ...wider, parameters: [] },
    { ...wider, parameters: [{ ...wider.parameters[0]!, value: { kind: 'string' } as const }] }
  ]) {
    const unrelated = probe(other)
    assert.ok(unrelated)
    assert.equal(
      unrelated.family.implementors.some((member) => member.callable === derivedMethod),
      false
    )
  }
  assert.equal(probe(wider, abi(derived, { kind: 'string' })), undefined, 'an unavailable result adapter refuses the wider family')
})

test('a folded virtual slot preserves the inherited body only for an unambiguous base copy', () => {
  const first = 'dispatch-base-first' as DeclarationId
  const second = 'dispatch-base-second' as DeclarationId
  const otherMethod = 'dispatch-base-other-method' as FunctionId
  const sibling = 'dispatch-sibling' as DeclarationId
  const probe = (copies: DeclarationId[], captures: boolean = false) => {
    const hierarchy = new Map(classes)
    hierarchy.set(base, {
      ...layout(base, baseMethod),
      copies: [first, second],
      methods: [
        { key: 'read', callable: baseMethod, publishedBy: first },
        { key: 'read', callable: otherMethod, publishedBy: second }
      ]
    })
    hierarchy.set(derived, { ...layout(derived, derivedMethod), baseCopies: new Map([[derived, second]]) })
    hierarchy.set(sibling, {
      ...layout(sibling, derivedMethod),
      instance: { kind: 'class-ref', declaration: sibling, shapeId: sibling, ancestors: [base], ownership: 'shared-refcount' },
      base,
      methods: [],
      baseCopies: new Map(copies.map((copy, i) => [`${sibling}@${i}` as DeclarationId, copy]))
    })
    return virtualDispatchVerdictOf(
      hierarchy,
      (id) => abi(id === derivedMethod ? derived : base),
      (id) => !(captures && id === otherMethod),
      createConversionNodes({ registry: createCppConversionRegistry(), nodes: new Map() })
    )
  }
  const family = probe([second]).families[0]!.family
  assert.deepEqual(
    family.implementors.map(({ declaration, callable }) => [declaration, callable]),
    [
      [base, baseMethod],
      [derived, derivedMethod],
      [sibling, otherMethod]
    ]
  )
  for (const copies of [[first], [first, second], []]) {
    assert.equal(
      probe(copies).families[0]!.family.implementors.some((member) => member.declaration === sibling),
      false
    )
  }
  assert.equal(probe([second], true).families.length, 0, 'a capturing inherited adapter must pass the usual virtual checks')
})

test('method values select the nearest implementation for each exact allocation, including inherited overrides', () => {
  const leaf = 'dispatch-leaf' as DeclarationId
  const family = new Map(classes)
  family.set(leaf, { ...layout(leaf, derivedMethod), base: derived, methods: [] })
  assert.deepEqual(
    classMethodValueArmsOf(family, base, 'read')?.map((arm) => [arm.allocation, arm.method.callable]),
    [
      [base, baseMethod],
      [derived, derivedMethod],
      [leaf, derivedMethod]
    ]
  )
  family.set(leaf, { ...family.get(leaf)!, accessors: [{ key: 'read', getter: derivedMethod, setter: null }] })
  assert.equal(classMethodValueArmsOf(family, base, 'read'), null, 'an accessor is an invocation, not a method value')
})

test('prototype reads preserve subclass-only methods and absence without weakening callable-family proof', () => {
  const family = new Map(classes)
  family.set(base, { ...layout(base, baseMethod), methods: [] })
  assert.deepEqual(classPrototypeMethodKeysOf(family, base), ['read'])
  assert.deepEqual(
    classPrototypeMethodValueArmsOf(family, base, 'read')?.map((arm) => [arm.allocation, arm.method?.callable ?? null]),
    [
      [base, null],
      [derived, derivedMethod]
    ]
  )
  assert.equal(classMethodValueArmsOf(family, base, 'read'), null, 'a required callable still needs every arm')
  family.set(derived, { ...family.get(derived)!, methods: [], accessors: [{ key: 'read', getter: derivedMethod, setter: null }] })
  assert.equal(classPrototypeMethodValueArmsOf(family, base, 'read'), null, 'a getter must not be mistaken for a method')
})

test('native method selection excludes proven impossible allocations and still requires every live override', () => {
  const family = new Map(classes)
  family.set(base, { ...layout(base, baseMethod), uninstantiable: true, methods: [{ key: 'read', callable: null }] })
  assert.deepEqual(
    classMethodValueArmsOf(family, base, 'read')?.map((arm) => [arm.allocation, arm.method.callable]),
    [[derived, derivedMethod]]
  )
  family.set(derived, { ...family.get(derived)!, methods: [] })
  assert.equal(classMethodValueArmsOf(family, base, 'read'), null, 'an instantiable subclass with a missing implementation still refuses')
  const { uninstantiable, ...possibleBase } = family.get(base)!
  family.set(base, possibleBase)
  assert.equal(classMethodValueArmsOf(family, base, 'read'), null, 'bodylessness alone does not prove allocation impossibility')
})

test('an exact allocation-domain exclusion removes only the absent allocation from method selection', () => {
  const family = new Map(classes)
  family.set(base, { ...layout(base, baseMethod), allocationAbsent: true, methods: [{ key: 'read', callable: null }] })
  assert.deepEqual(
    classMethodValueArmsOf(family, base, 'read')?.map((arm) => arm.allocation),
    [derived]
  )
  family.set(derived, { ...family.get(derived)!, methods: [] })
  assert.equal(classMethodValueArmsOf(family, base, 'read'), null)
})

test('virtual dispatch publishes native transport despite different implementation receivers', () => {
  const result = verdict()
  assert.equal(result.refused.length, 0)
  assert.equal(result.families.length, 1)
  assert.equal(result.families[0]?.nativeFieldProtocol, 'unused')
  assert.deepEqual(result.families[0]?.rootAbi, abi(base))
})

test('boxing result adapters and capturing overrides never acquire native transport proof', () => {
  const dynamic: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
  const boxed = verdict(abi(base, dynamic))
  assert.equal(boxed.refused.length, 0)
  assert.equal(boxed.families.length, 1)
  assert.equal(boxed.families[0]?.nativeFieldProtocol, undefined)
  const capturing = verdict(abi(base), abi(derived), true)
  assert.equal(capturing.families.length, 0)
  assert.equal(capturing.refused.length, 1)
})

test('a rest mismatch keeps the root refused while a narrower receiver still dispatches every override', () => {
  const leaf = 'dispatch-leaf' as DeclarationId
  const leafMethod = 'dispatch-leaf-method' as FunctionId
  const hierarchy = new Map(classes)
  hierarchy.set(leaf, { ...layout(leaf, leafMethod), base: derived })
  const check = (leafAbi: CallableAbi) =>
    virtualDispatchVerdictOf(
      hierarchy,
      (id) => (id === baseMethod ? { ...abi(base), restFrom: 0 } : id === derivedMethod ? abi(derived) : leafAbi),
      () => true,
      createConversionNodes({ registry: createCppConversionRegistry(), nodes: new Map() })
    )
  const result = check(abi(leaf))
  assert.deepEqual(
    result.refused.map((entry) => entry.owner),
    [base]
  )
  assert.deepEqual(
    result.families.map((entry) => entry.family.root),
    [derived]
  )
  assert.deepEqual(
    result.families[0]?.family.implementors.map((entry) => entry.declaration),
    [derived, leaf]
  )
  assert.equal(check({ ...abi(leaf), restFrom: 0 }).families.length, 0)
})
