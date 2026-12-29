import { classRefTransportKind } from '../class-ref-transport.js'
import { nativePrototypeObjectText } from './native-prototype.js'
import { staticFieldStorageAlongOf, constructorViewFieldsOf } from '../../../ir/class-static-fields.js'
import type { CallableAbi, RecordField, Representation } from '../../../representation/model.js'
import { abiKey, representationKey } from '../../../representation/model.js'
import { abiOfCallee } from '../../../projection/callee.js'
import type { GetOperation } from '../../../ir/model.js'
import { exactComputedPrototypeMethodsOf, prototypeMethodCarrierOf } from '../../../ir/native-method-frames.js'
import type { DeclarationId, FunctionId } from '../../../identity/ids.js'
import { runtimeClassLayoutsOf, sharedStaticOwnerOf, type ClassLayout } from '../../../projection/classes.js'
import { classMethodOverrideOf, classPrototypeMethodMutableOf } from '../../../projection/fields.js'
import {
  bindingReference,
  captureFieldText,
  cppEnvironmentStructName,
  cppConstructThunkName,
  cppThunkEntryText,
  createCppEmitBlockedError,
  frameHandleText,
  operandText,
  type EmitContext,
  type ReactiveRevisionOrigin
} from '../emit-context.js'
import {
  classFamilyOverridesOf,
  classMemberOf,
  dispatchesStatically,
  reachableClassMethodsOf,
  classStaticFieldStorageOf,
  classStaticMemberOf,
  constructorViewShapesOf,
  type ClassStaticFieldStorage
} from '../class-layout.js'
import { cppVirtualMemberName } from '../virtual-methods.js'
import {
  cppAbiParameterType,
  cppBodyName,
  cppCallableDeclarationTagName,
  cppClassName,
  cppConstructName,
  cppRecordFieldName,
  cppRecordFieldPresenceName,
  cppRecordStructName,
  cppResultTypeOf,
  cppStringLiteral,
  literalPropertyKeyText,
  cppTypeOf,
  cppUndefinedIn,
  cppUndefinedValue
} from '../types.js'
import { alignedValueText } from '../emit-narrowing.js'
import { operationConversionText } from '../emit-certified-conversion.js'
import { nativeMethodValueRecipeText } from '../emit-native-method.js'
import { computedOverriddenMethodValueText, heldMethodCopyOf } from './computed-method-value.js'
import { nativePrototypeMethodFallbackText } from './native-prototype.js'
import {
  classDynamicMethodShadowOf,
  classFamilyMayAllocate,
  classMethodFamilyHasNativeBody,
  classMethodReadMayMissAbstractly,
  classMethodValueArmsOf,
  classPrototypeMethodKeysOf,
  classPrototypeMethodValueArmsOf,
  virtualDispatchFor
} from '../../../projection/dispatch.js'

/**
 * Reading a class's own members as VALUES: an instance's methods and
 * accessors (`classMemberText`), and a class value's own static methods and
 * accessors (`classConstructorStaticMemberText`) -- `emit-properties.ts`'s
 * twin pair for the one receiver kind whose `[[Get]]` needs a class layout to
 * answer at all.
 *
 * Split out of `emit-properties.ts` (2026-09-03) to keep that file under the
 * architecture gate's per-file line cap -- a directory split, not a design
 * change: `emitGet` still dispatches here for a `class-ref`/`constructor-
 * family` receiver exactly as it dispatched to these same two functions when
 * they lived inline.
 */

/**
 * The `environment` half of the `CallableObject{invoke, environment}` a method
 * READ produces.
 *
 * `emitAllocateCallable` builds this for a closure literal; a method reached
 * through `[[Get]]` needs the identical thing and used to hard-code `nullptr`
 * for it. That is only correct when the method's body captures nothing. When
 * it does capture -- a class declared inside a function, whose method reads
 * that function's local -- the thunk casts the `void*` it is handed to the
 * body's environment struct and dereferences it unconditionally
 * (`translation-unit.ts` writes that cast), so a `nullptr` there is a null
 * dereference at the first captured read. It was reached, certified clean and
 * segfaulted: such a program compiles, clang accepts it, and
 * `make(41)` dies on `gea_e->c0`. The environment is not optional information
 * this can default; it is the frame the body will read.
 *
 * For an instance method the class evaluation has already captured all
 * fields. A Get retains that environment in the extracted Function, so
 * invoking it later never consults the caller's lexical frame or receiver.
 *
 * Other method fields are read with `bindingReference` in the frame performing the
 * READ, which is the same rule `emitAllocateCallable` uses in the frame
 * performing the allocation -- and it is what makes this fail closed rather
 * than guess: a read from a frame that cannot name the captured cell raises
 * `bindingReference`'s own "a cell owned by another callable frame" refusal
 * instead of producing a pointer to nothing.
 *
 * Two shapes are refused outright rather than rendered, because this returns
 * an EXPRESSION and neither can be expressed without emitting a statement
 * first:
 *
 * - a BOXED slot, whose box `emitAllocateCallable` declares with
 *   `ensureBoxedSlotDeclared` ahead of the environment build;
 * - a captured RECEIVER, whose field is this frame's own `gea_this` -- which
 *   exists only if the reading frame has a receiver at all, a fact this
 *   expression-level path has no way to establish.
 */
export const methodEnvironmentText = (ctx: EmitContext, callable: FunctionId, what: string, state?: string): string => {
  const admission = ctx.captures.of(callable)
  if (admission.kind === 'none') return 'nullptr'
  if (admission.kind === 'refused') {
    throw createCppEmitBlockedError('capture:refused', `${what} reads a method whose environment cannot be built: ${admission.reason}`)
  }
  const owner = ctx.captures.classMethodOwner(callable)
  if (owner !== null) {
    if (!state) throw createCppEmitBlockedError('capture:class-method', `${what} has no prototype evaluation`)
    return `gea::packTransientEnvironment(*gea::nativeClassMemberEnvironment<${cppClassName(owner)}, ${cppEnvironmentStructName(callable)}>(${state}))`
  }
  if (admission.layout.slots.some((slot) => slot.boxed)) {
    throw createCppEmitBlockedError(
      'capture:boxed',
      `${what} reads a method that captures a cell shared by aliasing; its box is declared by a statement, and a method read renders as an expression`
    )
  }
  if (admission.layout.receiver !== null) {
    throw createCppEmitBlockedError(
      'capture:receiver',
      `${what} reads a method that captures an enclosing frame's receiver; the environment would name this frame's own "this", which a method read cannot prove it has`
    )
  }
  const fields = [
    ...admission.layout.slots
      .filter((slot) => slot.frame === undefined)
      .map((slot) => {
        const text = bindingReference(ctx, slot.declaration, `a capture of ${callable}`).name
        return slot.boxed ? text : captureFieldText(ctx, slot.declaration, slot.representation, text)
      }),
    ...admission.layout.frames.map((frame) => frameHandleText(ctx, frame))
  ]
  // Packed by the same authority the allocation path uses, so a method read
  // and a closure allocation of the same function agree on where the captured
  // state lives; `emitAllocateCallable` states the reasoning.
  return `gea::packEnvironment(${cppEnvironmentStructName(callable)}{${fields.join(', ')}})`
}

/** A class member's published carrier is unchanged by materialization. */
export interface ClassMemberValue {
  readonly text: string
  readonly spelling: string | null
}

export interface ComputedPrototypeMethodValue extends ClassMemberValue {
  readonly carrier: Representation
}

/**
 * One prototype method materialised at the callable convention a particular
 * property read publishes.
 *
 * Kept beside `classMemberText` because a constant `object.method` read and a
 * computed `object[key]` read must build the identical function object.  The
 * latter merely chooses between several such objects at run time; it does not
 * get a second opinion about thunk ABIs, receiver binding or captured state.
 */
export const classMethodValueText = (
  ctx: EmitContext,
  operation: GetOperation,
  key: string,
  method: ClassLayout['methods'][number],
  // The carrier the read publishes: its logical-this native convention for a typed
  // read, or the read's own `dynamic` carrier for a computed key the census
  // could not type (`d[String(k)]()`), which boxes the method with
  // `receivesThis` so the call's `callWithReceiver` hands the instance back.
  valueRepresentation: Representation = operation.result.representation,
  receiverText: string = operandText(ctx, operation.receiver),
  receiverRepresentation: Representation = operation.receiver.representation
): { readonly text: string; readonly type: string; readonly environment: string } => {
  if (!method.callable) {
    throw createCppEmitBlockedError(
      `property-access:${representationKey(operation.receiver.representation)}:get:false`,
      `method "${key}" names no body to take a function object of`
    )
  }
  const valueType = cppTypeOf(valueRepresentation)
  const bodyAbi = ctx.abiOfCallable(method.callable)
  if (bodyAbi === null) throw createCppEmitBlockedError('call-abi:class-method', `method "${key}" body has no callable convention`)
  const bodyRepresentation: Representation = { kind: 'function-value-dispatch', abi: bodyAbi }
  const owner = [...ctx.classes.values()].find((layout) =>
    layout.methods.some((entry) => entry.callable === method.callable && entry.key === key)
  )
  if (owner === undefined) throw createCppEmitBlockedError('call-abi:class-method-owner', `method "${key}" has no declaring prototype`)
  const override =
    receiverRepresentation.kind === 'class-ref' && !dispatchesStatically(ctx, operation.receiver)
      ? classMethodOverrideOf(ctx.classes, receiverRepresentation.declaration, key)
      : null
  // A shadow only a dynamic write installs has no slot: it is read from the
  // instance's expando table (`ClassLayout.dynamicMethodShadows`).
  // A read only a resolved call consumes is the callee of that call, which
  // checks the expando table itself (`CallOperation.expandoShadowGuard`).
  const shadowed =
    override === null &&
    !ctx.deferredMethodValues.has(operation.result.id) &&
    receiverRepresentation.kind === 'class-ref' &&
    !dispatchesStatically(ctx, operation.receiver) &&
    classDynamicMethodShadowOf(ctx.classes, receiverRepresentation.declaration, key)
  const heldReceiver = override === null && !shadowed ? receiverText : 'gea_method_receiver'
  const state = `${heldReceiver}->gea_method_state`
  const environment = methodEnvironmentText(ctx, method.callable, `a "get" of "${key}"`, state)
  const payload = `${cppTypeOf(bodyRepresentation)}{${cppThunkEntryText(ctx, method.callable)}, ${environment}}`
  const bodyValue = `gea::nativeClassMethodValue<${cppClassName(owner.declaration)}, &${cppCallableDeclarationTagName(method.callable)}>(${state}, ${payload})`
  const carrier = prototypeMethodCarrierOf(valueRepresentation)
  const materialized =
    nativeMethodValueRecipeText(ctx, operation, key, bodyRepresentation, carrier, bodyValue, 'prototype', method.callable) ??
    operationConversionText(ctx, operation, 'method-frame', bodyRepresentation, carrier, bodyValue)
  if (materialized === null) {
    throw createCppEmitBlockedError(
      `conversion:${representationKey(bodyRepresentation)}->${representationKey(carrier)}`,
      `method "${key}" body convention cannot fill its published method-value convention`
    )
  }
  const publicAbi = abiOfCallee(carrier)
  // A prototype adapter stores the source only, so every instance shares
  // it safely; each invocation supplies its own logical receiver.
  const originalMethod =
    publicAbi !== null && abiKey(publicAbi) !== abiKey(bodyAbi)
      ? `gea::nativeClassAdaptedMethodValue<${cppClassName(owner.declaration)}, &${cppCallableDeclarationTagName(method.callable)}, ${cppTypeOf(carrier)}>(${state}, [&]() { return ${materialized}; })`
      : materialized
  const originalValue =
    carrier === valueRepresentation
      ? originalMethod
      : operationConversionText(ctx, operation, 'method-frame', carrier, valueRepresentation, originalMethod)
  if (originalValue === null)
    throw createCppEmitBlockedError(
      `conversion:${representationKey(carrier)}->${representationKey(valueRepresentation)}`,
      `method "${key}" cannot fill its optional property read`
    )
  const fallback = nativePrototypeMethodFallbackText(
    ctx,
    receiverRepresentation,
    key,
    owner,
    valueRepresentation,
    heldReceiver,
    originalValue,
    dispatchesStatically(ctx, operation.receiver)
  )
  if (shadowed) {
    const slot: Representation = { kind: 'function-value-dispatch', abi: { ...bodyAbi, receiver: null } }
    const stored = `gea::detail::DynamicCarrier<${cppTypeOf(slot)}>::in(*gea_method_shadow, 0)`
    const owned =
      nativeMethodValueRecipeText(ctx, operation, key, slot, valueRepresentation, stored, 'own', null) ??
      operationConversionText(ctx, operation, 'method-frame', slot, valueRepresentation, stored)
    if (owned === null) {
      throw createCppEmitBlockedError(
        `conversion:${representationKey(slot)}->${representationKey(valueRepresentation)}`,
        `a dynamically shadowed method "${key}" cannot fill its published method-read convention`
      )
    }
    const text =
      `([&]() -> ${valueType} { const auto& ${heldReceiver} = ${receiverText}; ` +
      `if (gea::detail::nativeExpandoPresent(${heldReceiver})) { if (const auto gea_method_shadow = gea::detail::nativeExpandoOwnValue(${heldReceiver}, ${JSON.stringify(key)})) return ${owned}; } ` +
      `return ${fallback}; })()`
    return { text, type: valueType, environment }
  }
  if (override === null) return { text: fallback, type: valueType, environment }
  const ownedStorage = `${heldReceiver}->${cppRecordFieldName(key)}`
  const owned =
    nativeMethodValueRecipeText(ctx, operation, key, override.value, valueRepresentation, ownedStorage, 'own', null) ??
    operationConversionText(ctx, operation, 'method-frame', override.value, valueRepresentation, ownedStorage)
  if (owned === null) {
    throw createCppEmitBlockedError(
      `conversion:${representationKey(override.value)}->${representationKey(valueRepresentation)}`,
      `own method "${key}" storage cannot fill its published method-read convention`
    )
  }
  // Own function properties shadow the prototype without changing the
  // prototype's identity. Snapshot the receiver once, including detached reads.
  const text =
    `([&]() -> ${valueType} { const auto& ${heldReceiver} = ${receiverText}; ` +
    `if (${heldReceiver}->${cppRecordFieldPresenceName(key)}) return ${owned}; return ${fallback}; })()`
  return { text, type: valueType, environment }
}

const classDescendsFrom = (classes: ReadonlyMap<DeclarationId, ClassLayout>, declaration: DeclarationId, base: DeclarationId): boolean => {
  const seen = new Set<DeclarationId>()
  for (let current: DeclarationId | null = declaration; current !== null && !seen.has(current);) {
    if (current === base) return true
    seen.add(current)
    current = classes.get(current)?.base ?? null
  }
  return false
}

/**
 * A static read off a constructor family whose members ANSWER it differently,
 * as a dispatch over the class the constructor evaluates -- or `null` when
 * every member answers with the same declaration, the one-member family among
 * them, where a single rendering is exact.
 *
 * `static make()` redeclared by one subclass, a class `name` per member: a
 * family `[Base, Derived]` holding `Derived` must answer `Derived`'s. Rendering
 * the first member's answer for every value was a silent wrong answer, and it
 * is reachable as soon as a family has two members that differ --
 * `(responseType ?? DefaultResponse).make(bytes)` over a subclass
 * that declares its own `make`.
 */
const constructorFamilyMemberDispatchText = (
  ctx: EmitContext,
  receiver: Extract<Representation, { kind: 'constructor-family' }>,
  key: string,
  result: Representation,
  receiverText: () => string
): string | null => {
  if (receiver.members.length < 2) return null
  // The physical layouts of ONE generic are one constructor object with one
  // static side (`ClassLayout.staticOwner`): whichever layout the value is,
  // `Box.count` and `Box.create` are the same member, so there is nothing to
  // select between -- and no cell for the class value to select on.
  if (sharedStaticOwnerOf(ctx.classes, receiver.members) !== null) return null
  const answerOf = (declaration: DeclarationId): string => {
    const site = classStaticMemberOf(ctx.classes, declaration, key)
    if (site !== null) return site.kind === 'unknown-class' ? `unknown:${site.owner}` : `${site.kind}:${site.owner}`
    const layout = ctx.classes.get(declaration)
    if (key === 'name') return `name:${layout?.name ?? ''}`
    if (key === 'length') return `length:${layout?.length ?? ''}`
    return 'absent'
  }
  const answers = new Set(receiver.members.map(answerOf))
  if (answers.size < 2) return null
  const self = 'gea_family_receiver'
  const arms = receiver.members.map((member) => {
    if (!ctx.classes.has(member)) {
      throw createCppEmitBlockedError(
        `property-access:${representationKey(receiver)}:get:false`,
        `static "${key}" differs across a constructor family whose member ${member} has no class layout to select it by`
      )
    }
    const single: Representation = { kind: 'constructor-family', members: [member], abi: receiver.abi }
    const text = classConstructorStaticMemberTextFor(ctx, single, key, result, () => self)
    if (text === null) {
      throw createCppEmitBlockedError(
        `property-access:${representationKey(receiver)}:get:false`,
        `static "${key}" of family member ${member} has no rendering into "${representationKey(result)}"`
      )
    }
    return `if (gea_class == &gea::nativeClassMethodDeclaration<${cppClassName(member)}>) return ${text}; `
  })
  return (
    `([&](const ${cppTypeOf(receiver)}& ${self}) -> ${cppTypeOf(result)} { ` +
    `const void* gea_class = gea::constructorClassDeclaration(${self}); ${arms.join('')}` +
    `gea::detail::refusePayloadMismatch(${cppStringLiteral(`a constructor family's value evaluates none of its classes reading static "${key}"`)}); ` +
    `})(${receiverText()})`
  )
}

const dynamicConstructorActualText = (ctx: EmitContext, target: CallableAbi, actual: CallableAbi, position: number): string => {
  const parameter = actual.parameters[position]
  if (parameter === undefined) {
    throw createCppEmitBlockedError(
      'call-abi:dynamic-constructor',
      `a dynamic constructor candidate has no parameter at position ${position}`
    )
  }
  const targetRest = target.restFrom
  if (targetRest !== null && position >= targetRest) {
    const packed = target.parameters[targetRest]
    if (packed === undefined || packed.value.kind !== 'array-object') {
      throw createCppEmitBlockedError(
        'call-abi:dynamic-constructor',
        `a dynamic constructor read publishes rest slot ${targetRest} without an array-object carrier`
      )
    }
    const packedName = `gea_constructor_arg_${targetRest}`
    const packedIndex = position - targetRest
    const absent = cppUndefinedIn(packed.value.element)
    if (absent === null) {
      throw createCppEmitBlockedError(
        `conversion:undefined->${representationKey(packed.value.element)}`,
        `a dynamic constructor rest array carries "${representationKey(packed.value.element)}", which cannot state an omitted argument`
      )
    }
    const source = `(${packedName} && ${packedName}->hasElementAtIndex(${packedIndex}) ? ${packedName}->readElementAtIndex(${packedIndex}) : ${absent})`
    const converted = alignedValueText(ctx, 'class-properties/emit-class-properties.ts:259', packed.value.element, parameter.value, source)
    if (converted !== null) return converted
    throw createCppEmitBlockedError(
      `conversion:${representationKey(packed.value.element)}->${representationKey(parameter.value)}`,
      `a dynamic constructor rest element carried as "${representationKey(packed.value.element)}" cannot fill candidate parameter ${position} carried as "${representationKey(parameter.value)}"`
    )
  }
  const source = target.parameters[position]
  if (source !== undefined) {
    const converted = alignedValueText(
      ctx,
      'class-properties/emit-class-properties.ts:268',
      source.value,
      parameter.value,
      `gea_constructor_arg_${position}`
    )
    if (converted !== null) return converted
    throw createCppEmitBlockedError(
      `conversion:${representationKey(source.value)}->${representationKey(parameter.value)}`,
      `dynamic constructor parameter ${position} is carried as "${representationKey(source.value)}", while the selected class expects "${representationKey(parameter.value)}"`
    )
  }
  // The omission `dynamicConstructorConversionsOf` certifies as `undefined` -> parameter.
  const omitted =
    cppUndefinedIn(parameter.value) ??
    alignedValueText(ctx, 'class-properties/emit-class-properties.ts:omitted', { kind: 'undefined' }, parameter.value, cppUndefinedValue)
  if (omitted !== null) return omitted
  throw createCppEmitBlockedError(
    `conversion:undefined->${representationKey(parameter.value)}`,
    `a dynamic constructor can omit candidate parameter ${position}, whose "${representationKey(parameter.value)}" carrier cannot hold undefined`
  )
}

const dynamicConstructorCandidateText = (ctx: EmitContext, target: CallableAbi, declaration: DeclarationId, state: string): string => {
  const layout = ctx.classes.get(declaration)
  const actual = layout?.construct
  const instance = layout?.instance
  if (actual == null || instance == null || instance.kind !== 'class-ref') {
    throw createCppEmitBlockedError(
      'call-abi:dynamic-constructor',
      `runtime class ${declaration} can inhabit this receiver but publishes no class construction convention`
    )
  }
  if (actual.receiver !== null) {
    throw createCppEmitBlockedError(
      'call-abi:dynamic-constructor',
      `runtime class ${declaration}'s construct convention unexpectedly declares a receiver`
    )
  }
  if (actual.restFrom !== null && actual.restFrom !== target.restFrom) {
    throw createCppEmitBlockedError(
      'call-abi:dynamic-constructor',
      `runtime class ${declaration}'s rest slot ${actual.restFrom} cannot be adapted from dynamic constructor rest slot ${String(target.restFrom)}`
    )
  }
  const actuals = actual.parameters.map((parameter, position) => {
    if (actual.restFrom !== position) return dynamicConstructorActualText(ctx, target, actual, position)
    const source = target.parameters[position]
    if (source === undefined) {
      if (parameter.value.kind !== 'array-object') {
        throw createCppEmitBlockedError('call-abi:dynamic-constructor', `runtime class ${declaration}'s rest slot is not an array-object`)
      }
      return `gea::makeRef<gea::ArrayObject<${cppTypeOf(parameter.value.element)}>>()`
    }
    const converted = alignedValueText(
      ctx,
      'class-properties/emit-class-properties.ts:308',
      source.value,
      parameter.value,
      `gea_constructor_arg_${position}`
    )
    if (converted !== null) return converted
    throw createCppEmitBlockedError(
      `conversion:${representationKey(source.value)}->${representationKey(parameter.value)}`,
      `runtime class ${declaration}'s rest carrier "${representationKey(parameter.value)}" cannot be filled from "${representationKey(source.value)}"`
    )
  })
  const invocation = `${cppConstructName(declaration)}(${['static_cast<gea::NativeClassMethodState*>(gea_environment)', ...actuals].join(', ')})`
  const result = alignedValueText(ctx, 'class-properties/emit-class-properties.ts:316', instance, target.result, invocation)
  if (result === null) {
    throw createCppEmitBlockedError(
      `conversion:${representationKey(instance)}->${representationKey(target.result)}`,
      `runtime class ${declaration}'s instance carrier "${representationKey(instance)}" cannot satisfy dynamic constructor result "${representationKey(target.result)}"`
    )
  }
  const formals = target.parameters.map((parameter, position) => `${cppAbiParameterType(parameter)} gea_constructor_arg_${position}`)
  const thunk = `+[](void* gea_environment${formals.length === 0 ? '' : `, ${formals.join(', ')}`}) -> ${cppResultTypeOf(target.result)} { return ${result}; }`
  return `${cppTypeOf({ kind: 'constructor-value-dispatch', abi: target })}{${thunk}, gea::nativeClassMethodEnvironment(${state})}`
}

const dynamicClassConstructorText = (ctx: EmitContext, operation: GetOperation): ClassMemberValue => {
  const receiver = operation.receiver.representation
  const result = operation.result.representation
  if (receiver.kind !== 'class-ref') {
    throw createCppEmitBlockedError('call-abi:dynamic-constructor', 'a dynamic class constructor read has no class-ref receiver')
  }
  // The constructor as an object only: its class evaluation, which every
  // instance holds as the state its construct function adopted -- the
  // runtime class's own, whatever class the receiver is typed as.
  if (result.kind === 'constructor-identity') {
    return { text: `${operandText(ctx, operation.receiver)}->gea_method_state`, spelling: cppTypeOf(result) }
  }
  if (result.kind !== 'constructor-value-dispatch') {
    throw createCppEmitBlockedError(
      `physical-cpp-type:${representationKey(result)}`,
      `"constructor" of class ${receiver.declaration} is carried as "${representationKey(result)}", not a dispatching constructor`
    )
  }
  if (result.abi.receiver !== null) {
    throw createCppEmitBlockedError(
      'call-abi:dynamic-constructor',
      `"constructor" of class ${receiver.declaration} publishes a construct receiver`
    )
  }
  if (result.abi.result.kind === 'dynamic') {
    throw createCppEmitBlockedError(
      'call-abi:dynamic-constructor',
      `"constructor" of typed class ${receiver.declaration} publishes a dynamic constructed result, which would box the native instance`
    )
  }
  const candidates = runtimeClassLayoutsOf(ctx.classes)
    .map((layout) => layout.declaration)
    .filter((declaration) => classDescendsFrom(ctx.classes, declaration, receiver.declaration))
    .sort((left, right) => String(left).localeCompare(String(right)))
  if (candidates.length === 0) {
    throw createCppEmitBlockedError(
      `property-access:${representationKey(receiver)}:get:false`,
      `"constructor" of class ${receiver.declaration} has no runtime class candidates`
    )
  }
  const receiverText = operandText(ctx, operation.receiver)
  const carrier = cppTypeOf(result)
  const branches = candidates.map(
    (declaration) =>
      `if (gea::host::hasNativeClassLayoutRef<${cppClassName(declaration)}>(${receiverText})) return ${dynamicConstructorCandidateText(ctx, result.abi, declaration, `${receiverText}->gea_method_state`)};`
  )
  const failure =
    `std::fprintf(stderr, "gea: constructor read found an unregistered runtime class for ${String(receiver.declaration)}\\n"); ` +
    'std::abort();'
  return { text: `[&]() -> ${carrier} { ${branches.join(' ')} ${failure} }()`, spelling: carrier }
}

/**
 * A class receiver's key, resolved against what the class and everything it
 * inherits actually have.
 *
 * A field is instance storage and loads with `->`; a method is not stored on
 * the instance at all -- it lives on the prototype -- so loading it as a member
 * reads a struct field that does not exist. `[[Get]]` of a method yields the
 * function object itself, which for a class whose family is closed is the one
 * pointer pair that implements it.
 *
 * An inherited member needs nothing special once the lookup finds it: the
 * emitted struct really derives from its base's (`records.ts`), so an inherited
 * field is the same `->` on the same object, and an inherited method's body
 * takes the base's receiver type, which a `shared_ptr` to the derived class
 * converts to on its own. What the lookup must not do is find a member whose
 * storage nothing initializes -- which is why the base's construction has to
 * run before this path exists at all, not after.
 */
/**
 * What a reactive class-field read obliges a consumer to do, decided from the
 * projected class layout alone.
 *
 * Lifted out of `classMemberText` so this fact has ONE authority with two
 * callers -- the walk that records it before the body renders
 * (`reactive-dependencies.ts`) and the JSX consumer that reads it back. It was
 * a side effect of whichever resolver happened to spell the access, which is
 * how a fact goes missing: an access answered by an earlier rung of the ladder
 * recorded nothing, and the consumer silently sampled instead of subscribing.
 *
 * `revision` and `cell` are the same fact told two ways. A field whose C++
 * carrier CAN be a cell is subscribed through that cell; one whose cannot --
 * an array -- is subscribed through the companion revision cell, which is also
 * what a write reached through the value has to tick. Which of the two a field
 * fell into is `records.ts`'s answer during struct rendering
 * (`representationCanCell`), which no plugin-time fact can state, so it is
 * asked of `revisions` here rather than re-derived.
 *
 * Gated on `operation.reactive`, filled at lowering from the plugin's own
 * table having walked this exact inheritance chain once, rather than asking
 * "is this field reactive at all" a second time.
 */
export interface ReactiveClassFieldRead {
  readonly kind: 'revision' | 'cell'
  readonly origin: ReactiveRevisionOrigin
}

export const reactiveClassFieldClaim = (ctx: EmitContext, operation: GetOperation): ReactiveClassFieldRead | null => {
  if (operation.reactive !== true) return null
  const receiver = operation.receiver.representation
  if (receiver.kind !== 'class-ref') return null
  const key = ctx.staticKeyTexts.get(operation.key.value)
  if (key === undefined) return null
  const site = classMemberOf(ctx.classes, receiver.declaration, key)
  if (!site || site.kind !== 'field') return null
  const struct = cppClassName(site.owner)
  // Lowering marks a read reactive from the plugin's statement; whether the
  // field kept a cell is the struct's own answer, which may be narrower (a
  // component field nothing changes after construction stays a plain member).
  const revision = ctx.hosts.reactive.revisions.get(struct)?.has(key) === true
  if (!revision && ctx.hosts.reactive.celled.get(struct)?.has(key) !== true) return null
  return {
    kind: revision ? 'revision' : 'cell',
    origin: { struct, key, receiver: operation.receiver }
  }
}

/**
 * The revision cells a getter read's result belongs to, or `null`:
 * `this.curGen` where `curGen` returns `this.w1` or `this.w2` (see
 * `accessorRevisionFieldsOf`). Only a getter this read calls directly -- an
 * overridden one dispatches to a body chosen at run time, whose answer is not
 * this one's.
 */
export const reactiveAccessorClaim = (ctx: EmitContext, operation: GetOperation): ReactiveRevisionOrigin | null => {
  const answers = ctx.hosts.reactive.accessorRevisionFields
  if (answers === undefined || answers.size === 0) return null
  const receiver = operation.receiver.representation
  if (receiver.kind !== 'class-ref') return null
  const key = ctx.staticKeyTexts.get(operation.key.value)
  if (key === undefined) return null
  const site = classMemberOf(ctx.classes, receiver.declaration, key)
  if (site?.kind !== 'accessor' || !site.accessor.getter) return null
  if (classFamilyOverridesOf(ctx.classes, receiver.declaration, key).length > 0) return null
  const fields = answers.get(site.accessor.getter)
  if (fields === undefined || fields.length === 0) return null
  const [first, ...rest] = fields.map((field): ReactiveRevisionOrigin => ({
    struct: field.struct,
    key: field.key,
    receiver: operation.receiver,
    throughAccessor: true
  }))
  return rest.length === 0 ? first! : { ...first!, also: rest }
}

/**
 * The key of a method read that always misses: the receiver's family has no
 * override and only an abstract declaration under the key, so an instance
 * (constructed by reflection) has no own or inherited member there and the
 * read is `undefined`. `emit-callable.ts` asks this of a callee so the call
 * raises its TypeError itself, after the arguments are evaluated.
 */
export const abstractMissReadKeyOf = (ctx: EmitContext, operation: GetOperation): string | null => {
  const receiver = operation.receiver.representation
  if (receiver.kind !== 'class-ref' || operation.result.representation.kind !== 'function-value-dispatch') return null
  const key = ctx.staticKeyTexts.get(operation.key.value)
  if (key === undefined) return null
  const site = classMemberOf(ctx.classes, receiver.declaration, key)
  if (site?.kind !== 'method' || site.method.callable !== null || dispatchesStatically(ctx, operation.receiver)) return null
  if (classFamilyOverridesOf(ctx.classes, receiver.declaration, key).length > 0) return null
  if (!classFamilyMayAllocate(ctx.classes, receiver.declaration)) return null
  return classMethodFamilyHasNativeBody(ctx.classes, receiver.declaration, key) &&
    classMethodReadMayMissAbstractly(ctx.classes, receiver.declaration, key)
    ? key
    : null
}

export const classMemberText = (ctx: EmitContext, operation: GetOperation): ClassMemberValue | null => {
  const receiver = operation.receiver.representation
  if (receiver.kind !== 'class-ref') return null
  // A key only known at runtime names no member of the layout -- the layout is
  // keyed by source spelling -- so this path declines rather than refusing,
  // and the walk reaches the dynamic-property sidecar. Declining is the whole
  // difference between "this compiler cannot compile `(this as any)[key]`" and
  // "that access is answered by the object's own sidecar": the class layout is
  // simply not the authority for a key it cannot see.
  const key = ctx.staticKeyTexts.get(operation.key.value)
  if (key === undefined) return null
  // A generic method's copies share its key; the one this read holds is the
  // one it materializes (`heldMethodCopyOf`).
  const held = abiOfCallee(operation.result.representation)
  const found = classMemberOf(ctx.classes, receiver.declaration, key)
  const site = found?.kind === 'method' && held !== null ? { ...found, method: heldMethodCopyOf(ctx, found.method, key, held) } : found
  if (!site) {
    // A base-typed handle can carry a descendant whose generated field
    // dispatcher does answer this key, and a statically typed intersection can
    // add an own property that lives in the native expando table. Both are the
    // dynamic-property sidecar case, not a reason to box the receiver. Decline
    // here so `nativeSidecarGetText` performs the actual runtime field/expando
    // lookup and tag-checks the result against this read's published carrier.
    // `constructor` is the one prototype intrinsic that is not an own field or
    // expando. Its value is selected from the receiver's allocation identity,
    // because a base-typed handle may hold a subclass and polymorphic clone
    // methods must allocate that subclass again.
    if (key !== 'constructor') return null
    return dynamicClassConstructorText(ctx, operation)
  }
  if (site.kind === 'unknown-class') {
    throw createCppEmitBlockedError(
      `property-access:${representationKey(receiver)}:get:false`,
      `a "get" of "${key}" reaches class ${site.owner}, whose members no class evaluation published`
    )
  }
  if (site.kind === 'field') {
    // A celled field renders its read exactly as any other field does -- the
    // cell converts to `const T&` -- so this declines and lets the ordinary
    // member access below produce the line. The note a JSX consumer needs to
    // subscribe rather than sample is not decided here: it is a question about
    // the projected class layout, settled for the whole body before a line is
    // printed (`reactiveClassFieldClaim`, walked by `reactive-dependencies.ts`).
    return null
  }
  // The class's family has to be CLOSED at this key for a direct bind to be
  // right. Both branches below name one body -- the accessor's getter, or the
  // method's callable -- and a receiver annotated as a base can hold anything
  // derived from it, so a key some subclass redeclares reaches the wrong body
  // for every instance of that subclass. Nothing about that shows up later: it
  // compiles, it links, and it runs the base's implementation. A tree walk is the worked case -- a
  // base `Node.collectSelf` is empty and every subclass overrides it, so a
  // bound base body collected nothing, with no diagnostic anywhere.
  //
  // `virtual-methods.ts` puts a dispatch member on such a family's root struct,
  // and `ctx.virtualDispatch` names every one it really emitted. A key it did
  // not -- an accessor, or a family whose implementations disagree on their
  // convention -- is refused rather than bound: a named refusal is a report
  // somebody can act on, and the direct bind is not.
  const overriding = classFamilyOverridesOf(ctx.classes, receiver.declaration, key)
  // `super.m()` is the one member access the language binds STATICALLY: 13.3.7
  // resolves it against the home object's prototype, not against the object,
  // and dispatching it would re-enter the override that wrote it -- an override's
  // `update` calling `super.update(force)` recursed until
  // the stack ran out. The receiver tells them apart on its own: `ir/lower.ts`
  // mints a `receiver` operation for `this` at the frame's own class and for
  // `super` at the BASE's, so a receiver-defined value carrying any other class
  // than this frame's receiver is a super access and nothing else.
  const isSuperAccess = dispatchesStatically(ctx, operation.receiver)
  const role = site.kind === 'accessor' ? 'get' : 'call'
  const dispatchAbi = virtualDispatchFor(
    ctx.virtualDispatch,
    receiver.declaration,
    key,
    role,
    abiOfCallee(operation.result.representation),
    (abi) => abi
  )?.entry
  const dispatchable = dispatchAbi !== undefined
  if (overriding.length > 0 && !isSuperAccess && !dispatchable) {
    throw createCppEmitBlockedError(
      `property-access:${representationKey(receiver)}:get:false`,
      `"${key}" of class ${site.owner} is redeclared by ${overriding.join(', ')}, so a receiver typed as ${receiver.declaration} needs dynamic dispatch, which this unit emitted no member for; binding one body would run ${site.owner}'s for every instance of a subclass`
    )
  }
  // An accessor-backed member is read by *calling* its getter, not by taking a
  // function object of it: `box.value` is the number the getter returns. The
  // call is direct rather than through a callable carrier because the class's
  // family is closed here -- the layout names exactly one body -- and going
  // through a carrier would allocate a pointer pair only to invoke it at once.
  if (site.kind === 'accessor') {
    // An overridden getter is dispatched through the object, exactly as an
    // overridden method is: `escalation.label` on a receiver typed `Rule` must
    // reach `EscalationRule`'s getter. The member is declared on the family's
    // root, so any `Ref` to the root or below names it without a cast.
    // The getter answers in its own carrier; the read publishes the IR's,
    // which is wider wherever the read sits in an optional chain
    // (`timeoutContext?.timeoutForSocketRead` is `Timeout | null |
    // undefined`), so the call enters it the way a field load does.
    const published = (from: Representation | undefined, text: string): ClassMemberValue => {
      const target = operation.result.representation
      if (from === undefined || from.kind === 'void' || target.kind === 'void' || cppTypeOf(from) === cppTypeOf(target))
        return { text, spelling: null }
      const converted = alignedValueText(ctx, 'emit-class-properties.ts:accessor-read', from, target, text)
      if (converted === null) {
        throw createCppEmitBlockedError(
          `conversion:${representationKey(from)}->${representationKey(target)}`,
          `getter "${key}" of class ${site.owner} answers "${representationKey(from)}", and this read publishes "${representationKey(target)}"`
        )
      }
      return { text: converted, spelling: null }
    }
    if (overriding.length > 0 && !isSuperAccess && dispatchable) {
      return published(dispatchAbi.result, `${operandText(ctx, operation.receiver)}->${cppVirtualMemberName(key, 'get')}()`)
    }
    if (!site.accessor.getter) {
      throw createCppEmitBlockedError(
        `property-access:${representationKey(receiver)}:get:false`,
        `accessor "${key}" of class ${site.owner} declares only a setter, so reading it has no body to call`
      )
    }
    return published(
      ctx.abiOfCallable(site.accessor.getter)?.result,
      `${cppBodyName(site.accessor.getter)}(${operandText(ctx, operation.receiver)})`
    )
  }
  if (overriding.length > 0 && !isSuperAccess && !ctx.virtualCallees.has(operation.result.id)) {
    const selected = computedOverriddenMethodValueText(ctx, operation, key, (method) => classMethodValueText(ctx, operation, key, method))
    return { text: selected.text, spelling: selected.type }
  }
  // An ABSTRACT declaration roots the family and owns no body, so there is no
  // function object to materialise: the only thing this read can publish is
  // the dispatch itself. `emit.ts` already refuses any virtual callee that is
  // not consumed as a callee, so a program that took this value rather than
  // calling it is named there rather than handed a base body it has none of.
  if (overriding.length > 0 && !isSuperAccess && site.method.callable === null) {
    // Asked, not re-derived: `virtualCalleeClaim` settled which reads dispatch
    // before this body rendered, and a read this branch reached that it did not
    // claim is one whose dispatch member this unit never emitted.
    if (!ctx.virtualCallees.has(operation.result.id)) {
      throw createCppEmitBlockedError('call-abi:virtual-dispatch', `virtual dispatch ABI for "${key}" was not retained`)
    }
    return { text: '', spelling: null }
  }
  // An ABSTRACT declaration with no implementation, read through a family the
  // allocation census proves never has an instance:
  // no value exists to read the member from, so the read cannot execute. The
  // trap states that fact at the read's own published carrier -- nothing is
  // boxed and no other class's body is invented. It is gated on exactly the
  // proof certification uses (`classFamilyMayAllocate`) to waive its
  // `computed-class-method-virtual` demand; a family that may allocate stays a
  // refusal below. `super.m()` binds statically (13.3.7) and stays a refusal.
  if (site.method.callable === null && !isSuperAccess && !classFamilyMayAllocate(ctx.classes, receiver.declaration)) {
    const carrier = cppTypeOf(operation.result.representation)
    const failure =
      `std::fprintf(stderr, "gea: \\"${key}\\" of class ${String(site.owner)} is abstract and no instance of its class family exists\\n"); ` +
      'std::abort();'
    return { text: `[]() -> ${carrier} { ${failure} }()`, spelling: carrier }
  }
  // An instance of the abstract class itself (constructed by reflection, with
  // nothing below it redeclaring the key) misses the lookup: the read is
  // `undefined`, which the dispatch carrier's empty callable stands for. A
  // call of it raises the TypeError JS raises for calling `undefined`, after
  // the arguments are evaluated (`emitCall`). Certification refuses any other
  // carrier.
  if (abstractMissReadKeyOf(ctx, operation) !== null) {
    const carrier = cppTypeOf(operation.result.representation)
    return { text: `${carrier}()`, spelling: carrier }
  }
  // Certification requires a native implementation family for an evaluated
  // method read. A declaration without a body cannot provide a callable:
  // JavaScript can still construct its class through an erased assertion.
  if (site.method.callable === null && !isSuperAccess) {
    throw createCppEmitBlockedError(
      'property-access:computed-class-method-virtual',
      `native method "${key}" of class ${String(site.owner)} has no executable source implementation or override family`
    )
  }
  const materialized = classMethodValueText(ctx, operation, key, site.method)
  // An overridden method goes through the object instead: the callee is
  // recorded for `emit-callable.ts` to render as `receiver->member(args)`, and
  // deliberately NOT as a direct callee -- a second, name-bound path to the
  // same value is exactly the drift that would reinstate the base's body.
  // `virtualCalleesUsed` is what proves every one of them was really called.
  if (overriding.length > 0 && !isSuperAccess) {
    // Asked, not re-derived: `virtualCalleeClaim` settled which reads dispatch
    // before this body rendered, and a read this branch reached that it did not
    // claim is one whose dispatch member this unit never emitted.
    if (!ctx.virtualCallees.has(operation.result.id)) {
      throw createCppEmitBlockedError('call-abi:virtual-dispatch', `virtual dispatch ABI for "${key}" was not retained`)
    }
    return { text: materialized.text, spelling: materialized.type }
  }
  // Materialization stores the source Function object only. The settled native
  // call target supplies the logical receiver separately at each invocation.
  return { text: materialized.text, spelling: materialized.type }
}

/**
 * The member and convention an overridden method read has to be DISPATCHED
 * through, or `null` for every read that is not one.
 *
 * A direct bind is only right while nothing below the receiver's class
 * redeclares the key; where something does, the call has to go through the
 * object. That is the same family-closure question `classMemberText` resolves
 * to choose its own spelling, and it is decided entirely from the projected
 * layouts and the dispatch table this unit emitted -- so it is stated here and
 * recorded by `emit.ts`'s prepass, rather than as a side effect of the two
 * branches that happen to spell such a read.
 *
 * `super.m()` is excluded for the reason 13.3.7 gives: the language binds it
 * statically, and dispatching it re-enters the override that wrote it.
 */
export const virtualCalleeClaim = (
  ctx: EmitContext,
  operation: GetOperation
): { readonly member: string; readonly abi: CallableAbi } | null => {
  // Only immediate virtual calls reach this prepass. For checked indexed
  // accesses the IR proved that the call holds the Get's present payload.
  const source = operation.receiver.representation
  const receiver = source.kind === 'optional' ? source.payload : source
  if (receiver.kind !== 'class-ref') return null
  const key = ctx.staticKeyTexts.get(operation.key.value)
  if (key === undefined) return null
  if (classMemberOf(ctx.classes, receiver.declaration, key)?.kind !== 'method') return null
  if (classFamilyOverridesOf(ctx.classes, receiver.declaration, key).length === 0) return null
  if (dispatchesStatically(ctx, operation.receiver)) return null
  if (classPrototypeMethodMutableOf(ctx.classes, receiver.declaration, key)) return null
  // A dynamic shadow (`ClassLayout.dynamicMethodShadows`) keeps the virtual call:
  // the call checks the expando table before dispatching (`CallOperation.expandoShadowGuard`).
  if (classMethodOverrideOf(ctx.classes, receiver.declaration, key) !== null) return null
  // One copy of a generic method dispatches through that copy's own member
  // (`projection/dispatch.ts`'s `virtualCopyFamiliesOf`), named by its convention.
  const found = virtualDispatchFor(
    ctx.virtualDispatch,
    receiver.declaration,
    key,
    'call',
    abiOfCallee(operation.result.representation),
    (abi) => abi
  )
  return found === undefined ? null : { member: cppVirtualMemberName(key, 'call', found.copy), abi: found.entry }
}

/**
 * A computed class-method read such as `raw[key]()` where `key` is a
 * finite `keyof` set whose literal arms share one callable convention.
 *
 * String-literal unions intentionally collapse to the native `std::string`
 * carrier, so the C++ emitter cannot branch on the key's representation.  It
 * can, however, ask the already-projected class layout for every prototype
 * method whose body converts to the read's one published callable type.  Each
 * arm is built by `classMethodValueText`, the same authority used by a static
 * `.method` read.  A key absent from that finite set falls through to the
 * ordinary missing-property failure at the caller.
 *
 * Overridden families select the exact prototype implementation from the
 * receiver allocation at READ time. A later call keeps that implementation.
 * Own fields and expando shadowing are handled by
 * `nativeSidecarGetText` before it chooses this prototype result.
 */
export const computedClassPrototypeMethodText = (ctx: EmitContext, operation: GetOperation): ComputedPrototypeMethodValue | null => {
  const receiver = operation.receiver.representation
  if (receiver.kind !== 'class-ref') return null
  const staticKey = ctx.staticKeyTexts.get(operation.key.value)
  const result = operation.result.representation
  if (result.kind === 'dynamic') {
    if (staticKey === undefined && operation.key.representation.kind !== 'string') return null
    // A computed key whose domain the IR proved (`GetOperation.provenKeyTexts`:
    // `this[ key ]` over the keys of the one parameter record a
    // `setValues( values )` method is handed) can name only those members. The method-frame
    // census publishes exactly that set (`native-method-frames.ts`), so a
    // method outside it has no certified frame and is no value this read takes.
    const keys =
      staticKey === undefined ? (operation.provenKeyTexts ?? classPrototypeMethodKeysOf(ctx.classes, receiver.declaration)) : [staticKey]
    const type = cppTypeOf(result)
    const object = operandText(ctx, operation.receiver)
    const branches: string[] = []
    for (const key of keys) {
      const arms = classPrototypeMethodValueArmsOf(ctx.classes, receiver.declaration, key)
      if (arms === null || !arms.some((arm) => arm.method !== null)) continue
      // A base-typed native reference can have a method only on some exact
      // allocations. Preserve undefined for the others and choose the method
      // at READ time, before a later call supplies a possibly new receiver.
      const selections = arms.map(({ allocation, method }) => {
        const value = method === null ? 'gea::Value()' : classMethodValueText(ctx, operation, key, method, result).text
        return `if (gea::host::hasNativeClassLayoutRef<${cppClassName(allocation)}>(${object})) return ${value};`
      })
      const selection = `${selections.join(' ')} return gea::Value();`
      branches.push(staticKey === undefined ? `if (gea_method_key == ${cppStringLiteral(key)}) { ${selection} }` : selection)
    }
    if (branches.length === 0) return null
    const keyBinding = staticKey === undefined ? `const std::string& gea_method_key = ${operandText(ctx, operation.key)}; ` : ''
    // A key naming no method can still name an accessor up the prototype
    // chain (`Material.setValues`'s `this[ key ]` for `alphaTest`); the
    // runtime's own [[Get]] reaches it through the class's prototype hook.
    const miss = staticKey === undefined ? `gea::nativeDynamicGet(${object}, gea::PropertyKey::string(gea_method_key))` : 'gea::Value()'
    return { text: `([&]() -> ${type} { ${keyBinding}${branches.join(' ')} return ${miss}; })()`, spelling: type, carrier: result }
  }
  if (staticKey !== undefined) return null
  if (result.kind !== 'function-value-dispatch') return null
  // The arms compare the key as a `std::string`; a numeric runtime key would
  // need the canonical-string comparison `gea::PropertyKey` does, and no
  // caller has asked for one yet.
  if (operation.key.representation.kind !== 'string') return null
  const target = operation.result.representation

  // Which of the class's methods this read can actually YIELD: the ones whose
  // body convention fills the carrier the read publishes. That carrier is the
  // census's answer for the key -- a `request[method]()` whose `method` is a
  // `'text' | 'arrayBuffer' | 'blob'` union publishes the join of those
  // three methods' results -- so a method outside it is a key this read cannot take,
  // and skipping it is how this walk narrows to the proven domain.
  const fillsTarget = (callable: FunctionId): boolean => {
    const bodyAbi = ctx.abiOfCallable(callable)
    if (bodyAbi === null) return false
    const bodyRepresentation: Representation = { kind: 'function-value-dispatch', abi: bodyAbi }
    const recipe = operation.methodValueRecipes?.find(
      (candidate) =>
        candidate.callable === callable &&
        candidate.origin === 'prototype' &&
        representationKey(candidate.source) === representationKey(bodyRepresentation) &&
        representationKey(candidate.target) === representationKey(target)
    )
    const node = recipe === undefined ? ctx.conversions.nodeFor(bodyRepresentation, target) : ctx.conversions.nodeById(recipe.conversion)
    return node !== null && node.capability.kind !== 'never'
  }
  const methods: { readonly key: string; readonly method: ClassLayout['methods'][number] }[] = []
  const overriddenKeys: string[] = []
  // A proven key domain (`GetOperation.provenKeyTexts`, the key's own literal
  // set when its type is one) is the set the method-frame census publishes
  // (`native-method-frames.ts`): a method outside it -- a `clone(): Request`
  // or `bytes()` whose frame happens to convert into the joined result of
  // `raw[key]()` over `keyof Body` -- has no certified frame and is no value
  // this read takes.
  const domain = operation.provenKeyTexts === undefined ? null : new Set(operation.provenKeyTexts)
  for (const { key: methodKey, method } of reachableClassMethodsOf(ctx.classes, receiver.declaration)) {
    if (domain !== null && !domain.has(methodKey)) continue
    if (method === null) {
      overriddenKeys.push(methodKey)
      continue
    }
    if (fillsTarget(method.callable)) methods.push({ key: methodKey, method })
  }
  const materialized = methods.map(({ key, method }) => ({ key, ...classMethodValueText(ctx, operation, key, method, target) }))
  for (const key of overriddenKeys) {
    // The SAME question, asked of an overridden key's every arm. Left
    // unasked, a key outside the read's domain reached
    // `classMethodValueText` anyway and refused the whole program on a
    // conversion it was never going to need: a
    // `class MyRequest extends Request` overriding `json`, whose
    // `() -> promise(dynamic)` cannot fill a read that publishes
    // `text|arrayBuffer|blob` -- and `json` is not one of the three keys the
    // read can take. Every arm must fill it, because the arm is chosen at run
    // time from the receiver's allocation and any one of them can be the
    // value this read yields.
    const arms = classMethodValueArmsOf(ctx.classes, receiver.declaration, key)
    if (arms === null || !arms.every((arm) => fillsTarget(arm.method.callable))) continue
    materialized.push({
      key,
      environment: 'nullptr',
      ...computedOverriddenMethodValueText(ctx, operation, key, (method) => classMethodValueText(ctx, operation, key, method, target))
    })
  }
  const valueType = materialized[0]?.type
  if (valueType === undefined || materialized.some((candidate) => candidate.type !== valueType)) return null
  const keyText = operandText(ctx, operation.key)
  const branches = materialized.map((candidate) => `if (gea_method_key == ${cppStringLiteral(candidate.key)}) return ${candidate.text};`)
  // What a key matching NO arm evaluates to. Over a proven-finite domain that
  // is unreachable and saying so lets the optimizer drop the tail; over an open
  // one it is the ordinary "this object has no such member", whose answer is
  // `undefined` and whose error belongs to the CALL, not to the read.
  const missText = `gea::host::unreachableValue<${valueType}>()`
  return {
    text: `([&]() -> ${valueType} { const std::string& gea_method_key = ${keyText}; ${branches.join(' ')} ` + `return ${missText}; })()`,
    spelling: valueType,
    carrier: target
  }
}

export const exactComputedPrototypeMethodText = (ctx: EmitContext, operation: GetOperation): string | null => {
  const methods = exactComputedPrototypeMethodsOf(operation, ctx.classes)
  if (methods === null) return null
  const result = operation.result.representation
  const type = cppTypeOf(result)
  const keyText = operandText(ctx, operation.key)
  const absent = cppUndefinedIn(result)
  if (absent === null) return null
  const branches = methods.map(({ key, method }) => {
    const value = method === null ? absent : classMethodValueText(ctx, operation, key, method, result).text
    return `if (gea_method_key == ${cppStringLiteral(key)}) return ${value};`
  })
  return `([&]() -> ${type} { const std::string& gea_method_key = ${keyText}; ${branches.join(' ')} return gea::host::unreachableValue<${type}>(); })()`
}

/** Static accessors can be inherited. Preserve the evaluating subclass's
 * environment and adapt the construct thunk to the declaring class ABI. */
export function staticAccessorReceiverText(source: Representation, target: Representation, text: string): string {
  if (representationKey(source) === representationKey(target)) return text
  if (
    source.kind === 'constructor-family' &&
    target.kind === 'constructor-family' &&
    source.members.length === 1 &&
    target.members.length === 1 &&
    source.abi.result.kind === 'class-ref' &&
    source.abi.result.declaration === source.members[0] &&
    target.abi.result.kind === 'class-ref' &&
    target.abi.result.declaration === target.members[0] &&
    classRefTransportKind(source.abi.result, target.abi.result) === 'upcast' &&
    abiKey({ ...source.abi, result: target.abi.result }) === abiKey(target.abi)
  )
    return `gea::upcastConstructor<${cppTypeOf(target)}, &${cppConstructThunkName(source.members[0]!)}>(${text})`
  throw createCppEmitBlockedError('property-access:static-accessor:receiver', 'Static accessor requires a compatible constructor receiver')
}

/**
 * The emitted global one `ClassName.KEY` names, or `null` when the
 * whole-program census claimed no storage for it.
 *
 * The census (`class-layout.ts`'s `censusClassStaticFieldStorage`, published
 * by `translation-unit.ts` before any body renders) is the ONLY authority
 * here -- this re-derives nothing. It records only the assignment-only idiom
 * (a key no `static` member declares) and refuses a key two writes carried
 * differently, so a name it answers for is a location whose carrier every
 * write in the program already agreed on, and a name it declines falls
 * through to whatever refusal the caller already had.
 *
 * Shared by both directions: a read (`classConstructorStaticMemberText`) and
 * a store (`emit-properties.ts`'s `emitFieldStoreLines`) must resolve the
 * same key to the same global, and two lookups written separately are how
 * they would eventually stop doing so.
 */
export const classConstructorStaticFieldStorage = (
  ctx: EmitContext,
  receiver: Representation,
  key: string
): ClassStaticFieldStorage | null => {
  if (receiver.kind !== 'constructor-family') return null
  // Along the base chain, as `classStaticMemberOf` walks it: `Derived.x`
  // after `class Base { static x = 1 }` resolves through `Derived`'s
  // `[[Prototype]]`, the base constructor, and the storage the census gave
  // `Base.x` is the one cell both spellings name. Stopping at the receiver's
  // own class found no storage, fell through to the member scan, and refused
  // the inherited field as "no emitted storage yet".
  return (
    staticFieldStorageAlongOf(ctx.classes, receiver.members, key, (owner, key) => classStaticFieldStorageOf(ctx.classes, owner, key))
      ?.value ?? null
  )
}

/**
 * The constructor view that owns `ClassName.KEY`, when some record shape a
 * class constructor is viewed as declares `KEY`.
 *
 * A constructor's own properties are one storage: `defineAspects(C, ...)`
 * writing `aspects` through a `{ aspects?: Set<symbol> }` view and
 * `C.aspects = ...` written on the class are the same property, and
 * `(this.constructor as { aspects?: ... }).aspects` must read whichever wrote
 * last. So a key a view declares lives in that view's record
 * (`gea::constructorStaticView`), never in the census's global, and reads walk
 * the base classes as the view's own reads do. Two viewed shapes declaring the
 * key would be two storages for one property, and are refused.
 */
export interface ConstructorViewField {
  readonly struct: string
  readonly field: RecordField
}

export const constructorViewFieldFor = (ctx: EmitContext, key: string): ConstructorViewField | null => {
  const owners: ConstructorViewField[] = []
  for (const { shape, field } of constructorViewFieldsOf(constructorViewShapesOf(ctx.classes), ctx.deriver, key))
    owners.push({ struct: cppRecordStructName(shape), field })
  if (owners.length > 1) {
    throw createCppEmitBlockedError(
      'property-access:constructor-view:ambiguous',
      `static "${key}" is declared by ${owners.length} record shapes class constructors are viewed as, which would be ${owners.length} storages for one own property`
    )
  }
  return owners[0] ?? null
}

/** A constructor carrier's class evaluation, the state its own-property views hang off. */
export const constructorStateText = (receiver: Representation, text: string): string | null =>
  receiver.kind === 'constructor-identity'
    ? `(${text}).get()`
    : receiver.kind === 'constructor-family'
      ? `static_cast<gea::NativeClassMethodState*>((${text}).environment)`
      : null

/**
 * The generic declaration whose layout copies all share one static side.
 * JavaScript evaluates `class Box<T>` once, so `Box.count` is one property;
 * the copies (`ClassLayout.staticOwner`) are each evaluated with their own
 * constructor state, and the root name a program reads has no cell at all
 * (`emit-bindings.ts`'s `classObjectReadsOf`).
 */
export const genericStaticOwnerOf = (ctx: EmitContext, receiver: Representation): DeclarationId | null => {
  if (receiver.kind !== 'constructor-family') return null
  const owner = sharedStaticOwnerOf(ctx.classes, receiver.members)
  if (owner === null) return null
  for (const [declaration, layout] of ctx.classes) if (declaration !== owner && layout.staticOwner === owner) return owner
  return null
}

/** The runtime state a static own property lives on; a shared generic static side never renders the receiver. */
export const constructorStaticStateText = (ctx: EmitContext, receiver: Representation, text: () => string): string | null => {
  const shared = genericStaticOwnerOf(ctx, receiver)
  return shared !== null ? `gea::sharedConstructorStaticState(${cppStringLiteral(shared)})` : constructorStateText(receiver, text())
}

export const classConstructorStaticFieldName = (ctx: EmitContext, receiver: Representation, key: string): string | null =>
  classConstructorStaticFieldStorage(ctx, receiver, key)?.name ?? null

/**
 * `classMemberText`'s twin for the constructor side: `Point.fromPolar`,
 * a static method or get-only accessor read off the class value itself
 * rather than off an instance.
 *
 * `constructor-family.members` is a list in the model (`representation/
 * model.ts`) but `deriveClassConstructor` (`representation/derive.ts`) never
 * produces more than one entry, so every member is tried and the first site
 * found wins -- the same tolerance `projectClasses` already gives a heritage
 * value naming several classes, just applied to the read instead of the base
 * link.
 *
 * A key the whole-program static-field census claimed
 * (`class-layout.ts`'s `censusClassStaticFieldStorage`, published by
 * `translation-unit.ts` before any body renders) reads its own emitted
 * global. That census records only the assignment-only idiom -- a key no
 * `static` member of the class declares -- so it can never disagree with the
 * `classStaticMemberOf` site below about which storage a key names, and it
 * is asked FIRST for exactly that reason: the site scan has no answer for a
 * key nothing declares, and would otherwise fall through to this function's
 * closing refusal.
 *
 * A DECLARED static field (`site.kind === 'field'`) is still refused by
 * name: the census skips those, so no storage was emitted for one, and
 * reading it would be a lookup path answering before its storage exists.
 */
export const classConstructorStaticMemberTextFor = (
  ctx: EmitContext,
  receiver: Representation,
  key: string,
  result: Representation,
  // Asked for only by the members that need an object: `prototype` and an
  // accessor whose getter takes a receiver. A static FIELD is a global and a
  // static METHOD is a direct call, so neither needs one -- and a generic
  // class instantiated at several layouts HAS no single class object to
  // render (`emit-bindings.ts`'s `classObjectReadsOf`), so computing this
  // eagerly refused `Box.count` for a class whose static cell was sitting
  // right there.
  receiverText: () => string
): string | null => {
  if (receiver.kind !== 'constructor-family') return null
  if (key === 'prototype') {
    return nativePrototypeObjectText(ctx, receiver, result, receiverText(), (owner, method, state) => {
      if (method.callable === null)
        throw createCppEmitBlockedError('property-access:class-prototype:abstract-method', 'abstract method has no function object')
      const abi = ctx.abiOfCallable(method.callable)
      if (abi === null)
        throw createCppEmitBlockedError('property-access:class-prototype:method-abi', 'prototype method has no native convention')
      const representation: Representation = { kind: 'function-value-dispatch', abi }
      const environment = methodEnvironmentText(ctx, method.callable, `prototype method ${method.key}`, state)
      const payload = `${cppTypeOf(representation)}{${cppThunkEntryText(ctx, method.callable)}, ${environment}}`
      return {
        representation,
        text: `gea::nativeClassMethodValue<${cppClassName(owner.declaration)}, &${cppCallableDeclarationTagName(method.callable)}>(${state}, ${payload})`
      }
    })
  }
  const viewed = constructorViewFieldFor(ctx, key)
  if (viewed !== null) {
    const state = constructorStaticStateText(ctx, receiver, receiverText)
    if (state === null) return null
    const presence = `&${viewed.struct}::${cppRecordFieldPresenceName(key)}`
    const read = `gea::constructorStaticViewHolder(gea::constructorStaticView<${viewed.struct}>(${state}), ${presence})->${cppRecordFieldName(key)}`
    const converted = alignedValueText(ctx, 'class-properties/emit-class-properties.ts:constructor-view', viewed.field.value, result, read)
    if (converted !== null) return converted
    throw createCppEmitBlockedError(
      `conversion:${representationKey(viewed.field.value)}->${representationKey(result)}`,
      `static "${key}" is a constructor's own property stored as "${representationKey(viewed.field.value)}" and this read publishes ` +
        `"${representationKey(result)}"; no conversion is installed between them`
    )
  }
  const censused = classConstructorStaticFieldStorage(ctx, receiver, key)
  if (censused !== null) {
    const state = constructorStaticStateText(ctx, receiver, receiverText)
    if (state === null) throw createCppEmitBlockedError('property-access:constructor-static-state', 'has no evaluated constructor identity')
    const read = `gea::constructorStaticViewHolder(gea::constructorStaticView<${censused.viewStruct}>(${state}), &${censused.viewStruct}::present)->value`
    const converted = alignedValueText(ctx, 'class-properties/emit-class-properties.ts:713', censused.representation, result, read)
    if (converted !== null) return converted
    throw createCppEmitBlockedError(
      `conversion:${representationKey(censused.representation)}->${representationKey(result)}`,
      `static field "${key}" is stored as "${representationKey(censused.representation)}" and this read publishes ` +
        `"${representationKey(result)}"; no conversion is installed between them`
    )
  }
  const perMember = constructorFamilyMemberDispatchText(ctx, receiver, key, result, receiverText)
  if (perMember !== null) return perMember
  for (const declaration of receiver.members) {
    const site = classStaticMemberOf(ctx.classes, declaration, key)
    if (!site) continue
    if (site.kind === 'unknown-class') {
      throw createCppEmitBlockedError(
        `property-access:${representationKey(receiver)}:get:false`,
        `a "get" of static "${key}" reaches class ${site.owner}, whose static members no class evaluation published -- ` +
          'likely an ambient "declare class" this compiler does not census'
      )
    }
    if (site.kind === 'field') {
      throw createCppEmitBlockedError(
        `property-access:${representationKey(receiver)}:get:false`,
        `static field "${key}" of class ${declaration} has no emitted storage yet; only static methods and get-only accessors are rendered`
      )
    }
    if (site.kind === 'accessor') {
      if (!site.accessor.getter) {
        throw createCppEmitBlockedError(
          `property-access:${representationKey(receiver)}:get:false`,
          `static accessor "${key}" of class ${site.owner} declares only a setter, so reading it has no body to call`
        )
      }
      // A static getter's body reads `this` as the class constructor object,
      // and its convention declares that receiver exactly when it does (see
      // `structural-receiver.ts`'s static branch); `C.method` is the call
      // `getter(C)`, the same shape the instance read above renders.
      const getterAbi = ctx.abiOfCallable(site.accessor.getter)
      const called = `${cppBodyName(site.accessor.getter)}(${getterAbi?.receiver ? staticAccessorReceiverText(receiver, getterAbi.receiver, receiverText()) : ''})`
      // The call yields the getter's OWN result carrier; a site publishing a
      // different one (a computed read boxes to `dynamic`) converts from it
      // rather than pretending the call already produced the published type.
      const converted =
        getterAbi === null
          ? called
          : alignedValueText(ctx, 'class-properties/emit-class-properties.ts:753', getterAbi.result, result, called)
      if (converted !== null) return converted
      throw createCppEmitBlockedError(
        `conversion:${representationKey(getterAbi?.result ?? result)}->${representationKey(result)}`,
        `static accessor "${key}" yields "${representationKey(getterAbi?.result ?? result)}" and this read publishes ` +
          `"${representationKey(result)}"; no conversion is installed between them`
      )
    }
    if (!site.method.callable) {
      throw createCppEmitBlockedError(
        `property-access:${representationKey(receiver)}:get:false`,
        `static method "${key}" of class ${site.owner} names no body to take a function object of`
      )
    }
    // The function object is spelled in the method's own dispatch carrier and
    // converted to what the site publishes, as `classMethodValueText` does for
    // an instance method: spelling it directly in the published type wrote
    // `gea::Value{&thunk, env}` for a computed read, which is not a boxed
    // callable at all.
    const methodAbi = ctx.abiOfCallable(site.method.callable)
    const object = `{${cppThunkEntryText(ctx, site.method.callable)}, ${methodEnvironmentText(ctx, site.method.callable, `a "get" of static "${key}"`)}}`
    if (methodAbi === null) return `${cppTypeOf(result)}${object}`
    const methodRepresentation: Representation = { kind: 'function-value-dispatch', abi: methodAbi }
    // Repeated reads of a static method must share the Function on the
    // declaring constructor, even through a subclass or an ABI adapter.
    const tag = `&${cppCallableDeclarationTagName(site.method.callable)}`
    const payload = `${cppTypeOf(methodRepresentation)}${object}`
    const shared = genericStaticOwnerOf(ctx, receiver)
    const methodValue =
      shared !== null
        ? `gea::nativeClassMethodValueAt<${tag}>(gea::sharedConstructorStaticState(${cppStringLiteral(shared)}), ${payload})`
        : `gea::nativeClassMethodValue<${cppClassName(site.owner)}, ${tag}>(gea::nativeClassMethodStateFromEnvironment((${receiverText()}).environment), ${payload})`
    const converted = alignedValueText(ctx, 'class-properties/emit-class-properties.ts:776', methodRepresentation, result, methodValue)
    if (converted !== null) return converted
    throw createCppEmitBlockedError(
      `conversion:${representationKey(methodRepresentation)}->${representationKey(result)}`,
      `static method "${key}" is a "${representationKey(methodRepresentation)}" and this read publishes "${representationKey(result)}"; ` +
        'no conversion is installed between them'
    )
  }
  // `C.name` with no static member shadowing it is the class's `[[Name]]`, a
  // fact the constructor-object allocation stated and the layout carries
  // (`projection/classes.ts`'s `name`) -- asked last, after every declared
  // static member, because a `static name()` is the language's own shadow.
  if (key === 'name') {
    const named = receiver.members.map((declaration) => ctx.classes.get(declaration)?.name ?? null).find((name) => name !== null)
    if (named !== undefined && named !== null) {
      const converted = alignedValueText(
        ctx,
        'class-properties/emit-class-properties.ts:791',
        { kind: 'string' },
        result,
        `std::string(${cppStringLiteral(named)})`
      )
      if (converted !== null) return converted
      throw createCppEmitBlockedError(
        `conversion:string->${representationKey(result)}`,
        `"name" reads as "string" and this receiver's result is stored as "${representationKey(result)}"; no conversion is installed between them`
      )
    }
  }
  if (key === 'length') {
    const length = receiver.members.map((declaration) => ctx.classes.get(declaration)?.length ?? null).find((value) => value !== null)
    if (length !== undefined && length !== null) {
      const converted = alignedValueText(
        ctx,
        'class-properties/emit-class-properties.ts:802',
        { kind: 'scalar', domain: 'number' },
        result,
        `static_cast<double>(${length})`
      )
      if (converted !== null) return converted
      throw createCppEmitBlockedError(
        `conversion:${representationKey({ kind: 'scalar', domain: 'number' })}->${representationKey(result)}`,
        `"length" reads as "number" and this receiver's result is stored as "${representationKey(result)}"; no conversion is installed between them`
      )
    }
  }
  // For a dynamic observation of a source class the declared static
  // chain is exhausted. An instance field of the same name is irrelevant.
  // Consult the constructor's sidecar, then Function.prototype.
  if (
    result.kind === 'dynamic' &&
    key !== 'name' &&
    key !== 'length' &&
    receiver.members.length &&
    receiver.members.every((id) => ctx.classes.get(id)?.nativeBase === null)
  )
    return `gea::constructorExtraGet(${receiverText()}, ${literalPropertyKeyText(key)})`
  throw createCppEmitBlockedError(
    `property-access:${representationKey(receiver)}:get:false`,
    `"${key}" is not a static field, accessor or method of class ${receiver.members.join('|')} or of any class it extends`
  )
}

/**
 * `x.constructor.name`: the `[[Name]]` of the class that ALLOCATED `x`.
 *
 * `x.constructor` is carried as the instance's class evaluation
 * (`dynamicClassConstructorText`), whose declaration token names the runtime
 * class exactly; the name is the one each class's constructor object states
 * (`projection/classes.ts`'s `name`). A candidate that declares its own static
 * `name` shadows that fact, and the read refuses rather than guess.
 */
export const constructorIdentityMemberText = (ctx: EmitContext, operation: GetOperation): string | null => {
  const receiver = operation.receiver.representation
  if (receiver.kind !== 'constructor-identity') return null
  const key = ctx.staticKeyTexts.get(operation.key.value)
  if (key !== 'name') {
    throw createCppEmitBlockedError(
      'property-access:constructor-identity:get:false',
      `"${key ?? '<computed>'}" of a class read off an instance has no recipe; only its "name" does`
    )
  }
  const candidates = runtimeClassLayoutsOf(ctx.classes)
    .filter((layout) => classDescendsFrom(ctx.classes, layout.declaration, receiver.declaration))
    .sort((left, right) => String(left.declaration).localeCompare(String(right.declaration)))
  const shadowed = candidates.find(
    (layout) =>
      layout.name === null ||
      layout.staticFields.some((field) => field.key === 'name') ||
      layout.staticMethods.some((method) => method.key === 'name') ||
      layout.staticAccessors.some((accessor) => accessor.key === 'name')
  )
  if (candidates.length === 0 || shadowed !== undefined) {
    throw createCppEmitBlockedError(
      'property-access:constructor-identity:get:false',
      shadowed === undefined
        ? `class ${receiver.declaration} has no runtime class to name`
        : `class ${shadowed.declaration} states no [[Name]] of its own constructor object to read`
    )
  }
  const state = operandText(ctx, operation.receiver)
  const branches = candidates.map(
    (layout) =>
      `if (gea_state->declaration == &gea::nativeClassMethodDeclaration<${cppClassName(layout.declaration)}>) return std::string(${cppStringLiteral(layout.name ?? '')});`
  )
  const failure = `std::fprintf(stderr, "gea: a constructor read found an unregistered runtime class for ${String(receiver.declaration)}\\n"); std::abort();`
  const name = `([&](const auto& gea_state) -> std::string { ${branches.join(' ')} ${failure} }(${state}))`
  const converted = alignedValueText(
    ctx,
    'class-properties/emit-class-properties.ts:constructor-name',
    { kind: 'string' },
    operation.result.representation,
    name
  )
  if (converted === null) {
    throw createCppEmitBlockedError(
      `conversion:string->${representationKey(operation.result.representation)}`,
      `"name" reads as "string" and this read publishes "${representationKey(operation.result.representation)}"`
    )
  }
  return converted
}

export const classConstructorStaticMemberText = (ctx: EmitContext, operation: GetOperation): string | null => {
  const receiver = operation.receiver.representation
  if (receiver.kind !== 'constructor-family') return null
  const key = ctx.staticKeyTexts.get(operation.key.value)
  // A key only known at runtime is a dispatch over every static member the
  // class declares, rendered by `emit-dynamic-properties.ts`'s
  // `constructorFamilyComputedGetText` from this file's per-key renderer.
  if (key === undefined) return null
  return classConstructorStaticMemberTextFor(ctx, receiver, key, operation.result.representation, () =>
    operandText(ctx, operation.receiver)
  )
}
