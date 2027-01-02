import { arrayConstructionForm } from '../../ir/array-construction.js'
import { hasWeakKeyIdentity } from '../../representation/collections.js'
import { dynamicCallValue } from '../../representation/callable-object.js'
import { discardedReflectDispatchMatches, nativeExplicitNewTargetSupported } from '../../ir/construct-entry.js'
import { proxyArmWithoutHome } from '../../representation/proxy-carriers.js'
import { operationNativeCallReceiverText } from './emit-native-method.js'
import { genericNativeLogicalReceiverOf, hostConstructFrameOf, receivableArguments } from '../../ir/call-entry.js'
import { stableBorrowEntryAccepts, stableBorrowEntryCopies, type StableBorrowEntry } from './borrowed-call-entry.js'
import { callableMemberAlternateSlot, callableMemberSlot } from '../../ir/callable-member-candidates.js'
import { transferWhere } from '../../ir/transfer.js'
import { boxedValueText } from './emit-dynamic-properties.js'
import { certifiedConversionText, operationConversionText } from './emit-certified-conversion.js'
import { functionConstructorArgumentKindOf } from '../../representation/function-constructor.js'
import { nativeSumWidenable } from './emit-sum-widening.js'
import { typedArrayConstructorDomains } from '../../projection/instance-test.js'
import { nativeHeldFieldViewReadText } from './emit-native-field-view.js'
import type { NativeEntryFieldReads } from '../../ir/native-entry-field-views.js'
import type {
  AllocateCallableOperation,
  AllocateConstructorOperation,
  BindCallableOperation,
  CallOperation,
  ConstructOperation,
  IrOperand,
  SuperInitializeOperation
} from '../../ir/model.js'
import type { DeclarationId, FunctionId, IrValueId } from '../../identity/ids.js'
import type { CallableAbi, Representation } from '../../representation/model.js'
import { classLayoutsConstructedBy } from '../../projection/classes.js'
import { classDynamicMethodShadowOf, classFamilyOverridesOf, virtualDispatchKey } from '../../projection/dispatch.js'
import { cppVirtualMemberName } from './virtual-methods.js'
import type { StructuralTypeId } from '../../identity/ids.js'
import { abiKey, representationKey } from '../../representation/model.js'
import {
  alignedValueText,
  callableObjectAbi,
  emptyArraySentinelText,
  movedValueText,
  namedConversionText,
  nullableFrameText,
  recipeText,
  unboxedLoadText
} from './emit-narrowing.js'
import { SIBLING_CLASS_ARGUMENT } from '../../conversion/sibling-class.js'
import { isFloatHeldOperand, memberAccessOperator, reactiveRevisedFieldText, reactiveRevisionText } from './emit-carrier-members.js'
import { frameHandleText, sharedGroupMemberText } from './emit-binding-reference.js'
import { restPacks } from '../../conversion/record-view.js'
import { abiOfCallee } from '../../projection/callee.js'
import { emitDateConstruct, isDateCarrier } from './prototype/emit-prototype-date.js'
import {
  unwrapPresentValue,
  bindingReference,
  cppConstructedThunkName,
  cppConstructThunkName,
  cppEnvironmentStructName,
  cppFrameLocalName,
  cppFrameStructName,
  cppReceiverName,
  cppSharedIdentityFieldName,
  cppStaticPrefixCallableText,
  cppThunkEntryText,
  cppThunkName,
  createCppEmitBlockedError,
  declareCell,
  defineValue,
  defineValueAlias,
  isCppEmitBlockedError,
  isDeferredValue,
  isIntegerStorageValue,
  operandText,
  paddedArguments,
  type CaptureAdmission,
  type CaptureSlot,
  type EmitContext,
  type ReactiveRevisionOrigin,
  type UnionMethodArm,
  captureFieldText
} from './emit-context.js'
import { classMemberOf, cppFieldInitializerStatements, lazyArrowFieldPlanOf } from './class-layout.js'
import { cellValueText } from './emit-bindings.js'
import { declaredRecordFieldOf } from './records.js'
import { hostArityCallLines, hostResultText } from './host/emit-host-arity.js'
import { hostMemberOf, type HostCallSpelling } from './host/host-members.js'
import { hostCallText, nativeHandleInvocationText } from './host/emit-host-invoke.js'
import { nativeReflectCallText } from './host/emit-host-reflect.js'
import { jsonStringifyFillLines } from './emit-json.js'
import { withheldCellOf } from './deferral-safety.js'
import { exactBorrowedArrayReceiverOf, nativeBaseMethodCallText, prototypeMethodCallText } from './prototype/emit-prototype-invoke.js'
import { mutatingArrayMembers } from './prototype/emit-prototype-array.js'
import { regexpRoleOf, regExpConstructionFromObject } from './prototype/emit-prototype-regexp.js'
import { cppConstructPatternEntry, cppRegExpNativeTypes } from './regexp-types.js'
import { cppErrorNativeType } from './error-types.js'
import { isNativeErrorBaseRefusal, nativeErrorBaseInitializeStatements } from './native-error-base.js'
import { nativeCollectionBaseInitializeStatements } from './native-collection-base.js'
import { nativePromiseBaseInitializeStatements } from './native-promise-base.js'
import {
  emitArrayBufferConstruct,
  emitSharedArrayBufferConstruct,
  emitTextCodecConstruct,
  emitDataViewConstruct,
  emitTypedArrayBufferConstruct,
  typedArrayTargetSpelling
} from './emit-buffers.js'
import { armAt, armIs } from './emit-union-properties.js'
import { abstractMissReadKeyOf, constructorStateText, genericStaticOwnerOf } from './class-properties/emit-class-properties.js'
import {
  cppAbiType,
  cppBodyName,
  cppBoxedType,
  cppCallableDeclarationTagName,
  cppClassName,
  cppConstructName,
  cppInitializeName,
  cppRecordFieldName,
  cppRecordFieldPresenceName,
  cppRefcountedReceiver,
  cppStringLiteral,
  cppAbiParameterType,
  cppTypeOf,
  cppResultTypeOf,
  cppUndefinedValue
} from './types.js'

/** `Function.prototype.bind` preserves the native call ABI and captures only evaluated prefix values. */
export const emitBindCallable = (ctx: EmitContext, lines: string[], operation: BindCallableOperation): void => {
  if (operation.result.representation.kind !== 'function-value-dispatch') {
    throw createCppEmitBlockedError(
      'call-abi:bind-callable',
      'a bound Function result is not carried as an evaluated function-value dispatch'
    )
  }
  const guarded =
    (operation.unboxedMethod !== undefined && operation.unboxedMethodConfirmed !== true) || operation.builtinShadowGuard === 'bind'
  const receiver = operation.receiver
    ? [alignedText(ctx, operation.sourceAbi.receiver ?? undefined, operation.receiver, 'Function.prototype.bind receiver')]
    : []
  const bound = operation.bound.map((value, index) =>
    alignedText(ctx, operation.sourceAbi.parameters[index]?.value, value, 'Function.prototype.bind argument')
  )
  // A dynamic-fallback callable is boxed only for its mutable Function-object
  // properties. Its declaration-owned ABI survives on the operation, so
  // recover that callable through the authenticated Function adapter before
  // capturing the prefix; passing a Value to bindCallable would erase both
  // the call frame and the target's own-property identity.
  let source: string | null = operandText(ctx, operation.source)
  if (operation.source.representation.kind === 'dynamic') {
    if (operation.sourceFunctionId === null) {
      throw createCppEmitBlockedError(
        'call-abi:bind-callable',
        'a dynamic Function source carries no checker-authenticated declaration identity'
      )
    }
    const authenticated = ctx.abiOfCallable(operation.sourceFunctionId)
    if (authenticated === null || abiKey(authenticated) !== abiKey(operation.sourceAbi)) {
      throw createCppEmitBlockedError(
        'call-abi:bind-callable',
        `dynamic Function source ${operation.sourceFunctionId} does not publish the exact ABI carried by its bind operation`
      )
    }
    source = unboxedLoadText({ kind: 'function', functionId: operation.sourceFunctionId, abi: authenticated }, source)
  }
  if (source === null) {
    throw createCppEmitBlockedError('call-abi:bind-callable', 'a dynamic Function source has no authenticated native ABI adapter')
  }
  const prefix = [...receiver, ...bound]
  const logical = genericNativeLogicalReceiverOf(operation)
  const logicalReceiver = logical
    ? operationNativeCallReceiverText(ctx, operation, logical.representation, operandText(ctx, logical))
    : 'gea::NativeCallReceiver::undefined()'
  const native =
    operation.sourceAbi.receiver === null
      ? `gea::bindCallableWithReceiver<${cppAbiType(operation.result.representation.abi)}, ${operation.bound.length}>(${[source, logicalReceiver, ...bound].join(', ')})`
      : `gea::bindCallable<${cppAbiType(operation.result.representation.abi)}, ${operation.bound.length}>(${[source, ...prefix].join(', ')})`
  if (!guarded) {
    lines.push(`${defineValue(ctx, operation.result)} = ${native};`)
    return
  }
  lines.push(...guardedBindLines(ctx, operation, source, native))
}

// Annotated with the path arm so the literal allocates that arm's own layout:
// an unannotated spread gets a twin record that no arm of `HostCallSpelling`
// is, and a native build refuses to select it into the union.
const withArrayArguments = (
  spelling: Extract<HostCallSpelling, { readonly kind: 'path' }>,
  arrayArguments: 'snapshot' | 'native'
): HostCallSpelling => {
  const widened: Extract<HostCallSpelling, { readonly kind: 'path' }> = { ...spelling, arrayArguments }
  return widened
}

/**
 * A `bind` the reflection census could not confirm unshadowable
 * (`ir/boxed-bind-assumptions.ts`): a boxed instance, prototype or
 * constructor of the method's class reaches dynamic code, where a computed
 * write could give the method's Function object an own `bind`.
 *
 * Whether one did is a run-time fact about ONE object, so it is checked there,
 * the way a checked conversion checks its tag: `callableBindIsIntrinsic` reads
 * the Function object's own-property table -- where every dynamic write to it
 * lands -- and the native bound callable is built exactly as the confirmed
 * case builds it when nothing is there. Otherwise the program's own `bind` is
 * read through the native Function identity table and invoked with its retained
 * logical receiver. Only an actual declared dynamic receiver body invokes the
 * operation's certified materializer; the answer uses its certified adapter.
 *
 * `Function.prototype.bind` itself needs no run-time half: the bind was lowered
 * as the builtin only because the program writes no `bind` onto
 * `Function.prototype` (`callableBindResolution`), and this runtime's
 * `Function.prototype` is not a table dynamic code can write
 * (`dynamicFunctionPrototypeGet`).
 */
const guardedBindLines = (ctx: EmitContext, operation: BindCallableOperation, source: string, native: string): string[] => {
  const described = `"${operation.unboxedMethod?.key ?? 'method'}".bind`
  const thisArgument = operation.thisArgument ?? operation.receiver
  const boxedArguments = [
    thisArgument === null ? 'gea::Value()' : boxedValueText(ctx, thisArgument, `${described} thisArg`),
    ...[...operation.bound, ...(operation.shadowArguments ?? [])].map((value) => boxedValueText(ctx, value, `${described} argument`))
  ]
  const dynamicCarrier: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
  let receiver: string
  if (operation.source.representation.kind === 'dynamic')
    receiver = `gea::NativeCallReceiver::fromValue(${operandText(ctx, operation.source)})`
  else {
    const materialized = operationConversionText(
      ctx,
      operation,
      'dynamic-write',
      operation.source.representation,
      dynamicCarrier,
      '__gea_bind_owner'
    )
    if (materialized === null)
      throw createCppEmitBlockedError(
        'call-abi:bind-shadowable',
        'the native Function owner has no certified dynamic receiver materializer'
      )
    receiver =
      `gea::NativeCallReceiver::primitive(${source}, +[](const ${cppTypeOf(operation.source.representation)}& __gea_bind_owner) -> gea::Value { ` +
      `return ${materialized}; })`
  }
  const dynamic =
    `[&]() -> gea::Value { const gea::NativeCallReceiver __gea_bind_receiver = ${receiver}; ` +
    `return gea::callableDynamicGet(${source}, gea::PropertyKey::string("bind"), __gea_bind_receiver)` +
    `.callWithReceiver(__gea_bind_receiver, {${boxedArguments.join(', ')}}); }()`
  const loaded = operationConversionText(ctx, operation, 'call-result', dynamicCarrier, operation.result.representation, dynamic)
  if (loaded === null) {
    throw createCppEmitBlockedError(
      'call-abi:bind-shadowable',
      `${described} can be shadowed through a boxed value, and its dynamic answer cannot be loaded back as ` +
        representationKey(operation.result.representation)
    )
  }
  const name = defineValue(ctx, operation.result)
  // The program's own `bind` is cold; keep its lookup and checked call out of
  // line rather than expanding the dynamic entry in every binding body
  // that binds a method (a program may bind one per socket listener).
  return [
    `if (gea::callableBindIsIntrinsic(${source})) ${name} = ${native};`,
    `else ${name} = [&]() __attribute__((noinline, cold)) { return ${loaded}; }();`
  ]
}

/**
 * Rendering the callable family: calling, constructing, super-initializing, and
 * allocating the two carriers that make a function or a class a first-class
 * value.
 *
 * They belong together because they are four views of one convention. A call
 * and a construction both go through a carrier's own pointer; an allocation is
 * what fills that carrier in; and `super(...)` is the one member that is
 * neither -- initialization against a receiver that already exists -- which is
 * exactly why it is easiest to get wrong when it sits among unrelated code.
 */
/**
 * A host object written where one of its own base types is declared.
 *
 * The same rule as the class case below, for a hierarchy this compiler did not
 * lay out: an `NSStackView` IS an `NSView`, the generated bridge gives the
 * wrapper structs that same inheritance, and the upcast is the language's own
 * derived-to-base rule with no text of its own. What this cannot be is
 * inferred -- two opaque handles are unrelated to the checker whatever the
 * host's class hierarchy says -- so it is read from what the host stated
 * (`PluginCapabilities.nativeBases`), off the carrier, which is where that
 * statement now travels (`Representation`'s `native-handle` arm).
 *
 * Read from the carrier rather than from this emitter's own host tables so
 * that the conversion census -- which is pure carrier-to-carrier and has no
 * emit context to consult -- answers this pair the same way the printer does.
 * While the fact reached only here, the census minted a `never` node for every
 * host upcast and the certificate refused programs this function was perfectly
 * able to render.
 *
 * A handle with no stated carrier is compared by nothing: a host that named no
 * C++ type for a protocol has said nothing about that protocol's place in a
 * hierarchy either, and treating the protocol name as a carrier would compare
 * two different key spaces. `bases` is empty for such a handle, so the
 * membership test below already says so.
 */
const hostHandleDerivesFrom = (
  source: Extract<Representation, { readonly kind: 'native-handle' }>,
  target: Extract<Representation, { readonly kind: 'native-handle' }>
): boolean => target.native !== null && source.bases.includes(target.native)

/**
 * An instance of a class written where one of its base classes is declared.
 *
 * `records.ts` emits a derived class as `struct D : B`, so `shared_ptr<D>`
 * converts to `shared_ptr<B>` by the language's own derived-to-base rule and
 * the value needs no text of its own. `convertedValueText` cannot answer this:
 * two `class-ref`s differ in a `DeclarationId`, and which classes extend which
 * is a projection fact, not something a carrier carries.
 *
 * The chain is walked rather than the immediate base checked, because
 * `class C extends B extends A` really does make a `C` an `A`. Both sides must
 * agree on ownership: the conversion is on the pointer, and a by-value `B`
 * built from a `D` would slice off exactly the fields that made it a `D`.
 */
const derivesFrom = (ctx: EmitContext, source: Representation, target: Representation): boolean => {
  if (source.kind === 'native-handle' && target.kind === 'native-handle') return hostHandleDerivesFrom(source, target)
  if (source.kind !== 'class-ref' || target.kind !== 'class-ref') return false
  if (source.ownership !== target.ownership || source.ownership !== 'shared-refcount') return false
  const seen = new Set<DeclarationId>()
  let current = ctx.classes.get(source.declaration)?.base ?? null
  while (current !== null && !seen.has(current)) {
    if (current === target.declaration) return true
    seen.add(current)
    current = ctx.classes.get(current)?.base ?? null
  }
  return false
}

/**
 * A class instance written where a structurally-compatible DECLARED SHAPE is
 * the slot -- the interface view TypeScript's own assignability already
 * granted, materialized.
 *
 * A call like `new Response(res.body, res)` hands a
 * `Response` INSTANCE to a parameter declared `ResponseInit`. The checker
 * accepts it structurally: `ResponseInit`'s three optional members --
 * `status`, `statusText`, `headers` -- are all present on the class. C++ has
 * no such rule. `gea::Ref<gea_class_...>` and `gea::Ref<gea_record_...>` are
 * unrelated types, `derivesFrom` above answers only the nominal hierarchy the
 * program actually wrote, and `convertedValueText` has no way to reach a
 * class's members: a `class-ref` carries a declaration and a shape id, never a
 * field list. This is the one place both layouts are in hand.
 *
 * The rebuild is `recastedRecordText`'s (emit-narrowing.ts), one carrier kind
 * further out: read each of the TARGET's fields off the source and construct
 * the target's struct. Both field lists come from `recordFieldsOfShape`, the
 * same authority `records.ts` builds every struct body from, so the members
 * read here are exactly the members that exist.
 *
 * What this is NOT is an alias. The result is a fresh record holding a
 * snapshot of the instance's fields, so a callee that ASSIGNS one of them
 * writes to the copy and the instance never sees it -- the same limit the
 * record-to-record recast already carries, one carrier kind wider. That makes
 * this sound for a slot the declaration shapes as a read-only bag (an options
 * record, which is what every such interface in practice is) and wrong for one
 * declared to be written through. A field whose own carrier is refcounted --
 * `Response.headers`, a `Headers` instance -- still aliases, because the copy
 * copies the reference.
 *
 * Fail-closed on everything it cannot account for: a target with accessors or
 * a dynamic-property sidecar has members this aggregate cannot fill, a
 * host-named struct is the engine's own type with a layout this compiler did
 * not choose, and a target field with no source member of its own is a real
 * hole -- unless the field is optional, which is the declaration's own word
 * that absence is a value it accepts.
 */
/** The lambda's own names, kept out of every body-local namespace a view can be spliced into. */
/** The carriers `cppTypeOf` spells `gea::CallableObject<abi>`: a value with an `invoke` a guard can compare. */
const isCallableObject = (representation: Representation): boolean =>
  representation.kind === 'function' ||
  representation.kind === 'function-family' ||
  representation.kind === 'function-value-family' ||
  (representation.kind === 'function-value-dispatch' && !representation.recursive)

/**
 * A capture-free function entering a callable slot of another signature, as an
 * adapter that names its thunk (`gea::staticPrefixCallable`), so the C++
 * compiler inlines the function into it rather than calling through the
 * narrower callable's pointer from a shared adapter. `null` for anything else.
 * Only where neither convention's identity is observed: the runtime adapter
 * shares its source's function object, and this one is a callable of its own.
 * The caller has established that C++ converts the pair implicitly, which is
 * what the helper falls back to for a pair that is not a trailing drop.
 */
export const staticPrefixCallableText = (ctx: EmitContext, source: IrOperand, slot: Representation): string | null => {
  const direct = ctx.directCallableValues.get(source.value)
  if (direct === undefined || ctx.callableIdentityDemand.observes(source.representation) || ctx.callableIdentityDemand.observes(slot))
    return null
  const slotType = cppTypeOf(slot)
  const sourceType = cppTypeOf(source.representation)
  if (slotType === sourceType || !isCallableObject(slot) || !isCallableObject(source.representation)) return null
  return cppStaticPrefixCallableText(ctx, direct, slotType, sourceType)
}

/** An entry a call without the callee's environment may enter: every borrowed entry but a closure's. */
const environmentFreeEntry = (entry: StableBorrowEntry | undefined): StableBorrowEntry | undefined =>
  entry === undefined || entry.environment ? undefined : entry

/**
 * The borrowed entry of the closure a flow-known call reaches through the
 * callable that holds it, when the callee is that closure's own carrier (no
 * prefix adapter between the two ABIs): the callable has the environment the
 * entry takes first (`CallableObject::callKnownBorrowedEnvironment`).
 */
const flowClosureEntryOf = (ctx: EmitContext, callee: IrOperand): StableBorrowEntry | undefined => {
  const candidate = ctx.callableFlowCandidates.get(callee.value)
  if (candidate === undefined || !isCallableObject(callee.representation)) return undefined
  if (cppTypeOf(callee.representation) !== cppTypeOf(candidate.allocated)) return undefined
  const entry = ctx.stableBorrowEntries.get(cppBodyName(candidate.functionId))
  return entry?.environment && !entry.narrowedNumericAbi ? entry : undefined
}

/**
 * The entry a callable parameter, capture or field was seen to hold
 * (`callableFlowCandidatesOf`), for `callKnown`'s identity guard: the
 * function's own thunk, or the static-prefix adapter's when the function was
 * allocated with fewer parameters than the slot declares
 * (`staticPrefixCallable`). A guard that never matches -- any other adapter, a
 * thunk of another signature -- compiles to the plain call.
 */
const flowKnownText = (ctx: EmitContext, callee: IrOperand): string | null => {
  const candidate = ctx.callableFlowCandidates.get(callee.value)
  if (candidate === undefined) return null
  if (!isCallableObject(callee.representation)) return null
  const calleeType = cppTypeOf(callee.representation)
  const allocatedType = cppTypeOf(candidate.allocated)
  const thunk = `&${cppThunkName(candidate.functionId)}`
  if (calleeType === allocatedType) return thunk
  if (!isCallableObject(candidate.allocated)) return null
  return `gea::detail::StaticPrefixAdapter<${calleeType}, ${allocatedType}, ${thunk}>::known`
}

/**
 * One argument in the carrier the frame it is being written into declares.
 *
 * An argument arrives in the carrier of the expression that produced it, which
 * is not always the slot's: `setSupportedOrientations('landscape')` hands a
 * `std::string` to a parameter declared `OrientationLock | OrientationLock[]`,
 * a real `gea::TaggedUnion`. Writing it through unconverted is a frame
 * mismatch, and C++ rejects it -- correctly -- at the call.
 *
 * This is deliberately in the emitter and not in the lowering. Only three of
 * this file's renderings build a frame at all: a host member and a
 * String/Array.prototype method are both spelled through a text template that
 * never sees the declared convention (`emit-host-invoke.ts`,
 * `emit-prototype-invoke.ts`), so an argument reaching one of those must stay
 * exactly as its own carrier spells it -- `substring`'s optional `end` is a C++
 * OVERLOAD there, not a `gea::Optional<double>` parameter. Which rendering a
 * call gets is decided here, once, a few lines above; a lowering that decided
 * it a second time would be a second authority over the same question.
 *
 * A slot the convention does not declare is left alone: ECMAScript lets a call
 * pass more arguments than a signature names, and an argument past the last
 * slot has no declared carrier to be reconciled against. So is the rest slot,
 * which `ir/lower-operands.ts`'s `packRestArguments` has already built in
 * exactly the carrier the convention states.
 */
export const alignedText = (ctx: EmitContext, slot: Representation | undefined, argument: IrOperand, what = 'call'): string => {
  const text = operandText(ctx, argument)
  if (!slot) return text
  if (derivesFrom(ctx, argument.representation, slot)) {
    const prefixed = staticPrefixCallableText(ctx, argument, slot)
    if (prefixed !== null) return prefixed
    return argument.representation.kind === 'class-ref' ? movedValueText(ctx, argument, argument.representation, text) : text
  }
  // Native sum widening owns its source. Preserve a proven dying input's
  // value category through that conversion, rather than copying before the
  // outer argument move gets a chance to see the different carrier.
  const sourceText = nativeSumWidenable(argument.representation, slot) ? movedValueText(ctx, argument, argument.representation, text) : text
  const contextual = ctx.conversions.callArgumentFor(argument.representation, slot)
  if (
    contextual.capability.kind === 'static' &&
    contextual.capability.materializer.id === SIBLING_CLASS_ARGUMENT &&
    ctx.conversionIsCertified?.(contextual.id) === true
  ) {
    const rendered = namedConversionText(ctx, `emit-callable.ts:503:${what}`, contextual, sourceText)
    if (rendered !== null) return rendered
  }
  const converted = alignedValueText(ctx, `emit-callable.ts:503:${what}`, argument.representation, slot, sourceText)
  if (converted !== null) return converted
  throw createCppEmitBlockedError(
    `conversion:${representationKey(argument.representation)}->${representationKey(slot)}`,
    `passes a ${representationKey(argument.representation)} argument into a parameter slot carrying ` +
      `${representationKey(slot)}, and no installed load performs that conversion`
  )
}

const argumentText = (ctx: EmitContext, abi: CallableAbi, position: number, argument: IrOperand, what = 'call'): string => {
  const slot = abi.restFrom !== null && position >= abi.restFrom ? undefined : abi.parameters[position]?.value
  const text = alignedText(ctx, slot, argument, what)
  // A dying refcounted argument MOVES (`buildDyingArgumentIndex`, captures.ts):
  // the cell it reads is never looked at again, so the increment on the way in
  // and the release on the way out are both pure cost. Only a carrier that
  // OWNS a count can move -- and only into a slot carrying exactly what the
  // argument already holds, since any conversion has already produced a
  // temporary of its own, and moving that is no cheaper than leaving it.
  return movedValueText(ctx, argument, slot ?? null, text)
}

/**
 * The receiver occupies the frame's first formal, and reconciles against the
 * slot the convention declares for it exactly as any other argument does.
 *
 * One extra obligation, and only for a refcounted receiver a body takes BY
 * REFERENCE (`cppRefcountedReceiver`, translation-unit.ts): the argument must
 * be something that survives the call. A local, a formal and a temporary all
 * do -- a `const&` parameter extends a temporary's lifetime past the call that
 * made it -- but a WITHHELD cell read renders as the cell's own storage, and a
 * callee that assigns that cell drops the last count and destroys the object
 * its own receiver names. So a withheld read is given its temporary back: the
 * same copy passing by value would have made, in the one shape where the
 * reference has nothing behind it.
 */
/**
 * A method called on a union one arm of which is a native Proxy, into a frame
 * whose receiver slot is the OTHER arm.
 *
 * When that other arm is live, it is the receiver. When the proxy is, the
 * callee is whatever its `get` trap answered (`ir/lower-proxy.ts`), and the
 * language calls it with the proxy itself as `this` -- which no native
 * receiver slot can hold and which this runtime cannot box. That aborts at the
 * call, by name (`gea::host::refuseProxyReceiver`), rather than loading the
 * other arm's payload as the plain narrowing would -- and rather than a
 * TypeError the program does not have and a `catch` could swallow. A method
 * called off an optional dependency's error-module Proxy is the shape; there
 * the trap throws before the call is reached.
 */
const proxyUnionReceiverText = (ctx: EmitContext, abi: CallableAbi, receiver: IrOperand): string | null => {
  // The same union behind an absence (a module `let` read before any write
  // can be proven, `representation/unassigned-binding-cells.ts`): calling a
  // method off `undefined` is a TypeError, raised by the checked presence load.
  const absent = receiver.representation.kind === 'optional'
  const held = receiver.representation.kind === 'optional' ? receiver.representation.payload : receiver.representation
  const slot = abi.receiver
  if (slot === null || held.kind !== 'tagged-union' || !proxyArmWithoutHome(held, slot)) return null
  const others = held.arms.flatMap((arm, index) => (arm.value.kind === 'proxy-object' ? [] : [{ arm, index }]))
  const [only] = others
  if (others.length !== 1 || !only) return null
  const union = absent ? `(*gea::host::presentOrThrow(${operandText(ctx, receiver)}))` : operandText(ctx, receiver)
  const load = alignedValueText(ctx, 'emit-callable.ts:proxy-union-receiver', only.arm.value, slot, `${union}.get<${only.index}>()`)
  if (load === null) return null
  return `(${union}.is<${only.index}>() ? ${load} : gea::host::refuseProxyReceiver<${cppTypeOf(slot)}>())`
}

export const receiverArgumentText = (ctx: EmitContext, abi: CallableAbi, receiver: IrOperand): string => {
  const slot = abi.receiver ?? receiver.representation
  // A receiver the callee never names, whose construction was therefore deleted
  // (`ir/instantiation.ts`). The frame still declares the formal, so something
  // has to be passed -- and the one thing that is certainly safe is a
  // default-constructed value of the slot's own type, since no body reads it.
  // Spelling the deleted value's name instead would name a variable that was
  // never declared.
  if (ctx.deadValues.has(receiver.value)) return `${cppTypeOf(slot)}{}`
  const proxyChecked = proxyUnionReceiverText(ctx, abi, receiver)
  if (proxyChecked !== null) return proxyChecked
  const text = alignedText(ctx, abi.receiver ?? undefined, receiver, 'receiver')
  // `withheldCellOf` rather than a private pair of lookups: this is one of the
  // three sites where an emitter observes a withheld read somewhere the
  // deferral census never placed it, and they share that question even though
  // the cure here -- give the read its temporary back -- is this site's alone.
  // See `deferral-safety.ts`.
  const withheldCellRead = withheldCellOf(ctx, receiver.value) !== null
  return withheldCellRead && cppRefcountedReceiver(slot) ? `${cppTypeOf(slot)}{${text}}` : text
}

/**
 * A call through the callable carrier's own invoke pointer.
 *
 * This is the generic path, and it is the only one emitted: `open` is a
 * complete answer, and the plan already narrowed the *convention* to one exact
 * ABI, so an indirect call here costs one pointer load and loses no proof. A
 * direct call to a known symbol is a devirtualization to attach later, on top
 * of this, not instead of it.
 */
const nullishInvocationText = (
  ctx: EmitContext,
  operation: CallOperation | ConstructOperation,
  absence: 'undefined' | 'null' | 'void'
): { readonly arguments: readonly string[]; readonly invocation: string } => {
  // A single-use argument may still be deferred. Evaluate it before the
  // callable check, without parameter conversions for a nonexistent frame.
  const result = operation.result
  const target = result && result.representation.kind !== 'void' ? cppTypeOf(result.representation) : 'void'
  return {
    arguments: operation.arguments.map((argument) => `(void)(${operandText(ctx, argument)});`),
    invocation: `gea::host::throwNullishInvocation<${target}>("${absence === 'null' ? 'null' : 'undefined'}", "${operation.kind === 'construct' ? 'constructor' : 'function'}")`
  }
}

const emitNullishInvocation = (ctx: EmitContext, lines: string[], operation: CallOperation | ConstructOperation): boolean => {
  const kind = operation.callee.representation.kind
  if (kind !== 'undefined' && kind !== 'null' && kind !== 'void') return false
  const { arguments: evaluate, invocation } = nullishInvocationText(ctx, operation, kind)
  lines.push(...evaluate)
  const result = operation.result
  const target = result && result.representation.kind !== 'void' ? cppTypeOf(result.representation) : 'void'
  lines.push(result && target !== 'void' ? `${defineValue(ctx, result)} = ${invocation};` : `${invocation};`)
  if (result?.representation.kind === 'void') defineValueAlias(ctx, result, '(void)0')
  return true
}

/** A call of a method read that always misses (`abstractMissReadKeyOf`) is a call of `undefined`. */
const emitAbstractMissInvocation = (ctx: EmitContext, lines: string[], operation: CallOperation): boolean => {
  const read = ctx.propertyReadOrigins.get(operation.callee.value)
  const key = read === undefined ? null : abstractMissReadKeyOf(ctx, read)
  if (key === null) return false
  // A single-use argument may still be a deferred expression: it runs here,
  // before the callee is found not callable (13.3.6.2 EvaluateCall).
  for (const argument of operation.arguments) lines.push(`(void)(${operandText(ctx, argument)});`)
  const failure = `gea::host::throwRuntimeError("TypeError", ${JSON.stringify(`${key} is not a function`)})`
  const result = operation.result
  if (result && result.representation.kind !== 'void') {
    const target = cppTypeOf(result.representation)
    lines.push(`${defineValue(ctx, result)} = (${failure}, gea::host::unreachableValue<${target}>());`)
  } else {
    lines.push(`${failure};`)
    if (result) defineValueAlias(ctx, result, '(void)0')
  }
  return true
}

const refusedPrimitiveValueOf = (primitive: Representation, result: Representation): never => {
  throw createCppEmitBlockedError(
    `conversion:${representationKey(primitive)}->${representationKey(result)}`,
    `a "${representationKey(primitive)}" arm's valueOf answers the primitive itself, which this call's "${representationKey(result)}" result cannot hold`
  )
}

/**
 * One union arm's call of the member its native base answers
 * (`UnionMethodArm.nativeBase`): the arm read as that base through the
 * census's native-base view node -- the node a lone receiver of the class is
 * read through -- then the base's own prototype renderer, which converts its
 * answer into this call's published result or refuses by name.
 */
const nativeBaseArmCallBody = (
  ctx: EmitContext,
  operation: CallOperation,
  arm: Representation,
  native: NonNullable<UnionMethodArm['nativeBase']>,
  armText: string
): string => {
  const node = ctx.conversions.nativeBaseViewFor(arm, native.carrier)
  const viewed = node === null ? null : recipeText(ctx, node, armText)
  const call =
    viewed === null
      ? null
      : nativeBaseMethodCallText(ctx, native.carrier, native.member, viewed, operation.arguments, operation.result, operation)
  if (call === null) {
    throw createCppEmitBlockedError(
      'call-abi:tagged-union-method',
      `a tagged-union arm "${representationKey(arm)}" calls "${native.member}" on its native base "${representationKey(native.carrier)}", ` +
        'and no renderer answers that member on the viewed base'
    )
  }
  return operation.result === null || operation.result.representation.kind === 'void' ? `${call}; return;` : `return ${call};`
}

/**
 * A body that gathers a REST where the call's own convention states fixed
 * parameters -- an interface member `emit(event, a, b)` bound to the class
 * that implements it as `emit(event, ...args)` -- receives the surplus as its
 * one Array (ECMA-262 10.2.11), each argument entered into the rest element.
 * Lowering packed against the held convention, which has no rest to pack
 * into; `emit-record-view.ts`'s view member packs the identical shape
 * (`restPacks`). Null when the body's frame is the call's own.
 */
const restPackedArguments = (
  ctx: EmitContext,
  held: CallableAbi,
  body: CallableAbi,
  operation: CallOperation
): readonly string[] | null => {
  if (operation.argumentsAreSpread || !restPacks(held, body)) return null
  const restFrom = body.restFrom as number
  const rest = body.parameters[restFrom]?.value
  if (rest === undefined || rest.kind !== 'array-object') return null
  const elements = operation.arguments.slice(restFrom).map((argument) => alignedText(ctx, rest.element, argument, 'rest element'))
  return [
    ...operation.arguments.slice(0, restFrom).map((argument, position) => argumentText(ctx, body, position, argument)),
    `gea::arrayOf<${cppTypeOf(rest.element)}>({${elements.join(', ')}})`
  ]
}

/** Which arguments of `operation` may move, and which name a slot no callee can write -- the evidence a borrowed entry is admitted on. */
const borrowEvidenceOf = (
  ctx: EmitContext,
  operation: CallOperation
): { readonly potentiallyMovingArguments: ReadonlySet<IrValueId>; readonly stableActuals: ReadonlySet<IrValueId> } => {
  const potentiallyMovingArguments = new Set(
    operation.arguments
      .filter(
        (argument) =>
          !ctx.hoistedResults.has(argument.value) &&
          transferWhere(
            ctx.dyingArguments,
            (owned) => ctx.ownedValues.has(owned),
            ctx.transferDyingValues,
            argument.value,
            ctx.receiverRenames
          ) === 'move'
      )
      .map((argument) => argument.value)
  )
  // `stableBorrowActualsOf` leaves out every value an operation computes, because
  // the printer may withhold one as an expression naming mutable storage. By the
  // time a call renders, every argument's own definition has rendered, so that
  // choice is settled: an owned SSA temporary the printer declared a local of its
  // own (`defineValue`) and did not withhold is a slot of this frame no callee can
  // name, exactly like a private cell. `setNativeUniformValue(u, gl, v.value, t)`
  // sent its freshly read uniform value through the owning wrapper, copying the
  // seq element union and the optional texture table into by-value formals per
  // uniform per draw.
  // A repeated conversion spelled as an earlier one's storage (`repeatedConversions`) is that storage.
  const storageOf = (value: IrValueId): IrValueId => ctx.repeatedConversions.get(value) ?? value
  const stableActuals = new Set(
    operation.arguments
      .map((argument) => argument.value)
      .filter(
        (value) => ctx.stableBorrowActuals.has(value) || (ctx.ownedValues.has(storageOf(value)) && !isDeferredValue(ctx, storageOf(value)))
      )
  )
  return { potentiallyMovingArguments, stableActuals }
}

/** The arguments of a call into `entry`, each position `stableBorrowEntryCopies` named copied into its formal's own carrier. */
const copiedBorrowArguments = (
  padded: readonly string[],
  offset: number,
  entry: StableBorrowEntry | undefined,
  copies: ReadonlySet<number> | null
): readonly string[] =>
  entry === undefined || copies === null || copies.size === 0
    ? padded
    : padded.map((text, index) => {
        const parameter = entry.abi.parameters[index - offset]
        return index >= offset && copies.has(index - offset) && parameter !== undefined
          ? `static_cast<${cppAbiParameterType(parameter)}>(${text})`
          : text
      })

const emitUnionMethodCall = (ctx: EmitContext, lines: string[], operation: CallOperation): boolean => {
  const read = ctx.unionMethodReads.get(operation.callee.value)
  if (read === undefined) return false
  const arms = read.arms
  if (arms.length === 0)
    throw createCppEmitBlockedError('call-abi:tagged-union-method', 'a deferred tagged-union method read has no class arms')
  ctx.unionMethodReadsUsed.add(operation.callee.value)
  // The union's own spelling, taken HERE rather than at the read: the arm
  // paths the claim recorded are indices into the carrier, and `armAt`/`armIs`
  // turn them into text against a receiver that has a name by now.
  const receiverText = operandText(ctx, read.receiver)
  const evidence = borrowEvidenceOf(ctx, operation)
  // The member key, for an arm whose class a dynamic write may shadow
  // (`ClassLayout.dynamicMethodShadows`): that arm checks the instance's
  // expando table before calling its body.
  const memberRead = ctx.propertyReadOrigins.get(operation.callee.value)
  const memberKey = memberRead === undefined ? undefined : ctx.staticKeyTexts.get(memberRead.key.value)
  const branches = arms.map((arm, index) => {
    const tests: string[] = []
    let armText = receiverText
    for (const step of arm.path) {
      tests.push(armIs(armText, step))
      armText = armAt(armText, step)
    }
    const armTest = tests.length === 0 ? 'true' : tests.join(' && ')
    if (arm.nullish !== undefined) {
      const resultType =
        operation.result === null || operation.result.representation.kind === 'void' ? 'void' : cppTypeOf(operation.result.representation)
      const thrown = `gea::host::throwGetPropertyOfNullish<${resultType}>("${arm.nullish}")`
      const body = resultType === 'void' ? `${thrown}; return;` : `return ${thrown};`
      return index === arms.length - 1 ? body : `if (${armTest}) { ${body} }`
    }
    if (arm.nativeBase !== undefined) {
      const body = nativeBaseArmCallBody(ctx, operation, arm.receiverRepresentation, arm.nativeBase, armText)
      return index === arms.length - 1 ? body : `if (${armTest}) { ${body} }`
    }
    if (arm.callable === null) {
      const answer =
        operation.result === null || operation.result.representation.kind === 'void'
          ? `(void)(${armText}); return;`
          : `return ${alignedValueText(ctx, 'emit-callable.ts:union-primitive-value-of', arm.receiverRepresentation, operation.result.representation, armText) ?? refusedPrimitiveValueOf(arm.receiverRepresentation, operation.result.representation)};`
      return index === arms.length - 1 ? answer : `if (${armTest}) { ${answer} }`
    }
    const abi = ctx.abiOfCallable(arm.callable)
    // A static method's `this` is its class constructor, and its convention
    // declares that receiver only when the body reads it.
    const staticArm = arm.receiverRepresentation.kind === 'constructor-family'
    if (abi === null || (abi.receiver === null && !staticArm)) {
      throw createCppEmitBlockedError(
        'call-abi:tagged-union-method',
        'a deferred tagged-union method body has no receiver-bearing convention'
      )
    }
    const receiver =
      abi.receiver === null ? null : alignedValueText(ctx, 'emit-callable.ts:705', arm.receiverRepresentation, abi.receiver, armText)
    if (abi.receiver !== null && receiver === null) {
      throw createCppEmitBlockedError(
        `conversion:${representationKey(arm.receiverRepresentation)}->${representationKey(abi.receiver)}`,
        `a deferred tagged-union method receiver cannot convert from ${representationKey(arm.receiverRepresentation)} to ${representationKey(abi.receiver)}`
      )
    }
    const heldAbi = abiOfCallee(operation.callee.representation)
    const packed = heldAbi === null ? null : restPackedArguments(ctx, heldAbi, abi, operation)
    const supplied =
      packed ?? receivableArguments(abi, operation.arguments).map((argument, position) => argumentText(ctx, abi, position, argument))
    const padded = paddedArguments(abi, [...(receiver === null ? [] : [receiver]), ...supplied], 'union method call')
    // Each arm names its body, so it may enter that body's borrowed entry on the
    // same evidence a direct call does.
    const entry = packed === null ? environmentFreeEntry(ctx.stableBorrowEntries.get(cppBodyName(arm.callable))) : undefined
    const copies =
      entry === undefined
        ? null
        : stableBorrowEntryCopies(entry, operation.arguments, evidence.stableActuals, evidence.potentiallyMovingArguments)
    const shadowed =
      memberKey !== undefined &&
      receiver !== null &&
      arm.receiverRepresentation.kind === 'class-ref' &&
      classDynamicMethodShadowOf(ctx.classes, arm.receiverRepresentation.declaration, memberKey)
    const self = 'gea_shadow_receiver'
    const called = shadowed ? [self, ...padded.slice(1)] : padded
    const direct =
      entry === undefined || copies === null
        ? `${cppBodyName(arm.callable)}(${called.join(', ')})`
        : `${entry.name}(${copiedBorrowArguments(called, receiver === null ? 0 : 1, entry, copies).join(', ')})`
    const frame = entry !== undefined && copies !== null ? entry.abi : abi
    const shadowCall = `gea_shadow_callable.callWithReceiver(${['gea::NativeCallReceiver::object(' + self + ')', ...padded.slice(1)].join(', ')})`
    const invocation = !shadowed
      ? direct
      : `[&](const auto& ${self}) { using gea_shadow_result = std::remove_cvref_t<decltype(${direct})>; ` +
        `if (gea::detail::nativeExpandoPresent(${self})) [[unlikely]] { if (const auto gea_shadow = gea::detail::nativeExpandoOwnValue(${self}, ${cppStringLiteral(memberKey!)})) { ` +
        `auto gea_shadow_callable = gea::detail::DynamicCarrier<${cppTypeOf({ kind: 'function-value-dispatch', abi: { ...frame, receiver: null } })}>::in(*gea_shadow, 0); ` +
        `if constexpr (std::is_void_v<gea_shadow_result>) { ${shadowCall}; return; } else return static_cast<gea_shadow_result>(${shadowCall}); } } ` +
        `return ${direct}; }(${receiver})`
    let body: string
    if (operation.result === null || operation.result.representation.kind === 'void') {
      body = `${invocation}; return;`
    } else if (abi.result.kind === 'void') {
      const converted = alignedValueText(
        ctx,
        'emit-callable.ts:718',
        { kind: 'undefined' },
        operation.result.representation,
        cppUndefinedValue
      )
      if (converted === null) {
        throw createCppEmitBlockedError(
          `conversion:undefined->${representationKey(operation.result.representation)}`,
          'a void tagged-union method result has no installed conversion to its published result'
        )
      }
      body = `${invocation}; return ${converted};`
    } else {
      const converted = alignedValueText(ctx, 'emit-callable.ts:724', abi.result, operation.result.representation, invocation)
      if (converted === null) {
        throw createCppEmitBlockedError(
          `conversion:${representationKey(abi.result)}->${representationKey(operation.result.representation)}`,
          `a tagged-union method result cannot convert from ${representationKey(abi.result)} to ${representationKey(operation.result.representation)}`
        )
      }
      body = `return ${converted};`
    }
    return index === arms.length - 1 ? body : `if (${armTest}) { ${body} }`
  })
  const resultType =
    operation.result === null || operation.result.representation.kind === 'void' ? 'void' : cppTypeOf(operation.result.representation)
  const invocation = `[&]() -> ${resultType} { ${branches.join(' ')} }()`
  if (operation.result === null) lines.push(`${invocation};`)
  else if (operation.result.representation.kind === 'void') {
    lines.push(`${invocation};`)
    defineValueAlias(ctx, operation.result, '(void)0')
  } else lines.push(`${defineValue(ctx, operation.result)} = ${invocation};`)
  return true
}

/**
 * A DIRECT call on a lazy arrow class field (`class-layout.ts`'s
 * `censusLazyArrowFields`/`LazyArrowFieldPlan`): `c.json(...)` invokes the
 * arrow's own body directly, with the receiver as its own leading argument,
 * while the field's storage is still the zero-initialized `CallableObject`
 * (`invoke == nullptr`) -- exactly the read this field's whole design exists
 * to avoid materializing.
 *
 * A REASSIGNED field (`c.json = other; c.json(...)`) must still call
 * `other`, so this cannot simply always call the body: the field's guard is
 * read at the call site, same as `class-layout.ts`'s `lazyMaterializedFieldText`,
 * and the branch not taken is exactly the ordinary `.call()` this whole
 * feature otherwise renders. Both arms share ONE evaluation of the receiver
 * and ONE evaluation of each argument -- the branches are mutually exclusive
 * at runtime (an `if`/`else` inside one IIFE, the same shape
 * `emitUnionMethodCall`'s arms already rely on above), so duplicating an
 * argument's TEXT across them never duplicates its evaluation.
 *
 * Keyed off `ctx.propertyReadOrigins`, exactly as the existing
 * "callable member candidate" lookup just above is (`memberRead`/`memberKey`)
 * -- both ask "where did this call's callee value come from", just of two
 * different answers (a method slot there, a class field here). Fails closed
 * to `false` -- today's materializing text -- for anything this cannot prove:
 * a receiver that is not statically a class (or subclass) instance, a key
 * this compile never gave lazy-field storage, an unresolved body ABI, or a
 * callee reached through `unwrapPresentValue` (`c.json?.()`) rather than the
 * read itself, none of which this fusion has been asked to handle.
 */
const emitLazyArrowFieldCall = (ctx: EmitContext, lines: string[], operation: CallOperation): boolean => {
  const memberRead = ctx.propertyReadOrigins.get(operation.callee.value)
  if (memberRead === undefined) return false
  const receiverRepresentation = memberRead.receiver.representation
  if (receiverRepresentation.kind !== 'class-ref') return false
  const fieldName = ctx.staticKeyTexts.get(memberRead.key.value)
  if (fieldName === undefined) return false
  // `classMemberOf` walks the receiver's OWN class up through its bases, so a
  // subclass instance resolves to the same declaring owner a base instance
  // would -- the identical walk `emit-properties.ts`'s `emitGet` already
  // trusts for this same field, and the reason an inherited qualifying field
  // is published under the DECLARING class rather than every receiver that
  // might read it (`class-layout.ts`'s own comment on `lazyArrowFieldPlanOf`).
  const site = classMemberOf(ctx.classes, receiverRepresentation.declaration, fieldName)
  if (site === null || site.kind !== 'field') return false
  const plan = lazyArrowFieldPlanOf(ctx.classes, site.owner, fieldName)
  if (plan === null) return false
  // The callee's own representation is the field's STORED CallableObject
  // convention -- what `.call()` below already invokes through, unchanged.
  const callee = operation.callee.representation
  if (callee.kind !== 'function' && callee.kind !== 'function-value-dispatch' && callee.kind !== 'function-family') return false
  // A `function`-kind read names a SPECIFIC function identity, which is not
  // always the census's own arrow: a generic field instantiates a fresh,
  // per-call-site copy of its body (a generic caching field --
  // `test/runtime/pending-promise-payload-narrowed-at-call.ts` -- reads back
  // `promise(string)` at one call and `promise(scalar(number))` at another,
  // from the SAME field), and a flow fact narrowing the field to a specific
  // reassigned value is the same shape. Either way, `plan.body`'s own ABI has
  // no reason to agree with THIS read's, so direct-call fusion only fires when
  // the read confirms it is looking at the very arrow the census found --
  // anything else keeps today's materializing text, which is always correct.
  if (callee.kind === 'function' && callee.functionId !== plan.body) return false
  // The stored branch calls whatever the FIELD physically holds, so its result
  // is the field's own declared result, not this read's: a generic field
  // (`cached = <K extends keyof R>(key: K): Promise<R[K]> => ...`) is stored
  // as ONE `CallableObject` whose result is the union of every payload, while
  // the read at `this.cached('text')` is instantiated to `promise(string)`.
  // Taking the read's ABI here declared the `.call()` result already narrowed
  // and emitted `return field.call("text")` into a `Promise<std::string>`
  // lambda -- a C++ type error, not a refusal
  // (`test/runtime/pending-promise-payload-narrowed-at-call.ts`). The
  // conversion below then adapts the stored result to the read's, or refuses
  // and declines the fusion.
  const storedField = ctx.classes.get(site.owner)?.fields.find((field) => field.key === fieldName)?.representation ?? null
  const storedAbi =
    storedField !== null &&
    (storedField.kind === 'function' || storedField.kind === 'function-family' || storedField.kind === 'function-value-dispatch')
      ? storedField.abi
      : callee.abi
  const bodyAbi = ctx.abiOfCallable(plan.body)
  if (bodyAbi === null) return false

  // Every check above is exactly what `class-layout.ts`'s `lazyCalleeReadsOf`
  // proves BEFORE admitting a GET to `ctx.lazyCalleeReads` -- so a callee this
  // set names is guaranteed to have reached this point, and `emit-properties.ts`'s
  // `emitGet` has already rendered it as a RAW, unmaterialized copy rather than
  // through `lazyMaterializedFieldText`'s guard-and-store text. That copy's own
  // name -- not a fresh read of the field -- is this call's one evaluation of
  // the callee reference, taken (by `emitGet`, at ITS point in program order)
  // BEFORE any of this call's own arguments could reassign the field: exactly
  // the ECMA-262 order `c.json(c.json = other)` needs and the field-time guard
  // read below, on its own, does not give.
  const snapshot = ctx.lazyCalleeReads.has(operation.callee.value) ? operandText(ctx, operation.callee) : null

  // A GENERIC field whose `function-value-dispatch` read carries a per-call
  // instantiated result (`test/runtime/pending-promise-payload-narrowed-at-call.ts`'s
  // `cached`: `promise(string)` at one call site, `promise(scalar(number))`
  // at another, from the identical field) has no `functionId` for the guard
  // above to catch -- the census's canonical `plan.body` names the GENERIC
  // declaration, whose own result need not agree with THIS call's. Rather
  // than special-case every shape that can disagree, this tries the direct
  // branch's conversions and DECLINES the fusion (falls back to today's
  // always-correct materializing text) the moment one refuses, the same
  // "prove it before committing" fail-closed answer `receiver whose
  // representation is not the declaring class/subclass` above already gives.
  // `isCppEmitBlockedError` is this file's own distinguishing test for exactly
  // that kind of refusal; anything else escapes as the genuine defect it is.
  try {
    const receiverText = operandText(ctx, memberRead.receiver)
    const fieldMember = cppRecordFieldName(fieldName)
    const accessor = memberAccessOperator(receiverRepresentation.ownership)

    // An arrow's OWN abi never states a receiver (13.2.4: no `this` binding of
    // its own) -- `plan.bodyReceiverRepresentation` is the ONE place that
    // captured receiver is recorded, so a body with neither is genuinely
    // receiver-free (`censusLazyArrowFields`'s `{kind: 'none'}` admission).
    const bodyReceiver = bodyAbi.receiver ?? plan.bodyReceiverRepresentation
    // `physicalFrame` states whether the receiver occupies the frame's first
    // formal for `paddedArguments`'/`receivableArguments`' own arithmetic --
    // including the arrow's separately published lexical receiver.
    const physicalFrame: CallableAbi = { ...bodyAbi, receiver: bodyReceiver }

    const result = operation.result
    const voidResult = result === null || result.representation.kind === 'void'
    const resultType = voidResult ? 'void' : cppTypeOf(result.representation)

    // The receiver is bound ONCE, by `gea_lazy_receiver` below -- passed here
    // as that plain local name, not re-derived through `receiverArgumentText`,
    // exactly as `class-layout.ts`'s `lazyMaterializedFieldText` already
    // passes it to `initializer` unconverted: a subclass instance's `Ref`
    // converts to the declaring class's `Ref` implicitly, the same conversion
    // struct member access on that same local already relies on for
    // `fieldMember` below.
    const directArgs = [
      ...(bodyReceiver !== null ? ['gea_lazy_receiver'] : []),
      ...receivableArguments(physicalFrame, operation.arguments).map((argument, position) =>
        argumentText(ctx, physicalFrame, position, argument)
      )
    ]
    const directPadded = paddedArguments(physicalFrame, directArgs, 'lazy field direct call')
    const directInvocation = `${cppBodyName(plan.body)}(${[...(plan.bodyHasEnvironment ? ['nullptr'] : []), ...directPadded].join(', ')})`

    // The stored function may declare an explicit this parameter even
    // when the original initializer captured its receiver lexically.
    // Reuse the evaluated receiver for both sides of the lazy dispatch.
    const storedArgs: string[] = []
    if (storedAbi.receiver) {
      const receiver = alignedValueText(
        ctx,
        'emit-callable.ts:lazy-field-call',
        receiverRepresentation,
        storedAbi.receiver,
        'gea_lazy_receiver'
      )
      if (receiver === null) return false
      storedArgs.push(receiver)
    }
    storedArgs.push(
      ...receivableArguments(storedAbi, operation.arguments).map((argument, position) => argumentText(ctx, storedAbi, position, argument))
    )
    const storedPadded = paddedArguments(storedAbi, storedArgs, 'lazy field stored call')
    // `snapshot` names the copy `emitGet` already rendered, read once at the
    // callee's own evaluation point; the field-time `auto&` alias is the copy's
    // stand-in ONLY where no snapshot exists.
    const storedInvocation = `${snapshot ?? 'gea_lazy_field'}.call(${storedPadded.join(', ')})`

    const branchText = (abi: CallableAbi, invocation: string): string => {
      if (voidResult) return `${invocation}; return;`
      if (abi.result.kind === 'void') {
        const converted = alignedValueText(
          ctx,
          'emit-callable.ts:lazy-field-call',
          { kind: 'undefined' },
          result.representation,
          cppUndefinedValue
        )
        if (converted === null) {
          throw createCppEmitBlockedError(
            `conversion:undefined->${representationKey(result.representation)}`,
            'a void lazy arrow field call result has no installed conversion to its published result'
          )
        }
        return `${invocation}; return ${converted};`
      }
      const converted = alignedValueText(ctx, 'emit-callable.ts:lazy-field-call', abi.result, result.representation, invocation)
      if (converted === null) {
        throw createCppEmitBlockedError(
          `conversion:${representationKey(abi.result)}->${representationKey(result.representation)}`,
          `a lazy arrow field call result cannot convert from ${representationKey(abi.result)} to ${representationKey(result.representation)}`
        )
      }
      return `return ${converted};`
    }

    // Both branches' text is built -- including the RESULT conversion, the one
    // most likely to refuse for a generic field -- before anything is pushed
    // to `lines`, so a refusal caught below has emitted nothing for this
    // function to undo.
    const storedBranch = branchText(storedAbi, storedInvocation)
    // The direct branch may refuse where the stored one does not: a generic
    // field's body is emitted ONCE, for one instantiation's result
    // (`Promise<std::string>` for `cached`), so a call instantiated to another
    // payload (`this.cached('count')`) has no conversion from the body's result
    // while the stored callable -- whose result is the union of every payload
    // -- converts through its arm. That call is not lost: the field is
    // materialized first (the same initializer `lazyMaterializedFieldText`
    // calls) and the stored branch alone is taken, which is exactly the
    // pre-fusion text with the result conversion the ordinary `.call()` path
    // below cannot add (it declares the result in the READ's type and would
    // hand clang a `Promise<union>` for a `Promise<double>`).
    const directBranch = ((): string | null => {
      try {
        return branchText(bodyAbi, directInvocation)
      } catch (error) {
        if (!isCppEmitBlockedError(error)) throw error
        return null
      }
    })()

    // A snapshot needs no `auto& gea_lazy_field` alias into the field at all --
    // that alias is precisely the re-read the snapshot exists to avoid, since
    // an argument between the original read and this call may have reassigned
    // the field to something the snapshot never saw.
    const fieldText = `gea_lazy_receiver${accessor}${fieldMember}`
    const materialize =
      snapshot !== null
        ? `if (${snapshot}.invoke == nullptr) { ${snapshot} = ${cppBodyName(plan.initializer)}(gea_lazy_receiver); ` +
          `if (${fieldText}.invoke == nullptr) { ${fieldText} = ${snapshot}; } } `
        : `auto& gea_lazy_field = ${fieldText}; if (gea_lazy_field.invoke == nullptr) { gea_lazy_field = ${cppBodyName(plan.initializer)}(gea_lazy_receiver); } `
    const invocation =
      directBranch === null
        ? `[&]() -> ${resultType} { const auto& gea_lazy_receiver = ${receiverText}; ${materialize}${storedBranch} }()`
        : snapshot !== null
          ? `[&]() -> ${resultType} { const auto& gea_lazy_receiver = ${receiverText}; ` +
            `if (${snapshot}.invoke == nullptr) { ${directBranch} } else { ${storedBranch} } }()`
          : `[&]() -> ${resultType} { const auto& gea_lazy_receiver = ${receiverText}; auto& gea_lazy_field = ${fieldText}; ` +
            `if (gea_lazy_field.invoke == nullptr) { ${directBranch} } else { ${storedBranch} } }()`

    if (result === null) lines.push(`${invocation};`)
    else if (result.representation.kind === 'void') {
      lines.push(`${invocation};`)
      defineValueAlias(ctx, result, '(void)0')
    } else lines.push(`${defineValue(ctx, result)} = ${invocation};`)
    return true
  } catch (error) {
    if (!isCppEmitBlockedError(error)) throw error
    // The ordinary `.call()` path declares its result in the READ's type. That
    // is only the stored callable's own result when the two agree physically;
    // a stored branch that refused to convert between them has just proved
    // they do not, and declining would emit C++ clang rejects (or, with a
    // reinterpreting carrier, silently misreads). Refuse by name instead.
    if (representationKey(storedAbi.result) !== representationKey(callee.abi.result)) throw error
    if (snapshot === null) return false
    // A snapshot the census admitted must NEVER reach the ordinary `.call()`
    // path below unmaterialized: `emitGet` rendered it as the field's RAW
    // storage, with no guarantee `invoke` is non-null. This is the one refusal
    // `lazyCalleeReadsOf` could not predict structurally (a generic field's
    // per-call-site result, `test/runtime/pending-promise-payload-narrowed-at-call.ts`'s
    // `cached`) -- so, rather than decline to a `.call()` this copy cannot
    // safely make, materialize the copy itself (the SAME initializer thunk
    // `class-layout.ts`'s `lazyMaterializedFieldText` calls) and publish it
    // into the field ONLY if the field is still unmaterialized -- an argument
    // between the read and this call may already have written a real value
    // there, which this must not clobber. Never re-reads the field into the
    // local: that would pick up exactly the reassignment the snapshot exists
    // to see past. The ordinary call path below then reads `snapshot` back
    // through `operandText`, now guaranteed materialized either way.
    const receiverText = operandText(ctx, memberRead.receiver)
    const accessor = memberAccessOperator(receiverRepresentation.ownership)
    const fieldText = `${receiverText}${accessor}${cppRecordFieldName(fieldName)}`
    lines.push(
      `if (${snapshot}.invoke == nullptr) { ${snapshot} = ${cppBodyName(plan.initializer)}(${receiverText}); ` +
        `if (${fieldText}.invoke == nullptr) { ${fieldText} = ${snapshot}; } }`
    )
    return false
  }
}

const functionConstructorArgumentTexts = (
  ctx: EmitContext,
  arguments_: readonly IrOperand[],
  internalMethod: 'call' | 'construct'
): readonly string[] =>
  arguments_.map((argument) => {
    if (functionConstructorArgumentKindOf(argument.representation) === null) {
      throw createCppEmitBlockedError(
        `call-abi:function-constructor:${internalMethod}`,
        'Function construction requires string or dynamic source arguments'
      )
    }
    return `gea::Eval::functionArgument(${operandText(ctx, argument)})`
  })

/**
 * A `push` onto a char-code buffer (`char-code-buffers.ts`): the cell is the string being built, so each
 * pushed code unit is appended to it, in order, exactly as `fromCharCode` would spell it.
 */
const emitCharCodeBufferPush = (ctx: EmitContext, lines: string[], operation: CallOperation): boolean => {
  const cell = ctx.charCodeBuffers.pushCallees.get(operation.callee.value)
  const packed = operation.arguments[0]
  if (cell === undefined || packed === undefined) return false
  const buffer = cellValueText(bindingReference(ctx, cell, 'a char-code buffer push'))
  const withheld = ctx.pendingPacks.get(packed.value)
  if (withheld)
    for (const element of withheld.elements) lines.push(`gea::host::StringConstructor::appendCharCodeTo(${buffer}, ${element});`)
  else lines.push(`gea::host::StringConstructor::appendCharCodesTo(${buffer}, ${operandText(ctx, packed)});`)
  return true
}

export const emitCall = (ctx: EmitContext, lines: string[], operation: CallOperation): void => {
  // The array only one local loop reads: the loop walks the string instead
  // (`ir/lazy-splits.ts`, `emitGetIterator`).
  if (operation.result !== null && ctx.lazySplits.has(operation.result.id)) return
  const minMax = ctx.numericCalls.get(operation)
  if (minMax === 'min' || minMax === 'max') {
    // An integer result (`ir/integers.ts`) is the smaller or larger integer;
    // anything else is the host's own double answer, NaN and -0 included.
    const integer = operation.result !== null && isIntegerStorageValue(ctx, operation.result.id)
    const args = operation.arguments.map((argument) =>
      integer ? `static_cast<long long>(${operandText(ctx, argument)})` : `static_cast<double>(${operandText(ctx, argument)})`
    )
    const expression = integer ? `std::${minMax}<long long>(${args.join(', ')})` : `gea::host::Math::${minMax}Direct({${args.join(', ')}})`
    if (operation.result && !ctx.unreadValues.has(operation.result.id)) lines.push(`${defineValue(ctx, operation.result)} = ${expression};`)
    else lines.push(`${expression};`)
    return
  }
  const unary = ctx.numericCalls.get(operation)
  if (unary === 'abs' || unary === 'clz32') {
    const argument = operation.arguments[0]!
    const text = operandText(ctx, argument)
    const integerArgument = isIntegerStorageValue(ctx, argument.value)
    const integerResult = operation.result !== null && isIntegerStorageValue(ctx, operation.result.id)
    // `abs` of an integer argument is the integer one (`ir/integers.ts`);
    // of a float32 argument it is the float `fabs` -- exact, since |x| of a
    // float32 is a float32, and a core without a double FPU (ESP32-P4) does
    // not pay a soft-float widen per call; otherwise it is the double the
    // host computes, NaN and -0 included.
    // `clz32` is an integer whatever it is given, through ToUint32.
    const expression =
      unary === 'abs'
        ? integerResult && integerArgument
          ? `gea::integerAbs(static_cast<long long>(${text}))`
          : isFloatHeldOperand(ctx, argument)
            ? `std::fabs(static_cast<float>(${text}))`
            : `std::fabs(static_cast<double>(${text}))`
        : `gea::integerClz32(${
            integerArgument
              ? `static_cast<std::uint32_t>(static_cast<long long>(${text}))`
              : isFloatHeldOperand(ctx, argument)
                ? // ToUint32 and ToInt32 share their low 32 bits; the float path stays on the FPU.
                  `static_cast<std::uint32_t>(gea::toDeclaredInteger<std::int32_t>(static_cast<float>(${text})))`
                : `gea::toUint32(${text})`
          })`
    if (operation.result && !ctx.unreadValues.has(operation.result.id)) lines.push(`${defineValue(ctx, operation.result)} = ${expression};`)
    else lines.push(`${expression};`)
    return
  }
  if (ctx.numericCalls.get(operation) === 'imul') {
    const args = operation.arguments.map((argument) => {
      const text = operandText(ctx, argument)
      // A proven integer can still live in a double global/captured cell.
      // Convert through the exact signed carrier before taking its low bits:
      // casting a negative double directly to uint32_t is undefined in C++.
      return isIntegerStorageValue(ctx, argument.value)
        ? `static_cast<std::uint32_t>(static_cast<long long>(${text}))`
        : `gea::toUint32(${text})`
    })
    const expression = `gea::integerImul(${args.join(', ')})`
    if (operation.result && !ctx.unreadValues.has(operation.result.id)) lines.push(`${defineValue(ctx, operation.result)} = ${expression};`)
    else lines.push(`${expression};`)
    return
  }
  if (
    operation.result?.representation.kind === 'array-object' &&
    operation.callee.representation.kind === 'native-handle' &&
    operation.callee.representation.protocol === 'ArrayConstructor'
  ) {
    // Calling Array uses the same ArrayCreate and length validation as
    // constructing it. Even an unused result does not suppress validation.
    emitArrayConstruct(ctx, lines, operation, operation.result.representation)
    return
  }
  if (operation.result !== null && ctx.unreadValues.has(operation.result.id)) {
    emitCall(ctx, lines, { ...operation, result: null })
    return
  }
  if (emitCharCodeBufferPush(ctx, lines, operation)) return
  if (emitNullishInvocation(ctx, lines, operation)) return
  if (emitAbstractMissInvocation(ctx, lines, operation)) return
  if (operation.callee.representation.kind === 'native-handle' && operation.callee.representation.protocol === 'FunctionConstructor') {
    if (!ctx.deriver.dynamicFallback)
      throw createCppEmitBlockedError('call-abi:function-constructor', 'Function construction requires --dynamic-fallback')
    const args = functionConstructorArgumentTexts(ctx, operation.arguments, 'call')
    const expression = `gea::Eval::constructFunction({${args.join(', ')}})`
    if (operation.result) lines.push(`${defineValue(ctx, operation.result)} = ${expression};`)
    else lines.push(`${expression};`)
    return
  }
  const functionSourceText = ctx.functionSourceReads.get(operation.callee.value)
  if (functionSourceText) {
    const text = functionSourceText
    if (operation.result?.representation.kind === 'void') {
      lines.push(`${text};`)
      defineValueAlias(ctx, operation.result, '(void)0')
    } else if (operation.result) {
      const converted = alignedValueText(ctx, 'emit-callable.ts:794', { kind: 'string' }, operation.result.representation, text)
      if (converted === null)
        throw createCppEmitBlockedError(
          `conversion:string->${representationKey(operation.result.representation)}`,
          'Function.toString result has no string conversion'
        )
      lines.push(`${defineValue(ctx, operation.result)} = ${converted};`)
    }
    return
  }
  // Before every dispatch path below, because this one renders STATEMENTS
  // rather than an expression a single assignment consumes: `JSON.stringify`
  // serialized straight into the cell that receives it. See
  // `emit-json.ts`'s `jsonStringifyFillLines`.
  const jsonFill = jsonStringifyFillLines(ctx, operation)
  if (jsonFill !== null) {
    lines.push(...jsonFill)
    return
  }
  // Both host paths -- a host method reached through a receiver, and a host
  // handle used as the callee itself -- render a qualified C++ expression
  // rather than a call through a callable carrier (see `emit-host-invoke.ts`).
  const hostCall = hostCallText(ctx, operation)
  if (hostCall !== null) {
    // A member the host states is REALLY `void` -- `OscillatorNode.connect`'s
    // ambient declaration says `AudioDestinationNode` for the Web Audio
    // chaining convention, `gea::host::OscillatorNode::connect` is `void` --
    // is rendered as a bare statement regardless of `operation.result`: the
    // checker's ABI minted a result carrier from the declared type, and
    // assigning that carrier from a void C++ expression is what "no viable
    // overloaded '='" was, at the one place upstream that knows the real
    // signature (`HostSpellings.voidResults`, host-members.ts). Discarding
    // here is sound exactly when the discarded value is never read: if some
    // later operation still names `operation.result.id` as an operand, that
    // read throws `nameOfValue`'s own "read before it is defined" error
    // rather than silently compiling a wrong value -- fail closed, not fail
    // quiet.
    const read = ctx.hostMemberReads.get(operation.callee.value)
    const forcedVoid = read !== undefined && ctx.hosts.voidResults.has(`${read.protocol}.${read.member}`)
    if (!operation.result) {
      lines.push(`${hostCall};`)
      return
    }
    if (operation.result.representation.kind === 'void') {
      lines.push(`${hostCall};`)
      defineValueAlias(ctx, operation.result, '(void)0')
      return
    }
    if (forcedVoid) {
      lines.push(`${hostCall};`)
      return
    }
    // As with a host data member: what the host's C++ returns and what the
    // program holds are not always one carrier -- see `hostResultText`.
    const hostMember = read === undefined ? undefined : hostMemberOf(ctx.hosts.members, read.protocol, read.member)
    const dynamicHostResult = hostMember?.kind === 'method' && hostMember.result === 'dynamic'
    const spelling = dynamicHostResult ? { kind: 'path' as const, text: hostCall, result: 'dynamic' as const } : undefined
    lines.push(`${defineValue(ctx, operation.result)} = ${hostResultText(operation.result.representation, hostCall, spelling)};`)
    return
  }
  // A String/Array.prototype method read defers the same way a host member's
  // does (see `emit-prototype-invoke.ts`'s header) -- checked here, before the
  // generic callable-carrier dispatch below, for the identical reason: this
  // callee was never materialized as a real `CallableObject`.
  const prototypeCall = prototypeMethodCallText(ctx, operation)
  if (prototypeCall !== null) {
    const expression = typeof prototypeCall === 'string' ? prototypeCall : prototypeCall.expression
    const resultStorage = typeof prototypeCall === 'string' ? undefined : prototypeCall.resultStorage
    // A call that CHANGED a reactive array's contents ticks its revision cell,
    // so a list rendered from it updates. `push`/`splice`/`sort` mutate;
    // `slice`/`concat`/`map` build a new array and owe nothing.
    const read = ctx.prototypeMethodReads.get(operation.callee.value)
    const borrowed = read && exactBorrowedArrayReceiverOf(read, operation)
    const mutated = ctx.reactiveOrigins.get(borrowed?.value ?? operation.callee.value)
    const member = read?.member
    const ticks = mutated !== undefined && member !== undefined && mutatingArrayMembers.has(member)
    const change = ticks ? listChangeOf(ctx, mutated, member, operation.arguments) : null
    if (change) lines.push(change.begin)
    if (!operation.result) lines.push(`${expression};`)
    else if (operation.result.representation.kind === 'void') {
      lines.push(`${expression};`)
      defineValueAlias(ctx, operation.result, '(void)0')
    } else lines.push(`${defineValue(ctx, operation.result, resultStorage)} = ${expression};`)
    if (change) lines.push(change.notify)
    else if (ticks) lines.push(`${reactiveRevisionText(ctx, mutated)}.notify();`)
    return
  }
  if (emitUnionMethodCall(ctx, lines, operation)) return
  if (emitLazyArrowFieldCall(ctx, lines, operation)) return
  // `f?.(x)` proves its callee present and then calls it, so the operand's
  // declared type is the callable while the value flowing in is still the
  // `Optional<callable>` the plan gave the read -- the same carrier gap a
  // present receiver has, answered by the same helper. It is unwrapped here
  // rather than at the top of this function so a host or prototype call, which
  // returns above without ever loading a callable, does not emit a dereference
  // nothing reads.
  const calleeOperand = unwrapPresentValue(ctx, lines, operation.callee, 'call')
  const callee = calleeOperand.representation
  // A CHOICE of generic functions: the callee is the index of the member the
  // cell holds, and `operation.family` names the copy each member runs at
  // this call. Every arm is a direct call by name, padded to its own
  // convention -- the arguments were packed against none
  // (`ir/lower-invocation.ts`), exactly as a callable union's arms are.
  if (callee.kind === 'generic-function-set') {
    if (!operation.family)
      throw createCppEmitBlockedError('call-abi:generic-function-set', 'a call through a generic function set names no instantiated family')
    if (operation.receiver !== null)
      throw createCppEmitBlockedError(
        'call-abi:generic-function-set',
        'a generic function set call carries a receiver its members declare none of'
      )
    const family = operation.family
    const voidResult = operation.result?.representation.kind === 'void'
    const branches = callee.members.map((member, index) => {
      const target = family.find((entry) => entry.member === member)
      if (!target)
        throw createCppEmitBlockedError(
          'call-abi:generic-function-set',
          `generic function set member ${member} has no instantiated copy at this call`
        )
      const abi = ctx.abiOfCallable(target.functionId)
      if (!abi || abi.receiver !== null || abi.restFrom !== null) {
        throw createCppEmitBlockedError(
          'call-abi:generic-function-set',
          `generic function set member ${member} needs a fixed, receiver-free calling convention`
        )
      }
      const args = receivableArguments(abi, operation.arguments).map((argument, position) => argumentText(ctx, abi, position, argument))
      const invocation = `${cppBodyName(target.functionId)}(${paddedArguments(abi, args, 'generic set call').join(', ')})`
      let body = `${invocation}; return;`
      if (operation.result && !voidResult) {
        const source = abi.result.kind === 'void' ? { kind: 'undefined' as const } : abi.result
        const text = abi.result.kind === 'void' ? cppUndefinedValue : invocation
        const converted = alignedValueText(ctx, 'emit-callable.ts:909', source, operation.result.representation, text)
        if (converted === null) {
          throw createCppEmitBlockedError(
            `conversion:${representationKey(abi.result)}->${representationKey(operation.result.representation)}`,
            `generic function set member ${member} returns ${representationKey(abi.result)}, which cannot fill ${representationKey(operation.result.representation)}`
          )
        }
        body = `${abi.result.kind === 'void' ? `${invocation}; ` : ''}return ${converted};`
      }
      return `case ${index}: { ${body} }`
    })
    const resultType = !operation.result || voidResult ? 'void' : cppTypeOf(operation.result.representation)
    const invocation =
      `[&]() -> ${resultType} { switch (${operandText(ctx, calleeOperand)}) { ${branches.join(' ')} ` +
      `default: gea::detail::refuseTaggedUnionArmMismatch("a generic function set tag naming no member"); } }()`
    if (!operation.result) lines.push(`${invocation};`)
    else if (voidResult) {
      lines.push(`${invocation};`)
      defineValueAlias(ctx, operation.result, '(void)0')
    } else lines.push(`${defineValue(ctx, operation.result)} = ${invocation};`)
    return
  }
  // A sum of native callables keeps each frame intact. Dispatching on its
  // tag invokes that frame directly; boxing the sum would erase information
  // already present in every arm. Rest/receiver frames need their own packing
  // and are deliberately refused until that per-arm operation is installed.
  if (callee.kind === 'tagged-union') {
    if (operation.receiver !== null || callee.arms.length === 0) {
      throw createCppEmitBlockedError('call-abi:tagged-union-call', 'a native callable union needs nonempty, receiver-free alternatives')
    }
    const voidResult = operation.result?.representation.kind === 'void'
    const branches = callee.arms.map((arm, index) => {
      const selected = `gea_union_callee.get<${index}>()`
      if (arm.value.kind === 'null' || arm.value.kind === 'undefined' || arm.value.kind === 'void') {
        const { arguments: evaluate, invocation } = nullishInvocationText(ctx, operation, arm.value.kind)
        const body = `${evaluate.join(' ')} return ${invocation};`
        return index === callee.arms.length - 1 ? body : `if (gea_union_callee.is<${index}>()) { ${body} }`
      }
      // A bare `Function` arm genuinely has no static frame. Keep that arm's
      // dynamic invocation local to the union branch while fixed native arms
      // retain their direct convention. Middleware selection is the
      // representative shape: `Function | Next`, narrowed present before the
      // call. Boxing the whole sum would erase Next's known ABI; refusing the
      // dynamic arm would reject a call the runtime already knows how to make.
      if (arm.value.kind === 'dynamic') {
        const boxed = operation.arguments.map((argument) => alignedText(ctx, arm.value, argument, 'boxed-arm'))
        const logical = genericNativeLogicalReceiverOf(operation)
        const invocation = logical
          ? `${selected}.callWithReceiver(${operationNativeCallReceiverText(ctx, operation, logical.representation, operandText(ctx, logical))}, {${boxed.join(', ')}})`
          : `${selected}.callAsFunction({${boxed.join(', ')}})`
        let body = `${invocation}; return;`
        if (operation.result && !voidResult) {
          const held = operation.result.representation
          const converted =
            held.kind === 'dynamic' ? invocation : alignedValueText(ctx, 'emit-callable.ts:954', arm.value, held, invocation)
          if (converted === null) {
            throw createCppEmitBlockedError(
              `conversion:${representationKey(arm.value)}->${representationKey(held)}`,
              `a dynamic callable-union arm's result is read as ${representationKey(held)}, and no installed load performs that conversion`
            )
          }
          body = `return ${converted};`
        }
        return index === callee.arms.length - 1 ? body : `if (gea_union_callee.is<${index}>()) { ${body} }`
      }
      const abi = arm.value.kind === 'function-and-constructor' ? arm.value.call : callableObjectAbi(arm.value)
      if (!abi || abi.receiver !== null || abi.restFrom !== null) {
        throw createCppEmitBlockedError(
          'call-abi:tagged-union-call',
          `native callable union arm ${index} carries "${representationKey(arm.value)}"; it needs a fixed, receiver-free calling convention`
        )
      }
      const args = receivableArguments(abi, operation.arguments).map((argument, position) => argumentText(ctx, abi, position, argument))
      const logical = genericNativeLogicalReceiverOf(operation)
      const padded = paddedArguments(abi, args, 'union call')
      const invocation = logical
        ? `${selected}.callWithReceiver(${[operationNativeCallReceiverText(ctx, operation, logical.representation, operandText(ctx, logical)), ...padded].join(', ')})`
        : `${selected}.call(${padded.join(', ')})`
      let body = `${invocation}; return;`
      if (operation.result && !voidResult) {
        const source = abi.result.kind === 'void' ? { kind: 'undefined' as const } : abi.result
        const text = abi.result.kind === 'void' ? cppUndefinedValue : invocation
        const converted = alignedValueText(ctx, 'emit-callable.ts:975', source, operation.result.representation, text)
        if (converted === null)
          throw createCppEmitBlockedError(
            `conversion:${representationKey(source)}->${representationKey(operation.result.representation)}`,
            'a native callable union result has no installed conversion'
          )
        body = `${abi.result.kind === 'void' ? `${invocation}; ` : ''}return ${converted};`
      }
      return index === callee.arms.length - 1 ? body : `if (gea_union_callee.is<${index}>()) { ${body} }`
    })
    const resultType = !operation.result || voidResult ? 'void' : cppTypeOf(operation.result.representation)
    const invocation = `[&]() -> ${resultType} { const auto& gea_union_callee = ${operandText(ctx, calleeOperand)}; ${branches.join(' ')} }()`
    if (!operation.result) lines.push(`${invocation};`)
    else if (voidResult) {
      lines.push(`${invocation};`)
      defineValueAlias(ctx, operation.result, '(void)0')
    } else lines.push(`${defineValue(ctx, operation.result)} = ${invocation};`)
    return
  }
  // A callee the program never gave a type: `const fn: any = handlers[i];
  // fn(event)`. There is no convention to build a frame against, so the
  // arguments cross as boxes and the callable's own declared parameters are
  // recovered by the thunk `gea::Value::box` recorded
  // (`gea::Value::callAsFunction`, gea_runtime.h). Rendered before the
  // callable-carrier dispatch below for the same reason the host paths are:
  // this callee was never materialised as a `CallableObject` the emitter can
  // see the ABI of.
  if (callee.kind === 'dynamic') {
    // The dynamic call adapter transports this separately from positional
    // arguments; the actual callable decides whether its ABI consumes it.
    const frameValue = dynamicCallValue(callee)
    const boxed = operation.arguments.map((argument) => alignedText(ctx, frameValue, argument, 'boxed-callee'))
    const receiver = operation.receiver
      ? operationNativeCallReceiverText(ctx, operation, operation.receiver.representation, operandText(ctx, operation.receiver))
      : 'gea::NativeCallReceiver::undefined()'
    const text = `${operandText(ctx, calleeOperand)}.callWithReceiver(${receiver}, {${boxed.join(', ')}})`
    if (!operation.result) {
      lines.push(`${text};`)
      return
    }
    if (operation.result.representation.kind === 'void') {
      lines.push(`${text};`)
      defineValueAlias(ctx, operation.result, '(void)0')
      return
    }
    // The call answers a box; what the program holds may be narrower -- `const
    // ok: boolean = fn()` is the checker's answer to a call whose callee is
    // `any`, and the box has to be read back into it.
    const held = operation.result.representation
    const converted = held.kind === 'dynamic' ? text : alignedValueText(ctx, 'emit-callable.ts:1017', frameValue, held, text)
    if (converted === null) {
      throw createCppEmitBlockedError(
        `conversion:${representationKey(frameValue)}->${representationKey(held)}`,
        `a dynamic call's result is read as ${representationKey(held)}, and no installed load performs that conversion`
      )
    }
    lines.push(`${defineValue(ctx, operation.result)} = ${converted};`)
    return
  }
  if (
    callee.kind !== 'function' &&
    callee.kind !== 'function-value-dispatch' &&
    callee.kind !== 'function-family' &&
    callee.kind !== 'function-and-constructor'
  ) {
    throw createCppEmitBlockedError(
      `call-abi:no-invoke-path:${callee.kind}`,
      `a callee carried as "${callee.kind}" has no invoke path; this emitter calls only through a callable carrier`
    )
  }
  // The convention a *call* site selects, which for a value that is also a
  // constructor is its `[[Call]]` half and never its `[[Construct]]` one.
  const abi = callee.kind === 'function-and-constructor' ? callee.call : callee.abi
  const direct = calleeOperand.value === operation.callee.value ? ctx.directCallees.get(operation.callee.value) : undefined
  // A direct call's C++ target IS the concrete body, whose declared parameter
  // carriers can be narrower than the semantic ABI at the read that reached
  // it -- the same erasure the RESULT conversion below already reconciles
  // through `ctx.directCalleeAbis` (see the comment at its use, further down).
  // Argument conversion has to go through that identical physical ABI: a
  // generic method's one C++ body declares a concrete carrier (e.g.
  // `Optional<Ref<TypedArray<uint8_t>>>` for a `ReadableStream<Uint8Array>`
  // method) while the semantic read that named it can still carry the wider
  // erased carrier (`gea::Value`) of the unspecialized declaration. Building
  // arguments from the semantic `abi` in that case hands the physical body a
  // `gea::Value` for a slot it never declared, with no conversion rendered.
  //
  // WHETHER A RECEIVER TRAVELS is the one thing that stays on the semantic
  // `abi`, because that is a fact about the CALL -- a method's convention
  // states a receiver its receiver-less view does not, and reading that off the
  // physical ABI dropped the receiver of an interface-typed call whose direct
  // callee was a class method, sliding the first real argument into the
  // receiver's place (`test/runtime/direct-interface-method-receiver.ts`).
  //
  // ARITY AND THE RECEIVER'S CARRIER do NOT. They used to, and that was only
  // ever true while every body a direct bind could name repeated its
  // declaration's parameter list. An OVERRIDE need not: method parameters are
  // bivariant, so `ServerResponse.write(chunk: string | Uint8Array)` overrides
  // `Writable.write(chunk: unknown, encoding?: unknown, callback?: unknown)`,
  // and a call reaching that body through `(outgoing as Writable).write(value)`
  // built the base's three-argument list -- padded with `undefined`, with the
  // argument boxed into the base's `unknown` slot -- around the override's
  // one-parameter body, and passed it a `Ref<Writable>` for a
  // `const Ref<ServerResponse>&`. An HTTP adapter writing a response body
  // does exactly that (`test/runtime/virtual-call-through-a-base-whose-override-narrows-unknown.ts`).
  // The surplus arguments are not lost: 10.2.1 binds only the parameters the
  // body declares and discards the rest, which is what dropping them here
  // spells.
  const directAbi = direct === undefined ? abi : (ctx.directCalleeAbis.get(operation.callee.value) ?? abi)
  // The frame the PHYSICAL call fills: the body's parameter list, under the
  // call's own answer to whether a receiver occupies the first formal.
  const physicalFrame: CallableAbi =
    directAbi === abi ? abi : { ...directAbi, receiver: abi.receiver === null ? null : (directAbi.receiver ?? abi.receiver) }
  // A physical receiver is supplied by this call, never recovered from the
  // object used for an earlier property read. Receiverless method values use
  // the logical-this entry below, including undefined on a detached call.
  const declaredReceiverOperand = operation.receiver
  // The receiver is the first physical argument when the convention declares
  // one, and it must be present exactly when it does: a call that passes a
  // receiver to a convention with none, or omits one where the convention
  // expects it, is a frame mismatch and not something to paper over. A direct
  // class method's receiver is part of that convention.
  if ((abi.receiver === null) !== (declaredReceiverOperand === null)) {
    const propertyOrigin = ctx.propertyReadOrigins.get(operation.callee.value)
    const originText =
      propertyOrigin === undefined
        ? 'no property-read origin'
        : `property-read origin ${representationKey(propertyOrigin.receiver.representation)}.${ctx.staticKeyTexts.get(propertyOrigin.key.value) ?? '<computed>'}`
    throw createCppEmitBlockedError(
      'call-abi:receiver-mismatch',
      declaredReceiverOperand
        ? 'passes a receiver to a callee whose convention declares none'
        : `omits the receiver its callee's convention declares (callee ${operation.callee.value} is ${representationKey(callee)}; ${originText})`
    )
  }
  // A host's own free function is called as a function, not through a
  // callable carrier: the read that reached it rendered nothing and recorded
  // the host's spelling instead (`emit-bindings.ts`), because there is no
  // object of that name to load. Asked for as an operand it refuses, which is
  // why the callee text is only taken on the carrier path.
  const hostFunction = ctx.hostFunctionReads.get(operation.callee.value)
  // A host's parameter that the program may omit is declared with a C++
  // default, which is filled in at the call site and not by passing an
  // absence. So a host call with a trailing run of optional arguments is
  // emitted once per arity rather than handed a `gea::Optional` the host's
  // `double` cannot accept -- see `emit-host-arity.ts`.
  if (hostFunction !== undefined) {
    // A host that answers in a `gea::Value` hands the crossing back a carrier
    // to REBUILD, and a `native-record-ref` names its layout by shape instead
    // of carrying it (`representation/model.ts`) -- so the materializer, which
    // reads fields off the representation it is given, saw no fields and fell
    // back to asking the box to already hold that exact struct. It never does:
    // `Reflect.getOwnPropertyDescriptor` returns an object the RUNTIME built.
    // The two are physically one C++ type (`obligations-graph.ts` says so
    // where it skips the conversion entirely), so this resolves the shape
    // through the deriver at the one boundary that needs the fields, rather
    // than threading a deriver through every unbox in the backend.
    const resolvedRecordRefs = (representation: Representation): Representation => {
      if (representation.kind === 'optional') {
        const payload = resolvedRecordRefs(representation.payload)
        return payload === representation.payload ? representation : { ...representation, payload }
      }
      if (representation.kind !== 'native-record-ref' || representation.native !== null) return representation
      const derived = ctx.deriver.layoutOf(representation.shapeId as StructuralTypeId)
      return derived.kind === 'record' ? derived : representation
    }
    const reflection = nativeReflectCallText(ctx, operation, hostFunction.kind === 'path' ? hostFunction.text : hostFunction.emit)
    if (reflection !== null) {
      lines.push(operation.result ? `${defineValue(ctx, operation.result)} = ${reflection};` : `${reflection};`)
      return
    }
    // Host overloads consume the actual native value. Do not mint a larger
    // union just to dispatch it immediately: that instantiates unreachable
    // host overloads, and an optional wrapper can disagree with the actual
    // arity. Retain real conversions (e.g. callback ABI adaptation); only a
    // widening into an identical payload is unnecessary at this boundary.
    const slotOf = (position: number, fallback: Representation): Representation =>
      (abi.restFrom !== null && position >= abi.restFrom ? undefined : abi.parameters[position]?.value) ?? fallback
    const passed = [
      ...(operation.receiver
        ? [{ text: receiverArgumentText(ctx, abi, operation.receiver), representation: abi.receiver ?? operation.receiver.representation }]
        : []),
      ...receivableArguments(abi, operation.arguments).map((argument, position) => {
        const checked = operation.checkedNativeArguments?.carriers.find(({ ordinal }) => ordinal === position)
        if (checked) {
          const value = operandText(ctx, argument)
          const text = checked.validator ? `${checked.validator}<${checked.native}>(${value})` : value
          return { text, representation: argument.representation, required: true }
        }
        if (hostFunction.arguments === 'dynamic')
          return {
            text: boxedValueText(ctx, argument, 'dynamic host argument'),
            representation: { kind: 'dynamic', reason: 'declared-any-never-narrowed' } as Representation
          }
        const slot = slotOf(position, argument.representation)
        const preserve = hostPayloadIdentity(argument.representation, slot)
        return {
          text: preserve ? operandText(ctx, argument) : argumentText(ctx, abi, position, argument),
          representation: preserve ? argument.representation : slot
        }
      })
    ]
    const optionals = trailingOptionalCount(passed)
    const voidResult = operation.result?.representation.kind === 'void'
    lines.push(
      ...hostArityCallLines({
        spelling:
          hostFunction.kind === 'path' && ctx.hosts.nativeArrayFunctions?.has(hostFunction.text)
            ? withArrayArguments(hostFunction, 'native')
            : hostFunction.kind === 'path' && ctx.hosts.arraySnapshotFunctions?.has(hostFunction.text)
              ? withArrayArguments(hostFunction, 'snapshot')
              : hostFunction,
        fixed: passed.slice(0, passed.length - optionals),
        optionals: passed.slice(passed.length - optionals),
        result:
          operation.result && !voidResult
            ? {
                name: defineValue(ctx, operation.result),
                representation:
                  hostFunction.result === 'dynamic' ? resolvedRecordRefs(operation.result.representation) : operation.result.representation
              }
            : null
      })
    )
    if (operation.result && voidResult) defineValueAlias(ctx, operation.result, '(void)0')
    return
  }
  const args = [
    ...(declaredReceiverOperand ? [receiverArgumentText(ctx, physicalFrame, declaredReceiverOperand)] : []),
    ...((direct === undefined || directAbi === abi ? null : restPackedArguments(ctx, abi, directAbi, operation)) ??
      receivableArguments(physicalFrame, operation.arguments).map((argument, position) => argumentText(ctx, directAbi, position, argument)))
  ]
  // A callee whose environment is `nullptr` is called by name. The carrier is
  // still built wherever the program stores one -- this only decides how THIS
  // call reaches the body, and an unread `CallableObject` the C++ compiler then
  // drops costs nothing. Guarded on the operand being the callee itself: `f?.()`
  // unwraps an `Optional` first, and what was proved present is a different
  // value from the one the record was keyed by.
  // A method the program overrides is reached through the OBJECT, not by name:
  // `virtual-methods.ts` put a dispatch member on the family's root struct, and
  // the receiver -- always the first padded argument, since a method's
  // convention states one -- selects the implementation. Binding the body the
  // member lookup found instead would run the base's for every instance of a
  // subclass, which compiles and links and is silently wrong.
  const dispatched = calleeOperand.value === operation.callee.value ? ctx.virtualCallees.get(operation.callee.value) : undefined
  if (dispatched !== undefined) ctx.virtualCalleesUsed.add(operation.callee.value)
  const padded = paddedArguments(physicalFrame, args, 'call')
  // The callable value is typed at the access site, but the C++ virtual member
  // is declared with the family root's reconciled ABI. Convert the receiver
  // and arguments into that ABI before invoking the member; using `args`
  // directly is only valid when every override repeats the root signature.
  const virtualReceiver = operation.receiver
  if (dispatched !== undefined && !virtualReceiver) {
    throw createCppEmitBlockedError('call-abi:receiver-mismatch', 'a virtual member call has no receiver to dispatch on')
  }
  const virtualArgs =
    dispatched === undefined || !virtualReceiver
      ? []
      : [
          receiverArgumentText(ctx, dispatched.abi, virtualReceiver),
          ...receivableArguments(dispatched.abi, operation.arguments).map((argument, position) =>
            argumentText(ctx, dispatched.abi, position, argument)
          )
        ]
  const virtualPadded = dispatched === undefined ? [] : paddedArguments(dispatched.abi, virtualArgs, 'virtual call')
  const memberRead = ctx.propertyReadOrigins.get(operation.callee.value)
  const memberKey = memberRead === undefined ? undefined : ctx.staticKeyTexts.get(memberRead.key.value)
  const memberSlot =
    memberRead === undefined || memberKey === undefined || calleeOperand.value !== operation.callee.value
      ? undefined
      : callableMemberSlot(memberRead.receiver.representation, memberKey)
  const candidate = memberSlot === undefined ? undefined : ctx.callableMemberCandidates.get(memberSlot)
  const alternate = memberSlot === undefined ? undefined : ctx.callableMemberCandidates.get(callableMemberAlternateSlot(memberSlot))

  const stableCandidate = environmentFreeEntry(
    ctx.stableBorrowEntries.get(direct ?? (candidate === undefined ? '' : cppBodyName(candidate)))
  )
  const { potentiallyMovingArguments, stableActuals } = borrowEvidenceOf(ctx, operation)
  // A narrowed integer formal is spelled alike by both entries only for a call
  // that names the body; a carrier adapter passes the unnarrowed ABI.
  const stableCopies =
    stableCandidate === undefined || (direct === undefined && stableCandidate.narrowedNumericAbi)
      ? null
      : stableBorrowEntryCopies(stableCandidate, operation.arguments, stableActuals, potentiallyMovingArguments)
  const stableEntry = stableCopies === null ? undefined : stableCandidate
  const stableArguments = copiedBorrowArguments(padded, declaredReceiverOperand ? 1 : 0, stableEntry, stableCopies)
  // A candidate's borrowed entry for this call, when it has one: the stable
  // entry its arguments are accepted by, or its borrowable body.
  const borrowedEntryOf = (target: FunctionId): string | undefined => {
    const stable = environmentFreeEntry(ctx.stableBorrowEntries.get(cppBodyName(target)))
    if (
      stable !== undefined &&
      !stable.narrowedNumericAbi &&
      stableBorrowEntryAccepts(stable, operation.arguments, stableActuals, potentiallyMovingArguments)
    )
      return stable.name
    return ctx.borrowableMemberBodies.has(target) ? cppBodyName(target) : undefined
  }
  const twoCandidates = candidate !== undefined && alternate !== undefined && direct === undefined
  const firstEntry = twoCandidates ? borrowedEntryOf(candidate) : undefined
  const alternateEntry = twoCandidates ? borrowedEntryOf(alternate) : undefined
  // Only the alternate can be entered borrowed (one platform implementation owns its `source`, the other reads it): guarding the
  // first-stored one alone missed on every call under Node and sent each key string through the owning thunk.
  const alternateOnly = twoCandidates && firstEntry === undefined && alternateEntry !== undefined
  // A callee that is the caller's own parameter, constant or private cell sits in a slot no callee can
  // write (`stableBorrowActualsOf`); so does a callee materialized into a frame local of its own (an
  // owned SSA temporary with a declaration, not a deferred expression naming a field or cell). The
  // environment retain `CallableObject::call` makes is there for a callback that overwrites the
  // field it was reached through, and guards against nothing in either case.
  const stableCallee =
    calleeOperand.value === operation.callee.value &&
    (ctx.stableBorrowActuals.has(operation.callee.value) ||
      (ctx.ownedValues.has(operation.callee.value) && !ctx.deferredTexts.has(operation.callee.value)))
  const flowKnown =
    candidate === undefined && direct === undefined && dispatched === undefined && calleeOperand.value === operation.callee.value
      ? flowKnownText(ctx, operation.callee)
      : null
  const flowEntry = flowKnown === null ? undefined : flowClosureEntryOf(ctx, operation.callee)
  const flowCopies =
    flowEntry === undefined ? null : stableBorrowEntryCopies(flowEntry, operation.arguments, stableActuals, potentiallyMovingArguments)
  const flowBorrowed = flowCopies === null ? undefined : flowEntry
  const flowArguments = copiedBorrowArguments(padded, declaredReceiverOperand ? 1 : 0, flowBorrowed, flowCopies)
  const candidateEntersStableEntry =
    candidate !== undefined &&
    !(firstEntry !== undefined && alternate !== undefined && alternateEntry !== undefined) &&
    !alternateOnly &&
    stableEntry !== undefined
  const callMember =
    candidate === undefined
      ? flowKnown !== null
        ? flowBorrowed !== undefined
          ? `${stableCallee ? 'callStableKnownBorrowedEnvironment' : 'callKnownBorrowedEnvironment'}<${flowKnown}, &${flowBorrowed.name}>`
          : `${stableCallee ? 'callStableKnown' : 'callKnown'}<${flowKnown}>`
        : stableCallee
          ? 'callStable'
          : 'call'
      : firstEntry !== undefined && alternate !== undefined && alternateEntry !== undefined
        ? `callKnownBorrowedEither<&${cppThunkName(candidate)}, &${firstEntry}, &${cppThunkName(alternate)}, &${alternateEntry}>`
        : alternateOnly
          ? `callKnownBorrowed<&${cppThunkName(alternate)}, &${alternateEntry}>`
          : stableEntry !== undefined
            ? `callKnownBorrowed<&${cppThunkName(candidate)}, &${stableEntry.name}>`
            : ctx.borrowableMemberBodies.has(candidate)
              ? `callKnownBorrowed<&${cppThunkName(candidate)}, &${cppBodyName(candidate)}>`
              : `callKnown<&${cppThunkName(candidate)}>`

  // The run-time half of `CallOperation.builtinShadowGuard`: the rewrite
  // bypassed `[[Get]]` of `call`/`apply` on the strength of every possibly
  // shadowing write going through a boxed target, and whether one reached
  // THIS Function object is read off its own-property table here, the way
  // `guardedBindLines` does for `bind`. A shadowed builtin is refused by name
  // rather than forwarded: the program's own `call` would be the thing to
  // run, and this frame is the callee's, not `.call`'s.
  if (operation.builtinShadowGuard !== undefined) {
    lines.push(
      `if (!gea::callableBuiltinIsIntrinsic(${operandText(ctx, calleeOperand)}, gea::PropertyKey::string(${cppStringLiteral(operation.builtinShadowGuard)}))) ` +
        `gea::host::throwRuntimeError("TypeError", ${cppStringLiteral(`an own "${operation.builtinShadowGuard}" written onto a natively carried callable is not rendered by this backend`)});`
    )
  }
  const logicalThis = genericNativeLogicalReceiverOf(operation)
  // `CallOperation.ownShadowGuard`: an instance that does not own the method key
  // runs the prototype body, which this call names directly; the method-value
  // read (rendered inline when deferred) and its adapter are then never built.
  // A null receiver takes the ordinary path, which raises the language's error.
  // The receiver argument is rendered once, as the parameter of an immediately
  // invoked lambda, because a deferred operand may be spelled at one use only.
  const guard = operation.ownShadowGuard
  const guardable =
    guard !== undefined &&
    operation.receiver?.representation.kind === 'class-ref' &&
    dispatched === undefined &&
    direct === undefined &&
    candidate === undefined &&
    abi.receiver !== null &&
    padded.length > 0 &&
    operation.builtinShadowGuard === undefined &&
    calleeOperand.value === operation.callee.value
  const guardedInvocation = (): string => {
    const [receiverArgument, ...rest] = padded
    const self = 'gea_guard_receiver'
    const receiverType = cppTypeOf(abi.receiver!)
    // The receiver is taken by reference and handed to the prototype body as
    // its direct call would hand it (a body that borrows its receiver gets no
    // retain at all), where a by-value parameter copied it on every call of a
    // guarded method -- every Vector3 call, once a dynamic write may shadow
    // its methods. The body's borrowed entry is used when it admits these
    // arguments, exactly as a direct call admits it. Only the shadowed path,
    // which calls through the own property, takes a handle of its own.
    // A typed (non-generic) parameter: a generic lambda would make every
    // member template the callee names a dependent name needing `template`.
    const borrowed = environmentFreeEntry(ctx.stableBorrowEntries.get(cppBodyName(guard!.functionId)))
    const borrowedCopies =
      borrowed === undefined ? null : stableBorrowEntryCopies(borrowed, operation.arguments, stableActuals, potentiallyMovingArguments)
    const body =
      borrowed !== undefined && borrowedCopies !== null
        ? `${borrowed.name}(${copiedBorrowArguments([self, ...rest], 1, borrowed, borrowedCopies).join(', ')})`
        : `${cppBodyName(guard!.functionId)}(${[self, ...rest].join(', ')})`
    return (
      `[&](const ${receiverType}& ${self}) -> decltype(auto) { return (static_cast<bool>(${self}) && !${self}->${cppRecordFieldPresenceName(guard!.key)}) ` +
      `? ${body} : ${operandText(ctx, calleeOperand)}.${callMember}(${[`${receiverType}(${self})`, ...rest].join(', ')}); }(${receiverArgument})`
    )
  }
  // A logical receiver that is a value this frame already holds (not withheld
  // as an expression) can be built inside the callee's dispatch, only for a
  // target that reads it (`CallableObject::callWithLazyReceiver`).
  // Not inside a C++ coroutine (a generator or an async body): the clang-cl LTO
  // jump threading (VS 18 toolchain) crashed on a coroutine resume function holding the builder
  // lambda (instance-culling's generator), and a coroutine frame gains nothing here.
  const lazyLogicalReceiver = (logical: IrOperand): boolean =>
    !ctx.generatorBody &&
    !ctx.asyncCoroutineBody &&
    !isDeferredValue(ctx, logical.value) &&
    calleeOperand.value === operation.callee.value &&
    isCallableObject(calleeOperand.representation)
  // `CallOperation.expandoShadowGuard`: a write through a dynamic receiver may
  // have installed an own function over this method, and such a shadow lives
  // in the instance's expando table rather than in a slot. The call runs as
  // resolved unless the instance has a table holding the key; the receiver
  // and the converted arguments are the lambda's arguments, so each is
  // evaluated once whichever path runs.
  const shadowGuard = operation.expandoShadowGuard
  const shadowedInvocation = (
    receiverText: string,
    argumentTexts: readonly string[],
    normal: (self: string, args: readonly string[]) => string,
    // The convention the arguments were converted to. A virtual call converts
    // them to the slot's own, which a family widens past the resolved
    // method's (`removeListener(event: string)` under a base taking
    // `string | symbol`), and the shadow is handed those same arguments.
    // Direct calls also use the body's actual result. An optional chain
    // adds undefined to the expression, outside this guarded invocation.
    convention: CallableAbi = physicalFrame
  ): string => {
    const held = convention
    if (shadowGuard === undefined || held.receiver === null)
      throw createCppEmitBlockedError(
        'call-abi:expando-shadow',
        'a call a dynamic write may shadow has no receiver-taking method convention'
      )
    const self = 'gea_shadow_receiver'
    const names = argumentTexts.map((_, index) => `gea_shadow_argument_${index}`)
    const forwarded = names.map((name) => `std::forward<decltype(${name})>(${name})`)
    const shadow = cppTypeOf({ kind: 'function-value-dispatch', abi: { ...held, receiver: null } })
    const shadowCall = `gea_shadow_callable.callWithReceiver(${['gea::NativeCallReceiver::object(' + self + ')', ...forwarded].join(', ')})`
    // The normal path answers by value. A borrowed entry returning its own
    // receiver or argument (`return this`) answers a reference to its
    // parameter, and a super or base call binds that parameter to a converted
    // temporary that dies with this return statement: a reference handed out
    // of the lambda dangled before the caller copied it.
    return (
      `[&](const auto& ${self}${names.map((name) => `, auto&& ${name}`).join('')}) { ` +
      `auto gea_shadow_normal = [&]() { return ${normal(self, forwarded)}; }; ` +
      'using gea_shadow_result = std::remove_cvref_t<decltype(gea_shadow_normal())>; ' +
      `if (gea::detail::nativeExpandoPresent(${self})) [[unlikely]] { ` +
      `if (const auto gea_shadow = gea::detail::nativeExpandoOwnValue(${self}, ${cppStringLiteral(shadowGuard.key)})) { ` +
      `auto gea_shadow_callable = gea::detail::DynamicCarrier<${shadow}>::in(*gea_shadow, 0); ` +
      `if constexpr (std::is_void_v<gea_shadow_result>) { ${shadowCall}; return; } else return static_cast<gea_shadow_result>(${shadowCall}); } } ` +
      `return gea_shadow_normal(); }(${[receiverText, ...argumentTexts].join(', ')})`
    )
  }
  const genericArguments = candidateEntersStableEntry ? stableArguments : flowBorrowed !== undefined ? flowArguments : padded
  if (shadowGuard !== undefined && ((dispatched === undefined && direct === undefined && abi.receiver === null) || guardable))
    throw createCppEmitBlockedError('call-abi:expando-shadow', 'a call a dynamic write may shadow is spelled without its receiver')
  const invocation =
    dispatched !== undefined
      ? shadowGuard !== undefined
        ? shadowedInvocation(
            virtualPadded[0]!,
            virtualPadded.slice(1),
            (self, args) => `${self}->${dispatched.member}(${args.join(', ')})`,
            dispatched.abi
          )
        : `${virtualPadded[0]}->${dispatched.member}(${virtualPadded.slice(1).join(', ')})`
      : direct !== undefined
        ? shadowGuard !== undefined
          ? shadowedInvocation(
              stableArguments[0]!,
              stableArguments.slice(1),
              (self, args) => `${stableEntry?.name ?? direct}(${[self, ...args].join(', ')})`
            )
          : `${stableEntry?.name ?? direct}(${stableArguments.join(', ')})`
        : abi.receiver === null && logicalThis !== null
          ? lazyLogicalReceiver(logicalThis)
            ? `${operandText(ctx, calleeOperand)}.callWithLazyReceiver(${[`[&]() -> gea::NativeCallReceiver { return ${operationNativeCallReceiverText(ctx, operation, logicalThis.representation, operandText(ctx, logicalThis))}; }`, ...padded].join(', ')})`
            : `${operandText(ctx, calleeOperand)}.callWithReceiver(${[operationNativeCallReceiverText(ctx, operation, logicalThis.representation, operandText(ctx, logicalThis)), ...padded].join(', ')})`
          : guardable
            ? guardedInvocation()
            : shadowGuard !== undefined
              ? shadowedInvocation(
                  genericArguments[0]!,
                  genericArguments.slice(1),
                  (self, args) => `${operandText(ctx, calleeOperand)}.${callMember}(${[self, ...args].join(', ')})`
                )
              : `${operandText(ctx, calleeOperand)}.${callMember}(${genericArguments.join(', ')})`
  // A result the integer census narrowed from the candidate body's returns is
  // checked where it lands, on every path the call can take: the guard above
  // may miss and run whatever callable the member holds.
  const checkedLimit = operation.result === null ? undefined : ctx.integerCallChecks.get(operation.result.id)
  const checked = (text: string): string =>
    checkedLimit === undefined ? text : `gea::requireIntegralCallResult(${text}, ${checkedLimit}LL)`
  if (!operation.result) {
    lines.push(`${invocation};`)
    return
  }
  // A call whose expression is explicitly converted to `void` still runs the
  // callee, but there is no C++ result object to declare. Publish a real void
  // expression for the SSA result so a following discard can name it without
  // fabricating storage.
  if (operation.result.representation.kind === 'void') {
    lines.push(`${invocation};`)
    defineValueAlias(ctx, operation.result, '(void)0')
    return
  }
  const taskResult = ctx.taskResults.has(operation.result.id)
  const name = defineValue(
    ctx,
    operation.result,
    taskResult && operation.result.representation.kind === 'promise'
      ? `gea::Task<${cppResultTypeOf(operation.result.representation.value)}>`
      : undefined
  )
  if (taskResult) {
    lines.push(`${name} = ${invocation};`)
    return
  }
  // A convention whose result is `void` returns nothing at all in C++, so its
  // call is a statement and never the right-hand side of an assignment. The
  // language still gives the *expression* a value -- `undefined` -- and an
  // optional call is where that value becomes real: `d?.toggle()` has to merge
  // the call's answer with the absent branch's, so the result is materialized
  // even though a bare `d.toggle()` would discard it. Written as the literal it
  // is, rather than assigned from a void call, which is exactly the "no viable
  // overloaded '='" the host path's own `forcedVoid` above already avoids.
  if (abi.result.kind === 'void') {
    // Fail closed on any other carrier: a `void` convention can only ever have
    // produced `undefined`, so a plan that asked for something else is a
    // disagreement to fix rather than a value to invent here.
    if (operation.result.representation.kind !== 'undefined') {
      throw createCppEmitBlockedError(
        `conversion:void->${representationKey(operation.result.representation)}`,
        `a callee whose convention returns void was asked for a "${operation.result.representation.kind}" result`
      )
    }
    lines.push(`${invocation};`)
    lines.push(`${name} = ${cppUndefinedValue};`)
    return
  }
  // The CONVENTION states what the call produces; the plan states what the
  // cell holds, and the two are not always the same carrier. A callable read
  // out of a union arm carries the arm's own convention -- a handler
  // slot declares `gea::Value(Context, Next)` because that arm's return type
  // is unstated -- while the call's published result is the type the checker
  // gave the call expression, `Response | Promise<Response>`. Assigning the
  // convention's result straight into the cell is the "no viable overloaded
  // '='" clang reports, and there is no defensible identity to claim between
  // the two: the box has to be read back out.
  //
  // Reconciled through the one conversion authority rather than a local
  // widening, and refused by name when it has no answer, so a disagreement
  // between the two is a defect to fix rather than a cast invented here.
  // A virtual call is physically declared with the family root's ABI, even
  // when the callable value and the call expression retain a covariant
  // descendant result. Reconcile from the carrier the invocation actually
  // returns; using the semantic callable ABI here makes that conversion look
  // like identity and emits `Ref<Derived> = Ref<Base>` at the assignment.
  // `convertedValueText` performs the checked class narrowing using the
  // target's ancestry, while non-virtual calls keep their ordinary ABI.
  const physicalResult = dispatched?.abi.result ?? ctx.directCalleeAbis.get(operation.callee.value)?.result ?? abi.result
  const produced = alignedValueText(ctx, 'emit-callable.ts:1285', physicalResult, operation.result.representation, callResultName)
  if (produced === null) {
    throw createCppEmitBlockedError(
      `conversion:${representationKey(physicalResult)}->${representationKey(operation.result.representation)}`,
      `a callee whose convention returns "${physicalResult.kind}" cannot fill a "${operation.result.representation.kind}" result`
    )
  }
  // Identity needs no local at all. When a real conversion was rendered it
  // may read its source more than once (the unbox-into-a-union chain tests
  // the tag before loading the payload), so the call is evaluated ONCE into a
  // local and the conversion reads that -- an IIFE rather than two statements
  // because a declaration between two of this body's `goto` labels would let
  // a jump bypass its initialization.
  if (checkedLimit !== undefined) ctx.checkedIntegerCalls.add(operation.result.id)
  if (produced === callResultName) {
    lines.push(`${name} = ${checked(invocation)};`)
    return
  }
  const target = cppTypeOf(operation.result.representation)
  lines.push(`${name} = ([&]() -> ${target} { auto ${callResultName} = ${invocation}; return ${checked(produced)}; }());`)
}

/** The local a call's own result is read into when its carrier has to be reconciled with the cell's. */
const callResultName = 'gea_call_result'

/** How many of a call's arguments trail it as optionals -- the run at the end, and only the run at the end. */
const hostPayloadIdentity = (source: Representation, target: Representation): boolean => {
  if (representationKey(source) === representationKey(target)) return true
  if (target.kind === 'optional') return hostPayloadIdentity(source, target.payload)
  if (target.kind === 'tagged-union') return target.arms.some((arm) => hostPayloadIdentity(source, arm.value))
  return false
}

// Generic in the argument record so a caller's richer `{ text, representation }` array
// is read as itself rather than converted to this narrower element.
const trailingOptionalCount = <A extends { readonly representation: Representation; readonly required?: boolean }>(
  args: readonly A[]
): number => {
  let count = 0
  for (let index = args.length - 1; index >= 0; index -= 1) {
    const argument = args[index]
    if (argument?.representation.kind !== 'optional' || argument.required) break
    count += 1
  }
  return count
}

/**
 * A class extending `Error` that answers `name`/`message` with a getter
 * (`override get name() { return 'CustomError' }`) still has the intrinsic
 * layout's own field under that key, and every read through an `Error`
 * carrier -- an upcast store, `toString`, a boxed read -- sees the field. The
 * family may only travel as that carrier when each such getter is a constant
 * (`class-heritage.ts`'s `nativeErrorOverridesOf`), so the field is written
 * once, right after the base initializes it, with the most-derived getter's
 * answer: through the family's virtual dispatch member when a subclass
 * redeclares the getter, which the already-allocated receiver resolves to its
 * own class.
 */
const nativeErrorGetterStoreStatements = (ctx: EmitContext, declaration: DeclarationId): readonly string[] => {
  const statements: string[] = []
  const stringCarrier: Representation = { kind: 'string' }
  for (const key of ['name', 'message']) {
    const site = classMemberOf(ctx.classes, declaration, key)
    if (site === null || site.kind !== 'accessor' || site.accessor.getter === null) continue
    const dispatched = classFamilyOverridesOf(ctx.classes, declaration, key).length > 0
    const dispatch = dispatched ? ctx.virtualDispatch.get(virtualDispatchKey(declaration, key, 'get')) : undefined
    const result = dispatched ? dispatch?.result : ctx.abiOfCallable(site.accessor.getter)?.result
    const call = dispatched
      ? `${cppReceiverName}->${cppVirtualMemberName(key, 'get')}()`
      : `${cppBodyName(site.accessor.getter)}(${cppReceiverName})`
    const text = result === undefined ? null : alignedValueText(ctx, 'emit-callable.ts:nativeErrorGetterStore', result, stringCarrier, call)
    if (text === null)
      throw createCppEmitBlockedError(
        'call-abi:super-initialize',
        `class ${declaration}'s \`${key}\` getter has no string result to store into the intrinsic Error layout`
      )
    statements.push(`static_cast<${cppErrorNativeType}&>(*${cppReceiverName}).${key} = ${text};`)
  }
  return statements
}

export const emitInstanceFields = (ctx: EmitContext, lines: string[], owning: import('../../projection/classes.js').ClassLayout): void => {
  const fieldInitializers = cppFieldInitializerStatements(ctx, owning.declaration, owning.fields, cppReceiverName, (field) =>
    owning.instance === null ? null : declaredRecordFieldOf(ctx.deriver, owning.instance, field.key, ctx.classes)
  )
  if (typeof fieldInitializers === 'string') throw createCppEmitBlockedError('conversion:class-property-initializer', fieldInitializers)
  for (const statement of fieldInitializers) lines.push(statement)
}

/**
 * `super(...)`: the base's initialization against the object under
 * construction, then this class's own field initializers.
 *
 * Both halves are the language's, in the language's order. `super()` runs the
 * base chain -- its field initializers and its constructor body -- against the
 * receiver the derived construction already allocated, which is why it calls
 * the base's *initialize* half rather than its construct: constructing would
 * allocate a second object of the base's own type and throw the derived one
 * away. Immediately after it returns, and before the next statement of this
 * constructor, the derived class's own field initializers run; that is why they
 * are here and not in `constructDefinitionsOf`, which cannot see where in the
 * body they belong.
 *
 * Which class this is, is read from the projection rather than from the frame:
 * the body's own receiver carrier names the class the *receiver* has, which for
 * a derived constructor is the derived class either way, but only
 * `ClassLayout.constructor` states that this body is that class's constructor
 * at all -- a `super()` reached from a nested arrow is a different frame and is
 * refused here rather than silently initializing the enclosing class.
 */
export const emitSuperInitialize = (ctx: EmitContext, lines: string[], operation: SuperInitializeOperation): void => {
  const owning = classLayoutsConstructedBy(ctx.classes, ctx.owner)[0]
  if (!owning) {
    throw createCppEmitBlockedError(
      'call-abi:super-initialize',
      `runs in ${ctx.owner}, which no class publishes as its constructor body, so there is no base to initialize`
    )
  }
  if (owning.base === null && owning.nativeBase === null) {
    throw createCppEmitBlockedError('call-abi:super-initialize', `class ${owning.declaration} states no base class to initialize`)
  }
  if (ctx.abi?.receiver?.kind !== 'class-ref') {
    throw createCppEmitBlockedError(
      'call-abi:super-initialize',
      `the constructor of class ${owning.declaration} declares no class receiver to initialize the base against`
    )
  }
  if (owning.nativeBase !== null && owning.nativeBase.instance.kind === 'keyed-collection') {
    const baseStatements = nativeCollectionBaseInitializeStatements(
      ctx,
      ctx.classes,
      owning.declaration,
      ctx.abiOfCallable,
      cppReceiverName,
      owning.nativeBase.instance,
      operation.arguments.map((argument) => ({ representation: argument.representation, text: operandText(ctx, argument) }))
    )
    if (typeof baseStatements === 'string') throw createCppEmitBlockedError('call-abi:super-initialize', baseStatements)
    for (const statement of baseStatements) lines.push(statement)
    if (!owning.fieldsAfter) emitInstanceFields(ctx, lines, owning)
    return
  }
  if (owning.nativeBase !== null && owning.nativeBase.instance.kind === 'promise') {
    const baseStatements = nativePromiseBaseInitializeStatements(
      cppReceiverName,
      owning.nativeBase.instance,
      operation.arguments.map((argument) => ({ representation: argument.representation, text: operandText(ctx, argument) }))
    )
    if (typeof baseStatements === 'string') throw createCppEmitBlockedError('call-abi:super-initialize', baseStatements)
    for (const statement of baseStatements) lines.push(statement)
    if (!owning.fieldsAfter) emitInstanceFields(ctx, lines, owning)
    return
  }
  if (owning.nativeBase !== null) {
    const errorBase = owning.nativeBase.instance
    if (errorBase.kind !== 'native-record-ref' || errorBase.native !== cppErrorNativeType) {
      throw createCppEmitBlockedError(
        'call-abi:super-initialize',
        `native base ${owning.nativeBase.protocol} uses "${errorBase.kind === 'native-record-ref' ? (errorBase.native ?? 'no native layout') : errorBase.kind}"; only the intrinsic Error layout has an existing-receiver initializer`
      )
    }
    const baseStatements = nativeErrorBaseInitializeStatements(
      ctx.deriver,
      cppReceiverName,
      operation.arguments.slice(0, 2).map((argument) => ({ representation: argument.representation, text: operandText(ctx, argument) }))
    )
    if (isNativeErrorBaseRefusal(baseStatements)) {
      throw baseStatements.refusal === 'conversion'
        ? createCppEmitBlockedError(`conversion:${baseStatements.conversion}`, baseStatements.reason)
        : createCppEmitBlockedError('call-abi:super-initialize', baseStatements.reason)
    }
    for (const statement of baseStatements) lines.push(statement)
    for (const statement of nativeErrorGetterStoreStatements(ctx, owning.declaration)) lines.push(statement)
    if (!owning.fieldsAfter) emitInstanceFields(ctx, lines, owning)
    return
  }
  const baseDeclaration = owning.base
  if (baseDeclaration === null) {
    throw createCppEmitBlockedError(
      'call-abi:super-initialize',
      `class ${owning.declaration} has neither a native nor a program class base`
    )
  }
  // A `super()` that omits a trailing argument the base gives a default is the
  // same omission as any other call's, and is padded the same way -- against
  // the BASE's construct convention, which is the one `constructDefinitionsOf`
  // spells the initializer's formals from. Joining the arguments raw instead
  // emitted `gea_initialize_Base(this)` against a two-parameter initializer:
  // `class IncomingMessage extends EventEmitter` calls `super()` while
  // `EventEmitter(options: EventEmitterOptions = {})` declares one parameter,
  // and the C++ compiler is where that landed rather than here.
  const baseConstruct = ctx.classes.get(baseDeclaration)?.construct ?? null
  if (baseConstruct === null) {
    throw createCppEmitBlockedError(
      'call-abi:super-initialize',
      `base class ${baseDeclaration} published no construct convention, so \`super(...)\` has no frame to fill`
    )
  }
  const received = receivableArguments(baseConstruct, operation.arguments)
  const args = paddedArguments(
    baseConstruct,
    received.map((argument, position) => argumentText(ctx, baseConstruct, position, argument, 'super-initialize')),
    'super-initialize'
  )
  lines.push(`${cppInitializeName(baseDeclaration)}(${[cppReceiverName, ...args].join(', ')});`)
  if (!owning.fieldsAfter) emitInstanceFields(ctx, lines, owning)
}

/**
 * Declares a capture's box before the environment that captures it is built
 * when no earlier binding write allocated that box.
 *
 * Most boxed slots already exist because the owning frame's first
 * `binding-write` allocates them before a closure is created. Two ordinary
 * language shapes do not: a closure can precede the first write to a
 * declaration (`let cached; const get = () => cached; cached = value`), and a
 * closure can hold ITSELF (`CaptureSlot.boxed` set because
 * `closureInitialized.get(declaration) === owner`, `captures.ts`):
 * `const loop = (ts) => { ...; requestAnimationFrame(loop) }` allocates the
 * closure before the initializing write. In both cases the environment needs
 * a handle to the cell immediately. So this declares an empty box exactly
 * once, ahead of the environment build, and marks it declared; a later
 * initializing write that follows (`emitBindingWrite`) then sees it already
 * declared and only fills it in, exactly as any later reassignment would.
 */
/**
 * The packed environment one capturing body is entered with, built in the
 * frame that supplies its captures.
 *
 * `gea::packEnvironment`/`gea::packTransientEnvironment` (gea_runtime.h)
 * decide where the captured state physically goes, and the body's own
 * `unpackEnvironment`/`unpackTransientEnvironment` reads that same decision
 * from the same predicate, so the two cannot disagree. Where it fits, the
 * state IS the pointer the carrier holds and nothing is allocated; where it
 * is exactly one ref-owned capture and `transient` says this body is read
 * back only through a thunk, the pointer is that capture's own address and
 * nothing is allocated either; otherwise the struct is a `gea::Ref` block
 * every holder counts on -- which is why there is no "who deletes it"
 * question here: the last holder does.
 *
 * Two callers, and they are the two ways a body can be reached with state it
 * did not declare: a `CallableObject` carries it for an allocated closure
 * (`transient: true` -- entered only through a thunk, which unpacks with the
 * matching `gea::unpackTransientEnvironment`), and a record member carries it
 * for a capturing ACCESSOR (`emit-allocation.ts`, `transient: false`), which
 * has no carrier of its own and is read back in place with
 * `gea::storedEnvironment` -- a call with no scratch slot to reconstruct a
 * transiently-packed environment into, so an accessor's pack call must stay
 * the untransient one.
 */
export const packedEnvironmentText = (
  ctx: EmitContext,
  lines: string[],
  functionId: FunctionId,
  admission: CaptureAdmission,
  transient = false
): string =>
  `gea::${transient ? 'packTransientEnvironment' : 'packEnvironment'}(${environmentValueText(ctx, lines, functionId, admission, cppEnvironmentStructName(functionId))})`

/** The environment struct's value, one field per captured slot (then the receiver), read in this frame. */
const environmentValueText = (
  ctx: EmitContext,
  lines: string[],
  functionId: FunctionId,
  admission: CaptureAdmission,
  struct: string
): string => {
  if (admission.kind !== 'ok') throw new Error(`environmentValueText called for ${functionId} with no admitted environment`)
  for (const slot of admission.layout.slots) ensureBoxedSlotDeclared(ctx, lines, slot)
  const fields = [
    ...admission.layout.slots
      .filter((slot) => slot.frame === undefined)
      .map((slot) =>
        slot.boxed
          ? bindingReference(ctx, slot.declaration, `a capture of ${functionId}`).name
          : captureFieldText(
              ctx,
              slot.declaration,
              slot.representation,
              bindingReference(ctx, slot.declaration, `a capture of ${functionId}`).name
            )
      ),
    ...admission.layout.frames.map((frame) => frameHandleText(ctx, frame)),
    ...(admission.layout.receiver !== null ? [cppReceiverName] : [])
  ]
  return `${struct}{${fields.join(', ')}}`
}

const ensureBoxedSlotDeclared = (ctx: EmitContext, lines: string[], slot: CaptureSlot): void => {
  if (!slot.boxed || slot.frame !== undefined) return
  const placement = ctx.placements.get(slot.declaration)
  if (placement?.storage.kind !== 'local' || placement.storage.owner !== ctx.owner) return
  if (ctx.declaredBindings.has(slot.declaration)) return
  const cell = bindingReference(ctx, slot.declaration, 'a self-referencing capture')
  declareCell(ctx, cell.name, cppBoxedType(slot.representation))
  lines.push(`${cell.name} = gea::makeRef<${cppTypeOf(slot.representation)}>();`)
  ctx.declaredBindings.add(slot.declaration)
}

/** A statically numeric scalar, including storage-narrowed Number carriers. */
const isNumberScalarCarrier = (representation: Representation): boolean =>
  representation.kind === 'scalar' &&
  (representation.domain === 'number' ||
    representation.domain === 'int32' ||
    representation.domain === 'uint32' ||
    representation.domain === 'float64')

/** An ordinary numeric Array whose elements `TypedArray.fromValues` can apply ToNumber to without a dynamic boundary. */
const isNumericArrayCarrier = (representation: Representation): boolean =>
  representation.kind === 'array-object' && representation.ownership === 'shared-refcount' && isNumberScalarCarrier(representation.element)

/** A typed-array source with the reference ownership needed to preserve and read its view identity. */
const isSharedTypedArrayCarrier = (representation: Representation): boolean =>
  representation.kind === 'typed-array' && representation.ownership === 'shared-refcount'

/**
 * `CallableObject{invoke, environment}` for one function-object allocation.
 *
 * `operation.captures` is never consulted: nothing publishes it, so it is not
 * a source of truth for what this closure reads from an enclosing frame.
 * `targets/cpp/captures.ts`'s whole-program `CaptureIndex` is. Each captured
 * cell is read through `bindingReference` in *this* (allocating) context,
 * which owns every declaration the closure captures by construction, so the
 * ordinary branch of `bindingReference` names it correctly with no special
 * casing. A captured receiver reads `cppReceiverName` the same way: this
 * body's own `gea_this` formal exists whenever it has a receiver at all,
 * whether real or itself captured (`emit-context.ts`'s `effectiveAbiOf`).
 *
 * A boxed slot's field copy needs no special casing here either, despite
 * carrying a `std::shared_ptr` rather than the declaration's own value type:
 * `bindingReference` already names the box's OWN storage for a boxed
 * declaration (never its dereferenced pointee -- that is
 * `emit-bindings.ts`'s `cellValueText`, used only where a value, not a
 * handle, is wanted), so copying `.name` verbatim into the new environment
 * struct copies the pointer, which is exactly the aliasing this closure's
 * capture is supposed to establish.
 */
export const emitAllocateCallable = (ctx: EmitContext, lines: string[], operation: AllocateCallableOperation): void => {
  const admission = ctx.captures.of(operation.functionId)
  if (admission.kind === 'refused') {
    throw createCppEmitBlockedError('capture:refused', `allocates a closure whose environment cannot be built: ${admission.reason}`)
  }
  const name = defineValue(ctx, operation.result)
  const carrier = operation.result.representation
  // An OPTIONAL class method (`bodyString?(): string`) allocates through this
  // exact same operation -- the checker widened the MEMBER's type to admit
  // absence (a structural-compatibility escape hatch, `structural-parts.ts`'s
  // `memberOf`), never the allocation itself: `admission.kind === 'refused'`
  // just above is the only "cannot build a callable" outcome this operation
  // has, and it throws rather than leaving the result unassigned. So the
  // payload built below is unconditionally present; only the C++ TYPE gains a
  // `gea::Optional<...>` wrapper. `gea::Optional<T>`'s own constructors
  // (gea_runtime.h) take exactly one `T`, not `CallableObject`'s pointer pair,
  // so the payload has to be built at its own (unwrapped) type first and
  // handed to `Optional` as that single value -- `payloadCarrier`/`wrap` below
  // do exactly that, and reduce to the un-wrapped case unchanged when there is
  // no `optional` to begin with.
  const payloadCarrier = carrier.kind === 'optional' ? carrier.payload : carrier
  const wrap = (payloadText: string): string => {
    const native =
      operation.callableOwnPrototype === true &&
      payloadCarrier.kind !== 'dynamic' &&
      ctx.callableIdentityDemand.observesAllocation(operation.result.id, payloadCarrier)
        ? `gea::withNativeCallablePrototype(${payloadText})`
        : payloadText
    return carrier.kind === 'optional' ? `${cppTypeOf(carrier)}{${native}}` : native
  }
  // A plain callable carrier's entry IS this function's thunk, whatever the
  // environment: a conversion that adapts the value can call that entry directly.
  if (
    carrier.kind === 'function' ||
    carrier.kind === 'function-family' ||
    carrier.kind === 'function-value-family' ||
    carrier.kind === 'function-value-dispatch'
  )
    ctx.callableEntryTexts.set(name, operation.functionId)
  // Which body this callable runs, kept so a consumer that must RE-RUN it --
  // a reactive JSX slot -- can ask what that body reads. See `thunkValues`.
  //
  // A THUNK only: no arguments and no receiver. `emit-jsx.ts`'s
  // `reactiveThunkPlan` re-runs what it finds here as `thunk.call()`, and that
  // is the one call it can write -- it has the callee's value and nothing
  // else, no frame to rebuild and no receiver to pass. A component's render
  // member is allocated through this same operation (`plugins/gea/lower.ts`
  // binds it, then calls it with the instance and a props record), and
  // recording it would offer a re-run that cannot be spelled; it would also
  // read that body's `this.x` dependencies and subscribe them through the
  // CALLING frame's receiver, which is a different object. Both are silent
  // until the slot is one the emitter binds, which is why the filter belongs
  // here rather than at the one call site that noticed.
  // A two-entry function object holds THREE fields, not two: an invoke pointer,
  // a construct pointer and the environment (`gea::CallableConstructorObject`,
  // gea_runtime.h). The construct pointer is a second thunk over the same body,
  // rendered by `translation-unit.ts`'s `constructThunkOf` -- ECMA-262 10.2.2's
  // "create the object, then enter the body with it", which no `[[Call]]`
  // pointer can serve because it neither allocates nor returns the instance.
  // Brace-initializing this carrier with two values is what used to leave every
  // pre-`class` constructor function in a program unclaimed.
  const pointers =
    payloadCarrier.kind === 'function-and-constructor'
      ? `${cppThunkEntryText(ctx, operation.functionId)}, &${cppConstructedThunkName(operation.functionId)}`
      : cppThunkEntryText(ctx, operation.functionId)
  // Tagged by the SOURCE DECLARATION, not by this copy's thunk. Two
  // instantiations of one generic function are two thunks and one JavaScript
  // function object; the runtime's own `CallableDeclarationTag` comment says
  // "one program-wide address per emitted source declaration", and passing the
  // thunk made it one per copy. `translation-unit.ts` defines the tag object.
  //
  // And only when the identity can be SEEN. `identifyCallable` forces the
  // `FunctionObjectIdentity` allocation (and its property table) that the
  // runtime otherwise mints lazily; `ir/callable-identity-demand.ts` says
  // whether anything in the program ever asks this convention's callables for
  // their identity. When nothing does, the allocation stays the bare
  // thunk/environment pair and a closure in a hot loop costs its environment
  // and nothing else. A callable that is also a constructor keeps its identity
  // regardless: its `prototype` lives on that owner and `new F()` reads it.
  const identified = (payloadText: string): string =>
    payloadCarrier.kind === 'function-and-constructor' ||
    payloadCarrier.kind === 'dynamic' ||
    ctx.callableIdentityDemand.observesAllocation(operation.result.id, payloadCarrier)
      ? `gea::identifyCallable<&${cppCallableDeclarationTagName(operation.functionId)}>(${payloadText})`
      : payloadText
  // A function whose OWN structural type the `--dynamic-fallback` prototype
  // census marked (`prototypeMutatedConstructorTypes`, dynamic-fallback.ts)
  // publishes `dynamic` here in place of a native callable carrier -- because
  // `F.prototype = ...`/`F.prototype.n = ...` needs a real, mutable property
  // table (ECMA-262 10.2.5 MakeConstructor) that no native callable carrier
  // has. The box's OWN call ABI is gone once boxed, so it is recovered from
  // `ctx.abiOfCallable` (the same recovery `emit-union-properties.ts` already
  // relies on for the identical problem) and used to pick the matching
  // `Value::box`/`boxMethod`/`boxCallable` overload. `new F()` never uses the
  // native construct-thunk pointer for this carrier (`translation-unit.ts`'s
  // `constructThunkOf` refuses to build one for a `dynamic` instance type
  // anyway) -- `emitConstruct`'s own `dynamic` branch calls `Value::construct`
  // instead, which re-enters through the ordinary `[[Call]]` thunk -- so only
  // ONE pointer is ever needed here, never the constructor-family pair.
  if (payloadCarrier.kind === 'dynamic') {
    const abi = ctx.abiOfCallable(operation.functionId)
    if (!abi) {
      throw createCppEmitBlockedError(
        'call-abi:dynamic',
        'a callable boxed as "dynamic" under --dynamic-fallback needs its own call ABI, and this function publishes none'
      )
    }
    const callableType = `gea::CallableObject<${cppAbiType(abi)}>`
    const boxText = (payloadText: string): string => {
      const callable = identified(payloadText)
      const boxed =
        abi.receiver !== null
          ? `gea::Value::boxMethod<${abi.restFrom === null ? -1 : abi.restFrom + 1}, ${abi.argumentsFrame === 'actual'}>(${callable})`
          : abi.restFrom === null
            ? `gea::Value::box(gea::Value::Tag::Function, ${callable})`
            : `gea::Value::boxCallable<${abi.restFrom}, ${abi.argumentsFrame === 'actual'}>(${callable})`
      return nullableFrameText(abi, callableType, boxed)
    }
    if (admission.kind === 'none') {
      lines.push(
        `${name} = gea::host::installOrdinaryConstructorPrototype(${boxText(`${callableType}{${cppThunkEntryText(ctx, operation.functionId)}, nullptr}`)});`
      )
      return
    }
    const dynamicEnvironment = packedEnvironmentText(ctx, lines, operation.functionId, admission, true)
    lines.push(
      `${name} = gea::host::installOrdinaryConstructorPrototype(${boxText(`${callableType}{${cppThunkEntryText(ctx, operation.functionId)}, ${dynamicEnvironment}}`)});`
    )
    return
  }
  if (admission.kind === 'none') {
    // Same reasoning as a module-level function cell: a callable with no
    // environment is reached by name, and the carrier stays for whoever stores
    // one. The name itself is registered up front by `emitBody`'s walk of
    // `CallOperation.target` (`ir/call-dispatch.ts`), not by this allocation.
    lines.push(`${name} = ${wrap(identified(`${cppTypeOf(payloadCarrier)}{${pointers}, nullptr}`))};`)
    return
  }
  const group = ctx.captures.groupOf(operation.functionId)
  if (group !== null) {
    // A recursion group member (`IrCaptureGroup`): the group's one environment
    // is built at its first member's allocation -- where `ir/captures.ts`
    // proved every capture already written -- and each member is that block
    // with its own entry and identity slot. The IR admits only a plain
    // callable carrier, so anything else here is a disagreement between the
    // two, refused rather than rendered as an environment of its own (the
    // capture facts already stopped boxing the members).
    if (carrier.kind === 'optional' || payloadCarrier.kind === 'function-and-constructor') {
      throw createCppEmitBlockedError(
        'capture:recursion-group',
        `allocates ${operation.functionId} as a "${carrier.kind}" carrier, but its recursion group shares one plain callable environment`
      )
    }
    const struct = cppEnvironmentStructName(group.id)
    let shared = ctx.sharedEnvironments.get(group.id)
    if (shared === undefined) {
      shared = `gea_group_${ctx.sharedEnvironments.size}`
      ctx.sharedEnvironments.set(group.id, shared)
      ctx.declarations.push({ name: shared, type: `gea::SharedEnvironment<${struct}>` })
      lines.push(`${shared} = gea::shareEnvironment(${environmentValueText(ctx, lines, operation.functionId, admission, struct)});`)
    }
    lines.push(`${name} = ${wrap(sharedGroupMemberText(ctx, group, operation.functionId, payloadCarrier, shared))};`)
    return
  }
  // The allocation's value is used exactly once, synchronously, and retained
  // by nothing past that one call (`ir/borrowed-callable-uses.ts`'s whole-
  // program proof, today: the executor argument of `new Promise(...)`) -- so
  // its environment is a named C++ local declared right here, never a
  // `gea::HeapEnvironmentBlock`. The callable-identity gate is asked again,
  // independently, because that census answers a different question (does
  // ANY copy of this CONVENTION ever need identity) that the capture fact
  // above does not: an identity slot would need somewhere to live once this
  // local's block ends, which a borrow does not have.
  if (
    ctx.captures.borrowedExecutorEnvironment(operation.result.id) &&
    !ctx.callableIdentityDemand.observesAllocation(operation.result.id, payloadCarrier)
  ) {
    const struct = cppEnvironmentStructName(operation.functionId)
    const stackName = `${name}_env`
    lines.push(`${struct} ${stackName} = ${environmentValueText(ctx, lines, operation.functionId, admission, struct)};`)
    lines.push(`${name} = ${wrap(identified(`${cppTypeOf(payloadCarrier)}{${pointers}, gea::packBorrowedEnvironment(${stackName})}`))};`)
    return
  }
  // A closure whose whole environment is its owner's frame handle anchors its
  // identity in a slot of that frame (`CaptureIndex.frameIdentitiesOf`), so
  // identifying it costs no cell. Only when the program observes the identity:
  // otherwise the bare handle is the whole closure.
  const identitySlot = ctx.captures.frameIdentityOf(operation.functionId)
  if (
    identitySlot !== null &&
    identitySlot.frame.owner === ctx.owner &&
    ctx.callableIdentityDemand.observesAllocation(operation.result.id, payloadCarrier)
  ) {
    const anchored = `gea::packFrameEnvironment<${cppEnvironmentStructName(operation.functionId)}>(${cppFrameLocalName}, &${cppFrameStructName(String(ctx.owner))}::${cppSharedIdentityFieldName(identitySlot.index)})`
    lines.push(`${name} = ${wrap(identified(`${cppTypeOf(payloadCarrier)}{${pointers}, ${anchored}}`))};`)
    return
  }
  const environment = packedEnvironmentText(ctx, lines, operation.functionId, admission, true)
  lines.push(`${name} = ${wrap(identified(`${cppTypeOf(payloadCarrier)}{${pointers}, ${environment}}`))};`)
}

/**
 * `new Uint8Array(...)`'s checker overload set (ECMA-262 23.2.5.1) has no
 * single physical frame: a `length: number` overload zero-fills, an
 * `ArrayLike<number>` overload copies-and-converts each element, and a
 * `buffer, byteOffset?, length?` overload aliases existing storage -- three
 * different parameter-0 shapes, not three spellings of one convention. That is
 * why `callee.construct` is `null` here, unconditionally, for every
 * typed-array constructor: `representation/host-abi.ts`'s `widestSubsumingAbi`
 * correctly refuses to join an unrelated shape into "the" ABI.
 *
 * This does not re-run overload resolution to work around that: it reads the
 * argument's own, already-resolved physical representation, which is the
 * checker's resolved-signature decision made visible through the plan
 * (`representation/plan.ts`) rather than re-derived from syntax. A `scalar
 * (number)` argument can only be the `length: number` overload's parameter --
 * no other construct signature has a bare-number parameter 0 -- and an
 * `array-object` argument can only be the `ArrayLike<number>` overload's.
 * Optional numeric lengths preserve absence until this intrinsic applies
 * ToIndex: both undefined and null allocate an empty array. Native buffer
 * views and numeric array copies use their own branches below; unsupported
 * carrier families are refused rather than treated as a numeric length.
 */
/**
 * A buffer block, or a native sum of the two: `view.buffer` is typed
 * `ArrayBufferLike`, so `view.buffer.slice(...)` (a byte utility normalizing
 * a view to a local buffer) hands `new Uint8Array(...)` an
 * `ArrayBuffer | SharedArrayBuffer`, and either arm is the buffer overload.
 */
const isBufferBlockCarrier = (carrier: Representation): boolean =>
  carrier.kind === 'array-buffer' ||
  carrier.kind === 'shared-array-buffer' ||
  (carrier.kind === 'tagged-union' &&
    carrier.arms.length > 0 &&
    carrier.arms.every((arm) => arm.value.kind === 'array-buffer' || arm.value.kind === 'shared-array-buffer'))

const emitTypedArrayConstruct = (
  ctx: EmitContext,
  lines: string[],
  operation: ConstructOperation,
  result: Extract<Representation, { kind: 'typed-array' }>
): void => {
  if (result.ownership !== 'shared-refcount') {
    throw createCppEmitBlockedError(
      `physical-cpp-type:${representationKey(result)}`,
      `a typed array allocation carries ownership "${result.ownership}", but this emitter only spells std::make_shared for "shared-refcount"`
    )
  }
  const target = typedArrayTargetSpelling(result)
  // ECMA-262 23.2.5.1's THIRD overload, `(buffer, byteOffset?, length?)`,
  // which ALIASES the block rather than copying it. Recognized by the
  // argument's own already-resolved carrier, exactly as the two forms below
  // are, and rendered in `emit-buffers.ts` with the rest of the block-shaped
  // family. Checked before the arity guard below because it is the one
  // overload that takes more than one argument.
  const first = operation.arguments[0]
  if (first !== undefined && isBufferBlockCarrier(first.representation)) {
    emitTypedArrayBufferConstruct(ctx, lines, operation, target)
    return
  }
  const name = defineValue(ctx, operation.result)
  // The zero-argument form IS "no first operand", so reading the operand first
  // and branching on its absence states the arity check once, in the terms the
  // rest of this function already uses, instead of asserting a length and then
  // indexing on the strength of that assertion.
  const argument = operation.arguments[0]
  if (!argument) {
    lines.push(`${name} = gea::makeRef<${target}>();`)
    return
  }
  if (operation.arguments.length > 1) {
    throw createCppEmitBlockedError(
      'call-abi:construct:typed-array',
      `constructs a typed array from ${operation.arguments.length} arguments; only the zero-, length-, and array-like-argument ` +
        'forms of ECMA-262 23.2.5.1 are implemented (see emitTypedArrayConstruct)'
    )
  }
  const carrier = argument.representation
  if (
    isNumberScalarCarrier(carrier) ||
    (carrier.kind === 'optional' && isNumberScalarCarrier(carrier.payload)) ||
    carrier.kind === 'undefined' ||
    carrier.kind === 'null'
  ) {
    const source = operandText(ctx, argument)
    const length =
      carrier.kind === 'optional'
        ? `(${source}.has_value() ? *${source} : 0.0)`
        : carrier.kind === 'undefined' || carrier.kind === 'null'
          ? '0.0'
          : source
    // Normalize the numeric argument before the runtime's integer/range guard.
    // ToIndex truncates fractions and maps NaN/absence to zero.
    lines.push(`${name} = gea::makeRef<${target}>(gea::detail::typedArrayLengthIndex(gea::detail::toIntegerOrInfinity(${length})));`)
    return
  }
  // A BOXED argument. The overload this dispatch reads off a carrier is read
  // off the BOX'S TAG instead, at run time, as ECMA-262 23.2.5.1 itself reads
  // it off the value: `Tag::Number` is the `length` overload, and anything
  // else is the numeric-Array copy `isNumericArrayCarrier` takes below.
  // The checker cannot pick for us: an `any` argument resolves to the first
  // declared overload, `length: number`, so `new Float32Array(out[k])` with
  // `k` from a `string[]` reached here as a length while the box held an
  // `ArrayObject<double>`, and the length read aborted.
  // `unboxedLoadText` renders both reads checked, so a box holding anything
  // else (a string, `undefined`, a boxed typed array or buffer, a non-number
  // element) aborts by name rather than being reinterpreted.
  //
  // `new Int32Array( n )` and `new Float32Array( flatSize )` in untyped
  // JavaScript are both a length through a parameter the source never typed.
  if (carrier.kind === 'dynamic') {
    const box = 'gea_typed_source'
    const number: Representation = { kind: 'scalar', domain: 'number' }
    const length = unboxedLoadText(number, box)
    const values = unboxedLoadText({ kind: 'array-object', element: number, ownership: 'shared-refcount', extension: null }, box)
    if (length !== null && values !== null) {
      lines.push(
        `${name} = ([&]() -> ${cppTypeOf(result)} { const gea::Value& ${box} = ${operandText(ctx, argument)}; ` +
          `if (${box}.tag() == gea::Value::Tag::Number) ` +
          `return gea::makeRef<${target}>(gea::detail::typedArrayLengthIndex(gea::detail::toIntegerOrInfinity(${length}))); ` +
          `return gea::makeRef<${target}>(${target}::fromValues(${values})); }());`
      )
      return
    }
  }
  if (isNumericArrayCarrier(carrier)) {
    lines.push(`${name} = gea::makeRef<${target}>(${target}::fromValues(${operandText(ctx, argument)}));`)
    return
  }
  // ECMA-262 23.2.5.1's copy-from-another-typed-array overload
  // (`InitializeTypedArrayFromTypedArray`): a fresh block the same LENGTH as
  // the source, each element converted through the target's own write rule --
  // which is what makes `new Uint8ClampedArray(new Float32Array([1.5]))`
  // clamp-and-round rather than truncate. `setFrom` performs exactly that
  // conversion, so the copy is `fromLength` plus one `set` at offset zero.
  if (isSharedTypedArrayCarrier(carrier)) {
    const source = operandText(ctx, argument)
    lines.push(`${name} = gea::makeRef<${target}>(static_cast<std::size_t>(${source}->length()));`)
    lines.push(`${name}->setFrom(*${source}, 0.0);`)
    return
  }
  // A parameter declared `number[] | TypedArray` retains both overloads as a
  // native sum. Each alternative is still one of the two copying forms above;
  // dispatching on the sum's existing tag preserves that decision without
  // boxing the source or collapsing typed-array element domains.
  const unionBody = (source: Representation): string | null => {
    if (
      source.kind !== 'tagged-union' ||
      source.arms.length === 0 ||
      !source.arms.every((arm) => isNumericArrayCarrier(arm.value) || isSharedTypedArrayCarrier(arm.value))
    )
      return null
    const branches = source.arms.map((arm, index) => {
      const selected = `gea_typed_source.get<${index}>()`
      const body = isNumericArrayCarrier(arm.value)
        ? `return gea::makeRef<${target}>(${target}::fromValues(${selected}));`
        : `{ const auto& gea_typed_input = ${selected}; auto gea_typed_result = gea::makeRef<${target}>(gea_typed_input->size()); gea_typed_result->setFrom(*gea_typed_input, 0.0); return gea_typed_result; }`
      return index === source.arms.length - 1 ? body : `if (gea_typed_source.is<${index}>()) { ${body} }`
    })
    return branches.join(' ')
  }
  const union = unionBody(carrier)
  if (union !== null) {
    lines.push(`${name} = ([&]() -> ${cppTypeOf(result)} { const auto& gea_typed_source = ${operandText(ctx, argument)}; ${union} }());`)
    return
  }
  // An absent array-like is ToIndex(undefined) (or ToIndex(null)): an empty
  // block. A `clone( data )` that views its source block through
  // `data.arrayBuffers[ uuid ]` is an entry read that may miss; present,
  // it is the buffer overload over the whole block.
  if (carrier.kind === 'optional') {
    const payload = carrier.payload
    const present = isNumericArrayCarrier(payload)
      ? `return gea::makeRef<${target}>(${target}::fromValues(gea_typed_source));`
      : isSharedTypedArrayCarrier(payload)
        ? `auto gea_typed_result = gea::makeRef<${target}>(static_cast<std::size_t>(gea_typed_source->length())); ` +
          'gea_typed_result->setFrom(*gea_typed_source, 0.0); return gea_typed_result;'
        : payload.kind === 'array-buffer' || payload.kind === 'shared-array-buffer'
          ? `return gea::makeRef<${target}>(${target}::${payload.kind === 'shared-array-buffer' ? 'fromSharedBuffer' : 'fromBuffer'}` +
            `(gea_typed_source, 0, gea_typed_source->size() / sizeof(${target}::value_type)));`
          : unionBody(payload)
    if (present !== null) {
      lines.push(
        `${name} = ([&]() -> ${cppTypeOf(result)} { const auto& gea_typed_optional = ${operandText(ctx, argument)}; ` +
          `if (!gea_typed_optional.has_value()) return gea::makeRef<${target}>(); ` +
          `const auto& gea_typed_source = *gea_typed_optional; ${present} }());`
      )
      return
    }
  }
  throw createCppEmitBlockedError(
    'call-abi:construct:typed-array',
    `constructs a typed array from a "${carrier.kind}" argument; supported carriers are numeric lengths (including absence), ` +
      'native buffer views, numeric arrays, typed arrays, and native unions of the two array-copy forms'
  )
}

/**
 * `new Array(...)` -- the one native constructor whose result is an ordinary
 * `array-object` rather than a handle to the host's own object.
 *
 * It is here, beside `emitTypedArrayConstruct`, and for the same structural
 * reason: `ArrayConstructor`'s checker overload set is `new (arrayLength:
 * number)` and `new <T>(...items: T[])`, two genuinely different parameter-0
 * shapes with no single physical frame to join, so `derive.ts` leaves
 * `.construct` null and the recipe has to read the construct operation's own,
 * already-resolved argument representation instead.
 *
 * The length form is exactly `ArrayObject::setLength`, which is ECMA-262
 * 10.4.2.1's own rule -- `resize` grows with value-initialized `Slot`s, and a
 * `Slot` value-initializes `present` to false, i.e. a HOLE. `new Array(64)` is
 * a length-64 array of holes in the specification and a length-64 array of
 * holes here; nothing is materialized into `undefined` behind the program's
 * back, and a read of one still aborts by name in `elementAt` rather than
 * handing back a zero.
 *
 * The element form shares array-literal conversion recipes.
 */
const emitArrayConstruct = (
  ctx: EmitContext,
  lines: string[],
  operation: ConstructOperation | CallOperation,
  result: Extract<Representation, { kind: 'array-object' }>
): void => {
  if (result.ownership !== 'shared-refcount') {
    throw createCppEmitBlockedError(
      `physical-cpp-type:${representationKey(result)}`,
      `an Array allocation carries ownership "${result.ownership}", but this emitter only spells std::make_shared for "shared-refcount"`
    )
  }
  const target = `gea::ArrayObject<${cppTypeOf(result.element)}>`
  if (!operation.result) throw createCppEmitBlockedError('call-abi:construct:array', 'missing allocation result')
  const name = defineValue(ctx, operation.result)
  const form = arrayConstructionForm(operation)
  if (form === 'unknown')
    throw createCppEmitBlockedError('call-abi:construct:array', 'the argument may request either a length or an element')
  lines.push(`${name} = gea::makeRef<${target}>();`)
  if (form === 'length') {
    lines.push(`${name}->setLength(${operandText(ctx, operation.arguments[0]!)});`)
    return
  }
  for (const arg of operation.arguments) {
    const stored = operationConversionText(ctx, operation, 'array-element', arg.representation, result.element, operandText(ctx, arg))
    if (stored === null) throw createCppEmitBlockedError('call-abi:construct:array', 'no certified array element conversion')
    lines.push(`${name}->push(${stored});`)
  }
}

/**
 * `new Map()` / `new Set()` / `new WeakMap()` / `new WeakSet()`, and
 * `new Set(array)`.
 *
 * The third member of the `emitTypedArrayConstruct`/`emitArrayConstruct`
 * family above, here for exactly the same structural reason: these four
 * constructors' checker overload sets have no single physical frame. `new
 * Map()`, `new Map(entries: readonly (readonly [K, V])[] | null)` and `new
 * Map(iterable: Iterable<readonly [K, V]>)` are three different parameter-0
 * shapes, so `representation/host-abi.ts`'s `widestSubsumingAbi` correctly
 * refuses to join them and `derive.ts` leaves `.construct` null. This reads
 * the construction's own already-resolved result carrier and argument
 * representation instead.
 *
 * Rendered: the zero-argument form, `new Set(T[])`/`new Set(Set<T>)` and the
 * widening Set seeds, and `new Map(pairs)` over an Array of `[K, V]` tuples
 * (`mapSeedText`: a tuple is a positional record of "0"/"1" fields). Every
 * other seeding form refuses by name:
 *
 * - a WeakMap seeded from entries, and a Map seeded from anything but an
 *   Array of required pairs;
 * - a Set seeded from any iterable that is not an Array needs the dynamic
 *   `@@iterator` protocol this backend does not lower at all
 *   (`emit-iterator.ts`);
 * - `new WeakSet(array)` only over an Array of the set's own key carrier
 *   (`collectionSeedText`), whose weak-key precondition the certified set
 *   type already states; any other WeakSet seed is refused.
 *
 * An optional source of any rendered form seeds the empty collection when
 * absent (`collectionSeedText`).
 */
/**
 * The four ambient constructor PROTOCOL NAMES this renderer is written for --
 * named here, once, rather than being re-typed as a fifth copy by anything
 * that needs to know which protocols `emitKeyedCollectionConstruct` answers
 * for. The dispatch above is structural (`result.kind === 'keyed-collection'`),
 * never by this name, so this table is not read by the renderer itself: it is
 * the renderer's own restatement of the four names its comment already
 * documents, exported for `host/native-protocols.ts` to derive a
 * native-boundary claim from, since no host-member-table row names any of
 * them the way most other protocols are named.
 */
export const cppKeyedCollectionConstructorProtocols: readonly string[] = [
  'MapConstructor',
  'SetConstructor',
  'WeakMapConstructor',
  'WeakSetConstructor',
  'WeakRefConstructor',
  'FinalizationRegistryConstructor'
]

/**
 * `new WeakRef(target)` and `new FinalizationRegistry(cleanup)` (ECMA-262 26.1.1.1, 26.2.1.1): each
 * takes exactly one argument, which is required -- a WeakRef needs an object to observe, and a
 * registry a callable to run -- and both throw a TypeError in JavaScript without it. The checker
 * already refuses the missing argument, so a call reaching here without one is refused by name.
 */
const emitWeakTargetHolderConstruct = (
  ctx: EmitContext,
  lines: string[],
  operation: ConstructOperation,
  result: Extract<Representation, { kind: 'keyed-collection' }>,
  target: string,
  name: string
): void => {
  const site = result.family === 'weak-ref' ? 'WeakRef' : 'FinalizationRegistry'
  const argument = operation.arguments[0]
  if (!argument || operation.arguments.length !== 1) {
    throw createCppEmitBlockedError(
      `call-abi:construct:${site}`,
      `constructs a ${site} from ${operation.arguments.length} arguments; ECMA-262 gives it exactly one`
    )
  }
  const text = operandText(ctx, argument)
  if (result.family === 'weak-ref') {
    const stored = operationConversionText(ctx, operation, 'collection-seed', argument.representation, result.key, text)
    if (stored === null) {
      throw createCppEmitBlockedError(
        `conversion:${representationKey(argument.representation)}->${representationKey(result.key)}`,
        `a WeakRef target carried as "${representationKey(argument.representation)}" has no conversion into the WeakRef's own "${representationKey(result.key)}"`
      )
    }
    return void lines.push(`${name} = gea::makeRef<${target}>(${stored});`)
  }
  const abi = callableObjectAbi(argument.representation)
  if (!abi || abi.restFrom !== null || abi.receiver !== null || abi.parameters.length > 1) {
    throw createCppEmitBlockedError(
      'host-invocation:FinalizationRegistry.cleanup',
      'a FinalizationRegistry cleanup must be a callback with a fixed native call frame of at most one parameter and no this'
    )
  }
  const held = cppTypeOf(result.key)
  const parameter = abi.parameters[0]
  let call = 'gea_cleanup.call()'
  if (parameter) {
    const converted = operationConversionText(ctx, operation, 'prototype-callback', result.key, parameter.value, 'gea_held')
    if (converted === null) {
      throw createCppEmitBlockedError(
        `conversion:${representationKey(result.key)}->${representationKey(parameter.value)}`,
        'a FinalizationRegistry held value has no conversion into its cleanup callback parameter'
      )
    }
    call = `gea_cleanup.call(${converted})`
  }
  lines.push(`${name} = gea::makeRef<${target}>([gea_cleanup = ${text}](const ${held}& gea_held) mutable { ${call}; });`)
}

const emitKeyedCollectionConstruct = (
  ctx: EmitContext,
  lines: string[],
  operation: ConstructOperation,
  result: Extract<Representation, { kind: 'keyed-collection' }>
): void => {
  if (result.ownership !== 'shared-refcount') {
    throw createCppEmitBlockedError(
      `physical-cpp-type:${representationKey(result)}`,
      `a ${result.family} allocation carries ownership "${result.ownership}", but this emitter only spells std::make_shared for "shared-refcount"`
    )
  }
  // The pointee, not the carrier: `cppTypeOf` would wrap it in the
  // `shared_ptr` this line is itself constructing.
  const target = cppTypeOf({ ...result, ownership: 'owned' })
  const name = defineValue(ctx, operation.result)
  const argument = operation.arguments[0]
  if (result.family === 'weak-ref' || result.family === 'finalization-registry') {
    return emitWeakTargetHolderConstruct(ctx, lines, operation, result, target, name)
  }
  if (!argument) {
    lines.push(`${name} = gea::makeRef<${target}>();`)
    return
  }
  if (operation.arguments.length > 1) {
    throw createCppEmitBlockedError(
      'call-abi:construct:keyed-collection',
      `constructs a ${result.family} from ${operation.arguments.length} arguments; ECMA-262 gives these constructors one ` +
        'optional iterable parameter and nothing else'
    )
  }
  const carrier = argument.representation
  if (result.family === 'set' && carrier.kind === 'array-object' && representationKey(carrier.element) === representationKey(result.key)) {
    return void lines.push(`${name} = gea::setFromArray<${cppTypeOf(result.key)}>(${operandText(ctx, argument)});`)
  }
  // A Set of the Set's own element carrier: its iterator is the built-in
  // insertion-order walk, as native as the Array one -- a set-difference
  // helper copies `new Set<T>(setA)` from a `Set<string>`.
  if (
    result.family === 'set' &&
    carrier.kind === 'keyed-collection' &&
    carrier.family === 'set' &&
    representationKey(carrier.key) === representationKey(result.key)
  ) {
    return void lines.push(`${name} = gea::setFromSet<${cppTypeOf(result.key)}>(${operandText(ctx, argument)});`)
  }
  // An Array or Set whose element WIDENS into the Set's own (a `string[]`
  // into a `Set<any>`), or a sum of those -- a superset helper rebinds
  // `set = Array.isArray(set) ? new Set(set) : set` over `string[] |
  // Set<any>`. The walk is the source's own iteration (23.1.5.1 / 24.2.5.1),
  // each element through the one conversion authority.
  if (result.family === 'set') {
    const seeded = setSeedText(ctx, result, carrier, 'gea_seed_source')
    if (seeded !== null) {
      return void lines.push(
        `${name} = ([&](const ${cppTypeOf(carrier)}& gea_seed_source) -> ${cppTypeOf(result)} { ${seeded} })(${operandText(ctx, argument)});`
      )
    }
  }
  // A STRING is the second iterable this backend proves statically, and it is
  // not a special case of the Array one: ECMA-262 22.1.5.1 iterates a string
  // by CODE POINT, so `new Set('ab')` holds two one-character strings and
  // `new Set('\u{1F600}')` holds one two-unit string, never two halves of a
  // surrogate pair. The runtime walks it with the same `forEachCodePoint`
  // `[...str]` uses, so the seeded Set and the spread can never disagree.
  // Only a `set<string>` -- a `Set<T>` for any other T seeded from a string is
  // not a program this checker admits, and inventing an element conversion
  // here would be a conversion nothing proved.
  if (result.family === 'set' && carrier.kind === 'string' && result.key.kind === 'string') {
    return void lines.push(`${name} = gea::setFromString(${operandText(ctx, argument)});`)
  }
  // WeakMap uses the same AddEntriesFromIterable reads and pair order as
  // Map. Its own set method installs a weak key, including on replacement.
  if (
    (result.family === 'map' ||
      (result.family === 'weak-map' &&
        ((carrier.kind === 'array-object' && carrier.element.kind === 'record') ||
          (carrier.kind === 'keyed-collection' && carrier.family === 'map')))) &&
    result.value !== null
  ) {
    const seeded = mapSeedText(ctx, result, result.value, carrier, 'gea_seed_source', operation.nativeEntryFieldReads)
    if (seeded !== null) {
      return void lines.push(
        `${name} = ([&](const ${cppTypeOf(carrier)}& gea_seed_source) -> ${cppTypeOf(result)} { ${seeded} })(${operandText(ctx, argument)});`
      )
    }
  }
  // An absent iterable (`new Map(options.entries)` with the field omitted) and
  // a WeakSet seeded from an Array: `collectionSeedText`.
  if (carrier.kind === 'optional' || result.family === 'weak-set') {
    const seeded = collectionSeedText(ctx, result, carrier, 'gea_seed_source', operation.nativeEntryFieldReads)
    if (seeded !== null) {
      return void lines.push(
        `${name} = ([&](const ${cppTypeOf(carrier)}& gea_seed_source) -> ${cppTypeOf(result)} { ${seeded} })(${operandText(ctx, argument)});`
      )
    }
  }
  throw createCppEmitBlockedError(
    'call-abi:construct:keyed-collection',
    `constructs a ${result.family}<${representationKey(result.key)}> from a "${representationKey(carrier)}" argument; only the zero-argument form is implemented for every ` +
      "family, plus `new Set(T[])`/`new Set(Set<T>)` where the source's element carrier is exactly the set's own -- a Map seeded from " +
      'entries needs a [K, V] pair lowering (a tuple is carried here as a record of "0"/"1" fields), and any other ' +
      'iterable needs the dynamic @@iterator protocol this backend does not lower'
  )
}

/**
 * The statements of a lambda body returning a `Set<K>` seeded from `source`
 * (named `text`): an Array or Set walked in its own iteration order with each
 * element converted into `K`, or a sum of those dispatched on its live arm.
 * `null` when some element has no conversion or the source is anything else.
 */
/**
 * `new Map(entries)` over an Array of `[K, V]` pairs (ECMA-262 24.1.1.1 ->
 * AddEntriesFromIterable): each element is read as `entry[0]`/`entry[1]` in
 * order and `set` on the new map, a later duplicate key overwriting an
 * earlier one. A tuple is carried as a positional record, so the pair's two
 * slots are its "0"/"1" fields; each goes through the one conversion
 * authority into the map's own key/value carriers. A hole is `undefined`,
 * which is not an entry object: a TypeError, as in the language.
 */
const mapSeedText = (
  ctx: EmitContext,
  result: Extract<Representation, { kind: 'keyed-collection' }>,
  value: Representation,
  source: Representation,
  text: string,
  reads?: NativeEntryFieldReads
): string | null => {
  // A Map seeded from another Map: 24.1.1.1 walks the source's own
  // `@@iterator`, which for a Map is its entries in insertion order
  // (24.1.3.12) -- `new Map(this.entries)`, a copy-on-write of a
  // keyed table. Walked by insertion serial (`Map::entryAfter`), the cursor the
  // Map Iterator itself uses, each half through the one conversion authority.
  if (source.kind === 'keyed-collection' && source.family === 'map' && source.value !== null && source.ownership === 'shared-refcount') {
    const site = 'emit-callable.ts:mapSeedText:map'
    const keyText =
      result.family === 'weak-map' && hasWeakKeyIdentity(source.key)
        ? 'gea_entry->first'
        : alignedValueText(ctx, site, source.key, result.key, 'gea_entry->first')
    const valueText = alignedValueText(ctx, site, source.value, value, 'gea_entry->second')
    if (keyText === null || valueText === null) return null
    const mapType = cppTypeOf({ ...result, ownership: 'owned' })
    return (
      `auto gea_seeded = gea::makeRef<${mapType}>(); if (${text}) { std::uint64_t gea_serial = 0; ` +
      `while (const auto* gea_entry = ${text}->entryAfter(gea_serial)) gea_seeded->set(${keyText}, ${valueText}); } return gea_seeded;`
    )
  }
  // A sum of seedable sources (`new Map(held ?? [])` over `Map<K, V> | [K, V][]`):
  // each arm is walked as its own source, dispatched on the live one.
  if (source.kind === 'tagged-union' && source.arms.length > 0) {
    const arms = source.arms.map((arm, index) => {
      const body = mapSeedText(ctx, result, value, arm.value, `gea_seed_arm_${index}`, reads)
      return body === null
        ? null
        : `if (${text}.template is<${index}>()) { const auto& gea_seed_arm_${index} = ${text}.template get<${index}>(); ${body} }`
    })
    if (arms.some((arm) => arm === null)) return null
    return `${arms.join(' ')} gea::detail::refusePayloadMismatch("a Map seed whose live arm is none of its own"); return {};`
  }
  if (source.kind !== 'array-object' || source.ownership !== 'shared-refcount') return null
  const pair = source.element
  // A homogeneous pair (`[id, text] as const` over two strings) is carried as
  // an Array of its one element carrier rather than a positional record.
  // `entry[0]`/`entry[1]` are then ordinary element reads, which -- under a
  // non-absent element carrier, exactly as for `a[i]` -- abort by name on a
  // missing slot rather than invent the `undefined` no carrier here can hold.
  if (pair.kind === 'array-object' && pair.ownership === 'shared-refcount') {
    const site = 'emit-callable.ts:mapSeedText:array-pair'
    const keyText = alignedValueText(ctx, site, pair.element, result.key, 'gea_pair->readElementAtIndex(0)')
    const valueText = alignedValueText(ctx, site, pair.element, value, 'gea_pair->readElementAtIndex(1)')
    if (keyText === null || valueText === null) return null
    const mapType = cppTypeOf({ ...result, ownership: 'owned' })
    return (
      `auto gea_seeded = gea::makeRef<${mapType}>(); if (${text}) for (const auto& gea_slot : ${text}->readSlots()) { ` +
      `if (!gea_slot.present) gea::host::throwRuntimeError("TypeError", "Iterator value undefined is not an entry object"); ` +
      `const auto& gea_pair = gea_slot.value; gea_seeded->set(${keyText}, ${valueText}); } return gea_seeded;`
    )
  }
  if (pair.kind !== 'record' || pair.fields.length !== 2) return null
  const [first, second] = pair.fields
  if (first?.key !== '0' || second?.key !== '1' || !first.required || !second.required) return null
  const site = 'emit-callable.ts:mapSeedText'
  const access = pair.ownership === 'shared-refcount' ? '->' : '.'
  const keyField = `gea_pair${access}${cppRecordFieldName('0')}`
  const plainKey =
    result.family === 'weak-map' && hasWeakKeyIdentity(first.value)
      ? keyField
      : alignedValueText(ctx, site, first.value, result.key, keyField)
  // `new Map(ids.map((id) => [id, []]))`: each `[]` is typed `never[]`, and
  // every entry gets its own array in JS. The shared sentinel would make all of
  // them one array, so a push into one entry's list lands in every entry's (a
  // loop over one list while pushing into another never ends). A `never[]` only
  // its pair holds is fresh; one held elsewhere (a shared `emptyArray`) keeps
  // the sentinel's identity, which is the runtime test `consumedSource` makes.
  const valueField = `gea_pair${access}${cppRecordFieldName('1')}`
  const plainValue =
    emptyArraySentinelText(second.value, value, valueField, true) ?? alignedValueText(ctx, site, second.value, value, valueField)
  if (plainKey === null || plainValue === null) return null
  // A live view's own slots are never filled: certify proved its routes.
  const keyText = reads ? nativeHeldFieldViewReadText(ctx, reads.key, result.key, 'gea_pair', plainKey) : plainKey
  const valueText = reads ? nativeHeldFieldViewReadText(ctx, reads.value, value, 'gea_pair', plainValue) : plainValue
  const mapType = cppTypeOf({ ...result, ownership: 'owned' })
  return (
    `auto gea_seeded = gea::makeRef<${mapType}>(); if (${text}) for (const auto& gea_slot : ${text}->readSlots()) { ` +
    `if (!gea_slot.present) gea::host::throwRuntimeError("TypeError", "Iterator value undefined is not an entry object"); ` +
    `const auto& gea_pair = gea_slot.value; gea_seeded->set(${keyText}, ${valueText}); } return gea_seeded;`
  )
}

/**
 * The body of a lambda returning a keyed collection seeded from `source`, over
 * every family and every source form the seeders above prove, plus the two
 * that only wrap them:
 *
 * - an OPTIONAL source: 24.1.1.1 / 24.2.1.1 step 3 return the new, empty
 *   collection when the iterable is `undefined` or `null`, and walk the
 *   present payload otherwise;
 * - `new WeakSet(array)` (24.4.1.1) over an Array of the set's own key
 *   carrier: that carrier already passed the weak-key test when the set's
 *   type was certified, so every PRESENT element is a valid key, and a hole is
 *   `undefined`, which `add` rejects with the TypeError CanBeHeldWeakly
 *   requires.
 */
const collectionSeedText = (
  ctx: EmitContext,
  result: Extract<Representation, { kind: 'keyed-collection' }>,
  source: Representation,
  text: string,
  reads?: NativeEntryFieldReads
): string | null => {
  if (source.kind === 'optional') {
    const present = `${text}_present`
    const body = collectionSeedText(ctx, result, source.payload, present, reads)
    if (body === null) return null
    return (
      `if (!${text}.has_value()) return gea::makeRef<${cppTypeOf({ ...result, ownership: 'owned' })}>(); ` +
      `const auto& ${present} = *${text}; ${body}`
    )
  }
  if (result.family === 'set') return setSeedText(ctx, result, source, text)
  if (result.family === 'map') return result.value === null ? null : mapSeedText(ctx, result, result.value, source, text, reads)
  if (
    result.family === 'weak-set' &&
    source.kind === 'keyed-collection' &&
    source.family === 'set' &&
    source.ownership === 'shared-refcount' &&
    hasWeakKeyIdentity(source.key)
  ) {
    return (
      `auto gea_seeded = gea::makeRef<${cppTypeOf({ ...result, ownership: 'owned' })}>(); ` +
      `for (const auto& gea_key : ${text}->items()) gea_seeded->add(gea_key); return gea_seeded;`
    )
  }
  if (
    result.family === 'weak-set' &&
    source.kind === 'array-object' &&
    source.ownership === 'shared-refcount' &&
    hasWeakKeyIdentity(source.element)
  ) {
    return (
      `auto gea_seeded = gea::makeRef<${cppTypeOf({ ...result, ownership: 'owned' })}>(); if (${text}) for (const auto& gea_slot : ${text}->readSlots()) { ` +
      `if (!gea_slot.present) gea::host::throwRuntimeError("TypeError", "Invalid value used in weak set"); gea_seeded->add(gea_slot.value); } ` +
      'return gea_seeded;'
    )
  }
  return null
}

const setSeedText = (
  ctx: EmitContext,
  result: Extract<Representation, { kind: 'keyed-collection' }>,
  source: Representation,
  text: string
): string | null => {
  const setType = cppTypeOf({ ...result, ownership: 'owned' })
  const site = 'emit-callable.ts:setSeedText'
  if (source.kind === 'typed-array' && source.ownership === 'shared-refcount') {
    // The numeric view iterator reads relative to its own byte offset.
    // A detached view throws before the first step, even at length zero.
    const item = `static_cast<double>((*${text})[gea_index])`
    const converted = alignedValueText(ctx, site, { kind: 'scalar', domain: 'number' }, result.key, item)
    if (converted === null) return null
    return (
      `auto gea_seeded = gea::makeRef<${setType}>(); if (${text}) { ${text}->buffer()->requireAttached(); ` +
      `for (std::size_t gea_index = 0; gea_index < ${text}->size(); ++gea_index) gea_seeded->add(${converted}); } return gea_seeded;`
    )
  }
  if (source.kind === 'array-object' && source.ownership === 'shared-refcount') {
    const element = `(gea_slot.present ? gea_slot.value : ${cppTypeOf(source.element)}{})`
    const converted = alignedValueText(ctx, site, source.element, result.key, element)
    if (converted === null) return null
    return (
      `auto gea_seeded = gea::makeRef<${setType}>(); if (${text}) for (const auto& gea_slot : ${text}->readSlots()) gea_seeded->add(${converted}); ` +
      'return gea_seeded;'
    )
  }
  if (source.kind === 'keyed-collection' && source.family === 'set' && source.ownership === 'shared-refcount') {
    const converted = alignedValueText(ctx, site, source.key, result.key, '(*gea_item)')
    if (converted === null) return null
    return (
      `auto gea_seeded = gea::makeRef<${setType}>(); if (${text}) { std::uint64_t gea_serial = 0; ` +
      `while (const auto* gea_item = ${text}->itemAfter(gea_serial)) gea_seeded->add(${converted}); } return gea_seeded;`
    )
  }
  // A native cursor (`map.keys()`, a generator): 24.2.1.1 drains the
  // iterator it is handed, each value `add`ed as it is produced.
  if (source.kind === 'iterator') {
    const converted = alignedValueText(ctx, site, source.element, result.key, 'gea_value')
    if (converted === null) return null
    return (
      `auto gea_seeded = gea::makeRef<${setType}>(); auto gea_cursor = ${text}; while (true) { ` +
      `auto gea_value = gea_cursor.arrayNext(); if (gea_cursor.done()) break; gea_seeded->add(${converted}); } return gea_seeded;`
    )
  }
  if (source.kind === 'tagged-union' && source.arms.length > 0) {
    const arms = source.arms.map((arm, index) => {
      const body = setSeedText(ctx, result, arm.value, `gea_seed_arm_${index}`)
      return body === null
        ? null
        : `if (${text}.template is<${index}>()) { const auto& gea_seed_arm_${index} = ${text}.template get<${index}>(); ${body} }`
    })
    if (arms.some((arm) => arm === null)) return null
    return `${arms.join(' ')} gea::detail::refusePayloadMismatch("a Set seed whose live arm is none of its own"); return {};`
  }
  return null
}

/**
 * `new RegExp(pattern)`, `new RegExp(pattern, flags)` and the two
 * pattern-copying forms (ECMA-262 22.2.4.1).
 *
 * The fourth case of the same `native-handle` exception `emitTypedArrayConstruct`,
 * `emitArrayConstruct` and `emitKeyedCollectionConstruct` are, for the same
 * reason: `RegExpConstructor`'s overload set has three different parameter-0
 * shapes (`string | RegExp`, `string`, `string | RegExp` again with a second
 * parameter), so `derive.ts` correctly leaves `.construct` null and there is
 * no joined convention to invoke through. The construction renders off its own
 * ARGUMENT carriers instead, which is exactly what the specification switches
 * on: 22.2.4.1 step 3 asks whether the pattern is already a RegExp before it
 * asks anything else.
 *
 * `constructPatternOrThrow` (v1: the validation half of `regex.cpp`'s
 * construction path) is the entry point rather than `gea::makeRef<Pattern>`
 * so that 22.2.3.2 `RegExpInitialize`'s flag and source validation runs and an
 * unknown or repeated flag throws where the language says it throws.
 */
const emitRegExpConstruct = (ctx: EmitContext, lines: string[], operation: ConstructOperation): void => {
  lines.push(`${defineValue(ctx, operation.result)} = ${regExpCreationText(ctx, operation.arguments, 'construct')};`)
}

/**
 * The value of `new RegExp(...)` or of `RegExp(...)` called as a function.
 *
 * The two differ in exactly one step (22.2.4.1 step 2.b): called without
 * `new`, a pattern that already IS a RegExp, with `flags` undefined, is
 * returned as itself (its `constructor` is `%RegExp%` unless the program
 * rewrote it, which a `Pattern` carrier has no slot to do). Every other call
 * builds a new pattern exactly as the construction does.
 */
export const regExpCreationText = (ctx: EmitContext, args: readonly IrOperand[], role: 'call' | 'construct'): string => {
  const refusal = (message: string): ReturnType<typeof createCppEmitBlockedError> =>
    role === 'construct'
      ? createCppEmitBlockedError('call-abi:construct:regexp', message)
      : createCppEmitBlockedError('host-invocation:RegExpConstructor.call', message)
  if (args.length > 2) {
    throw refusal(`creates a RegExp from ${args.length} argument(s); ECMA-262 22.2.4.1 takes a pattern and an optional flags string`)
  }
  if (args.length === 0) return `${cppConstructPatternEntry}(std::string())`
  const spellingOf = (argument: IrOperand, position: number): string => {
    const carrier = argument.representation
    if (carrier.kind === 'dynamic') return operandText(ctx, argument)
    if (carrier.kind === 'string') return operandText(ctx, argument)
    if (position === 0 && regexpRoleOf(carrier) === 'pattern') return operandText(ctx, argument)
    throw createCppEmitBlockedError(
      `conversion:${representationKey(carrier)}->string`,
      `"RegExp" argument ${position} carries "${representationKey(carrier)}"; this backend spells it for a string` +
        (position === 0 ? ` or an existing ${cppRegExpNativeTypes.pattern}` : '') +
        ', and ECMA-262 22.2.4.1 ToStrings anything else -- ToString of an arbitrary value is what this backend has no box for'
    )
  }
  const patternArgument = args[0]
  if (!patternArgument) throw refusal('a RegExp creation with an argument has no pattern operand')
  const flag = args[1]
  if (role === 'call' && flag === undefined && regexpRoleOf(patternArgument.representation) === 'pattern') {
    return operandText(ctx, patternArgument)
  }
  // Steps 5-7 over an ordinary OBJECT pattern. Step 5 is already `false` here
  // -- a value carrying `[[RegExpMatcher]]` is the `Pattern` carrier
  // `spellingOf` hands straight through -- so what remains is `patternIsRegExp`
  // choosing between the object's own `source`/`flags` and a ToString of it.
  const fromObject = regExpConstructionFromObject(ctx, patternArgument, flag ?? null)
  if (fromObject !== null) return fromObject
  const pattern = spellingOf(patternArgument, 0)
  const rendered = flag ? spellingOf(flag, 1) : null
  return rendered === null ? `${cppConstructPatternEntry}(${pattern})` : `${cppConstructPatternEntry}(${pattern}, ${rendered})`
}

/** Reconcile one [[Construct]] branch's declared result with the carrier selected for the `new` expression. */
const constructResultText = (ctx: EmitContext, source: Representation, target: Representation, text: string): string | null => {
  if (derivesFrom(ctx, source, target)) return text
  return alignedValueText(ctx, 'emit-callable.ts:2038', source, target, text)
}

/** Evaluate a construction exactly once before applying any result conversion that may inspect its source more than once. */
const convertedConstructInvocationText = (
  ctx: EmitContext,
  source: Representation,
  target: Representation,
  invocation: string
): string | null => {
  const converted = constructResultText(ctx, source, target, callResultName)
  if (converted === null) return null
  if (converted === callResultName) return invocation
  return `[&]() -> ${cppTypeOf(target)} { auto ${callResultName} = ${invocation}; return ${converted}; }()`
}

/** The actual [[Construct]] convention held by one non-sum carrier. */
const constructConventionOf = (representation: Representation): CallableAbi | null => {
  if (representation.kind === 'function-and-constructor') return representation.construct
  if (representation.kind === 'constructor-family' || representation.kind === 'constructor-value-dispatch') return representation.abi
  return null
}

/**
 * `new (condition ? A : B)(...)` where every live alternative is a real
 * constructor carrier. The sum keeps each alternative's frame intact, so the
 * discriminant selects both the construct pointer and the result conversion.
 */
const emitTaggedUnionConstruct = (ctx: EmitContext, lines: string[], operation: ConstructOperation): boolean => {
  const callee = operation.callee.representation
  if (callee.kind !== 'tagged-union') return false
  if (callee.arms.length === 0)
    throw createCppEmitBlockedError('call-abi:tagged-union-construct', 'a constructor union has no live alternatives')
  // A native typed-array constructor has overloads instead of one fixed
  // construct ABI. For the length overload the selected protocol determines
  // the element domain, independently of the order of the result arms.
  const result = operation.result.representation
  const size = operation.arguments[0]
  if (
    operation.newTarget.value === operation.callee.value &&
    result.kind === 'tagged-union' &&
    operation.arguments.length <= 1 &&
    (!size || isNumberScalarCarrier(size.representation))
  ) {
    const target = cppTypeOf(result)
    const branches: string[] = []
    for (const [index, arm] of callee.arms.entries()) {
      if (arm.value.kind !== 'native-handle' || arm.value.native !== null || arm.value.version !== 1) break
      const domain = typedArrayConstructorDomains.get(arm.value.protocol)
      if (!domain) break
      const matches = result.arms.flatMap(({ value }, tag) =>
        value.kind === 'typed-array' && value.element === domain && value.ownership === 'shared-refcount' && value.buffer === 'array-buffer'
          ? [{ tag, value }]
          : []
      )
      if (matches.length !== 1) break
      const { tag, value } = matches[0]!
      const allocation = `gea::makeRef<${typedArrayTargetSpelling(value)}>(gea_length)`
      const body = `return ${target}::template ofArm<${tag}>(${allocation});`
      branches.push(index === callee.arms.length - 1 ? body : `if (gea_union_constructor.is<${index}>()) { ${body} }`)
    }
    if (branches.length === callee.arms.length) {
      const selected = operandText(ctx, operation.callee)
      const length = size ? `gea::detail::typedArrayLengthIndex(gea::detail::toIntegerOrInfinity(${operandText(ctx, size)}))` : '0'
      lines.push(
        `${defineValue(ctx, operation.result)} = [&]() -> ${target} { const auto& gea_union_constructor = ${selected}; const auto gea_length = ${length}; ${branches.join(' ')} }();`
      )
      return true
    }
  }
  const branches = callee.arms.map((arm, index) => {
    const abi = constructConventionOf(arm.value)
    if (abi === null || abi.receiver !== null || abi.restFrom !== null) {
      throw createCppEmitBlockedError(
        'call-abi:tagged-union-construct',
        `constructor-union arm ${index} carries "${representationKey(arm.value)}", not a fixed receiver-free [[Construct]] convention`
      )
    }
    const args = receivableArguments(abi, operation.arguments).map((argument, position) =>
      argumentText(ctx, abi, position, argument, 'union construct')
    )
    const selected = `gea_union_constructor.get<${index}>()`
    const invocation = `${selected}.construct(${paddedArguments(abi, args, 'union construct').join(', ')})`
    const converted = convertedConstructInvocationText(ctx, abi.result, operation.result.representation, invocation)
    if (converted === null) {
      throw createCppEmitBlockedError(
        `conversion:${representationKey(abi.result)}->${representationKey(operation.result.representation)}`,
        `constructor-union arm ${index} returns "${representationKey(abi.result)}", which cannot fill "${representationKey(operation.result.representation)}"`
      )
    }
    const body = `return ${converted};`
    return index === callee.arms.length - 1 ? body : `if (gea_union_constructor.is<${index}>()) { ${body} }`
  })
  const target = cppTypeOf(operation.result.representation)
  const invocation = `[&]() -> ${target} { const auto& gea_union_constructor = ${operandText(ctx, operation.callee)}; ${branches.join(' ')} }()`
  lines.push(`${defineValue(ctx, operation.result)} = ${invocation};`)
  return true
}

/** A normal `new` through a possibly absent value still evaluates arguments before its TypeError. */
const emitOptionalConstruct = (ctx: EmitContext, lines: string[], operation: ConstructOperation): boolean => {
  const callee = operation.callee.representation
  if (callee.kind !== 'optional') return false
  const abi = constructConventionOf(callee.payload)
  if (!abi || abi.receiver !== null || abi.restFrom !== null) return false
  const argumentsText = receivableArguments(abi, operation.arguments).map((argument, position) =>
    argumentText(ctx, abi, position, argument, 'optional construct')
  )
  const invoked = `(*gea_optional_constructor).construct(${paddedArguments(abi, argumentsText, 'optional construct').join(', ')})`
  const target = operation.result.representation
  const converted = convertedConstructInvocationText(ctx, abi.result, target, invoked)
  if (!converted) return false
  const { arguments: evaluate, invocation } = nullishInvocationText(ctx, operation, callee.absence)
  const dispatch =
    `[&]() -> ${cppTypeOf(target)} { const auto& gea_optional_constructor = ${operandText(ctx, operation.callee)}; ` +
    `if (!gea_optional_constructor.has_value()) { ${evaluate.join(' ')} return ${invocation}; } return ${converted}; }()`
  lines.push(`${defineValue(ctx, operation.result)} = ${dispatch};`)
  return true
}

/** Invoke the call entry already selected by the IR's constructor-entry census. */
const emitExplicitObjectReturnConstruct = (ctx: EmitContext, lines: string[], operation: ConstructOperation): boolean => {
  const entry = operation.entry
  if (entry?.kind !== 'explicit-object-return') return false
  const abi = entry.abi
  const args = receivableArguments(abi, operation.arguments).map((argument, position) =>
    argumentText(ctx, abi, position, argument, 'construct')
  )
  const invocation = `${operandText(ctx, operation.callee)}.call(${paddedArguments(abi, args, 'construct').join(', ')})`
  const converted = convertedConstructInvocationText(ctx, abi.result, operation.result.representation, invocation)
  if (converted === null) {
    throw createCppEmitBlockedError(
      `conversion:${representationKey(abi.result)}->${representationKey(operation.result.representation)}`,
      `an ordinary function's explicit object result "${representationKey(abi.result)}" cannot fill "${representationKey(operation.result.representation)}"`
    )
  }
  lines.push(`${defineValue(ctx, operation.result)} = ${converted};`)
  return true
}

/**
 * `new C(...)`: the construction goes through the constructor carrier's own
 * construct pointer, exactly as a call goes through a callable's invoke
 * pointer. `newTarget` is not consulted -- a derived construction needs the
 * new-target to reach the field initializers of the class that was actually
 * newed, and nothing here transports it -- so a construction whose new-target
 * is not its own callee is refused rather than silently treated as ordinary.
 */
export const emitConstruct = (ctx: EmitContext, lines: string[], operation: ConstructOperation): void => {
  const callee = operation.callee.representation
  const entry = operation.entry
  if (entry?.kind === 'discarded-ordinary-reflect') {
    if (
      operation.arguments.length !== 0 ||
      operation.result.representation.kind !== 'void' ||
      !discardedReflectDispatchMatches(callee, operation.newTarget.representation, entry.abi)
    )
      throw createCppEmitBlockedError('call-abi:construct', 'discarded reflected construction has no matching native call entry')
    // The alternate's own prototype is data, and the closure cannot observe
    // the receiver that would have used it. Keep the evaluated alternate in
    // this operation and enter the actual held function object.
    lines.push(`(void)${operandText(ctx, operation.newTarget)};`)
    lines.push(`(void)${operandText(ctx, operation.callee)}.call();`)
    return
  }
  const explicitNewTarget = operation.newTarget.value !== operation.callee.value
  if (
    explicitNewTarget &&
    !nativeExplicitNewTargetSupported(callee, operation.newTarget.representation, operation.reflectedNewTargetPrototype !== undefined)
  ) {
    throw createCppEmitBlockedError(
      'call-abi:construct',
      'a construction whose new-target differs from its callee needs new-target transport, which is not installed'
    )
  }
  if (emitNullishInvocation(ctx, lines, operation)) return
  if (emitTaggedUnionConstruct(ctx, lines, operation)) return
  if (emitOptionalConstruct(ctx, lines, operation)) return
  if (emitExplicitObjectReturnConstruct(ctx, lines, operation)) return
  // `new TextEncoder()` / `new TextDecoder(...)`, dispatched on the RESULT and
  // therefore ahead of every callee-shaped branch below: their class objects
  // are declared in `lib.dom.d.ts` as anonymous type literals, so the callee
  // never derives a `native-handle` the way `Uint8Array`'s named
  // `Uint8ArrayConstructor` does -- it derives a constructor carrier over a
  // structural body, and `projection/bindings.ts` gives the NAME `host-class`
  // storage so no cell is emitted for it. See `emitTextCodecConstruct`.
  if (emitTextCodecConstruct(ctx, lines, operation)) return
  if (callee.kind === 'native-handle') {
    // `Uint8Array`/`Int32Array`/... are `native-handle`s whose checker
    // overload set genuinely has no single physical frame (see
    // `emitTypedArrayConstruct`'s own comment), so `callee.construct` is
    // correctly `null` for them -- this has to come before the general
    // `!callee.construct` refusal below, which is right for every OTHER
    // native-handle constructor (one unjoinable overload set there really
    // does mean "no convention"), just not this one.
    const result = operation.result.representation
    if (result.kind === 'typed-array') {
      emitTypedArrayConstruct(ctx, lines, operation, result)
      return
    }
    // `ArrayBuffer` and `DataView` -- the same exception for the same
    // unjoinable-overload-set reason, rendered in `emit-buffers.ts` with the
    // rest of the binary family.
    if (result.kind === 'array-buffer') {
      emitArrayBufferConstruct(ctx, lines, operation, result)
      return
    }
    if (result.kind === 'shared-array-buffer') {
      emitSharedArrayBufferConstruct(ctx, lines, operation, result)
      return
    }
    if (result.kind === 'data-view') {
      emitDataViewConstruct(ctx, lines, operation, result)
      return
    }
    // `Array` is the same shape of exception, and for the same reason -- see
    // `emitArrayConstruct`. Its result is an ordinary array-object, not a
    // handle to the host's own object, which is what distinguishes it here.
    if (callee.protocol === 'FunctionConstructor') {
      if (!ctx.deriver.dynamicFallback || result.kind !== 'dynamic')
        throw createCppEmitBlockedError(
          'call-abi:function-constructor',
          'Function requires --dynamic-fallback and a dynamic callable result'
        )
      const args = functionConstructorArgumentTexts(ctx, operation.arguments, 'construct')
      lines.push(`${defineValue(ctx, operation.result)} = gea::Eval::constructFunction({${args.join(', ')}});`)
      return
    }
    if (callee.protocol === 'ProxyConstructor') {
      if (!ctx.deriver.dynamicFallback || result.kind !== 'dynamic')
        throw createCppEmitBlockedError('call-abi:proxy-construct', 'Proxy requires --dynamic-fallback and a dynamic result carrier')
      if (operation.arguments.length !== 2) throw createCppEmitBlockedError('call-abi:proxy-construct', 'Proxy requires target and handler')
      const args = operation.arguments.map((argument) => boxedValueText(ctx, argument, 'Proxy construction'))
      lines.push(`${defineValue(ctx, operation.result)} = gea::Value::proxy(${args.join(', ')});`)
      return
    }
    if (result.kind === 'array-object' && callee.protocol === 'ArrayConstructor') {
      emitArrayConstruct(ctx, lines, operation, result)
      return
    }
    // `Map`/`Set`/`WeakMap`/`WeakSet` -- the third case of the same exception,
    // for the same unjoinable-overload-set reason. See
    // `emitKeyedCollectionConstruct`.
    if (result.kind === 'keyed-collection') {
      emitKeyedCollectionConstruct(ctx, lines, operation, result)
      return
    }
    // `Date` -- the fourth case, and the same unjoinable overload set again:
    // `new Date()`, `new Date(value)` and `new Date(year, monthIndex, ...)`
    // are three different parameter-0 shapes. See `emitDateConstruct`
    // (emit-prototype-date.ts), which owns every Date spelling this backend has.
    if (isDateCarrier(result) && result.kind === 'native-record-ref') {
      emitDateConstruct(ctx, lines, operation, result)
      return
    }
    // `RegExp` -- the fourth case of the same exception, for the same
    // unjoinable-overload-set reason. See `emitRegExpConstruct`.
    if (regexpRoleOf(result) === 'pattern') {
      emitRegExpConstruct(ctx, lines, operation)
      return
    }
    const constructFrame = hostConstructFrameOf(operation)
    if (!constructFrame) {
      throw createCppEmitBlockedError(
        `host-invocation:${callee.native ?? callee.protocol}`,
        `a "${callee.protocol}" host handle carries no [[Construct]] convention this program's checker derived for it`
      )
    }
    const invocation = nativeHandleInvocationText(ctx, callee, constructFrame, operation.arguments, 'construct', result)
    const name = defineValue(ctx, operation.result)
    lines.push(`${name} = ${invocation};`)
    return
  }
  // A plain JS constructor function whose `.prototype` the program itself
  // mutates (`prototypeMutatedConstructorTypes`, dynamic-fallback.ts) is boxed
  // to `dynamic`, and `translation-unit.ts`'s `constructThunkOf` refuses to
  // build a native construct thunk for it (its instance carrier is `dynamic`,
  // not `record`/`record-with-index`/`native-record-ref`) -- so `new F()`
  // cannot go through the constructor-family path below at all. `Value::construct`
  // (gea_runtime.h) is the ECMA-262 10.2.2 OrdinaryCreateFromConstructor
  // equivalent instead: it makes a fresh object whose [[Prototype]] is
  // whatever `F.prototype` CURRENTLY holds, re-enters through the ordinary
  // `[[Call]]` thunk with that object as `this`, and returns the object
  // unless the body itself returned one.
  if (callee.kind === 'dynamic') {
    const args = operation.arguments.map((argument) => boxedValueText(ctx, argument, 'dynamic construction argument'))
    const name = defineValue(ctx, operation.result)
    lines.push(`${name} = ${operandText(ctx, operation.callee)}.construct({${args.join(', ')}});`)
    return
  }
  if (callee.kind !== 'constructor-family' && callee.kind !== 'constructor-value-dispatch' && callee.kind !== 'function-and-constructor') {
    throw createCppEmitBlockedError(
      `call-abi:no-construct-path:${callee.kind}`,
      `a callee carried as "${callee.kind}" has no construct path; this emitter constructs only through a constructor carrier`
    )
  }
  // The construct convention, which is the callee's own and not its call one:
  // `function-and-constructor` states both, and padding a construction against
  // the call frame would count the wrong parameters.
  const abi = callee.kind === 'function-and-constructor' ? callee.construct : callee.abi
  // Reconciled against the declared parameter slot exactly as `emitCall`'s
  // generic path reconciles a call's arguments (`argumentText`, above) --
  // this used raw `operandText` before, which left a dynamic-sourced
  // argument (e.g. a caught `error` passed to `new SomeClass(error)`) never
  // converted at all, an unconditional over-claim the moment anything
  // upstream started asking whether that conversion was even installed. See
  // `preflight/invocation-arguments.ts`'s `conversion-role:invocation:construct:argument`.
  const args = receivableArguments(abi, operation.arguments).map((argument, position) =>
    argumentText(ctx, abi, position, argument, 'construct')
  )
  // Devirtualized only where the program constructs REPEATEDLY, which is the
  // distinction an earlier attempt at this lacked: naming the construct
  // function lets clang inline the whole construction -- `gea::makeRef`, its
  // pool refill, its `try`/`catch` -- into whatever body constructs, and that
  // is worth 46.1ms to 41.9ms in a binary-tree build, which constructs a
  // million times inside a recursive body, and 38.1ms to 49.0ms the wrong way
  // in a method-call loop, which constructs once before a hot loop whose own callee
  // then stops being inlined. `buildRepeatedConstructorIndex` answers which,
  // and its doc carries the rest of the measurements -- including `noinline`
  // on the construct function, the obvious way to have the direct call without
  // the inlining, which is worse than either (41.9ms to 44.5ms).
  const cell = ctx.bindingReadDeclarations.get(operation.callee.value)
  const repeated = cell === undefined ? undefined : ctx.repeatedConstructors.get(cell)
  const physicalArguments = paddedArguments(abi, args, 'construct')
  const invocation = explicitNewTarget
    ? `${operandText(ctx, operation.callee)}.constructWithNewTarget(${[operandText(ctx, operation.newTarget), ...physicalArguments].join(', ')})`
    : repeated === undefined
      ? `${operandText(ctx, operation.callee)}.construct(${physicalArguments.join(', ')})`
      : `${cppConstructName(repeated)}(${[
          `static_cast<gea::NativeClassMethodState*>(${operandText(ctx, operation.callee)}.environment)`,
          ...physicalArguments
        ].join(', ')})`
  const constructed =
    abi.result.kind !== 'dynamic' && operation.result.representation.kind === 'dynamic'
      ? certifiedConversionText(ctx, abi.result, operation.result.representation, invocation)
      : invocation
  if (constructed === null) {
    throw createCppEmitBlockedError(
      `conversion:${representationKey(abi.result)}->${representationKey(operation.result.representation)}`,
      `a construction through "any" publishes a "${abi.result.kind}" instance this backend has no box tag for`
    )
  }
  const name = defineValue(ctx, operation.result)
  lines.push(`${name} = ${constructed};`)
}

/**
 * Class evaluation allocates a native prototype owner, even when its methods
 * capture nothing. Constructor copies share it, while another evaluation of
 * the same declaration gets a new owner. The evaluated superclass supplies
 * the parent owner; looking it up by declaration would conflate factories.
 *
 * This state carries method identities only. Constructor body/field capture
 * transport remains subject to the existing fail-closed admission below.
 */
export const emitAllocateConstructor = (ctx: EmitContext, lines: string[], operation: AllocateConstructorOperation): void => {
  if (operation.captures.length > 0) {
    throw createCppEmitBlockedError(
      'capture:class-constructor',
      `carries ${operation.captures.length} capture(s); a class's methods and field initializers are called directly by ` +
        "translation-unit.ts's constructDefinitionsOf, with no environment parameter to receive one, so no capture can be transported here"
    )
  }
  const name = defineValue(ctx, operation.result)
  const heritageOperand = operation.heritage
  const heritage = heritageOperand?.representation
  // A family of several classes is a base's constructor slot that the program
  // also stores subclasses into; the struct extends the family's declared
  // class alone, so the evaluated value is checked to be exactly that class.
  const exactBase =
    heritage?.kind === 'constructor-family' && heritage.members.length > 1 && heritage.abi.result.kind === 'class-ref'
      ? heritage.abi.result.declaration
      : null
  const parent =
    heritage?.kind !== 'constructor-family' || !heritageOperand
      ? ''
      : exactBase !== null
        ? `gea::exactNativeClassHeritage<${cppClassName(exactBase)}>(${operandText(ctx, heritageOperand)}.environment)`
        : `gea::nativeClassMethodStateFromEnvironment(${operandText(ctx, heritageOperand)}.environment)`
  const environment = `gea::allocateNativeClassMethodEnvironment<${cppClassName(operation.declaration)}>(${parent})`
  // Certification authenticates this definition-only status against the
  // semantic allocation. Its static receiver still owns this evaluation,
  // but no source construction can consume a construct entry.
  const construct =
    operation.constructionDeferred || ctx.instantiation.heritageOnly?.has(operation.declaration)
      ? 'nullptr'
      : `&${cppConstructThunkName(operation.declaration)}`
  lines.push(`${name} = ${cppTypeOf(operation.result.representation)}{${construct}, ${environment}};`)
  const layout = ctx.classes.get(operation.declaration)
  const members = new Set([
    ...(layout?.fields.map((field) => field.initializer) ?? []),
    ...(layout?.accessors.flatMap((accessor) => [accessor.getter, accessor.setter]) ?? []),
    ...(layout?.methods.map((method) => method.callable) ?? [])
  ])
  for (const id of members) {
    if (!id || (ctx.captures.classReceiverBodyOwner(id) ?? ctx.captures.classMethodOwner(id)) !== operation.declaration) continue
    const admission = ctx.captures.of(id)
    if (admission.kind !== 'ok' || admission.layout.receiver !== null)
      throw createCppEmitBlockedError(
        'capture:class-member',
        'An instance member must have a lexical environment without a captured receiver'
      )
    const captured = environmentValueText(ctx, lines, id, admission, cppEnvironmentStructName(id))
    lines.push(`gea::installNativeClassMemberEnvironment<${cppClassName(operation.declaration)}>(${name}.environment, ${captured});`)
  }
  // A generic's layout copy is a separate evaluation of the one class
  // JavaScript evaluates once; its static own properties live on that class.
  const shared = genericStaticOwnerOf(ctx, operation.result.representation)
  const state = constructorStateText(operation.result.representation, name)
  if (shared !== null && state !== null) lines.push(`gea::shareConstructorStatics(${state}, ${cppStringLiteral(shared)});`)
}

const listChangeKinds: ReadonlyMap<string, string> = new Map([
  ['push', 'Push'],
  ['pop', 'Pop'],
  ['shift', 'Shift'],
  ['unshift', 'Unshift'],
  ['splice', 'Splice']
])

/**
 * The splice a mutating call on a reactive array performed, attached to its
 * revision tick (`gea::runtime::array::notifyListChange`) so a list bound to
 * the array adds or removes only the affected rows.
 *
 * `null` for a mutation that is not a splice at an index -- `sort`, `reverse`,
 * `fill` move elements the list cannot follow -- and for a splice whose
 * position is not a plain number; those tick without a change, which a list
 * reads as "rebuild".
 */
const listChangeOf = (
  ctx: EmitContext,
  origin: ReactiveRevisionOrigin,
  member: string,
  args: readonly IrOperand[]
): { readonly begin: string; readonly notify: string } | null => {
  const kind = listChangeKinds.get(member)
  if (kind === undefined) return null
  const array = reactiveRevisedFieldText(ctx, origin)
  const revision = reactiveRevisionText(ctx, origin)
  let positions = ''
  if (kind === 'Splice') {
    const numeric = (operand: IrOperand | undefined): operand is IrOperand =>
      operand !== undefined && operand.representation.kind === 'scalar' && operand.representation.domain === 'number'
    const [start, deleteCount] = args
    if (start !== undefined && !numeric(start)) return null
    if (deleteCount !== undefined && !numeric(deleteCount)) return null
    const count = Math.min(args.length, 2)
    positions = `, static_cast<double>(${start ? operandText(ctx, start) : '0'}), static_cast<double>(${deleteCount ? operandText(ctx, deleteCount) : '0'}), ${count}`
  }
  return {
    begin: `gea::runtime::array::beginListChange(${array});`,
    notify: `gea::runtime::array::notifyListChange(${revision}, ${array}, gea::runtime::array::ListChangeKind::${kind}${positions});`
  }
}
