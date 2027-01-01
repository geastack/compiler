import { immutableBindingInitializerOf, operandOf, resultOf, type SemanticOperand } from '../semantics/model/operands.js'
import type { InvocationOperation } from '../semantics/model/operations.js'
import { nativeObjectDataSlotSchemasOf } from '../semantics/native-object-data-slots.js'
import type { Representation } from '../representation/model.js'
import { classMemberOf, classMethodOverrideOf, classPrototypeMethodMutableOf } from '../projection/fields.js'
import type { ConversionNode } from '../conversion/algebra.js'
import { classFamilyOverridesOf } from '../projection/dispatch.js'
import { representationKey } from '../representation/model.js'
import { selectedHostConstructFrameOf } from '../representation/derive.js'
import { nativeMapSeedFrameOf } from '../representation/collections.js'
import { fixedDataDefinitionRecipeOf } from './fixed-data-definition.js'
import { objectValueConversionsOf } from './object-value-conversions.js'
import { pendingShortCircuitOf } from './lower-short-circuit.js'
import { IrLoweringBlockedError } from './lower-graph.js'
import type { FlowController } from './lower-flow.js'
import { lowerProxyConstruct } from './lower-proxy.js'
import { publishObjectAssignFieldConversions } from './call-entry.js'
import {
  discardedReflectDispatchMatches,
  discardedReflectReceiptOf,
  nativeExplicitNewTargetSupported,
  reflectedConstructorReceiverSupported,
  reflectedNewTargetPrototypeOf
} from './construct-entry.js'
import { plannedHostTemplateOf } from '../projection/callee.js'
import {
  abiOfCallee,
  constructAbiOfCallee,
  packRestArguments,
  namedOperand,
  type ArgumentSlot,
  optionalResultRepresentation,
  orderedOperandsOf,
  registerResult,
  requireLineage,
  requireResultRepresentation,
  resolveOptionalOperand,
  resolveRequiredOperand,
  enter,
  type LoweringContext,
  convertTo,
  narrowedBindingRead,
  convertOrDrift,
  elementCrossesByIdentity,
  jsonDecodeKeysOf
} from './lower-operands.js'
import type { CallOperation, IrBlockId, IrOperand, IrRecordFieldInit } from './model.js'
import {
  operationOfResult,
  withoutFunctionSpecialization,
  type IrValueId,
  type DeclarationId,
  type FunctionId,
  type SemanticResultId
} from '../identity/ids.js'
import { calleeRenderingOf, deferredCalleeOf, numericRestHostCallOf, type DeferredCallee } from '../projection/callee.js'
import { fixedApplyArgumentFieldsOf } from '../projection/apply-arguments.js'
import { callArgumentSlotOf } from '../projection/slots.js'
import { nativeMethodReceiverAdmitted } from '../conversion/native-method.js'
import { nativeTotalSelectionStepOf } from '../conversion/native-selection.js'
import { nativeArrayBulkRestAbiOf } from './native-prototype-calls.js'

/** Rebuild only the two unshared containers. Every element and all other
 * fields must retain identity, including closures captured in the record. */
const freshEntryArguments = (
  ctx: LoweringContext,
  block: IrBlockId,
  lineage: SemanticResultId,
  receiver: IrOperand | null,
  args: readonly IrOperand[],
  fresh: readonly string[]
): readonly IrOperand[] => {
  const map = receiver?.representation
  const [key, entry] = args
  if (map?.kind !== 'keyed-collection' || map.family !== 'map' || args.length !== 2 || !entry || !key) return args
  const target = map.value
  const source = entry.representation
  if (
    source.kind !== 'record' ||
    target?.kind !== 'record' ||
    source.ownership !== target.ownership ||
    source.fields.length !== target.fields.length ||
    source.accessors.length ||
    target.accessors.length ||
    ctx.program.conversions.nodeFor(source, target).capability.kind !== 'never'
  )
    return args
  const fields: (() => IrRecordFieldInit)[] = []
  for (const [index, field] of source.fields.entries()) {
    const to = target.fields[index]
    if (!field.required || !to?.required || to.key !== field.key) return args
    const a = field.value,
      b = to.value
    const rebuild =
      fresh.includes(field.key) &&
      a.kind === 'array-object' &&
      b.kind === 'array-object' &&
      a.ownership === b.ownership &&
      a.extension === null &&
      b.extension === null
    const node = rebuild ? ctx.program.conversions.nodeFor(a.element, b.element) : ctx.program.conversions.nodeFor(a, b)
    if (!elementCrossesByIdentity(node, ctx.program.conversions.nodeById)) return args
    fields.push(() => {
      const property: IrOperand = {
        value: ctx.builder.constant(block, lineage, field.key, 'string', { kind: 'string' }),
        representation: { kind: 'string' }
      }
      const held: IrOperand = { value: ctx.builder.get(block, lineage, entry, property, a), representation: a }
      const value = rebuild
        ? ctx.builder.convert(block, lineage, node.id, held, b, 'unshared-array', undefined, undefined, true)
        : node.capability.kind === 'identity'
          ? held.value
          : ctx.builder.convert(block, lineage, node.id, held, b)
      return { key: field.key, value: { value, representation: b } }
    })
  }
  return [
    key,
    {
      value: ctx.builder.allocateRecord(
        block,
        lineage,
        fields.map((init) => init()),
        target
      ),
      representation: target
    }
  ]
}

/** A void call still evaluates to undefined when its optional expression is consumed. */
const registerCallShortCircuit = (
  ctx: LoweringContext,
  block: IrBlockId,
  operation: InvocationOperation,
  returned: IrValueId | null,
  representation: Representation | null
): void => {
  const published = resultOf(operation, 'short-circuit')
  if (!published || representation === null) return
  let present: IrOperand
  if (returned !== null) {
    present = { value: returned, representation }
  } else if (representation.kind === 'void') {
    present = {
      value: ctx.builder.constant(block, published.id, 'undefined', 'undefined', { kind: 'undefined' }),
      representation: { kind: 'undefined' }
    }
  } else {
    throw new IrLoweringBlockedError('an optional call published a non-void result without a lowered value')
  }
  const pending = pendingShortCircuitOf(ctx, operation, present)
  if (pending) ctx.shortCircuits.set(pending.result, pending)
}

// A const Function (or a rest-typed view) can hold an ordinary finite
// closure. Only use the closure itself when the immutable initializer is
// the authenticated allocation and its SSA definition dominates this bind.
function finiteBindingSource(ctx: LoweringContext, block: IrBlockId, deferred: Pick<DeferredCallee, 'receiver' | 'functionId'>) {
  if (!deferred.functionId || deferred.receiver.source.kind !== 'result') return null
  const read = ctx.graph.operations.get(operationOfResult(deferred.receiver.source.result))
  const initial = read && immutableBindingInitializerOf(ctx.graph, read)?.source
  if (initial?.kind !== 'result') return null
  const value = ctx.values.get(initial.result)
  const allocation = ctx.builder.operationsOf(block).find((op) => op.kind === 'allocate-callable' && op.result.id === value)
  if (allocation?.kind !== 'allocate-callable' || allocation.functionId !== deferred.functionId) return null
  const representation = allocation.result.representation
  if (representation.kind !== 'function-value-dispatch' || representation.abi.restFrom !== null) return null
  return { value: allocation.result.id, representation }
}

/** `Function.prototype.bind` with a finite, statically proved prefix becomes one native callable allocation. */
const lowerDeferredFunctionBind = (
  ctx: LoweringContext,
  block: IrBlockId,
  lineage: SemanticResultId,
  operation: InvocationOperation,
  deferred: Pick<DeferredCallee, 'receiver' | 'abi' | 'functionId' | 'unboxedMethod' | 'bindShadowGuard' | 'appliedBindReceiver'>
): void => {
  let source = resolveRequiredOperand(ctx, block, lineage, deferred.receiver)
  if (deferred.appliedBindReceiver) {
    const converted = convertTo(ctx, block, lineage, source, deferred.appliedBindReceiver, 'finite-bound-callable')
    if (converted === null) {
      throw new IrLoweringBlockedError('the finite bind receiver alternatives do not accept every evaluated capture')
    }
    source = converted
  }
  const result = requireResultRepresentation(ctx, operation, 'value', 'a Function.prototype.bind result')
  const exact =
    !deferred.appliedBindReceiver &&
    !deferred.bindShadowGuard &&
    !deferred.unboxedMethod &&
    (deferred.abi.restFrom !== null || (source.representation.kind === 'dynamic' && source.representation.reason === 'untyped-callable'))
      ? finiteBindingSource(ctx, block, deferred)
      : null
  const abi = exact?.representation.abi ?? deferred.abi
  if (exact) source = exact
  if (
    result.kind !== 'function-value-dispatch' &&
    !(exact && result.kind === 'dynamic' && (result.reason === 'declared-any-never-narrowed' || result.reason === 'untyped-callable'))
  ) {
    throw new IrLoweringBlockedError('a Function.prototype.bind result has no evaluated function-value dispatch convention')
  }
  const slots = argumentSlotsOf(ctx, block, lineage, operation)
  if (slots.some((slot) => slot.kind === 'spread')) {
    throw new IrLoweringBlockedError('Function.prototype.bind with spread-bound arguments has no finite native prefix to capture')
  }
  const values = slots.map((slot, index) => {
    if (!exact) return slot.value
    const actual = slot.actualValue ?? slot.value
    const formal = index === 0 ? abi.receiver : abi.parameters[index - 1]?.value
    if (!formal) return actual
    const converted = convertTo(ctx, block, lineage, actual, formal)
    if (!converted) throw new IrLoweringBlockedError('a bound argument cannot enter the exact source closure frame')
    return converted
  })
  const thisArgument = values.shift() ?? null
  const receiver = abi.receiver === null ? null : thisArgument
  if (abi.receiver !== null && receiver === null) {
    throw new IrLoweringBlockedError('Function.prototype.bind omits the this-argument required by the source callable convention')
  }
  if (abi.restFrom !== null) {
    throw new IrLoweringBlockedError(
      'Function.prototype.bind between rest-taking native callable conventions is not yet a stated runtime protocol'
    )
  }
  const parameterCount = abi.parameters.length
  // The arguments have already been evaluated. A fixed frame with no rest or
  // implicit arguments slot cannot observe surplus values when later invoked.
  const prefix = values.slice(0, parameterCount)
  const remaining = abi.parameters.slice(prefix.length)
  const boundRepresentation: Representation = {
    kind: 'function-value-dispatch',
    abi: { receiver: null, parameters: remaining, restFrom: null, result: abi.result }
  }
  // The builtin creates the source's finite suffix frame. TypeScript can
  // publish that value under a rest signature even when the body receives no
  // arguments. Its checked callable view forwards only the source's actual
  // formals; the bind factory must not invent a rest argument for the body.
  const conversion = ctx.program.conversions.nodeFor(boundRepresentation, result)
  if (conversion.capability.kind === 'never') {
    throw new IrLoweringBlockedError(
      'Function.prototype.bind result has no certified conversion from the source callable suffix convention'
    )
  }
  const bound = ctx.builder.bindCallable(
    block,
    lineage,
    source,
    deferred.functionId,
    abi,
    thisArgument,
    receiver,
    prefix,
    boundRepresentation,
    deferred.unboxedMethod,
    deferred.bindShadowGuard,
    deferred.bindShadowGuard || deferred.unboxedMethod ? values.slice(parameterCount) : undefined
  )
  const published = convertTo(ctx, block, lineage, { value: bound, representation: boundRepresentation }, result, 'bound-callable-result')
  if (published === null) {
    throw new IrLoweringBlockedError('Function.prototype.bind result lost its certified source suffix conversion')
  }
  registerResult(ctx, operation, published.value)
}

/** An omitted explicit receiver is still undefined in the source call frame. */
const explicitThisArgumentOf = (
  ctx: LoweringContext,
  block: IrBlockId,
  lineage: SemanticResultId,
  slot: ArgumentSlot | undefined,
  needsReceiver: boolean
): IrOperand | undefined => {
  if (slot !== undefined) return slot.value
  if (!needsReceiver) return undefined
  const representation = { kind: 'undefined' } as const
  return { value: ctx.builder.constant(block, lineage, 'undefined', 'undefined', representation), representation }
}

// deferredCalleeOf proves that both the access and the call are guarded
// on this exact operand. Project its payload in the present block only.
const forwardedCallable = (
  ctx: LoweringContext,
  block: IrBlockId,
  lineage: SemanticResultId,
  operation: InvocationOperation,
  deferred: Pick<DeferredCallee, 'receiver'>
): IrOperand => {
  const source = resolveRequiredOperand(ctx, block, lineage, deferred.receiver)
  if (!operation.optionalChain || source.representation.kind !== 'optional') return source
  const live = convertTo(ctx, block, lineage, source, source.representation.payload)
  if (!live) throw new IrLoweringBlockedError('the present Function receiver has no callable payload load')
  return live
}

const forwardedBuiltinRead = (ctx: LoweringContext, operation: InvocationOperation) => {
  const callee = namedOperand(operation, 'callee').source
  return callee.kind === 'result' ? ctx.values.get(callee.result) : undefined
}

/** Enter the callable's own convention with the forwarded receiver and arguments. */
const lowerDeferredFunctionCall = (
  ctx: LoweringContext,
  block: IrBlockId,
  lineage: SemanticResultId,
  operation: InvocationOperation,
  deferred: Pick<DeferredCallee, 'receiver' | 'abi' | 'frame' | 'shadowGuard'>
): void => {
  const realCallee = forwardedCallable(ctx, block, lineage, operation, deferred)
  const evaluated = argumentSlotsOf(ctx, block, lineage, operation)
  const [thisArgSlot, ...tailSlots] = evaluated
  if (thisArgSlot?.kind === 'spread') {
    throw new IrLoweringBlockedError(
      'a call range-copies a spread argument into "Function.prototype.call"\'s own this-argument position; a spread contributes a ' +
        'runtime number of values and the this-argument is exactly one fixed position'
    )
  }
  // The receiver is a physical argument only when the underlying callable's
  // OWN convention declares one -- an ordinary function that never reads
  // `this` (the TypeScript default for a function with no declared `this`
  // parameter) ignores whatever `.call` passed for it, exactly as the
  // language does: `add.call(x, 3, 4)` calls `add(3, 4)` and `x` is never
  // observed.
  const thisArgument = explicitThisArgumentOf(ctx, block, lineage, thisArgSlot, deferred.abi.receiver !== null)
  const receiver = deferred.abi.receiver !== null ? (thisArgument ?? null) : null
  // A BOXED frame is not packed here: `Value::callWithReceiver` takes the flat
  // ECMA-262 argument list and the callee's own thunk fills its rest slot from
  // it. Packing against `deferred.abi` -- the underlying callable's PHYSICAL
  // convention, which this call does not fill -- built the rest array a second
  // time. See `DeferredCallee.frame`.
  const args =
    deferred.frame === 'boxed'
      ? tailSlots.map((slot) => {
          if (slot.kind === 'spread') {
            throw new IrLoweringBlockedError(
              'a call range-copies a spread argument into a boxed "Function.prototype.call" frame; the flat argument list a dynamic ' +
                'call renders has no expansion for a runtime-counted range'
            )
          }
          return slot.value
        })
      : packRestArguments(ctx, block, lineage, operation.id, deferred.abi, tailSlots)
  const representation = optionalResultRepresentation(ctx, operation, 'value')
  const returned = ctx.builder.call(
    block,
    lineage,
    realCallee,
    receiver,
    args,
    representation,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    { member: 'call', shadowGuard: !!deferred.shadowGuard, read: forwardedBuiltinRead(ctx, operation) },
    thisArgument
  )
  registerResult(ctx, operation, returned)
  registerCallShortCircuit(ctx, block, operation, returned, representation)
}

/**
 * Rewriting `Math.max.apply(null, [1, 5, 3])` into `Math.max`'s own call,
 * with `null` as the receiver and the array's elements packed against
 * `Math.max`'s own rest convention. A runtime-sized array remains a spread;
 * a closed tuple supplies its stated positions, allowing fixed-arity callees
 * and fixed arguments before a rest tail without inventing a runtime arity.
 *
 * `.apply(thisArg)` -- no second argument -- is the language's own "no
 * arguments" form (`argArray` defaults to an empty list), so a missing
 * second argument packs an empty tail rather than being refused: nothing
 * about the physical argument count here is ambiguous. With no first
 * argument, the underlying call receives undefined as its this value.
 */
const lowerDeferredFunctionApply = (
  ctx: LoweringContext,
  flow: FlowController,
  block: IrBlockId,
  lineage: SemanticResultId,
  operation: InvocationOperation,
  deferred: Pick<DeferredCallee, 'receiver' | 'abi' | 'frame' | 'shadowGuard' | 'stockArrayPushApply'>
): void => {
  const realCallee = forwardedCallable(ctx, block, lineage, operation, deferred)
  const evaluated = argumentSlotsOf(ctx, block, lineage, operation)
  const [thisArgSlot, arrayArgument, ...overflow] = evaluated
  let argsArraySlot: ArgumentSlot | undefined = arrayArgument
  if (thisArgSlot?.kind === 'spread') {
    throw new IrLoweringBlockedError(
      'a call range-copies a spread argument into "Function.prototype.apply"\'s own this-argument position; a spread contributes a ' +
        'runtime number of values and the this-argument is exactly one fixed position'
    )
  }
  if (overflow.length > 0) {
    throw new IrLoweringBlockedError(
      '"Function.prototype.apply" takes exactly a this-argument and one arguments array; this call passes physical arguments beyond ' +
        'those two, which is not a shape the ambient signature declares'
    )
  }
  if (argsArraySlot?.kind === 'spread') {
    throw new IrLoweringBlockedError(
      'a call range-copies a spread argument into "Function.prototype.apply"\'s own arguments-array position; that position is a ' +
        'single array value for the language to spread, not a second spread of its own'
    )
  }
  // apply treats a nullish argument list as empty. The call's operands
  // have already evaluated, so only the subsequent rest packing is guarded.
  const list = argsArraySlot?.value
  if (list?.representation.kind === 'null' || list?.representation.kind === 'undefined') {
    argsArraySlot = undefined
  } else if (list?.representation.kind === 'optional' && list.representation.payload.kind === 'array-object') {
    const array = list.representation.payload
    const present = ctx.builder.test(block, lineage, list, 'is-present')
    const branches = flow.splitOn(lineage, { value: present, representation: { kind: 'scalar', domain: 'boolean' } })
    const live = convertTo(ctx, branches.whenTrue, lineage, list, array)
    if (live === null) throw new IrLoweringBlockedError('the present apply argument list has no native array load')
    const empty = ctx.builder.allocateArrayObject(branches.whenFalse, lineage, [], array)
    ctx.builder.jump(branches.whenTrue, lineage, branches.join)
    ctx.builder.jump(branches.whenFalse, lineage, branches.join)
    block = branches.join
    const value = ctx.builder.phi(
      block,
      lineage,
      [
        { block: branches.whenTrue, value: live },
        { block: branches.whenFalse, value: { value: empty, representation: array } }
      ],
      array
    )
    argsArraySlot = { kind: 'value', value: { value, representation: array } }
  }
  const thisArgument = explicitThisArgumentOf(ctx, block, lineage, thisArgSlot, deferred.abi.receiver !== null)
  const receiver = deferred.abi.receiver !== null ? (thisArgument ?? null) : null
  const argsOperand = operandOf(operation, 'argument', 1)
  // A direct, freshly allocated list cannot have changed length before
  // apply reads it. Function's dynamic frame receives its flat elements,
  // exactly as .call does. Holes, spreads and aliases keep the runtime path.
  const listId = argsArraySlot?.value.value
  const listAllocation =
    deferred.frame === 'boxed' && listId
      ? ctx.builder.operationsOf(block).find((op) => op.kind === 'allocate-array-object' && op.result.id === listId)
      : undefined
  const flat =
    listAllocation?.kind === 'allocate-array-object' &&
    argsOperand?.source.kind === 'result' &&
    listAllocation.lineage === argsOperand.source.result &&
    listAllocation.elements.every((e) => e.kind === 'element')
      ? listAllocation.elements.map((e) => e.value)
      : null
  const tupleFields =
    argsArraySlot && argsOperand
      ? fixedApplyArgumentFieldsOf(ctx.graph.structuralTypes, argsOperand.type, argsArraySlot.value.representation, ctx.constantDeriver)
      : null
  // The same positional Get/conversion operations used by ordinary arguments
  // reach IR certification. No printer-only unpacking or unchecked ABI cast.
  // Array-backed tuples retain observable runtime length (e.g. after push).
  // Expand only the fixed prefix when a real array rest slot can copy the tail.
  const runtimeTailFrom =
    argsArraySlot?.value.representation.kind === 'array-object' &&
    tupleFields !== null &&
    deferred.abi.restFrom !== null &&
    deferred.abi.parameters[deferred.abi.restFrom]?.value.kind === 'array-object' &&
    tupleFields.length >= deferred.abi.restFrom
      ? deferred.abi.restFrom
      : null
  // Filled rather than joined from three array literals: a native build carries
  // them as different layouts of `ArgumentSlot[]`, and the join's store into the
  // declared type selected one arm unchecked.
  const tailSlots: ArgumentSlot[] = []
  if (!flat && argsArraySlot && tupleFields !== null) {
    tailSlots.push(
      ...(runtimeTailFrom === null ? tupleFields : tupleFields.slice(0, runtimeTailFrom)).map((field, index): ArgumentSlot => {
        const keyRepresentation = { kind: 'string' } as const
        const key = {
          value: ctx.builder.constant(block, lineage, field.key, 'string', keyRepresentation),
          representation: keyRepresentation
        }
        const read = {
          value: ctx.builder.get(block, lineage, argsArraySlot.value, key, field.value),
          representation: field.value
        }
        const slot = callArgumentSlotOf(deferred.abi, null, index)
        if (slot.kind === 'slot')
          return {
            kind: 'value',
            actualValue: read,
            value: convertOrDrift(ctx, block, lineage, operation.id, 'apply-argument', index, read, slot.representation)
          }
        if (slot.kind === 'raw') return { kind: 'value', value: read }
        throw new IrLoweringBlockedError(`a fixed apply argument ${index} has no admitted native formal slot`)
      })
    )
    if (runtimeTailFrom !== null) tailSlots.push({ kind: 'spread', value: argsArraySlot.value, from: runtimeTailFrom })
  } else if (!flat && argsArraySlot) tailSlots.push({ kind: 'spread', value: argsArraySlot.value })
  const args = flat ?? packRestArguments(ctx, block, lineage, operation.id, deferred.abi, tailSlots)
  const representation = optionalResultRepresentation(ctx, operation, 'value')
  const returned = ctx.builder.call(
    block,
    lineage,
    realCallee,
    receiver,
    args,
    representation,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    { member: 'apply', shadowGuard: !!deferred.shadowGuard, read: forwardedBuiltinRead(ctx, operation) },
    thisArgument,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    deferred.stockArrayPushApply,
    undefined,
    operation.methodOwnerCopy
  )
  registerResult(ctx, operation, returned)
  registerCallShortCircuit(ctx, block, operation, returned, representation)
}

/**
 * Which host template the printer spells this call from, when it is one this
 * IR states a frame for (`CallOperation.hostTemplate`).
 *
 * The routing is `representation/host-templates.ts`'s `hostTemplateOfRead`,
 * composed of the same predicates the printer routes with: the host protocol
 * `hostMemberReadsOf` looks the member up on, the call-site read it defers,
 * the host member `hostCallText`'s renderers hand to `isArrayText` and
 * `assignText`, and the typed-array receiver and member `prototypeMethodReadsOf`
 * and `typedArrayCallText` defer to `set`'s template. The receiver carrier is the one
 * `lowerProperty` gives that read: the plan's selection, narrowed at the use
 * exactly as `calleeRenderingOf` narrows it. A read this does not recognise --
 * a plugin-bound member, a host-method alias -- records nothing, and its call
 * keeps its convention as its frame.
 */
const hostTemplateOf = (ctx: LoweringContext, operation: InvocationOperation, callee: IrOperand): CallOperation['hostTemplate'] => {
  const input = ctx.program.slots.input
  if (calleeRenderingOf(input, operation) !== 'template') return undefined
  return plannedHostTemplateOf(input, operation, callee.representation) ?? undefined
}

/**
 * The rebuild an `await` of a fresh-array call owes its result:
 * `const indexes: IndexInfo[] = await this.listIndexes(options).toArray()`,
 * whose cursor is folded onto its `any` copy, so the call settles with `any[]`
 * while the plan publishes the awaited value typed. An `await` reads its
 * operand's payload and nothing more, so the payload is exactly the array the
 * call's body returned -- unshared by the same proof `unsharedArrayRebuildOf`
 * asks at the call -- and it is rebuilt once at the published carrier. Without
 * it the await result named a carrier nothing produced.
 */
export const awaitedUnsharedArrayRebuildOf = (
  ctx: LoweringContext,
  operand: SemanticOperand,
  payload: Representation,
  result: Representation
): { readonly element: ConversionNode } | null => {
  if (payload.kind !== 'array-object' || result.kind !== 'array-object') return null
  if (representationKey(payload) === representationKey(result) || operand.source.kind !== 'result') return null
  const producer = ctx.graph.operations.get(operationOfResult(operand.source.result))
  if (producer?.family !== 'invocation') return null
  const receiver = operandOf(producer, 'receiver', 0)
  const receiverRepresentation = receiver?.source.kind === 'result' ? (ctx.plan.selected.get(receiver.source.result) ?? null) : null
  const rebuild = unsharedArrayRebuildOf(ctx, producer, receiverRepresentation, { kind: 'promise', value: result })
  if (rebuild === null || rebuild.body.kind !== 'promise' || representationKey(rebuild.body.value) !== representationKey(payload))
    return null
  return { element: rebuild.element }
}

/**
 * The rebuild a call's array result needs when the body the call runs
 * returns it at another element carrier -- see
 * `InvocationOperation.unsharedArrayResult` for why a copy is sound only for a
 * result no other reference holds. A cursor family folded onto its `any` copy
 * runs a `toArray()` body returning `Promise<any[]>` while the read, and the
 * call, carry the view's `Promise<Info[]>`.
 *
 * The semantic proof read ONE declaration. The receiver's class must reach
 * exactly one body of it (any copy of that declaration -- the proof is
 * syntactic, so it holds for each), with no override in the family and no
 * prototype write that would substitute another, and the member's layout
 * must install ONE copy under the key, so the call cannot be dispatched to a
 * sibling copy this did not read the result of.
 */
const unsharedArrayRebuildOf = (
  ctx: LoweringContext,
  operation: InvocationOperation,
  receiver: Representation | null,
  representation: Representation | null
): { readonly body: Representation; readonly element: ConversionNode } | null => {
  const fact = operation.unsharedArrayResult
  if (!fact || representation === null || receiver?.kind !== 'class-ref') return null
  const classes = ctx.program.classes
  const owner = receiver.declaration
  const site = classMemberOf(classes, owner, fact.key)
  if (site?.kind !== 'method' || site.method.callable === null) return null
  if (withoutFunctionSpecialization(site.method.callable) !== withoutFunctionSpecialization(fact.functionId)) return null
  if ((classes.get(site.owner)?.methods ?? []).filter((method) => method.key === fact.key).length !== 1) return null
  if (
    classMethodOverrideOf(classes, owner, fact.key) !== null ||
    classFamilyOverridesOf(classes, owner, fact.key).length > 0 ||
    classPrototypeMethodMutableOf(classes, owner, fact.key)
  )
    return null
  const body = site.method.representation === undefined ? null : (abiOfCallee(site.method.representation)?.result ?? null)
  if (body === null || representationKey(body) === representationKey(representation)) return null
  const arrays =
    body.kind === 'promise' && representation.kind === 'promise'
      ? ([body.value, representation.value] as const)
      : ([body, representation] as const)
  const [from, to] = arrays
  if (from.kind !== 'array-object' || to.kind !== 'array-object' || from.ownership !== to.ownership) return null
  if (from.extension !== null || to.extension !== null) return null
  const element = ctx.program.conversions.nodeFor(from.element, to.element)
  return element.capability.kind === 'never' ? null : { body, element }
}

const calleeReceiverIsNativeHandle = (ctx: LoweringContext, operation: InvocationOperation): boolean => {
  if (operation.internalMethod !== 'call') return false
  const receiver = operandOf(operation, 'receiver', 0)
  if (!receiver || receiver.source.kind !== 'result') return false
  return ctx.plan.selected.get(receiver.source.result)?.kind === 'native-handle'
}

/**
 * Whether a call's receiver carries the `iterator` cursor
 * (`representation/model.ts`'s `iterator` kind) this backend builds for
 * `for-of`/spread iteration and for a generator's own resumable body.
 *
 * `next`/`return`/`throw` are that carrier's only callable members
 * (`targets/cpp/prototype/emit-prototype-iterator.ts`'s
 * `iteratorPrototypeMethods`), and every one of them renders through a
 * dedicated dispatch that reads the call's own OPERANDS directly rather than
 * a generated function with a physical calling convention -- the identical
 * fact `calleeReceiverIsNativeHandle` states about a host handle, for the
 * identical reason. `Generator.prototype.next` declares its resume argument
 * as a rest parameter (`...args: [] | [TNext]`, so that the argument is
 * optional), and packing that argument through `packRestArguments` here
 * builds a fresh `array-object` no emitted code ever reads back out of --
 * `emit-prototype-iterator.ts`'s `nextCallText` looks at the call's own
 * argument operand directly, not at an ABI slot past a rest position, so the
 * packed array is a frame built and then silently mismatched against the
 * resume channel's own carrier (`parameter-slot.ts`'s
 * `restParameterUnionOfTuplesElementTypeOf` widens the *declared* slot to a
 * native carrier so the ABI stops boxing it, but the physical call this
 * backend renders for `next` was never the generated, ABI-driven kind that
 * slot belongs to).
 */
const calleeReceiverIsIteratorCarrier = (ctx: LoweringContext, operation: InvocationOperation): boolean => {
  if (operation.internalMethod !== 'call') return false
  const receiver = operandOf(operation, 'receiver', 0)
  if (!receiver || receiver.source.kind !== 'result') return false
  // An async generator's `next(...[value])` is declared the same way, and its
  // calls render through the same operand-reading dispatch.
  const carrier = ctx.plan.selected.get(receiver.source.result)?.kind
  return carrier === 'iterator' || carrier === 'async-generator'
}
/**
 * The call's physical argument slots, in argument-list order.
 *
 * `producers/spread-arguments.ts` publishes an ordinary argument under role
 * `argument` and a rest-tail range copy under role `spread-argument`, both
 * keyed by the position they occupy in the list the callee receives -- one
 * shared counter, so merging the two roles by ordinal recovers exactly the
 * order the call was written in. The same merge-by-ordinal shape
 * `lower-allocation.ts`'s `arrayLiteralSlotsOf` uses for the element/spread
 * split of an array literal, for the same reason: neither role has to know
 * the other exists.
 */
const argumentSlotsOf = (
  ctx: LoweringContext,
  block: IrBlockId,
  lineage: SemanticResultId,
  operation: InvocationOperation,
  nativeRestElement?: Representation
): readonly ArgumentSlot[] => {
  const merged = [
    ...orderedOperandsOf(operation, 'argument').map((operand) => ({ ordinal: operand.ordinal, kind: 'value' as const, operand })),
    ...orderedOperandsOf(operation, 'spread-argument').map((operand) => ({ ordinal: operand.ordinal, kind: 'spread' as const, operand }))
  ].sort((left, right) => left.ordinal - right.ordinal)
  const dynamicHostArguments = operation.intrinsicConstructList !== undefined
  const slotOf = (entry: (typeof merged)[number], resolved: IrOperand, entersNativeRest: boolean): ArgumentSlot => {
    const value =
      entry.kind === 'value' && !entersNativeRest && !dynamicHostArguments
        ? enter(ctx, block, lineage, operation, entry.operand, resolved)
        : resolved
    const slot = { kind: entry.kind, value, ...(entry.kind === 'value' ? { actualValue: resolved } : {}) }
    return entry.operand.from === undefined ? slot : { ...slot, from: entry.operand.from }
  }
  if (nativeRestElement === undefined) {
    return merged.map((entry) => slotOf(entry, resolveRequiredOperand(ctx, block, lineage, entry.operand), false))
  }
  const resolvedArguments = merged.map((entry) => ({ entry, resolved: resolveRequiredOperand(ctx, block, lineage, entry.operand) }))
  // The authenticated bulk operation enters its receiver's element slot
  // directly. Its ambient any-shaped formal is not an intermediate storage.
  const entersNativeRest = resolvedArguments.every(({ entry, resolved }) => {
    const type = resolved.representation
    return entry.kind === 'spread'
      ? type.kind === 'array-object' && nativeTotalSelectionStepOf(type.element, nativeRestElement) !== null
      : nativeTotalSelectionStepOf(type, nativeRestElement) !== null
  })
  return resolvedArguments.map(({ entry, resolved }) => slotOf(entry, resolved, entersNativeRest))
}

/** CreateListFromArrayLike on a fresh dense literal is its evaluated list of
 * own element values. Enter the same Construct operation that `new` uses.
 */
const lowerIntrinsicReflectConstruct = (
  ctx: LoweringContext,
  block: IrBlockId,
  lineage: SemanticResultId,
  operation: InvocationOperation
): boolean => {
  if (operation.intrinsicConstructList === undefined) return false
  const target = operandOf(operation, 'argument', 0)
  const source = operandOf(operation, 'argument', 1)?.source
  const list = source?.kind === 'result' ? ctx.graph.operations.get(operationOfResult(source.result)) : undefined
  if (!target || list?.family !== 'allocation' || list.allocated !== 'array-literal') return false
  const elements = orderedOperandsOf(list, 'element')
  if (operandOf(list, 'spread') || elements.some((element) => element.source.kind === 'absent')) return false
  const callee = resolveRequiredOperand(ctx, block, lineage, target)
  const explicitNewTarget = operandOf(operation, 'argument', 2)
  const discarded = discardedReflectReceiptOf(ctx.graph, operation)
  if (discarded !== null && explicitNewTarget && !ctx.program.demandedResults.has(lineage)) {
    const newTarget = resolveRequiredOperand(ctx, block, lineage, explicitNewTarget)
    const abi = ctx.program.abis.get(discarded.target)
    if (abi && newTarget.value !== callee.value && discardedReflectDispatchMatches(callee.representation, newTarget.representation, abi)) {
      registerResult(
        ctx,
        operation,
        ctx.builder.construct(
          block,
          lineage,
          callee,
          newTarget,
          {
            kind: 'exact',
            target: { kind: 'function', functionId: discarded.target, constructable: true },
            evidence: ['source-discarded-ordinary-reflect']
          },
          [],
          { kind: 'void' },
          undefined,
          undefined,
          { kind: 'discarded-ordinary-reflect', functionId: discarded.target, abi }
        )
      )
      return true
    }
  }
  const carrier = callee.representation
  if (carrier.kind !== 'function-and-constructor' && carrier.kind !== 'constructor-family' && carrier.kind !== 'constructor-value-dispatch')
    return false
  const newTarget = explicitNewTarget ? resolveRequiredOperand(ctx, block, lineage, explicitNewTarget) : callee
  const prototype =
    newTarget.value !== callee.value && newTarget.representation.kind !== 'function-and-constructor'
      ? reflectedNewTargetPrototypeOf(ctx.graph, operation)
      : null
  // A dynamic Reflect call still invokes the same native constructor body.
  // Boxing it cannot make a direct field write honor an inherited setter.
  if (newTarget.value !== callee.value && !reflectedConstructorReceiverSupported(carrier, newTarget.representation, ctx.graph, operation))
    throw new IrLoweringBlockedError('the reflected constructor cannot honor the supplied prototype descriptors')
  if (newTarget.value !== callee.value && !nativeExplicitNewTargetSupported(carrier, newTarget.representation, prototype !== null))
    return false
  const abi = constructAbiOfCallee(carrier)
  if (abi === null) return false
  if (
    operation.intrinsicConstructList === 'observed' &&
    representationKey(requireResultRepresentation(ctx, operation, 'value', 'a reflected construction')) !== representationKey(abi.result)
  )
    return false
  const slots = elements.map((element, index): ArgumentSlot => {
    const actualValue = resolveRequiredOperand(ctx, block, lineage, element)
    const slot = callArgumentSlotOf(abi, carrier, index)
    const value =
      slot.kind === 'slot'
        ? convertOrDrift(ctx, block, lineage, operation.id, 'argument', index, actualValue, slot.representation)
        : actualValue
    return { kind: 'value', value, actualValue }
  })
  const args = packRestArguments(ctx, block, lineage, operation.id, abi, slots)
  const id = target.source.kind === 'result' ? ctx.program.callableOrigins.get(target.source.result) : undefined
  const selected =
    id !== undefined && ctx.program.constructs.has(id)
      ? {
          kind: 'exact' as const,
          target: { kind: 'function' as const, functionId: id, constructable: true },
          evidence: ['native-reflected-construct']
        }
      : { kind: 'open' as const, evidence: ['evaluated-native-constructor-entry'] }
  registerResult(
    ctx,
    operation,
    ctx.builder.construct(block, lineage, callee, newTarget, selected, args, abi.result, undefined, prototype ?? undefined)
  )
  return true
}

export const lowerInvocation = (ctx: LoweringContext, flow: FlowController, block: IrBlockId, operation: InvocationOperation): void => {
  const lineage = requireLineage(operation)
  if (operation.commonJsRequire) {
    const representation = requireResultRepresentation(ctx, operation, 'value', 'a CommonJS module-record require')
    registerResult(
      ctx,
      operation,
      ctx.builder.commonJsRequire(
        block,
        lineage,
        operation.commonJsRequire.owner,
        operation.commonJsRequire.target === null
          ? { absentPackage: operation.commonJsRequire.absentPackage }
          : { module: operation.commonJsRequire.target },
        operation.commonJsRequire.builtinModule,
        representation
      )
    )
    return
  }
  if (operation.deadEventEmission) {
    const representation = requireResultRepresentation(ctx, operation, 'value', 'an event emission no listener observes')
    registerResult(ctx, operation, ctx.builder.constant(block, lineage, 'false', 'boolean', representation))
    return
  }
  if (operation.deadEventRegistration) return
  if (lowerIntrinsicReflectConstruct(ctx, block, lineage, operation)) return
  // `add.call(x, 3, 4)` is sugar for a call to `add` itself, not a call
  // through `.call`'s own declared signature; `.apply` and `.bind` are the
  // same rewrite with their own argument frames (`projection/callee.ts`).
  // Checked before the callee is resolved at all, so the deferred `[[Get]]`
  // this rewrite bypasses is never forced to produce a value nothing
  // downstream reads.
  const deferred = deferredCalleeOf(
    {
      graph: ctx.graph,
      plan: ctx.plan,
      abis: ctx.program.abis,
      constructs: ctx.program.constructs,
      callableOrigins: ctx.program.callableOrigins,
      classes: ctx.program.classes,
      deriver: ctx.constantDeriver
    },
    operation
  )
  if (deferred?.member === 'call') {
    lowerDeferredFunctionCall(ctx, block, lineage, operation, deferred)
    return
  }
  if (deferred?.member === 'apply') {
    lowerDeferredFunctionApply(ctx, flow, block, lineage, operation, deferred)
    return
  }
  if (deferred?.member === 'bind') {
    lowerDeferredFunctionBind(ctx, block, lineage, operation, deferred)
    return
  }
  const calleeOperand = namedOperand(operation, 'callee')
  // An evaluated heritage expression is retained by the class. Its value
  // belongs to the defining scope and cannot be evaluated again here.
  if (operation.resultDivergence.kind === 'super-constructor-initialization' && calleeOperand.source.kind === 'absent') {
    const base = ctx.constantDeriver.derive(calleeOperand.type)
    const owner = ctx.abi?.receiver?.kind === 'class-ref' ? ctx.program.classes.get(ctx.abi.receiver.declaration) : undefined
    if (
      base.kind !== 'constructor-family' ||
      base.members.length !== 1 ||
      operation.caller.kind !== 'function' ||
      owner?.constructor !== operation.caller.functionId ||
      owner.base !== base.members[0]
    )
      throw new IrLoweringBlockedError('evaluated super requires one exact constructor convention')
    const evaluated = argumentSlotsOf(ctx, block, lineage, operation, undefined)
    ctx.builder.superInitialize(block, lineage, packRestArguments(ctx, block, lineage, operation.id, base.abi, evaluated))
    return
  }
  const callee = resolveRequiredOperand(ctx, block, lineage, calleeOperand)
  const constructed = operation.internalMethod === 'construct' ? optionalResultRepresentation(ctx, operation, 'value') : null
  if (constructed?.kind === 'proxy-object') {
    registerResult(ctx, operation, lowerProxyConstruct(ctx, block, lineage, operation, constructed))
    return
  }
  const nativeArrayRestCandidate = (() => {
    if (!operation.stockArrayPush || operation.internalMethod !== 'call') return null
    const instructions = ctx.builder.operationsOf(block)
    const read = instructions.find((entry) => entry.kind === 'get' && entry.result.id === callee.value)
    if (read?.kind !== 'get') return null
    return nativeArrayBulkRestAbiOf(
      read,
      instructions.find((entry) => entry.kind === 'constant' && entry.result.id === read.key.value) ?? null
    )
  })()
  const nativeArrayRest = nativeArrayRestCandidate?.parameters[0]?.value
  const evaluated = argumentSlotsOf(
    ctx,
    block,
    lineage,
    operation,
    nativeArrayRest?.kind === 'array-object' ? nativeArrayRest.element : undefined
  )
  if (operation.projectedArgument !== undefined && callee.representation.kind === 'dynamic') {
    const selected = evaluated[operation.projectedArgument]
    const result = optionalResultRepresentation(ctx, operation, 'value')
    if (selected?.kind === 'value' && result?.kind === 'dynamic') {
      const projected = convertTo(ctx, block, lineage, selected.value, result)
      if (projected) {
        registerResult(ctx, operation, projected.value)
        return
      }
    }
  }
  if (operation.freshOrdinaryObject === true && evaluated.length === 0) {
    const representation = requireResultRepresentation(ctx, operation, 'value', 'a fresh ordinary Object result')
    if (
      representation.kind === 'record' ||
      representation.kind === 'record-with-index' ||
      representation.kind === 'dictionary' ||
      (representation.kind === 'native-record-ref' && representation.native === null)
    ) {
      registerResult(ctx, operation, ctx.builder.allocateRecord(block, lineage, [], representation, true))
      return
    }
  }
  // A call through a CHOICE of generic functions: the callee is the set's tag
  // and the `closed-family` target names the copy each member runs at this
  // call. Packed against no convention -- each member's own is padded at
  // emission (`emit-callable.ts`), the same way a callable union's arms are.
  if (callee.representation.kind === 'generic-function-set') {
    if (operation.target.kind !== 'closed-family') {
      throw new IrLoweringBlockedError('a call through a generic function set has no closed family of instantiated copies to dispatch over')
    }
    const family = operation.target.targets.map((target) =>
      target.kind === 'function' && target.member !== undefined ? { member: target.member, functionId: target.functionId } : null
    )
    if (family.some((entry) => entry === null)) {
      throw new IrLoweringBlockedError('a generic function set family names a target that is not an instantiated member copy')
    }
    const args = packRestArguments(ctx, block, lineage, operation.id, null, evaluated)
    const representation = optionalResultRepresentation(ctx, operation, 'value')
    registerResult(
      ctx,
      operation,
      ctx.builder.call(block, lineage, callee, null, args, representation, family as { member: DeclarationId; functionId: FunctionId }[])
    )
    return
  }
  // `super(...)` is the base class's initialization against the receiver this
  // constructor is already building, not an invocation of anything: a class
  // constructor has no `[[Call]]`. Normalize already decided which this is
  // (`resultDivergence`, semantics/model/selected-signature.ts), so reading
  // that here is a citation; recognizing it downstream from the callee's
  // carrier kind instead would be a second authority over the same question.
  if (operation.resultDivergence.kind === 'super-constructor-initialization') {
    // The evaluated arguments still go through `packRestArguments` against the
    // *base's* construct convention, which is what the callee's carrier states,
    // so a base constructor with a rest parameter receives the same frame a
    // `new Base(...)` would build for it.
    const args = packRestArguments(ctx, block, lineage, operation.id, constructAbiOfCallee(callee.representation), evaluated)
    ctx.builder.superInitialize(block, lineage, args)
    return
  }
  // A member reached off a `native-handle` receiver has no physical
  // convention to pack against, even though its own declared signature says
  // otherwise -- see `calleeReceiverIsNativeHandle`'s comment above. Packing
  // here would build an `array-object` for a frame `targets/cpp/host-members.ts`'s
  // call renders through a text template, never a generated function that
  // could ever read it -- exactly the defect that made `Console.log`'s rest
  // argument unstringifiable at emission.
  // ...and only for a member whose rest slot is `dynamic`. That is the
  // text-joined template shape and nothing else: `{args}` renders through
  // `consoleArgumentsText`, which ToStrings each argument, so the member has to
  // accept anything and is declared `...data: any[]`. A rest slot with a
  // CONCRETE element type normally uses the real array-parameter callable ABI.
  // A host may additionally publish a borrowed numeric rest spelling, proved
  // separately below. Merely seeing number[] does not authorize skipping the
  // array: ordinary rest functions and first-class builtin values observe it.
  // A callee that may be absent is invoked through its payload: emission
  // presence-checks it and calls what it holds (`unwrapPresentValue`), so the
  // payload's convention is the frame these arguments fill. Packing against
  // the optional itself states no convention and hands a rest function its
  // loose arguments -- `...arguments` forwarding shims read off a dynamic key.
  const invoked = callee.representation.kind === 'optional' ? callee.representation.payload : callee.representation
  const calleeAbi = abiOfCallee(invoked)
  // The merged signature of Promise<T> | Promise<U> may describe reaction
  // handlers as a rest tuple. Native promise methods consume the individual
  // handlers, not a user function's materialized rest array.
  const memberReceiver = operandOf(operation, 'receiver', 0)
  const memberCarrier = memberReceiver?.source.kind === 'result' ? ctx.plan.selected.get(memberReceiver.source.result) : undefined
  const promiseHandlers =
    operation.internalMethod === 'call' &&
    (memberCarrier?.kind === 'promise' ||
      (memberCarrier?.kind === 'tagged-union' && memberCarrier.arms.every((arm) => arm.value.kind === 'promise'))) &&
    calleeAbi?.restFrom === 0 &&
    evaluated.every((slot) => slot.kind !== 'spread')
  const nativeArrayRestAbi = (() => {
    if (nativeArrayRest?.kind !== 'array-object') return null
    // A native element can never be boxed simply to enter a rest pack.
    // Keep an erased array lane only when its evaluated arguments already
    // have that same genuine dynamic carrier.
    const fits = (value: Representation): boolean => nativeTotalSelectionStepOf(value, nativeArrayRest.element) !== null
    return evaluated.every(({ kind, value, actualValue }) =>
      kind === 'spread'
        ? value.representation.kind === 'array-object' && fits(value.representation.element)
        : actualValue !== undefined && fits(actualValue.representation)
    )
      ? nativeArrayRestCandidate
      : null
  })()
  const restElement = calleeAbi?.restFrom === null || calleeAbi === null ? null : (calleeAbi.parameters[calleeAbi.restFrom]?.value ?? null)
  // Array.of always consumes a fresh rest pack. Even a single spread
  // must be copied, including an unknown[] whose payload is dynamic.
  const textJoined =
    restElement?.kind === 'array-object' && restElement.element.kind === 'dynamic' && hostTemplateOf(ctx, operation, callee) !== 'array-of'
  // Only numeric operands use the borrowed host frame. Unknown values still
  // enter the ordinary callable convention, and spread iteration stays on the
  // existing materialized path. All argument expressions were evaluated above.
  const numericRestFrame =
    calleeAbi?.restFrom === 0 &&
    restElement?.kind === 'array-object' &&
    restElement.element.kind === 'scalar' &&
    restElement.element.domain === 'number'
  const numericRestCandidate = numericRestFrame ? numericRestHostCallOf(ctx.program.slots.input, operation) : null
  // Rest packing converts each element into the declared numeric slot. Do the
  // same conversion before choosing a borrowed frame: a typed-array read can
  // still carry absence here, even when its call-site use asserts presence.
  // Testing the raw carrier first needlessly materialized a rest Array for
  // every String.fromCharCode(bytes[index]!) in an audio encoding loop.
  // The conversion census decides eligibility before emitting any conversion,
  // so a rejected candidate cannot introduce an unused checked load.
  const numericRestDirect =
    numericRestCandidate !== null &&
    restElement?.kind === 'array-object' &&
    evaluated.every(
      (slot) =>
        slot.kind !== 'spread' &&
        slot.value.representation.kind !== 'dynamic' &&
        ctx.program.conversions.nodeFor(slot.value.representation, restElement.element).capability.kind !== 'never'
    )
      ? numericRestCandidate
      : null
  const numericRestArguments =
    numericRestDirect !== null && restElement?.kind === 'array-object'
      ? evaluated.map((slot) => {
          const converted = convertTo(ctx, block, lineage, slot.value, restElement.element)
          if (converted === null) throw new IrLoweringBlockedError('a borrowed numeric rest argument lost its certified element conversion')
          return converted
        })
      : null
  // `f(...codes)` alone, with `codes` already the numeric array the host's
  // rest frame is: passed whole (see `CallOperation.numericRestHostCall`).
  const numericRestWholeSpread =
    numericRestDirect === null &&
    numericRestFrame &&
    evaluated.length === 1 &&
    evaluated[0]?.kind === 'spread' &&
    evaluated[0].value.representation.kind === 'array-object' &&
    evaluated[0].value.representation.element.kind === 'scalar' &&
    evaluated[0].value.representation.element.domain === 'number'
      ? numericRestHostCallOf(ctx.program.slots.input, operation)
      : null
  const numericRestHostCall =
    numericRestDirect !== null
      ? numericRestDirect
      : numericRestWholeSpread !== null
        ? { ...numericRestWholeSpread, wholeArray: true as const }
        : null
  // `console.log(...values)`, ENTIRELY -- no leading value, nothing after --
  // needs no range copy at all: `values` already IS the runtime-counted
  // sequence the text-joined template's vararg signature declares, so the
  // call can pass it through whole. `emit-host-invoke.ts`'s `variadic` arity
  // reads `argumentsAreSpread` on the built operation to join THIS array's
  // own elements at runtime (`gea_runtime.h`'s
  // `console::joined(const Ref<ArrayObject<Value>>&)`) instead of the
  // compile-time per-operand join every other text-joined call takes. A
  // mixed call (`console.log("x", ...rest)`) is a different shape -- more
  // than one physical argument, one of them a runtime-counted range -- with
  // no single array to pass whole, and stays refused below: only the pure
  // spread was ever measured.
  const wholeSpreadArgument =
    textJoined &&
    evaluated.length === 1 &&
    evaluated[0]?.kind === 'spread' &&
    evaluated[0].value.representation.kind === 'array-object' &&
    evaluated[0].value.representation.element.kind === 'dynamic'
      ? evaluated[0].value
      : null
  // A Lua multiple return uses the actual evaluated values; no generic
  // rest formal is materialized. Only a sole array spread can be expanded.
  const args =
    operation.luaOperator?.name === 'MultiFunction'
      ? evaluated.map((slot) => {
          if (
            (slot.kind === 'spread') !== !!operation.luaOperator?.spread ||
            (slot.kind === 'spread' && slot.value.representation.kind !== 'array-object')
          )
            throw new IrLoweringBlockedError('Lua multi return needs positional arguments or one array spread')
          return slot.value
        })
      : numericRestHostCall !== null
        ? (numericRestArguments ?? evaluated.map((slot) => slot.value))
        : calleeReceiverIsNativeHandle(ctx, operation) && textJoined
          ? wholeSpreadArgument !== null
            ? [wholeSpreadArgument]
            : evaluated.map((slot) => {
                if (slot.kind === 'spread') {
                  // The text-joined native-handle path renders its call from the
                  // operands themselves, one rendered text per operand, so there is
                  // nothing for a range copy to expand INTO -- `console.log(...args)`
                  // would print the array where the language prints its elements.
                  throw new IrLoweringBlockedError(
                    'a spread argument reaches a host member whose call is rendered from its operands as text; a range copy has no expansion there'
                  )
                }
                return slot.value
              })
          : promiseHandlers || calleeReceiverIsIteratorCarrier(ctx, operation)
            ? evaluated.map((slot) => {
                if (slot.kind === 'spread') {
                  throw new IrLoweringBlockedError(
                    "a spread argument reaches a generator cursor's next()/return()/throw(), which reads its own resume/abrupt operand " +
                      'directly and has no rest frame for a range copy to expand into'
                  )
                }
                return slot.value
              })
            : packRestArguments(ctx, block, lineage, operation.id, nativeArrayRestAbi ?? calleeAbi, evaluated)
  // `operation.target` (the `SemanticTargetProof`) is never read here: `open`
  // is a complete answer that selects this same generic path, and a narrower
  // proof does not license skipping straight to a direct call this IR has no
  // separate op for anyway.
  if (operation.internalMethod === 'call') {
    // The semantic graph records the receiver of *every* method-shaped call,
    // because `obj.f()` really does bind `obj` as the this-value -- that is the
    // language, and dropping it there would lose a fact. Whether the receiver
    // is also a *physical* argument is a different question, and the callee's
    // convention is the only authority on it: a signature written in method
    // shape declares a receiver slot, and one written as a function-typed
    // property (an arrow, which closes over `this` instead of binding it)
    // declares none. Passing one anyway to a convention that has no slot for it
    // is what the emitter's own fail-closed check already refuses, so the
    // decision belongs here, once, rather than as a second answer downstream.
    const receiverOperand = operandOf(operation, 'receiver', 0)
    const resolvedReceiver = resolveOptionalOperand(ctx, block, lineage, receiverOperand)
    const declared = abiOfCallee(callee.representation)?.receiver ?? null
    const supplied =
      declared !== null && resolvedReceiver !== null && receiverOperand !== undefined
        ? enter(ctx, block, lineage, operation, receiverOperand, resolvedReceiver)
        : resolvedReceiver
    // ECMA-262 13.3.6.1 EvaluateCall: a callee that is not a property
    // reference is called with `undefined` as its this value.
    // `const { initialize } = mod; initialize(name, opts)` calls a
    // function whose JS body reads `this` (`this: any`), so its convention
    // states a receiver the bare call fills with exactly that value.
    const unbound =
      receiverOperand === undefined && declared !== null && (declared.kind === 'dynamic' || nativeMethodReceiverAdmitted(declared))
        ? convertTo(
            ctx,
            block,
            lineage,
            {
              value: ctx.builder.constant(block, lineage, 'undefined', 'undefined', { kind: 'undefined' }),
              representation: { kind: 'undefined' }
            },
            declared
          )
        : null
    // A method read off a sum some of whose arms lack it is a callee that may
    // be absent: `value.toJSON(meta)` over `number | Texture | Float32Array`
    // reads Texture's method on the Texture arm and `undefined` on every other.
    // The method still binds `value` as its this-value, and the convention of
    // the method it may hold declares that receiver. The receiver travels as
    // the object the member was read from; the emitter converts it to the
    // method's receiver only after the callee is proven present -- an absent
    // callee throws its TypeError first (13.3.6.2 EvaluateCall step 4), and a
    // present one was read from exactly the arm that conversion selects.
    const absentableMethod =
      declared === null &&
      receiverOperand !== undefined &&
      resolvedReceiver !== null &&
      callee.representation.kind === 'optional' &&
      (abiOfCallee(callee.representation.payload)?.receiver ?? null) !== null
    const receiver =
      unbound ?? (declared || callee.representation.kind === 'dynamic' ? supplied : absentableMethod ? resolvedReceiver : null)
    const representation = optionalResultRepresentation(ctx, operation, 'value')
    // `getBuiltinModule('<literal>')` of an ES-module builtin yields that
    // module's namespace object. The registry still evaluates the module (once,
    // through its record) and answers its CommonJS exports cell, which an ES
    // module never fills; the namespace is built from the export cells below.
    const namespaceLookup = operation.builtinModuleLookup?.namespace === undefined ? null : operation.builtinModuleLookup
    const namespaceShape =
      namespaceLookup === null || representation === null
        ? null
        : representation.kind === 'record'
          ? representation
          : representation.kind === 'optional' && representation.payload.kind === 'record'
            ? representation.payload
            : null
    // The call yields what the convention returns; the plan may have selected
    // a narrowing of it for the result (`f()` read as `T` where `f` returns
    // `T | undefined` behind a guard). That narrowing is a `convert` the
    // conversion census names, like a binding read's -- see
    // `narrowedBindingRead`. A pair it cannot convert is left to the printer.
    // Only a call through a callable VALUE yields the convention's result: a
    // template the printer spells from the call's operands (`Object.assign`
    // on a native record, a host member) yields whatever the template
    // produces, which is the selected carrier itself.
    const physical = abiOfCallee(callee.representation)?.result ?? null
    const materializesUndefined = operation.resultDivergence.kind === 'source-call-undefined-result' && physical?.kind === 'void'
    const narrows =
      calleeRenderingOf(ctx.program.slots.input, operation) === 'callable' &&
      representation !== null &&
      physical !== null &&
      physical.kind !== 'void' &&
      representationKey(physical) !== representationKey(representation) &&
      ctx.program.conversions.nodeFor(physical, representation).capability.kind !== 'never'
    const rebuild =
      narrows || calleeRenderingOf(ctx.program.slots.input, operation) !== 'callable'
        ? null
        : unsharedArrayRebuildOf(ctx, operation, supplied?.representation ?? null, representation)
    const produced = narrows || materializesUndefined ? physical : (rebuild?.body ?? representation)
    const definitionKey = operandOf(operation, 'argument', 1)
    // An authenticated `Object.defineProperty` template returns its actual
    // target (`intrinsicReturnIdentity`), not the declared `any` result: the
    // call yields the target's carrier, and only a consumer of the result
    // converts it to the selected representation.
    const identityTarget =
      calleeRenderingOf(ctx.program.slots.input, operation) === 'template' &&
      operation.intrinsicReturnIdentity === 'argument0' &&
      wholeSpreadArgument === null &&
      !narrows &&
      rebuild === null
        ? (args[0]?.representation ?? null)
        : null
    const fixedDataDefinitionAt = (result: Representation | null) =>
      operation.intrinsicMutation === 'object-define-property' &&
      calleeRenderingOf(ctx.program.slots.input, operation) === 'template' &&
      definitionKey?.source.kind === 'constant' &&
      definitionKey.source.literal === 'string' &&
      result !== null
        ? fixedDataDefinitionRecipeOf(
            args,
            definitionKey.source.text,
            result,
            ctx.constantDeriver,
            ctx.program.classes,
            ctx.program.conversions,
            operation.intrinsicDataDefinition === true
          )
        : null
    const declaredDefinition = fixedDataDefinitionAt(produced)
    const identityDefinition =
      declaredDefinition === null && identityTarget !== null && representation !== null ? fixedDataDefinitionAt(identityTarget) : null
    const fixedDataDefinition = declaredDefinition ?? identityDefinition
    const yielded = identityDefinition !== null ? identityTarget : produced
    // The host template that prints this call, when this IR states that
    // template's frame; the struct copies it prints are published before the
    // reflection census reads them.
    const hostTemplate = hostTemplateOf(ctx, operation, callee)
    if (hostTemplate === 'object-assign' && wholeSpreadArgument === null)
      publishObjectAssignFieldConversions(args, ctx.constantDeriver, ctx.program.classes, ctx.program.conversions)
    const called = ctx.builder.call(
      block,
      lineage,
      callee,
      receiver,
      operation.freshEntryArrays ? freshEntryArguments(ctx, block, lineage, resolvedReceiver, args, operation.freshEntryArrays) : args,
      namespaceShape === null ? yielded : { kind: 'dynamic', reason: 'commonjs-module-boundary' },
      undefined,
      operation.builtinModuleLookup,
      operation.luaOperator?.name === 'MultiFunction' ? operation.luaOperator.spread : wholeSpreadArgument !== null,
      operation.intrinsicOwnKeys && calleeRenderingOf(ctx.program.slots.input, operation) === 'template' ? true : undefined,
      fixedDataDefinition ?? undefined,
      numericRestHostCall ?? undefined,
      !fixedDataDefinition && wholeSpreadArgument === null && calleeRenderingOf(ctx.program.slots.input, operation) === 'template'
        ? objectValueConversionsOf(operation.intrinsicMutation, args, ctx.constantDeriver, ctx.program.conversions)
        : undefined,
      // Carried whatever the callee's rendering: unlike `intrinsicOwnKeys`,
      // which exists to license a template spelling, this fact says only what
      // the call READS, and that is true of the authenticated intrinsic however
      // it is eventually spelled.
      operation.intrinsicCarrierPredicate,
      calleeRenderingOf(ctx.program.slots.input, operation) === 'template' ? operation.intrinsicReflection : undefined,
      hostTemplate,
      undefined,
      // Logical this names the object evaluated by the source expression.
      // Entering the physical receiver slot may upcast or wrap that object;
      // that ABI conversion must not replace its logical provenance.
      resolvedReceiver ?? undefined,
      calleeRenderingOf(ctx.program.slots.input, operation) === 'template' ? operation.intrinsicReturnIdentity : undefined,
      calleeRenderingOf(ctx.program.slots.input, operation) === 'template' ? operation.intrinsicIntegrity : undefined,
      calleeRenderingOf(ctx.program.slots.input, operation) === 'template' && wholeSpreadArgument === null
        ? operation.intrinsicDataDefinition
        : undefined,
      calleeRenderingOf(ctx.program.slots.input, operation) === 'template' && wholeSpreadArgument === null
        ? nativeObjectDataSlotSchemasOf(ctx.graph).namedDataDefinitions.get(operation.id)
        : undefined,
      operation.checkedNativeArguments,
      calleeRenderingOf(ctx.program.slots.input, operation) === 'template' ? operation.borrowedOwnKeyCall : undefined,
      undefined,
      operation.resultDivergence.kind === 'json-parse-type-assertion' ? jsonDecodeKeysOf(ctx, operation) : undefined,
      operation.methodOwnerCopy,
      operation.luaOperator,
      operation.luaMultiResult,
      hostTemplate === 'object-assign' && wholeSpreadArgument === null ? operation.arrayOwnAssignment : undefined
    )
    if (namespaceShape !== null && namespaceLookup !== null && representation !== null) {
      if (namespaceShape.accessors.length > 0) throw new IrLoweringBlockedError('a builtin module namespace type declares accessors')
      const cells = new Map((namespaceLookup.namespace ?? []).map((field) => [field.key, field.declaration]))
      const fields: IrRecordFieldInit[] = namespaceShape.fields.map((field) => {
        const declaration = cells.get(field.key)
        if (declaration === undefined)
          throw new IrLoweringBlockedError(`builtin module "${namespaceLookup.builtinModule}" exports no "${field.key}"`)
        // A generic function has no cell; its value is which member of the
        // choice it is, exactly as a bare read of its name lowers (`lower.ts`).
        const member = field.value.kind === 'generic-function-set' ? field.value.members.indexOf(declaration) : -1
        const value =
          member >= 0
            ? ctx.builder.constant(block, lineage, String(member), 'number', field.value)
            : narrowedBindingRead(ctx, block, lineage, operation, declaration, field.value)
        return { key: field.key, value: { value, representation: field.value } }
      })
      const fresh = ctx.builder.allocateRecord(block, lineage, fields, namespaceShape)
      const namespace = {
        value: ctx.builder.moduleNamespace(block, lineage, namespaceLookup.target, { value: fresh, representation: namespaceShape }),
        representation: namespaceShape
      }
      const answered = convertTo(ctx, block, lineage, namespace, representation, 'builtin-module-namespace')
      if (answered === null) throw new IrLoweringBlockedError('a builtin module namespace does not convert into the lookup result')
      registerResult(ctx, operation, answered.value)
      registerCallShortCircuit(ctx, block, operation, answered.value, representation)
      return
    }
    const returned = materializesUndefined
      ? ctx.builder.constant(block, lineage, 'undefined', 'undefined', { kind: 'undefined' })
      : identityDefinition !== null && called !== null && identityTarget !== null && representation !== null
        ? (convertTo(ctx, block, lineage, { value: called, representation: identityTarget }, representation, 'intrinsic-return-identity')
            ?.value ?? called)
        : narrows && called !== null && physical !== null && representation !== null
          ? (convertTo(ctx, block, lineage, { value: called, representation: physical }, representation)?.value ?? called)
          : rebuild !== null && called !== null && representation !== null
            ? ctx.builder.convert(
                block,
                lineage,
                rebuild.element.id,
                { value: called, representation: rebuild.body },
                representation,
                'unshared-array'
              )
            : called
    registerResult(ctx, operation, returned)
    // `a?.b()` publishes a second value -- what the *expression* evaluates to --
    // which is a merge this arm cannot close, exactly as `a?.b`'s is. It is
    // recorded and settled once an operation outside the guard runs
    // (`lower-short-circuit.ts`).
    registerCallShortCircuit(ctx, block, operation, returned, representation)
    return
  }
  const newTarget = resolveRequiredOperand(ctx, block, lineage, namedOperand(operation, 'new-target'))
  const representation = requireResultRepresentation(ctx, operation, 'value', 'a construct operation')
  // `new WeakMap()` through a host constructor whose overload set joins into
  // no single `[[Construct]]` convention: the overload the checker selected at
  // THIS site is the frame it fills (`selectedHostConstructFrameOf`). A spread
  // argument has no fixed position to lay out, so such a site publishes none.
  const hostFrame =
    callee.representation.kind === 'native-handle' &&
    callee.representation.construct === null &&
    operation.selectedSignature !== null &&
    args.length === evaluated.length &&
    evaluated.every((slot) => slot.kind !== 'spread')
      ? selectedHostConstructFrameOf(ctx.constantDeriver, operation.selectedSignature, args.length, representation)
      : null
  registerResult(
    ctx,
    operation,
    ctx.builder.construct(
      block,
      lineage,
      callee,
      newTarget,
      operation.target,
      args,
      representation,
      (args.length === 1 ? nativeMapSeedFrameOf(callee.representation, hostFrame, args[0]?.representation) : hostFrame) ?? undefined,
      undefined,
      undefined,
      operation.luaTableNew
    )
  )
}
