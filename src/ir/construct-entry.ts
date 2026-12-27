import type { CallableAbi, Representation } from '../representation/model.js'
import { abiKey, representationKey } from '../representation/model.js'
import type { ClassLayout } from '../projection/classes.js'
import { allOperationsOf, type ConstructOperation, type IrBody, type IrOperation } from './model.js'
import type { ConversionCensus } from '../conversion/nodes.js'
import { nativeArgumentsMatch, type CallFrameMatch } from './call-entry.js'
import type { DeclarationId, FunctionId, IrValueId, SemanticResultId } from '../identity/ids.js'
import { operationOfResult, withoutSpecialization } from '../identity/ids.js'
import { callableOriginsOf, callableOwnPrototypeOf } from '../semantics/callable-origins.js'
import type { SemanticGraph } from '../semantics/model/graph.js'
import { operandOf } from '../semantics/model/operands.js'
import type { SemanticOperation } from '../semantics/model/operations.js'
import { nativeCallableSourceAliasesOf } from './native-callable-argument.js'
import { abiOfCallee } from '../projection/callee.js'

export interface ReflectedNewTargetPrototype {
  readonly source: SemanticResultId
  readonly owner: FunctionId
}

export const discardedReflectReceiptOf = (graph: SemanticGraph, operation: SemanticOperation | null) => {
  if (operation?.family !== 'invocation' || operation.intrinsicConstructList !== 'discarded') return null
  const receipt = operation.discardedOrdinaryReflectConstruct
  if (!receipt || receipt.target === receipt.newTarget) return null
  const target = operandOf(operation, 'argument', 0)?.source
  const args = operandOf(operation, 'argument', 1)?.source
  const newTarget = operandOf(operation, 'argument', 2)?.source
  if (
    target?.kind !== 'result' ||
    target.result !== receipt.targetSource ||
    newTarget?.kind !== 'result' ||
    newTarget.result !== receipt.newTargetSource ||
    args?.kind !== 'result' ||
    operandOf(operation, 'argument', 3)
  )
    return null
  const list = graph.operations.get(operationOfResult(args.result))
  if (
    list?.family !== 'allocation' ||
    list.allocated !== 'array-literal' ||
    operandOf(list, 'element') ||
    operandOf(list, 'spread') ||
    callableOwnPrototypeOf(graph, receipt.target) !== true ||
    callableOwnPrototypeOf(graph, receipt.newTarget) !== true
  )
    return null
  return receipt
}

const ordinaryCallableCarrier = (value: Representation): boolean =>
  value.kind === 'function' ||
  value.kind === 'function-and-constructor' ||
  (value.kind === 'function-value-dispatch' && value.recursive === undefined)

/** Entry into the evaluated closure is valid only when construction's receiver
 * is unobservable and the source frame has exactly the ordinary empty ABI. */
export const discardedReflectDispatchMatches = (callee: Representation, newTarget: Representation, abi: CallableAbi): boolean => {
  const held = abiOfCallee(callee)
  return (
    ordinaryCallableCarrier(callee) &&
    ordinaryCallableCarrier(newTarget) &&
    held !== null &&
    abi.parameters.length === 0 &&
    abi.receiver === null &&
    abi.restFrom === null &&
    abi.argumentsFrame === undefined &&
    abiKey(held) === abiKey(abi)
  )
}

export const discardedReflectConstructMatches = (
  operation: ConstructOperation,
  graph: SemanticGraph,
  semantic: SemanticOperation | null,
  definitionOf: (value: IrValueId) => IrOperation | null,
  bodies: Iterable<IrBody>
): boolean => {
  const receipt = discardedReflectReceiptOf(graph, semantic)
  const entry = operation.entry
  const target = operation.target
  if (
    receipt === null ||
    entry?.kind !== 'discarded-ordinary-reflect' ||
    entry.functionId !== receipt.target ||
    operation.newTarget.value === operation.callee.value ||
    operation.hostFrame !== undefined ||
    operation.reflectedNewTargetPrototype !== undefined ||
    target.kind !== 'exact' ||
    target.target.kind !== 'function' ||
    !target.target.constructable ||
    target.target.functionId !== entry.functionId ||
    !discardedReflectDispatchMatches(operation.callee.representation, operation.newTarget.representation, entry.abi) ||
    !constructMatchesAbi(operation, entry.abi)
  )
    return false
  const actualTarget = definitionOf(operation.callee.value)?.lineage
  const actualNewTarget = definitionOf(operation.newTarget.value)?.lineage
  return (
    actualTarget != null &&
    actualNewTarget != null &&
    nativeCallableSourceAliasesOf(graph, receipt.targetSource).has(actualTarget) &&
    nativeCallableSourceAliasesOf(graph, receipt.newTargetSource).has(actualNewTarget) &&
    [...bodies].some((body) => body.sourceOwner === entry.functionId && body.abi !== null && abiKey(body.abi) === abiKey(entry.abi))
  )
}

export const reflectedNewTargetPrototypeOf = (
  graph: SemanticGraph,
  operation: SemanticOperation | null
): ReflectedNewTargetPrototype | null => {
  if (operation?.family !== 'invocation' || operation.intrinsicConstructList === undefined) return null
  const operand = operandOf(operation, 'argument', 2)
  if (operand?.source.kind !== 'result') return null
  const source = operand.source.result
  const owner = callableOriginsOf(graph).get(source)
  return owner !== undefined && callableOwnPrototypeOf(graph, owner) === true ? { source, owner } : null
}

export const reflectedNewTargetPrototypeMatches = (
  operation: ConstructOperation,
  graph: SemanticGraph,
  semantic: SemanticOperation | null,
  definitionOf: (value: IrValueId) => IrOperation | null
): boolean => {
  const receipt = operation.reflectedNewTargetPrototype
  const expected = reflectedNewTargetPrototypeOf(graph, semantic)
  const actual = definitionOf(operation.newTarget.value)?.lineage
  return (
    receipt !== undefined &&
    expected !== null &&
    receipt.source === expected.source &&
    receipt.owner === expected.owner &&
    actual !== undefined &&
    actual !== null &&
    nativeCallableSourceAliasesOf(graph, expected.source).has(actual) &&
    callableOriginsOf(graph).get(actual) === expected.owner
  )
}

const reflectedConstructorEffects = new WeakMap<
  SemanticGraph,
  { readonly demands: ReadonlySet<FunctionId>; readonly prototypeDescriptors: ReadonlySet<FunctionId> }
>()

const reflectedConstructorEffectsOf = (graph: SemanticGraph) => {
  const known = reflectedConstructorEffects.get(graph)
  if (known !== undefined) return known
  const demands = new Set<FunctionId>()
  const prototypeDescriptors = new Set<FunctionId>()
  for (const candidate of graph.operations.values()) {
    if (candidate.family === 'allocation' && candidate.reflectedConstructorDemand && candidate.callable !== null) {
      demands.add(candidate.callable)
      continue
    }
    if (
      candidate.family !== 'invocation' ||
      (candidate.intrinsicMutation !== 'object-define-property' && candidate.intrinsicMutation !== 'object-define-properties')
    )
      continue
    const target = operandOf(candidate, 'argument', 0)
    if (target?.source.kind !== 'result') continue
    for (const source of nativeCallableSourceAliasesOf(graph, target.source.result)) {
      const id = graph.results.get(source)
      const read = id === undefined ? undefined : graph.operations.get(id)
      if (read?.family !== 'property' || read.internalMethod !== 'get') continue
      const key = operandOf(read, 'key', 0)?.source
      const callable = operandOf(read, 'receiver', 0)?.source
      if (key?.kind !== 'constant' || key.text !== 'prototype' || callable?.kind !== 'result') continue
      const owner = callableOriginsOf(graph).get(callable.result)
      if (owner !== undefined) prototypeDescriptors.add(owner)
    }
  }
  const effects = { demands, prototypeDescriptors }
  reflectedConstructorEffects.set(graph, effects)
  return effects
}

/** A receiver-sensitive reflected target cannot take a newly admitted
 * newTarget until its constructor entry handles inherited descriptors.
 */
export const reflectedConstructorReceiverSupported = (
  callee: Representation,
  newTarget: Representation,
  graph: SemanticGraph,
  operation: SemanticOperation | null
): boolean => {
  if (operation?.family !== 'invocation' || operation.intrinsicConstructList === undefined) return true
  const ignoresAllocatedReceiver = callee.kind === 'function-and-constructor' && callee.call.receiver === null
  const safeNewRoute = ignoresAllocatedReceiver && operation.intrinsicConstructList === 'discarded'
  if (newTarget.kind !== 'function-and-constructor') return safeNewRoute
  const { demands, prototypeDescriptors } = reflectedConstructorEffectsOf(graph)
  if (demands.size === 0 && prototypeDescriptors.size === 0) return true
  const operand = operandOf(operation, 'argument', 2)
  const owner = operand?.source.kind === 'result' ? callableOriginsOf(graph).get(operand.source.result) : undefined
  if (owner !== undefined && prototypeDescriptors.has(owner) && !ignoresAllocatedReceiver) return false
  if (demands.size === 0) return owner !== undefined || ignoresAllocatedReceiver
  return owner !== undefined && !demands.has(owner) ? true : safeNewRoute
}

const returnsVoid = (abi: CallableAbi): boolean => abi.result.kind === 'void'

/** A distinct NewTarget needs an ordinary instance that retains its prototype table. */
export const nativeExplicitNewTargetSupported = (
  callee: Representation,
  newTarget: Representation,
  prototypeOwnerProved = false
): boolean => {
  if (callee.kind !== 'function-and-constructor') return false
  if (
    newTarget.kind !== 'function-and-constructor' &&
    !(prototypeOwnerProved && newTarget.kind === 'function-value-dispatch' && newTarget.recursive === undefined)
  )
    return false
  const instance = callee.construct.result
  return (
    (instance.kind === 'record' ||
      instance.kind === 'record-with-index' ||
      (instance.kind === 'native-record-ref' && instance.native === null)) &&
    instance.ownership === 'shared-refcount'
  )
}

/** The allocation owns the receiver; explicit arguments and result use its construct ABI. */
export const constructMatchesAbi = (
  operation: ConstructOperation,
  abi: CallableAbi,
  conversions?: Pick<ConversionCensus, 'nodeById'>,
  match: CallFrameMatch = 'value-identity'
): boolean =>
  abi.receiver === null &&
  (operation.entry?.kind === 'discarded-ordinary-reflect'
    ? operation.result.representation.kind === 'void' && operation.arguments.length === 0 && abiKey(operation.entry.abi) === abiKey(abi)
    : representationKey(operation.result.representation) === representationKey(abi.result)) &&
  nativeArgumentsMatch(abi, operation.arguments, conversions, match)

/** The class allocation supplies this receiver before entering the source constructor. */
export const classConstructorBodyMatches = (layout: ClassLayout, body: IrBody): boolean => {
  const abi = body.abi
  const construct = layout.construct
  return (
    abi !== null &&
    returnsVoid(abi) &&
    layout.instance !== null &&
    abi.receiver !== null &&
    representationKey(abi.receiver) === representationKey(layout.instance) &&
    construct !== null &&
    construct.receiver === null &&
    abi.restFrom === construct.restFrom &&
    abi.argumentsFrame === construct.argumentsFrame &&
    abi.parameters.length === construct.parameters.length &&
    abi.parameters.every((parameter, index) => representationKey(parameter.value) === representationKey(construct.parameters[index]!.value))
  )
}

/** The native ordinary construct thunk allocates its receiver and forwards
 * the construct frame into the source body. An explicit return needs its own
 * entry proof. A void body or an authenticated return of this preserves the
 * allocated receiver; a matching return type alone does not prove identity. */
export const ordinaryConstructBodyMatches = (
  operation: ConstructOperation,
  body: Pick<IrBody, 'sourceOwner' | 'abi' | 'construct' | 'blocks'>,
  conversions?: Pick<ConversionCensus, 'nodeById'>
): boolean => {
  const { abi, construct } = body
  const callee = operation.callee.representation
  const target = operation.target
  if (
    abi === null ||
    construct === null ||
    callee.kind !== 'function-and-constructor' ||
    operation.callee.value !== operation.newTarget.value ||
    target.kind !== 'exact' ||
    target.target.kind !== 'function' ||
    !target.target.constructable ||
    target.target.functionId !== body.sourceOwner ||
    abiKey(callee.call) !== abiKey(abi) ||
    abiKey(callee.construct) !== abiKey(construct) ||
    abiKey({ ...abi, receiver: null, result: construct.result }) !== abiKey(construct) ||
    !constructMatchesAbi(operation, construct, conversions)
  )
    return false
  if (!returnsVoid(abi)) {
    if (abi.receiver === null || representationKey(abi.result) !== representationKey(abi.receiver)) return false
    const receivers = new Set(
      [...body.blocks.values()].flatMap((block) =>
        block.operations.flatMap((operation) => (operation.kind === 'receiver' ? [operation.result.id] : []))
      )
    )
    const returns = [...body.blocks.values()].flatMap((block) => (block.terminator.kind === 'return' ? [block.terminator] : []))
    if (returns.length === 0 || returns.some((operation) => operation.value === null || !receivers.has(operation.value.value))) return false
  }
  return nativeOrdinaryConstructInstanceMatches(abi, construct.result)
}

/** Allocation and body entry must share one native receiver representation.
 * Both provenance and the construct thunk consume this same admission.
 * Not a type predicate: a record instance can still fail the ownership or
 * receiver conjuncts, and a predicate would narrow that record out of the
 * false branch, which a native build enforces as a failed selection. */
export const nativeOrdinaryConstructInstanceMatches = (abi: CallableAbi, instance: Representation): boolean => {
  return (
    (instance.kind === 'record' || instance.kind === 'record-with-index' || instance.kind === 'native-record-ref') &&
    (instance.ownership === 'owned' || instance.ownership === 'shared-refcount') &&
    (abi.receiver === null || representationKey(abi.receiver) === representationKey(instance))
  )
}

/**
 * The class whose own instance `operation` produces, never a subclass's:
 * `new C()` through a constructor family that holds only C, with C itself as
 * `new.target`. A derived class stored into C's constructor slot joins the
 * family (`deriveClassConstructor`), and a class constructor that returns
 * another object is refused before emission (`constructor-return-override`),
 * so the result is the receiver C's constructor initialized -- unless a
 * live-instance `Object.setPrototypeOf` re-classes it, which
 * `exactClassValuesOf` answers for the whole program.
 */
export const exactConstructedClassOf = (operation: IrOperation | null | undefined): DeclarationId | null => {
  if (operation?.kind !== 'construct' || operation.newTarget.value !== operation.callee.value) return null
  const callee = operation.callee.representation
  const result = operation.result.representation
  return callee.kind === 'constructor-family' &&
    callee.members.length === 1 &&
    result.kind === 'class-ref' &&
    callee.members[0] === result.declaration
    ? result.declaration
    : null
}

/**
 * The class a binding read published with `exactClass` (the closed
 * allocation-origin proof) is an exact instance of: its `class-ref` carrier's.
 * The proof names the root declaration, while a generic class with several
 * monomorphized copies is carried by one copy (`A@0`), so the two are compared
 * without the specialization suffix.
 */
export const exactBindingReadClassOf = (operation: IrOperation | null | undefined): DeclarationId | null => {
  if (operation?.kind !== 'binding-read' || operation.exactClass === undefined) return null
  const carrier = operation.result.representation
  return carrier.kind === 'class-ref' && operation.exactClass === withoutSpecialization(carrier.declaration) ? carrier.declaration : null
}

/**
 * Every value in the program proven to be an instance of its `class-ref`
 * carrier's class itself, never of a subclass: a `new C()` result
 * (`exactConstructedClassOf`), and a binding read the semantics layer
 * published with `exactClass` C (`exactBindingReadClassOf`). Neither proof
 * sees a live re-parent, so a class a planned live-instance re-parent may
 * re-class (`instanceReparentTargetsOf`'s sources) has no exact values at all.
 */
export const exactClassValuesOf = (
  bodies: Iterable<IrBody>,
  reparented: ReadonlyMap<DeclarationId, ReadonlySet<DeclarationId>>
): ReadonlySet<IrValueId> => {
  const reclassed = new Set([...reparented.values()].flatMap((sources) => [...sources]))
  const values = new Set<IrValueId>()
  for (const body of bodies)
    for (const block of body.blocks.values())
      for (const operation of allOperationsOf(block)) {
        if (operation.kind !== 'binding-read' && operation.kind !== 'construct') continue
        const exact = operation.kind === 'construct' ? exactConstructedClassOf(operation) : exactBindingReadClassOf(operation)
        if (exact !== null && !reclassed.has(exact)) values.add(operation.result.id)
      }
  return values
}

/** ECMA-262 ordinary [[Construct]] uses an explicit Object return instead of its receiver. */
const alwaysReturnsObject = (representation: Representation): boolean => {
  switch (representation.kind) {
    case 'array-buffer':
    case 'shared-array-buffer':
    case 'array-object':
    case 'class-ref':
    case 'constructor-family':
    case 'constructor-value-dispatch':
    case 'data-view':
    case 'dense-buffer':
    case 'dictionary':
    case 'function':
    case 'function-and-constructor':
    case 'function-family':
    case 'function-value-dispatch':
    case 'generic-function-set':
    case 'iterator':
    case 'async-generator':
    case 'keyed-collection':
    case 'native-handle':
    case 'native-record-ref':
    case 'native-sequence':
    case 'promise':
    case 'proxy-object':
    case 'record':
    case 'record-with-index':
    case 'typed-array':
      return true
    case 'function-value-family':
      return !representation.optional
    case 'tagged-union':
      return representation.arms.length > 0 && representation.arms.every((arm) => alwaysReturnsObject(arm.value))
    default:
      return false
  }
}

/**
 * Publish the call entry used by a receiver-free ordinary constructor that
 * always returns an object. The semantic target authenticates [[Construct]];
 * the carrier alone cannot distinguish ordinary functions from arrows. Both
 * the body and the held closure must agree on the entry convention. Keeping
 * the invocation indirect preserves the actual closure's captures.
 */
export const explicitObjectConstructEntryOf = (operation: ConstructOperation, bodyAbi: CallableAbi | null): ConstructOperation['entry'] => {
  const callee = operation.callee.representation
  const target = operation.target
  if (
    operation.newTarget.value !== operation.callee.value ||
    callee.kind !== 'function-value-dispatch' ||
    target.kind !== 'exact' ||
    target.target.kind !== 'function' ||
    !target.target.constructable ||
    bodyAbi === null ||
    callee.abi.receiver !== null ||
    !alwaysReturnsObject(callee.abi.result) ||
    representationKey(callee) !== representationKey({ kind: 'function-value-dispatch', abi: bodyAbi })
  )
    return undefined
  return { kind: 'explicit-object-return', functionId: target.target.functionId, abi: bodyAbi }
}
