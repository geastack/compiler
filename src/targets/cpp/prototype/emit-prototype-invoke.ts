import {
  keyedCollectionForEachArguments,
  keyedCollectionPrototypeMethods,
  setAlgebraMethods
} from '../../../representation/prototype-domains.js'
export {
  keyedCollectionPrototypeMethods,
  promisePrototypeMethods,
  numberPrototypeMethods,
  dictionaryPrototypeMethods
} from '../../../representation/prototype-domains.js'
export type { KeyedCollectionFamilyTag } from '../../../representation/prototype-domains.js'
import type { CallOperation, IrOperand, IrResult } from '../../../ir/model.js'
import type { CallableAbi, Representation } from '../../../representation/model.js'
import { dictionaryKeyDomainOf, representationKey } from '../../../representation/model.js'
import { hasReferenceIdentity, hasWeakKeyIdentity, isMapEntryPairCarrier } from '../../../representation/collections.js'
import { unionSliceResultOf } from '../../../ir/host-template-conversions.js'
import { promiseThenResultOf } from '../../../ir/promise-reaction-conversions.js'
import { thrownValueCarrier } from '../../../ir/lower-exceptions.js'
import { alignedValueText, callableObjectAbi, readOnlyMapViewText } from '../emit-narrowing.js'
import { operationConversionText } from '../emit-certified-conversion.js'
import { declaredFieldRepresentationOf } from '../../../projection/fields.js'
import { cppBodyName, cppClassName, cppConstantLiteral, cppStringLiteral, cppTypeOf, cppUndefinedValue } from '../types.js'
import {
  createCppEmitBlockedError,
  operandText,
  prototypeMethodReceiverText,
  type EmitContext,
  type PrototypeMethodRead
} from '../emit-context.js'
import { arrayIteratorText, arrayMethods } from './emit-prototype-array.js'
import { dateCallText } from './emit-prototype-date.js'
import { nativeErrorCallText } from './emit-prototype-error.js'
import { unionToStringCallText } from '../emit-union-properties.js'
import { iteratorCallText } from './emit-prototype-iterator.js'
import { stringMethods, type NativeScalarCall } from './emit-prototype-string.js'
import { regexpMethodCallText } from './emit-prototype-regexp.js'
import { dataViewCallText, typedArrayCallText, typedArrayElementSpelling } from '../emit-buffers.js'
import { keyedTableKeyText } from '../emit-carrier-members.js'
import {
  callableShapeCallText,
  dynamicObjectCallText,
  nativeHandleShapeCallText,
  nativeOwnMembershipCallText,
  objectShapeCallText
} from '../host/object-protocol.js'

/**
 * `String.prototype`/`Number.prototype`/`Array.prototype` calls that fuse a deferred `[[Get]]`
 * (`emit-carrier-members.ts`'s `stringMemberText`/`arrayAccessText`) with the
 * call that follows it into one C++ expression.
 *
 * This is the identical two-step shape `emit-host-invoke.ts`'s `hostCallText`
 * already uses for a host method (`el.setAttribute(k, v)`) -- the access
 * records which member was reached off which receiver and renders nothing;
 * the call reads that record and renders the whole thing at once -- applied
 * to a different receiver family for a different reason. A host member is
 * deferred because the *host* states no spelling for the bare member, only
 * for the call. A String/Array prototype member is deferred because ECMA-262
 * gives the ambient `lib.es5.d.ts` interface method no `this` parameter at
 * all (`stringMemberText`'s own comment), so there is no receiver-carrying
 * calling convention this backend could build a first-class `CallableObject`
 * from -- the receiver has to be fused in at the call site instead of routed
 * through one.
 *
 * `ctx.prototypeMethodReads` is a map of its own, separate from
 * `ctx.hostMemberReads`: the two mechanisms share a shape but not a table, so
 * a String/Array method can never be mistaken for (or silently fall through
 * to) a real `gea::host` protocol member, and `hostCallText`'s own
 * fail-closed "no method template" guard stays exactly as strict as it was
 * for every actual host member.
 *
 * Every member is refused by name at the `[[Get]]`, before this file is ever
 * reached, unless its own family's table has a renderer for it. Each family
 * exports that table's key set so `emit-carrier-members.ts` defers exactly the
 * keys a renderer exists for -- one authority for "is this method
 * implemented", not two lists that could drift apart.
 *
 * The two large families live in files of their own, because the table IS the
 * content and `String.prototype` and `Array.prototype` each have enough of it
 * to bury the dispatch below:
 *
 *   - `emit-prototype-string.ts` -- `stringMethods` / `stringPrototypeMethods`
 *     / `stringMemberRefusals`
 *   - `emit-prototype-array.ts`  -- `arrayMethods` / `arrayPrototypeMethods`
 *     / `arrayMemberRefusals`
 *
 * What stays here is `Number.prototype`, `Promise.prototype`, the four keyed
 * collections, and the dispatch that routes a deferred read to its family.
 */

/**
 * ECMA-262 21.1.3.3/21.1.3.2/21.1.3.5 `Number.prototype.toFixed` /
 * `toExponential` / `toPrecision`.
 *
 * One argument, and `gea_runtime.h` already implements all three -- ported
 * from v1's own `gea::runtime::numeric` family, digit clamping and the
 * NaN/Infinity arms included -- so what is added here is only the fusion of
 * the deferred `[[Get]]` with its call, exactly as `substring` is.
 *
 * Omission and explicit undefined both select the default. Precision
 * without digits uses Number::toString, not a zero digit precision.
 */
const numberFormatText =
  (member: 'toFixed' | 'toExponential' | 'toPrecision', clause: string) =>
  (ctx: EmitContext, receiverText: string, args: readonly IrOperand[]): string => {
    const digits = args[0]
    if (args.length === 0 || (args.length === 1 && digits?.representation.kind === 'undefined')) {
      if (member === 'toFixed') return `gea::host::detail::toFixed(${receiverText},0.0)`
      if (member === 'toPrecision') return `gea::host::detail::toString(static_cast<double>(${receiverText}))`
    }
    if (args.length !== 1 || !digits) {
      throw createCppEmitBlockedError(
        `host-invocation:Number.prototype.${member}`,
        `"Number.prototype.${member}" is spelled for its one digits argument (ECMA-262 ${clause}); this call passes ${args.length}` +
          (args.length === 0 ? ', and the argument-less form is a different operation rather than this one with a default' : '')
      )
    }
    if (digits.representation.kind !== 'scalar' || digits.representation.domain !== 'number') {
      throw createCppEmitBlockedError(
        `host-invocation:Number.prototype.${member}`,
        `"Number.prototype.${member}"'s digits argument carries a "${representationKey(digits.representation)}" carrier, not a number scalar`
      )
    }
    return `gea::host::detail::${member}(${receiverText}, ${operandText(ctx, digits)})`
  }

/**
 * `Number.prototype.toString` -- ECMA-262 21.1.3.6.
 *
 * The one number method here whose radix argument is genuinely optional, and
 * the two forms are two different runtime functions rather than one with a
 * default: 21.1.3.6 step 5 says a radix of 10 *is* `Number::toString(x)`, the
 * same operation `ToString(number)` performs, and every other radix is the
 * separate digit-layout the following steps describe.
 */
const numberToStringText = (ctx: EmitContext, receiverText: string, args: readonly IrOperand[]): string => {
  if (args.length === 0 || (args.length === 1 && args[0]?.representation.kind === 'undefined'))
    return `gea::host::detail::toString(static_cast<double>(${receiverText}))`
  const radix = args[0]
  if (args.length !== 1 || !radix) {
    throw createCppEmitBlockedError(
      'host-invocation:Number.prototype.toString',
      `"Number.prototype.toString" takes at most one radix argument (ECMA-262 21.1.3.6); this call passes ${args.length}`
    )
  }
  if (
    radix.representation.kind === 'optional' &&
    radix.representation.absence === 'undefined' &&
    radix.representation.payload.kind === 'scalar' &&
    radix.representation.payload.domain === 'number'
  ) {
    const text = operandText(ctx, radix)
    return `(${text}.has_value() ? gea::host::detail::toStringRadix(${receiverText}, *${text}) : gea::host::detail::toString(static_cast<double>(${receiverText})))`
  }
  if (radix.representation.kind !== 'scalar' || radix.representation.domain !== 'number') {
    throw createCppEmitBlockedError(
      'host-invocation:Number.prototype.toString',
      `"Number.prototype.toString"'s radix argument carries a "${representationKey(radix.representation)}" carrier, not a number scalar`
    )
  }
  return `gea::host::detail::toStringRadix(${receiverText}, ${operandText(ctx, radix)})`
}

/** `emit-carrier-members.ts`'s `scalarMemberText` defers exactly these keys off a number-domain `scalar` receiver. */
const numberMethods: ReadonlyMap<string, (ctx: EmitContext, receiverText: string, args: readonly IrOperand[]) => string> = new Map([
  ['toFixed', numberFormatText('toFixed', '21.1.3.3')],
  ['toExponential', numberFormatText('toExponential', '21.1.3.2')],
  ['toPrecision', numberFormatText('toPrecision', '21.1.3.5')],
  ['toString', numberToStringText],
  [
    'valueOf',
    (_ctx, receiverText, args) => {
      if (args.length !== 0) {
        throw createCppEmitBlockedError(
          'host-invocation:Number.prototype.valueOf',
          `"Number.prototype.valueOf" takes no arguments; this call passes ${args.length}`
        )
      }
      return receiverText
    }
  ]
])

/** The locals `promiseReactionText`'s rendering binds, named out of every body-local namespace its text can be spliced into. */
const caughtSettledName = 'gea_catch_settled'
const caughtReasonName = 'gea_catch_reason'
const caughtValueName = 'gea_catch_value'
const catchResultName = 'gea_catch_result'
const catchHandlerName = 'gea_catch_handler'
const fulfilledHandlerName = 'gea_then_handler'
const fulfilledValueName = 'gea_then_value'
const settledResultName = 'gea_then_settled'

/**
 * The fulfillment handler `gea::Promise<V>::then` is actually handed.
 *
 * `then` is a template: it invokes whatever it is given with the promise's OWN
 * payload, `const V&`. The handler the program wrote declares the parameter
 * the CHECKER gave it, which TypeScript only requires `V` to be assignable to
 * -- and assignable is not the same as physically identical. A per-arm
 * dispatch of a union of promises is where the two come apart at their widest:
 * a class reading `cache[anyCachedKey]` off a record of five promise-typed
 * fields gets back a value whose carrier is a `TaggedUnion` of five `Promise`s, and calls `.then(body => ...)`
 * on it with one handler declaring the UNION of the five payloads.
 * `prototype-method-reads.ts`'s mixed-union claim rightly renders that as five
 * arms, one per promise, and each arm then hands `then` a handler whose
 * parameter is the whole union while its own payload is a single arm of it.
 * The result was five `callSettledHandler` substitution failures inside the
 * header and a `Promise<int>` (the degenerate `promise_result_t` of a failed
 * deduction) where the program's own result carrier belonged.
 *
 * So the value is converted into the parameter the handler declared, by the
 * same authority and with the same text `promiseReactionText`'s two-handler
 * form already uses for it (`argumentText`). The adapter is a C++ lambda
 * rather than another `CallableObject`, because `then` names no handler type
 * to build one at and a lambda captures the handler exactly once.
 *
 * Handed straight back where nothing has to be converted -- a handler that
 * declares no parameter at all (27.2.5.4 lets it: `p.then(() => reload())`,
 * which `detail::callSettledHandler` already serves), a receiver whose carrier
 * was not recorded, a `Promise<void>` whose fulfillment value is `undefined`
 * rather than a payload, and the ordinary case where the two agree.
 */
const fulfilledHandlerText = (
  ctx: EmitContext,
  receiverCarrier: Extract<Representation, { kind: 'promise' }> | undefined,
  abi: CallableAbi | null,
  handlerText: string,
  operation: CallOperation
): string => {
  if (receiverCarrier === undefined || abi === null) return handlerText
  const payload = receiverCarrier.value
  if (payload.kind === 'void') return handlerText
  const slot = abi.parameters[0]
  if (slot === undefined || abi.parameters.length !== 1 || abi.receiver !== null || abi.restFrom !== null) return handlerText
  if (representationKey(slot.value) === representationKey(payload)) return handlerText
  const converted = operationConversionText(ctx, operation, 'promise-reaction', payload, slot.value, fulfilledValueName)
  if (converted === null) {
    throw createCppEmitBlockedError(
      `conversion:${representationKey(payload)}->${representationKey(slot.value)}`,
      `a "Promise.prototype.then" handler declares its fulfillment value as "${representationKey(slot.value)}" and no conversion is ` +
        `installed from the "${representationKey(receiverCarrier)}" receiver's own payload`
    )
  }
  return (
    `[${fulfilledHandlerName} = ${handlerText}](const ${cppTypeOf(payload)}& ${fulfilledValueName}) ` +
    `{ return ${fulfilledHandlerName}.call(${converted}); }`
  )
}

/**
 * ECMA-262 27.2.5.4 `Promise.prototype.then`.
 *
 * `then(onFulfilled)` is the runtime's own member. `gea::Promise<V>::then`
 * deduces the result from the handler, adopts a thenable it returns, and
 * forwards a rejection it was given no handler for -- so nothing is needed
 * here but the result reconciliation below. The callback's own carrier is not
 * checked on that path either: `then` is a template that invokes whatever it
 * is handed with the promise's own payload, so C++ rejects a callable that
 * cannot take it, at the same call this renders.
 *
 * `then(onFulfilled, onRejected)` is NOT that call with one more argument, and
 * it is not `then(f).catch(r)` either: 27.2.5.4 installs both reactions on the
 * SAME promise, so `onRejected` observes the RECEIVER's rejection and never a
 * throw from `onFulfilled` -- 27.2.5.4 step 5 hands both to
 * `PerformPromiseThen` on one `[[PromiseReactions]]` list, where chaining
 * would have given `onFulfilled`'s own abrupt completion somewhere to land.
 * Rendering it as the chain would silently swallow that throw.
 *
 * It also inherits `catch`'s result problem -- the result fulfils with EITHER
 * handler's value, and that union is the representation layer's answer rather
 * than a deduction -- so the two share `promiseReactionText` below, which is
 * where both the reason conversion and the result-carrier agreement live.
 */
/**
 * Whether a reaction handler's parameters past the first can all be bound to
 * `undefined`. A Node-style `Callback = (error?, result?) => void` handed to
 * `.then(undefined, cb)` is the shape: the reaction supplies only the reason,
 * and ECMA-262 binds every parameter it did not supply to `undefined`. A
 * trailing parameter whose carrier has no rendering of `undefined` cannot be
 * called this way at all, so it stays a refusal.
 */
const trailingParametersTakeUndefined = (abi: CallableAbi): boolean =>
  abi.parameters
    .slice(1)
    .every(
      (parameter) =>
        parameter.value.kind === 'undefined' ||
        (parameter.value.kind === 'optional' && parameter.value.absence === 'undefined') ||
        parameter.value.kind === 'dynamic'
    )

// PerformPromiseThen still creates a fresh promise and enqueues a reaction
// when both handlers are absent. The native then forwards rejection unchanged.
const passThroughReaction = (
  receiverText: string,
  receiver: Extract<Representation, { kind: 'promise' }> | undefined,
  result: IrResult | null
): string => {
  if (!receiver || (result && representationKey(result.representation) !== representationKey(receiver)))
    throw createCppEmitBlockedError('host-invocation:Promise.prototype.then', 'pass-through requires the original settlement carrier')
  return receiver.value.kind === 'void' ? `${receiverText}.then([]() {})` : `${receiverText}.then([](const auto& value) { return value; })`
}

const promiseThenText = (
  ctx: EmitContext,
  receiverText: string,
  args: readonly IrOperand[],
  result: IrResult | null,
  receiverCarrier: Extract<Representation, { kind: 'promise' }> | undefined,
  operation: CallOperation
): string => {
  const onFulfilled = args[0]
  if (args.length > 2) {
    throw createCppEmitBlockedError(
      'host-invocation:Promise.prototype.then',
      `"Promise.prototype.then" takes a fulfillment handler and an optional rejection handler (ECMA-262 27.2.5.4); this call passes ${args.length}`
    )
  }
  // 27.2.5.4 step 3-4 hand `PerformPromiseThen` whatever was passed, and
  // 27.2.5.4.2 (`NewPromiseReactionJob`) treats a handler that is not callable
  // as ABSENT: an `undefined` fulfillment handler passes the value through, an
  // `undefined` rejection handler forwards the reason. So `p.then(undefined, g)`
  // is `p.catch(g)` exactly -- the driver's `close().then(undefined, squash)` --
  // and `p.then(f, undefined)` is `p.then(f)`. Only the statically-absent
  // carriers qualify; a handler that MAY be absent is still a runtime test.
  const statedAbsent = (operand: IrOperand | undefined): boolean =>
    operand !== undefined && (operand.representation.kind === 'undefined' || operand.representation.kind === 'null')
  const onRejected = statedAbsent(args[1]) ? undefined : args[1]
  if (!onFulfilled || statedAbsent(onFulfilled)) {
    if (onRejected !== undefined)
      return promiseReactionText(ctx, 'then', receiverText, undefined, onRejected, result, receiverCarrier, operation)
    return passThroughReaction(receiverText, receiverCarrier, result)
  }
  if (onRejected !== undefined) {
    return promiseReactionText(ctx, 'then', receiverText, onFulfilled, onRejected, result, receiverCarrier, operation)
  }
  const abi = callableObjectAbi(onFulfilled.representation)
  const text = `${receiverText}.then(${fulfilledHandlerText(ctx, receiverCarrier, abi, operandText(ctx, onFulfilled), operation)})`
  // `gea::Promise<V>::then` DEDUCES its result from the handler's own result --
  // 27.2.5.4.1 adopts a thenable, so `U` and `Promise<U>` both land on
  // `Promise<U>` -- while the emitter has ALREADY placed a cell for this call.
  // Those are two authorities, and where they disagree the assignment is a bare
  // `no viable overloaded '='`: a handler returning ONE ARM of a sum the cell
  // carries whole is exactly that shape, and `gea::Promise` has no converting
  // constructor from a promise over an arm. Reconciling it here routes the
  // difference through the one conversion authority, which hands the text back
  // untouched when the two already agree (the common case).
  const handlerResult = abi === null ? null : abi.result
  if (result === null || handlerResult === null) return text
  const deduced = promiseThenResultOf(handlerResult)
  const aligned = operationConversionText(ctx, operation, 'promise-reaction', deduced, result.representation, text)
  if (aligned === null) {
    throw createCppEmitBlockedError(
      `conversion:${representationKey(deduced)}->${representationKey(result.representation)}`,
      `a "Promise.prototype.then" over a handler returning "${representationKey(handlerResult)}" settles "${representationKey(deduced)}", ` +
        `and no conversion is installed into the cell this call publishes, "${representationKey(result.representation)}"`
    )
  }
  return aligned
}

/**
 * ECMA-262 27.2.5.1 `Promise.prototype.catch(onRejected)` -- which step 3
 * defines as `then(undefined, onRejected)` -- and 27.2.5.4's own two-handler
 * form, which is the same machine with the fulfilled arm filled in. One
 * renderer for both, because 27.2.5.1 IS 27.2.5.4 with one argument elided,
 * and two renderers would be two places for the reason conversion and the
 * result agreement to drift apart.
 *
 * Rendered HERE rather than as a `gea::Promise` member, and that is not a
 * style choice. Two things a template member cannot do:
 *
 * - It cannot name the result carrier. `then`'s result is `Promise<U>` for a
 *   handler returning `U`, which the runtime deduces exactly; `catch`'s is
 *   `Promise<T | TResult>` -- a UNION of the receiver's payload and the
 *   handler's result, and the union's carrier is the representation layer's
 *   answer, not a deduction. A deduced one would be a second authority, free
 *   to disagree with the cell the emitter already placed.
 * - It cannot convert into that carrier. Both arms may need one (the
 *   receiver's `T` and the handler's `TResult` into the union), and a
 *   conversion is `convertedValueText`'s to render -- boxing needs
 *   `dynamicTagFor`, which is emitter-side for the reason
 *   `resultAdapterOf` states.
 *
 * So the runtime supplies only what the language cannot express in the
 * emitter: `rejected()`, and `rethrow()` to recover the thrown value. The
 * rejection travels as an `exception_ptr` (see `gea::Promise`'s own comment),
 * and rethrowing inside a handler is how its payload comes back typed -- every
 * `throw` this backend emits carries `thrownValueCarrier`, so `catch (const
 * gea::Value&)` catches all of them, which `emit-exceptions.ts` already checks
 * for the source program's own `try`/`catch`.
 *
 * The three states are all rendered. Rejected: run the handler. Fulfilled: the
 * value passes through unchanged (27.2.5.1 installs no fulfillment handler) or
 * through 27.2.5.4's second-form handler. Unsettled: an unsettled result --
 * there is no value to pass through and no rejection to handle, and reading
 * `value()` there would convert a payload the program never produced.
 */
const promiseReactionText = (
  ctx: EmitContext,
  family: 'then' | 'catch',
  receiverText: string,
  onFulfilled: IrOperand | undefined,
  onRejected: IrOperand,
  result: IrResult | null,
  receiverCarrier: Extract<Representation, { kind: 'promise' }> | undefined,
  operation: CallOperation
): string => {
  const label = family === 'catch' ? 'Promise.prototype.catch' : 'Promise.prototype.then'
  const clause = family === 'catch' ? '27.2.5.1' : '27.2.5.4'
  const published = result === null ? null : result.representation
  if (published !== null && published.kind !== 'promise') {
    throw createCppEmitBlockedError(
      `host-invocation:${label}`,
      `a "${label}" result carries "${representationKey(published)}", not a promise; ${clause} returns one, ` +
        'and a discarded result leaves the two arms no cell to agree on'
    )
  }
  // A result NOBODY reads is not a reason to drop the reaction. `p.catch(h)`
  // and `p.then(f, g)` as STATEMENTS are how stream-adapter code commonly
  // spells every teardown, and the handlers still have to run; what is absent is only
  // a cell for the two arms to agree on. So the rendering publishes the one
  // carrier that needs no agreement -- a `Promise<void>` -- and every arm
  // settles it by running rather than by producing a value. The value the
  // program discarded stays discarded; the rejection nothing handled is still
  // held, which is the only part of 27.2.5.1's result still observable.
  const discarded = published === null
  const carrier: Extract<Representation, { kind: 'promise' }> = published ?? { kind: 'promise', value: { kind: 'void' } }
  if (receiverCarrier === undefined) {
    throw createCppEmitBlockedError(
      `host-invocation:${label}`,
      `a "${label}" reached with no receiver carrier recorded has no fulfilled arm to render`
    )
  }
  const resultType = cppTypeOf(carrier)
  const handlerAbi = (handler: IrOperand, role: 'rejection' | 'fulfillment') => {
    const value = handler.representation
    const abi = callableObjectAbi(role === 'rejection' && value.kind === 'optional' ? value.payload : value)
    if (!abi || abi.receiver !== null || abi.restFrom !== null || !trailingParametersTakeUndefined(abi)) {
      throw createCppEmitBlockedError(
        `host-invocation:${label}`,
        `a "${label}" handler carried as "${representationKey(handler.representation)}" is not a plain 0- or 1-parameter ` +
          `callable; ${clause} calls it with the ${role === 'rejection' ? 'rejection reason' : 'fulfillment value'} and nothing else -- ` +
          'no receiver, no rest pack'
      )
    }
    return abi
  }
  /**
   * The argument a reaction handler is called with, converted from whatever
   * the reaction itself has in hand into the parameter the handler declared --
   * or nothing at all, because ECMA-262 passes a value the handler is free not
   * to declare (`p.catch(() => fallback)` is ordinary JavaScript).
   */
  const argumentText = (
    abi: NonNullable<ReturnType<typeof callableObjectAbi>>,
    source: Representation,
    text: string,
    _site: string,
    note: string
  ): string => {
    const slot = abi.parameters[0]
    if (slot === undefined) return ''
    const converted = operationConversionText(ctx, operation, 'promise-reaction', source, slot.value, text)
    if (converted === null) {
      throw createCppEmitBlockedError(
        `conversion:${representationKey(source)}->${representationKey(slot.value)}`,
        `a "${label}" handler declares its ${note} as "${representationKey(slot.value)}" and no conversion is installed from ` +
          `"${representationKey(source)}"`
      )
    }
    // The reaction job passes exactly one argument; every parameter past it is
    // bound to `undefined` (10.2.1.3 OrdinaryCallBindThis / FunctionDeclarationInstantiation
    // step 25), which `trailingParametersTakeUndefined` already proved each one holds.
    const rest = abi.parameters.slice(1).map((parameter) => {
      const absent = operationConversionText(ctx, operation, 'promise-reaction', { kind: 'undefined' }, parameter.value, cppUndefinedValue)
      if (absent === null) {
        throw createCppEmitBlockedError(
          `conversion:undefined->${representationKey(parameter.value)}`,
          `a "${label}" handler declares a parameter past the ${note} as "${representationKey(parameter.value)}", which has no rendering ` +
            'of the `undefined` the reaction binds it to'
        )
      }
      return absent
    })
    return [converted, ...rest].join(', ')
  }
  /**
   * Settle this call's result from one handler's own result.
   *
   * A handler that itself returns a promise: the result RESOLVES with the
   * handler's result, and resolving with a thenable adopts its state
   * (27.2.5.4.1) -- so the whole promise converts, rather than its payload
   * being wrapped in a fresh one. `convertedValueText`'s promise-to-promise
   * pair is that adoption, rejection and all.
   *
   * A handler that returns NOTHING settles the result by running, not by
   * producing a value to adopt. `void` is not a carrier -- `cppResultTypeOf`
   * elides the payload rather than standing an `Undefined` in for it, and the
   * runtime's `Promise<void>` specialization matches that exactly: `resolve()`
   * takes no argument.
   */
  const settledText = (abi: NonNullable<ReturnType<typeof callableObjectAbi>>, handlerName: string, argument: string): string => {
    // Narrowed through a local: a narrowed property path (`abi.result`) passed on
    // as a whole `Representation` has no native widening.
    const handlerResult = abi.result
    const handled = `${handlerName}.call(${argument})`
    if (discarded) return `${handled}; ${catchResultName}.resolve();`
    if (handlerResult.kind === 'void') {
      if (carrier.value.kind === 'void') return `${handled}; ${catchResultName}.resolve();`
      // A function that falls off its end produced `undefined` (ECMA-262
      // 10.2.1.4: an implicit return completion carries it), and the result
      // resolves WITH that. TypeScript writes exactly this as the `| void` arm
      // of `Promise<T | void>` -- `p.catch((e) => { log(e) })` in an
      // event listener -- so refusing here would refuse the
      // program's own declared type. What has to exist is a rendering of
      // absence in the result's payload; where the payload cannot hold one,
      // the handler genuinely cannot settle it and that is still a refusal.
      const absent = operationConversionText(ctx, operation, 'promise-reaction', { kind: 'undefined' }, carrier.value, cppUndefinedValue)
      if (absent === null) {
        throw createCppEmitBlockedError(
          `conversion:void->${representationKey(carrier.value)}`,
          `a "${label}" handler returns nothing while this call's result carries "${representationKey(carrier)}"; ${clause} ` +
            "resolves the result WITH the handler's result, and this payload has no rendering of the `undefined` it produced"
        )
      }
      return `${handled}; ${catchResultName}.resolve(${absent});`
    }
    // A handler that MAY have produced a thenable. 27.2.5.4.1 is a per-VALUE
    // test, not a per-type one -- a thenable is adopted and anything else,
    // `undefined` included, resolves to itself -- so an `optional` over a
    // promise settles the result one way when it is present and the other when
    // it is not. A readable-stream pump loop is the shape:
    // its pump is `(result) => Promise<void> | undefined`, the next hop while
    // the source has one and nothing once it is drained, handed straight to
    // `read().then(pump, onError)`.
    //
    // Neither arm below can answer it, and the general one answered it WRONG
    // rather than refusing: `alignedValueText` from an optional thenable into
    // an `undefined` payload is the discard, which folds to the constant
    // `gea::Undefined{}` and drops `handled` entirely -- the handler never ran,
    // and with it the whole rest of the pump. Resolving instead of adopting
    // would be the quieter version of the same loss: the returned promise's
    // rejection is the only part of that chain still observable from here.
    if (handlerResult.kind === 'optional' && handlerResult.payload.kind === 'promise') {
      const adopted = operationConversionText(ctx, operation, 'promise-reaction', handlerResult.payload, carrier, `(*${settledResultName})`)
      const absent =
        carrier.value.kind === 'void'
          ? ''
          : operationConversionText(ctx, operation, 'promise-reaction', { kind: 'undefined' }, carrier.value, cppUndefinedValue)
      if (adopted === null || absent === null) {
        throw createCppEmitBlockedError(
          `conversion:${representationKey(handlerResult)}->${representationKey(carrier)}`,
          `a "${label}" handler returns "${representationKey(handlerResult)}" -- a thenable that may be absent -- and no conversion is ` +
            `installed from ${adopted === null ? 'its payload' : 'the absence it stands for'} into this call's own result ` +
            `"${representationKey(carrier)}"`
        )
      }
      return (
        `const auto ${settledResultName} = ${handled}; ` +
        `if ((${settledResultName}).has_value()) ${catchResultName}.adopt(${adopted}); ` +
        `else ${catchResultName}.resolve(${absent});`
      )
    }
    // The result declares NO payload while the handler produced one. A
    // `Promise<void>` is settled by RUNNING, not by carrying a value: the
    // runtime's `Promise<void>::resolve()` takes no argument, and
    // `gea::Promise<void>(x)` is not a constructor -- the void conversion
    // `alignedValueText` renders for the payload is the discard `(void)(x)`,
    // which the `resultType(...)` wrapper below then tried to build a promise
    // out of ("no matching conversion for functional-style cast from 'void'").
    // A readable-stream pump loop is the shape: `reader.read().then(handler,
    // onError)` whose handler returns a value nothing reads, published as a
    // `Promise<void>` because the program's own type says so.
    //
    // A handler returning a PROMISE is excluded and takes the branch below:
    // 27.2.5.4.1 ADOPTS it, so the result settles when that promise settles and
    // rejects if it rejects -- dropping it here would resolve the result early
    // and swallow the rejection.
    if (carrier.value.kind === 'void' && handlerResult.kind !== 'promise') return `${handled}; ${catchResultName}.resolve();`
    const arm =
      handlerResult.kind === 'promise'
        ? operationConversionText(ctx, operation, 'promise-reaction', handlerResult, carrier, handled)
        : ((payload) => (payload === null ? null : `${resultType}(${payload})`))(
            operationConversionText(ctx, operation, 'promise-reaction', handlerResult, carrier.value, handled)
          )
    if (arm === null) {
      throw createCppEmitBlockedError(
        `conversion:${representationKey(handlerResult)}->${representationKey(carrier)}`,
        `a "${label}" handler returns "${representationKey(handlerResult)}" and no conversion is installed into this call's own ` +
          `result "${representationKey(carrier)}"`
      )
    }
    return `${catchResultName}.adopt(${arm});`
  }
  const rejectedAbi = handlerAbi(onRejected, 'rejection')
  // An absent onRejected is the default Thrower. Forward the same reason
  // from its reaction job before attempting to decode or call a handler.
  const optionalRejection = onRejected.representation.kind === 'optional'
  const forward = optionalRejection
    ? `if (!${catchHandlerName}.has_value()) { ${catchResultName}.reject(gea_catch_rejection); return; } `
    : ''
  const rejectedBody = settledText(
    rejectedAbi,
    optionalRejection ? `(*${catchHandlerName})` : catchHandlerName,
    argumentText(rejectedAbi, thrownValueCarrier, caughtReasonName, 'prototype/emit-prototype-invoke.ts:253', 'reason')
  )
  // A `Promise<void>` receiver has no value to hand a fulfilled arm, so
  // `observe`'s fulfilled arm is niladic there (the specialization calls it
  // with no argument) -- and a handler that declared a parameter anyway is
  // handed the `undefined` 27.2.5.4 says the fulfillment value is.
  const voidPayload = receiverCarrier.value.kind === 'void'
  const fulfilledParameter = voidPayload ? '' : `const ${cppTypeOf(receiverCarrier.value)}& ${caughtValueName}`
  const fulfilledArm = ((): string => {
    if (onFulfilled !== undefined) {
      const abi = handlerAbi(onFulfilled, 'fulfillment')
      const argument = voidPayload
        ? argumentText(abi, { kind: 'undefined' }, cppUndefinedValue, 'prototype/emit-prototype-invoke.ts:then-void-value', 'value')
        : argumentText(abi, receiverCarrier.value, caughtValueName, 'prototype/emit-prototype-invoke.ts:then-value', 'value')
      return (
        `[${catchResultName}, ${fulfilledHandlerName}](${fulfilledParameter}) mutable { ` +
        `GEA_EH_TRY_ANY(gea_eh_failed) { ${settledText(abi, fulfilledHandlerName, argument)} } ` +
        `GEA_EH_CATCH_ANY(gea_eh_failed) { ${catchResultName}.reject(GEA_EH_CURRENT(gea_eh_failed)); } GEA_EH_END }`
      )
    }
    // 27.2.5.1 installs no fulfillment handler, so the receiver's fulfillment
    // value travels through unchanged -- unless nobody can read it, in which
    // case the `Promise<void>` above settles by running and the value stops
    // here rather than being converted into a carrier no cell asked for.
    if (discarded) {
      return voidPayload
        ? `[${catchResultName}]() mutable { ${catchResultName}.resolve(); }`
        : `[${catchResultName}](const ${cppTypeOf(receiverCarrier.value)}&) mutable { ${catchResultName}.resolve(); }`
    }
    if (voidPayload && carrier.value.kind !== 'void') {
      throw createCppEmitBlockedError(
        `conversion:void->${representationKey(carrier.value)}`,
        `a "${label}" over a "${representationKey(receiverCarrier)}" receiver has no fulfillment value to pass through into ` +
          `"${representationKey(carrier)}"; ${clause} installs no fulfillment handler, so the result can only fulfil with nothing`
      )
    }
    const passedThrough = voidPayload
      ? ''
      : operationConversionText(ctx, operation, 'promise-reaction', receiverCarrier.value, carrier.value, caughtValueName)
    if (passedThrough === null) {
      throw createCppEmitBlockedError(
        `conversion:${representationKey(receiverCarrier.value)}->${representationKey(carrier.value)}`,
        `a "${label}" over a "${representationKey(receiverCarrier)}" receiver cannot pass its fulfillment value through into ` +
          `"${representationKey(carrier)}"; ${clause} installs no fulfillment handler, so the value has to travel unchanged`
      )
    }
    return voidPayload
      ? `[${catchResultName}]() mutable { ${catchResultName}.resolve(); }`
      : `[${catchResultName}](${fulfilledParameter}) mutable { ${catchResultName}.resolve(${passedThrough}); }`
  })()
  const fulfilledBinding = onFulfilled === undefined ? '' : `const auto ${fulfilledHandlerName} = ${operandText(ctx, onFulfilled)}; `
  return (
    `([&]() -> ${resultType} { const auto ${caughtSettledName} = ${receiverText}; ${resultType} ${catchResultName}; ` +
    `const auto ${catchHandlerName} = ${operandText(ctx, onRejected)}; ` +
    fulfilledBinding +
    `${caughtSettledName}.observe(` +
    `${fulfilledArm}, ` +
    `[${catchResultName}, ${catchHandlerName}](const std::exception_ptr& gea_catch_rejection) mutable { ` +
    forward +
    `GEA_EH_TRY_VALUE(gea_catch_caught) { std::rethrow_exception(gea_catch_rejection); } ` +
    `GEA_EH_CATCH_VALUE(gea_catch_caught, ${caughtReasonName}) { GEA_EH_TRY_ANY(gea_eh_failed) { ${rejectedBody} } ` +
    `GEA_EH_CATCH_ANY(gea_eh_failed) { ${catchResultName}.reject(GEA_EH_CURRENT(gea_eh_failed)); } GEA_EH_END } GEA_EH_END }); return ${catchResultName}; }())`
  )
}

const promiseCatchText = (
  ctx: EmitContext,
  receiverText: string,
  args: readonly IrOperand[],
  result: IrResult | null,
  receiverCarrier: Extract<Representation, { kind: 'promise' }> | undefined,
  operation: CallOperation
): string => {
  const onRejected = args[0]
  if (args.length <= 1 && (!onRejected || onRejected.representation.kind === 'null' || onRejected.representation.kind === 'undefined'))
    return passThroughReaction(receiverText, receiverCarrier, result)
  if (args.length !== 1 || !onRejected) {
    throw createCppEmitBlockedError(
      'host-invocation:Promise.prototype.catch',
      `"Promise.prototype.catch" takes one rejection handler (27.2.5.1); this call passes ${args.length}`
    )
  }
  return promiseReactionText(ctx, 'catch', receiverText, undefined, onRejected, result, receiverCarrier, operation)
}

/**
 * ECMA-262 27.2.5.3 `Promise.prototype.finally(onFinally)`.
 *
 * Not `then(h, h)`, and not `catch(h)` either: the handler runs on BOTH
 * settlements and changes neither of them. 27.2.5.3's `thenFinally` calls
 * `onFinally` and then returns the original value; `catchFinally` calls it and
 * then RETHROWS the original reason. So the result carries the receiver's
 * settlement through unchanged -- which is why `lib.es5.d.ts` types it
 * `Promise<T>` over the same `T`, with no arm for the handler's own result.
 *
 * The handler is called with NO arguments (27.2.5.3 step 4 builds a niladic
 * `thenFinally`), and its result is dropped -- so the only thing it can
 * contribute to the result is a throw, which 27.2.5.3 lets replace the
 * settlement. The one exception is a THENABLE result: 27.2.5.3 step 5
 * `promiseResolve`s it and waits for it before passing the value on, which
 * this rendering does not do and therefore refuses by name rather than
 * silently running the continuation early. `lib.es5.d.ts` types `onfinally`
 * as `() => void`, so a program has to go out of its way to reach that.
 */
const finallyHandlerName = 'gea_finally_handler'

const promiseFinallyText = (
  ctx: EmitContext,
  receiverText: string,
  args: readonly IrOperand[],
  result: IrResult | null,
  receiverCarrier: Extract<Representation, { kind: 'promise' }> | undefined,
  operation: CallOperation
): string => {
  const onFinally = args[0]
  if (args.length <= 1 && (!onFinally || onFinally.representation.kind === 'null' || onFinally.representation.kind === 'undefined'))
    return passThroughReaction(receiverText, receiverCarrier, result)
  if (args.length !== 1 || !onFinally) {
    throw createCppEmitBlockedError(
      'host-invocation:Promise.prototype.finally',
      `"Promise.prototype.finally" takes one handler (ECMA-262 27.2.5.3); this call passes ${args.length}`
    )
  }
  const published = result === null ? null : result.representation
  if (published !== null && published.kind !== 'promise') {
    throw createCppEmitBlockedError(
      'host-invocation:Promise.prototype.finally',
      `a "Promise.prototype.finally" result carries "${representationKey(published)}", not a promise; 27.2.5.3 returns one`
    )
  }
  if (receiverCarrier === undefined) {
    throw createCppEmitBlockedError(
      'host-invocation:Promise.prototype.finally',
      'a "Promise.prototype.finally" reached with no receiver carrier recorded has no fulfilled arm to render'
    )
  }
  const discarded = published === null
  const carrier: Extract<Representation, { kind: 'promise' }> = published ?? { kind: 'promise', value: { kind: 'void' } }
  const abi = callableObjectAbi(onFinally.representation)
  if (!abi || abi.receiver !== null || abi.restFrom !== null || abi.parameters.length !== 0) {
    throw createCppEmitBlockedError(
      'host-invocation:Promise.prototype.finally',
      `a "Promise.prototype.finally" handler carried as "${representationKey(onFinally.representation)}" is not a plain 0-parameter ` +
        'callable; 27.2.5.3 calls it with no arguments at all -- no reason, no value, no receiver'
    )
  }
  const handlerResult = abi.result
  const voidPayload = receiverCarrier.value.kind === 'void'
  // The value travels through unchanged, exactly as it does across `catch`'s
  // fulfilled arm -- unless nobody reads the result, in which case there is no
  // carrier to travel into and the `Promise<void>` below settles by running.
  const passThrough = ((): string | null => {
    if (discarded || carrier.value.kind === 'void') return ''
    if (voidPayload) return null
    return operationConversionText(ctx, operation, 'promise-reaction', receiverCarrier.value, carrier.value, caughtValueName)
  })()
  if (passThrough === null) {
    throw createCppEmitBlockedError(
      `conversion:${representationKey(receiverCarrier.value)}->${representationKey(carrier.value)}`,
      `a "Promise.prototype.finally" over a "${representationKey(receiverCarrier)}" receiver cannot pass its fulfillment value through ` +
        `into "${representationKey(carrier)}"; 27.2.5.3 changes the settlement in no way, so the value has to travel unchanged`
    )
  }
  const resultType = cppTypeOf(carrier)
  const fulfilledParameter = voidPayload
    ? ''
    : `const ${cppTypeOf(receiverCarrier.value)}&${passThrough === '' ? '' : ` ${caughtValueName}`}`
  // The cleanup's own settlement takes precedence over the incoming
  // one on rejection. Capture the old value/reason by value across the wait.
  const resume = (fulfilled: boolean) => {
    const restore = fulfilled ? `${catchResultName}.resolve(${passThrough});` : `${catchResultName}.reject(gea_finally_rejection);`
    const invoke = `${finallyHandlerName}.call()`
    if (handlerResult.kind !== 'promise' && handlerResult.kind !== 'dynamic') return `${invoke}; ${restore}`
    const cleanup = handlerResult.kind === 'promise' ? invoke : `gea::detail::promiseResolveDynamic(${invoke})`
    const capture = !fulfilled ? ', gea_finally_rejection' : passThrough ? `, ${caughtValueName}` : ''
    return (
      `${cleanup}.observe([${catchResultName}${capture}](const auto&...) mutable { ${restore} }, ` +
      `[${catchResultName}](const std::exception_ptr& reason) mutable { ${catchResultName}.reject(reason); });`
    )
  }
  return (
    `([&]() -> ${resultType} { const auto ${caughtSettledName} = ${receiverText}; ${resultType} ${catchResultName}; ` +
    `const auto ${finallyHandlerName} = ${operandText(ctx, onFinally)}; ` +
    `${caughtSettledName}.observe(` +
    `[${catchResultName}, ${finallyHandlerName}](${fulfilledParameter}) mutable { ` +
    `GEA_EH_TRY_ANY(gea_eh_failed) { ${resume(true)} } ` +
    `GEA_EH_CATCH_ANY(gea_eh_failed) { ${catchResultName}.reject(GEA_EH_CURRENT(gea_eh_failed)); } GEA_EH_END }, ` +
    `[${catchResultName}, ${finallyHandlerName}](const std::exception_ptr& gea_finally_rejection) mutable { ` +
    `GEA_EH_TRY_ANY(gea_eh_failed) { ${resume(false)} } ` +
    `GEA_EH_CATCH_ANY(gea_eh_failed) { ${catchResultName}.reject(GEA_EH_CURRENT(gea_eh_failed)); } GEA_EH_END }); return ${catchResultName}; }())`
  )
}

/**
 * `p.toString()`.
 *
 * NOT a `Promise.prototype` member -- 27.2.5 defines no `toString` at all. It
 * is `Object.prototype.toString`, which every object inherits, and 20.1.3.6
 * step 15 reads the receiver's `@@toStringTag` for the answer: 27.2.5.5 makes
 * that the literal "Promise". So the result is a class-independent constant
 * with no call, exactly as it is for the same operation reached through
 * `String(p)` and `` `${p}` `` (`emit-tostring.ts`'s own `promise` branch),
 * which is why it renders the same string here.
 *
 * Refusing it read "toString is a Promise.prototype member this backend states
 * no rendering for", which named the wrong prototype and sent the reader to
 * implement a method that does not exist.
 */
const promiseToStringText = (_ctx: EmitContext, _receiverText: string, args: readonly IrOperand[]): string => {
  if (args.length !== 0) {
    throw createCppEmitBlockedError(
      'host-invocation:Object.prototype.toString',
      `"Object.prototype.toString" takes no arguments (20.1.3.6); this call passes ${args.length}`
    )
  }
  return cppConstantLiteral('[object Promise]', 'string', { kind: 'string' })
}

/** The one signature every promise member's renderer has; `result` and the receiver's carrier are read only by `catch`. */
type PromiseCallRenderer = (
  ctx: EmitContext,
  receiverText: string,
  args: readonly IrOperand[],
  result: IrResult | null,
  receiverCarrier: Extract<Representation, { kind: 'promise' }> | undefined,
  operation: CallOperation
) => string

const promiseMethods: ReadonlyMap<string, PromiseCallRenderer> = new Map([
  ['then', promiseThenText],
  ['catch', promiseCatchText],
  ['finally', promiseFinallyText],
  ['toString', promiseToStringText]
])

/** The keys `promiseMemberText` may defer -- one authority for "is this method implemented", as above. */

/**
 * The keyed-collection prototype methods this backend renders, per family.
 *
 * Four sets rather than one, because the four interfaces genuinely differ:
 * `Map.prototype` has `get`/`set` and no `add`, `Set.prototype` has `add` and
 * neither, and ECMA-262 gives the two weak families no `clear` and no `size`
 * at all (24.3/24.4) -- there is nothing to clear or count when entries may be
 * collected. Merging them would let `weakSet.clear()` reach an emitter that
 * has a spelling for it, which is exactly the over-claim that turns a preflight
 * refusal into a clang error.
 *
 * Deliberately absent from every family, each still refused BY NAME at its
 * access (`keyedCollectionMemberText`):
 *
 * - `getOrInsert` / `getOrInsertComputed` (ES2026) (the static `Map.groupBy` belongs to the constructor renderer).
 */

/**
 * The call text for one deferred keyed-collection method.
 *
 * The mutating pair (`set`/`add`) goes through a free function rather than a
 * member call: ECMAScript returns the COLLECTION from both, so the call's
 * result carrier is the collection's own, and a `void` member call would not
 * typecheck against it (`gea::mapSet`/`gea::setAdd`, gea_runtime.h -- v1's
 * `collection_internal::MapSet`/`SetAdd` split, spelled for this backend's
 * `shared_ptr` carrier). Everything else is a plain member call, with `delete`
 * renamed to `remove` in exactly this one place because `delete` is a C++
 * keyword.
 *
 * The receiver's arrow-vs-dot is not decided here: `keyedCollectionMemberText`
 * recorded the receiver text and this carrier is always `shared-refcount` by
 * the time a method defers -- `emitKeyedCollectionConstruct` refuses any other
 * ownership at construction, so a collection reaching a call site is a
 * `shared_ptr`.
 */
/**
 * `set`/`add` return their receiver. Called on a subclass's native-base view
 * (`super.set(k, v)` in `class C extends Map`), the checker types that result
 * as the subclass -- `this` -- while the helper hands back the base view it was
 * given. The view was taken from that very object, so the static downcast
 * names exactly the receiver the language returns.
 */
const returnedReceiverText = (
  carrier: Extract<Representation, { kind: 'keyed-collection' }>,
  result: IrResult | null,
  text: string
): string => {
  const published = result?.representation
  // A class split at `any` types `this` as the union of its copies
  // (a `class Store<Value = any> extends Map<string, Value>`): the receiver is the one
  // copy whose native base IS this view's carrier, so the downcast re-enters
  // the union at that arm. More than one such arm leaves the receiver's copy
  // unnamed by the view, and the text stays as it was.
  if (published?.kind === 'tagged-union') {
    const homes = published.arms.flatMap((arm, index) =>
      arm.value.kind === 'class-ref' &&
      arm.value.nativeBase !== undefined &&
      representationKey(arm.value.nativeBase) === representationKey(carrier)
        ? [{ index, arm: arm.value }]
        : []
    )
    const home = homes.length === 1 ? homes[0] : undefined
    if (home === undefined) return text
    return `${cppTypeOf(published)}::ofArm<${home.index}>(gea::refStaticCast<${cppTypeOf(home.arm)}::element_type>(${text}))`
  }
  if (published?.kind !== 'class-ref' || published.nativeBase === undefined) return text
  if (representationKey(published.nativeBase) !== representationKey(carrier)) return text
  return `gea::refStaticCast<${cppTypeOf(published)}::element_type>(${text})`
}

/**
 * `WeakRef.prototype.deref` and `FinalizationRegistry.prototype.register`/`unregister`
 * (ECMA-262 26.1.3.2, 26.2.3.2-3). A target and an unregister token are observed by identity in
 * their own carrier, never converted: converting an object into the declared `T` could rebuild it
 * as a different object, which would observe the wrong thing. Only the held value is stored.
 */
const weakTargetHolderCallText = (
  ctx: EmitContext,
  carrier: Extract<Representation, { kind: 'keyed-collection' }>,
  member: string,
  receiverText: string,
  args: readonly IrOperand[],
  result: IrResult | null,
  operation: CallOperation
): string => {
  const site = carrier.family === 'weak-ref' ? 'WeakRef' : 'FinalizationRegistry'
  const refuse = (reason: string): never => {
    throw createCppEmitBlockedError(`host-invocation:${site}.prototype.${member}`, reason)
  }
  if (carrier.family === 'weak-ref') {
    if (member !== 'deref' || args.length !== 0)
      return refuse(`"${site}.prototype.${member}" with ${args.length} argument(s) is not deref()`)
    const invocation = `${receiverText}->deref()`
    if (!result || result.representation.kind === 'void') return invocation
    const source: Representation = { kind: 'optional', payload: carrier.key, absence: 'undefined' }
    const converted = operationConversionText(ctx, operation, 'prototype-result', source, result.representation, invocation)
    if (converted === null) return refuse('WeakRef.prototype.deref has no conversion from its target carrier to the published call result')
    return converted
  }
  if (member === 'unregister') {
    const token = args[0]
    if (!token || args.length !== 1) return refuse('FinalizationRegistry.prototype.unregister takes exactly one token')
    if (!hasReferenceIdentity(token.representation)) return refuse('an unregister token must be an object (ECMA-262 26.2.3.3 step 3)')
    return `${receiverText}->unregister(${operandText(ctx, token)})`
  }
  if (member !== 'register' || args.length < 2 || args.length > 3)
    return refuse('FinalizationRegistry.prototype.register takes a target, a held value and an optional token')
  const [target, held, token] = args as readonly [IrOperand, IrOperand, IrOperand | undefined]
  if (!hasReferenceIdentity(target.representation))
    return refuse('a FinalizationRegistry target must be an object (ECMA-262 26.2.3.2 step 3)')
  if (token && !hasReferenceIdentity(token.representation))
    return refuse('an unregister token must be an object (ECMA-262 26.2.3.2 step 5)')
  const heldText = operationConversionText(ctx, operation, 'prototype-argument', held.representation, carrier.key, operandText(ctx, held))
  if (heldText === null)
    return refuse(
      `a held value carried as "${representationKey(held.representation)}" has no conversion into "${representationKey(carrier.key)}"`
    )
  const tokenText = token ? `, ${operandText(ctx, token)}` : ''
  return `${receiverText}->registerTarget(${operandText(ctx, target)}, ${heldText}${tokenText})`
}

const keyedCollectionCallText = (
  ctx: EmitContext,
  carrier: Extract<Representation, { kind: 'keyed-collection' }>,
  member: string,
  receiverText: string,
  args: readonly IrOperand[],
  result: IrResult | null,
  operation: CallOperation
): string => {
  const family = carrier.family
  if (family === 'weak-ref' || family === 'finalization-registry') {
    return weakTargetHolderCallText(ctx, carrier, member, receiverText, args, result, operation)
  }
  if (member === 'forEach' && (family === 'map' || family === 'set')) {
    const callback = args[0]
    const abi = callback && callableObjectAbi(callback.representation)
    const argumentsFromCollection = keyedCollectionForEachArguments(carrier)
    const refuse = (reason: string): never => {
      if (family === 'map') throw createCppEmitBlockedError('host-invocation:map.prototype.forEach', reason)
      throw createCppEmitBlockedError('host-invocation:set.prototype.forEach', reason)
    }
    if (!callback || !abi || !argumentsFromCollection || args.length > 2 || abi.restFrom !== null) {
      return refuse(`${family}.forEach requires a callback with a fixed native call frame`)
    }
    const prefix = `gea_${family}`
    const receiver = `${prefix}_receiver`
    const cursor = `${prefix}_cursor`
    const item = `${prefix}_item`
    const value = `${prefix}_value`
    const key = family === 'map' ? `${prefix}_key` : value
    const argumentNames = [value, key, receiver]
    const convert = (source: Representation, target: Representation, text: string): string => {
      const converted = operationConversionText(ctx, operation, 'prototype-callback', source, target, text)
      if (converted === null) return refuse(`${family}.forEach callback argument has no native conversion`)
      return converted
    }
    const argumentsText = abi.parameters.map((parameter, index) =>
      convert(argumentsFromCollection[index] ?? { kind: 'undefined' }, parameter.value, argumentNames[index] ?? 'gea::Undefined{}')
    )
    if (abi.receiver !== null) {
      const thisArgument = args[1]
      argumentsText.unshift(
        convert(
          thisArgument?.representation ?? { kind: 'undefined' },
          abi.receiver,
          thisArgument ? operandText(ctx, thisArgument) : 'gea::Undefined{}'
        )
      )
    }
    // A serial cursor follows deletion, re-insertion and additions during
    // callbacks. Copy the pair before running source code that can mutate it.
    const next = family === 'map' ? 'entryAfter' : 'itemAfter'
    const copy = family === 'map' ? `auto ${key} = ${item}->first; auto ${value} = ${item}->second; ` : `auto ${value} = *${item}; `
    return (
      `([&]() { auto ${receiver} = ${receiverText}; auto ${prefix}_callback = ${operandText(ctx, callback)}; ` +
      `std::uint64_t ${cursor} = 0; while (const auto* ${item} = ${receiver}->${next}(${cursor})) { ` +
      `${copy}${prefix}_callback.call(${argumentsText.join(', ')}); } }())`
    )
  }
  const expected = member === 'set' ? 2 : member === 'clear' || member === 'entries' || member === 'keys' || member === 'values' ? 0 : 1
  if (args.length !== expected) {
    throw createCppEmitBlockedError(
      `host-invocation:${family}.prototype.${member}`,
      `"${family}.prototype.${member}" takes ${expected} argument(s); this call passes ${args.length}`
    )
  }
  if (family === 'set' && setAlgebraMethods.has(member)) {
    const other = args[0]!
    const right = other.representation
    const refuse = (): never => {
      throw createCppEmitBlockedError(
        `host-invocation:set.prototype.${member}`,
        'Set algebra requires two native Sets with matching key storage'
      )
    }
    if (right.kind !== 'keyed-collection' || right.family !== 'set' || right.recursive || carrier.recursive) return refuse()
    // Actual Set arguments have no observable size, keys or has callbacks.
    // Preserve insertion order, including the smaller-set rule for intersection.
    const wrap = (body: string) => `([&]() { auto a = ${receiverText}; auto b = ${operandText(ctx, other)}; ${body} }())`
    if (representationKey(right.key) !== representationKey(carrier.key)) {
      // Set<never> and Set<undefined> both use Undefined storage. Against a
      // concrete primitive the domains are disjoint, even if the undefined
      // side is nonempty. Only a union returning the other domain needs the
      // stronger empty-set fact, checked before copying any keys.
      const absent = carrier.key.kind === 'undefined' ? 'a' : right.key.kind === 'undefined' ? 'b' : null
      const concrete = absent === 'a' ? right.key : carrier.key
      if (!absent || !(concrete.kind === 'scalar' || concrete.kind === 'string')) return refuse()
      if (member === 'isSubsetOf') return wrap('return a->size() == 0;')
      if (member === 'isSupersetOf') return wrap('return b->size() == 0;')
      if (member === 'isDisjointFrom') return wrap('return true;')
      if (result?.representation.kind !== 'keyed-collection' || result.representation.family !== 'set') return refuse()
      const key = result.representation.key
      const out = `auto out = gea::makeRef<gea::Set<${cppTypeOf(key)}>>(); `
      if (member === 'intersection') return wrap(out + 'return out;')
      if (member === 'difference' && representationKey(key) === representationKey(carrier.key))
        return wrap(out + 'for (const auto& k : a->items()) out->add(k); return out;')
      if ((member === 'union' || member === 'symmetricDifference') && representationKey(key) === representationKey(concrete)) {
        const present = absent === 'a' ? 'b' : 'a'
        return wrap(
          out +
            `if (${absent}->size() != 0) gea::host::throwRuntimeError("TypeError", "Set key outside its declared domain"); ` +
            `for (const auto& k : ${present}->items()) out->add(k); return out;`
        )
      }
      return refuse()
    }
    if (member === 'isSubsetOf') return wrap('for (const auto& k : a->items()) if (!b->has(k)) return false; return true;')
    if (member === 'isSupersetOf') return wrap('for (const auto& k : b->items()) if (!a->has(k)) return false; return true;')
    if (member === 'isDisjointFrom') return wrap('for (const auto& k : a->items()) if (b->has(k)) return false; return true;')
    if (
      result &&
      (result.representation.kind !== 'keyed-collection' ||
        result.representation.family !== 'set' ||
        representationKey(result.representation.key) !== representationKey(carrier.key))
    )
      return refuse()
    const out = `auto out = gea::makeRef<gea::Set<${cppTypeOf(carrier.key)}>>(); `
    if (member === 'intersection')
      return wrap(
        out +
          'if (a->size() <= b->size()) { for (const auto& k : a->items()) if (b->has(k)) out->add(k); } ' +
          'else { for (const auto& k : b->items()) if (a->has(k)) out->add(k); } return out;'
      )
    const left = member === 'union' ? 'out->add(k);' : 'if (!b->has(k)) out->add(k);'
    const append =
      member === 'difference'
        ? ''
        : 'for (const auto& k : b->items()) ' + (member === 'union' ? 'out->add(k);' : 'if (!a->has(k)) out->add(k);')
    return wrap(out + `for (const auto& k : a->items()) ${left} ${append} return out;`)
  }
  // Every argument is converted into the SLOT it fills -- position 0 is a key
  // and position 1 (`set` only) is the value -- rather than passed as the
  // expression happened to carry it.
  //
  // Load-bearing for exactly one carrier, and it is the one the source itself
  // declared dynamic: `Map<string, any>` is `gea::Map<std::string,
  // gea::Value>`, so `bag.set('a', 1)` arrives with a `double` third argument
  // against a `gea::Value` parameter and `gea::mapSet`'s own template
  // deduction reports conflicting `V`. `convertedValueText` is the same
  // authority every other store goes through, so the box it renders is the
  // one `emit-narrowing.ts` would render anywhere else, not a second spelling
  // of it. For a fully typed collection the source and target carriers are
  // identical and it returns the text unchanged, so nothing native is
  // disturbed.
  // Identity membership: `Set<object>.has(value)` where the value is
  // an object the program holds as a dynamic box (a native record, class
  // instance, Array or Map -- a serializer's cycle check `seen.has(value)`) is an
  // identity question. Converting the box into the object the set stores
  // would mint a view (a Dictionary, a shared alias and a registry entry) only
  // to throw it away: a member's view is registered while the set holds it, so
  // the registry answers membership without allocating anything.
  if (
    family === 'set' &&
    member === 'has' &&
    !carrier.recursive &&
    carrier.key.kind === 'dictionary' &&
    carrier.key.key === 'string' &&
    carrier.key.value.kind === 'dynamic' &&
    args[0]?.representation.kind === 'dynamic'
  )
    return `gea::dictionary::setHasObject(${receiverText}, ${operandText(ctx, args[0])})`
  const slotOf = (index: number): Representation => (index === 1 && carrier.value ? carrier.value : carrier.key)
  const argumentTexts = args.map((argument, index) => {
    const slot = slotOf(index)
    const text = operandText(ctx, argument)
    if (index === 0 && (family === 'weak-map' || family === 'weak-set') && hasWeakKeyIdentity(argument.representation)) {
      // A weak collection compares its key by object identity. Its generic K
      // is only the checker's admissibility boundary; rebuilding a
      // structurally compatible class instance as K would create a different
      // object. Preserve the actual reference carrier and let WeakMap/WeakSet
      // erase only its identity after the checker has admitted the call.
      return text
    }
    const converted = operationConversionText(ctx, operation, 'prototype-argument', argument.representation, slot, text)
    if (converted === null) {
      throw createCppEmitBlockedError(
        `conversion:${representationKey(argument.representation)}->${representationKey(slot)}`,
        `"${family}.prototype.${member}" argument ${index} carries "${representationKey(argument.representation)}", ` +
          `and this backend states no conversion of it into the collection's own "${representationKey(slot)}"`
      )
    }
    return converted
  })
  if (member === 'set') {
    // `gea::mapSet` returns `Ref<Map<K, V>>`, which is the ordinary carrier
    // but cannot be downcast to the identity-bearing recursive wrapper. The
    // JavaScript result is the original receiver, so mutate that one wrapper
    // and return the same `Ref<wrapper>` directly.
    if (carrier.recursive) {
      // A statement call publishes no result: nothing reads the receiver back.
      if (!result) return `${receiverText}->set(${argumentTexts.join(', ')})`
      if (representationKey(result.representation) !== representationKey(carrier)) {
        throw createCppEmitBlockedError(
          `host-invocation:${family}.prototype.set`,
          `recursive ${family}.prototype.set publishes "${result ? representationKey(result.representation) : 'nothing'}", not its receiver carrier`
        )
      }
      return `([&]() -> ${cppTypeOf(result.representation)} { ${receiverText}->set(${argumentTexts.join(', ')}); return ${receiverText}; }())`
    }
    const helper = family === 'weak-map' ? 'gea::weakMapSet' : 'gea::mapSet'
    return returnedReceiverText(carrier, result, `${helper}(${receiverText}, ${argumentTexts.join(', ')})`)
  }
  if (member === 'add') {
    if (carrier.recursive) {
      if (!result) return `${receiverText}->add(${argumentTexts[0]})`
      if (representationKey(result.representation) !== representationKey(carrier)) {
        throw createCppEmitBlockedError(
          `host-invocation:${family}.prototype.add`,
          `recursive ${family}.prototype.add publishes "${result ? representationKey(result.representation) : 'nothing'}", not its receiver carrier`
        )
      }
      return `([&]() -> ${cppTypeOf(result.representation)} { ${receiverText}->add(${argumentTexts[0]}); return ${receiverText}; }())`
    }
    const helper = family === 'weak-set' ? 'gea::weakSetAdd' : 'gea::setAdd'
    return returnedReceiverText(carrier, result, `${helper}(${receiverText}, ${argumentTexts[0]})`)
  }
  if (family === 'set' && (member === 'entries' || member === 'keys' || member === 'values')) {
    if (
      result?.representation.kind !== 'iterator' ||
      (member === 'entries'
        ? !isMapEntryPairCarrier(result.representation.element, carrier.key, carrier.key)
        : representationKey(result.representation.element) !== representationKey(carrier.key))
    )
      throw createCppEmitBlockedError(
        `host-invocation:set.prototype.${member}`,
        'a Set iterator requires its native key storage or an exact pair of those keys'
      )
    const element = cppTypeOf(result.representation.element)
    const read = member === 'entries' ? `gea::makeMapEntry<${element}>(*key, *key)` : '*key'
    // All copies of an iterator share an insertion serial. Exhaustion is
    // permanent even when the owner subsequently acquires another key.
    return (
      `gea::Iterator<${element}>(std::function<bool(std::size_t, ${element}&)>(` +
      `[set = ${receiverText}, cursor = gea::makeRef<std::optional<std::uint64_t>>(0)](std::size_t, ${element}& out) { ` +
      'if (!cursor->has_value()) return false; const auto* key = set->itemAfter(**cursor); ' +
      `if (!key) { cursor->reset(); return false; } out = ${read}; return true; }))`
    )
  }
  if (member === 'entries') {
    if (family !== 'map' || result?.representation.kind !== 'iterator') {
      throw createCppEmitBlockedError(
        `host-invocation:${family}.prototype.entries`,
        `"${family}.prototype.entries" publishes "${result ? representationKey(result.representation) : 'nothing'}"; ` +
          'Map entries require the iterator carrier that names their concrete pair element'
      )
    }
    return `gea::Iterator<${cppTypeOf(result.representation.element)}>(${receiverText})`
  }
  // `keys` and `values` -- ECMA-262 24.1.3.8 / 24.1.3.11 -- yield ONE HALF of
  // each entry, so unlike `entries` there is no pair to mint: the element is
  // the collection's own `K` or `V`, which the carrier already names. The
  // runtime's generic cursor constructor takes the per-step read as a closure
  // (the same one its Map-entry constructor is built on), so this re-reads the
  // map's CURRENT entry list every step, exactly as `entries` does and as the
  // specification requires -- a `delete` mid-iteration is observed live.
  if (member === 'keys' || member === 'values') {
    if (result?.representation.kind !== 'iterator') {
      throw createCppEmitBlockedError(
        `host-invocation:${family}.prototype.${member}`,
        `"${family}.prototype.${member}" publishes "${result ? representationKey(result.representation) : 'nothing'}"; ` +
          'a keyed collection cursor requires the iterator carrier that names its element'
      )
    }
    const element = cppTypeOf(result.representation.element)
    // Walked by insertion serial, not position (`Map::entryAfter`): a
    // position walk skipped the entry that slid into each deleted slot.
    return `gea::mapHalfIterator<${element}, ${member === 'keys' ? 'true' : 'false'}>(${receiverText})`
  }
  // `delete` is a C++ keyword; `remove` is the member the runtime spells for
  // ECMA-262's `delete`, and this is the single place the rename happens.
  const spelling = member === 'delete' ? 'remove' : member
  const invocation = `${receiverText}->${spelling}(${argumentTexts.join(', ')})`
  if (member === 'get' && carrier.value && result && result.representation.kind !== 'void') {
    // The runtime returns Optional<V> in the collection's storage order.
    // The call site's union can have a different order or a narrowed payload.
    const source: Representation = { kind: 'optional', payload: carrier.value, absence: 'undefined' }
    const converted = operationConversionText(ctx, operation, 'prototype-result', source, result.representation, invocation)
    if (converted === null) {
      throw createCppEmitBlockedError(
        `conversion:${representationKey(source)}->${representationKey(result.representation)}`,
        `"${family}.prototype.get" has no conversion from its collection storage result to the published call result`
      )
    }
    return converted
  }
  return invocation
}

/**
 * The half of a Map cursor's element at `index` (0 the key, 1 the value): a
 * `[K, V]` tuple's own field, or the element of the Array a tuple whose two
 * positions share one carrier derives as (`makeMapEntry`'s two shapes).
 */
const mapEntryHalfOf = (ctx: EmitContext, element: Representation, index: 0 | 1): Representation | null =>
  element.kind === 'array-object' ? element.element : declaredFieldRepresentationOf(ctx.deriver, element, String(index), ctx.classes)

/**
 * The collection a Map cursor member is actually walked through, where the
 * call publishes a cursor whose element is not the one `carrier` steps.
 *
 * A class extending `Map<K, T>` split into layout copies holds its own `V`
 * per copy, while the call publishes the cursor its declared type names: a
 * union dispatch (`emit-callable.ts`'s `emitUnionMethodCall`) over the copies,
 * or one copy read where the class is spelled at `any`. The
 * answer is the SAME map read through `gea::mapReadOnlyView` -- the checked
 * per-value widening `convertedValueText` renders for `V -> V'`, over the
 * live storage, never a copy. `entries`, `keys` and `values` are reads, so the
 * read-only view is all they need. A key that differs, or a value no widening
 * reaches, refuses by name.
 */
const walkedMapCarrier = (
  ctx: EmitContext,
  carrier: Extract<Representation, { kind: 'keyed-collection' }>,
  member: string,
  receiverText: string,
  result: IrResult | null
): { readonly carrier: Extract<Representation, { kind: 'keyed-collection' }>; readonly text: string } => {
  const unchanged = { carrier, text: receiverText }
  if (carrier.family !== 'map' || carrier.value === null) return unchanged
  if (member !== 'entries' && member !== 'keys' && member !== 'values') return unchanged
  if (result?.representation.kind !== 'iterator') return unchanged
  const element = result.representation.element
  const key = member === 'values' ? carrier.key : member === 'keys' ? element : mapEntryHalfOf(ctx, element, 0)
  const value = member === 'keys' ? carrier.value : member === 'values' ? element : mapEntryHalfOf(ctx, element, 1)
  const refuse = (why: string): never => {
    throw createCppEmitBlockedError(
      `host-invocation:map.prototype.${member}`,
      `"map.prototype.${member}" walks a "${representationKey(carrier)}" into a cursor of "${representationKey(element)}": ${why}`
    )
  }
  if (key === null || value === null) return refuse('the cursor element names no key/value halves')
  // A `[unknown, unknown]` pair is the shared-carrier Array of `Value`s, and `makeMapEntry` boxes each half as it
  // leaves the map (`DynamicCarrier<K>::out`), exactly as `DynamicMapSource` does: both the key and the value reach the
  // cursor boxed over the live storage, so neither half needs a view here.
  if (member === 'entries' && element.kind === 'array-object' && element.element.kind === 'dynamic') return unchanged
  if (cppTypeOf(key) !== cppTypeOf(carrier.key)) return refuse('the key carriers differ, and a Map view widens values only')
  if (cppTypeOf(value) === cppTypeOf(carrier.value)) return unchanged
  const viewed: Extract<Representation, { kind: 'keyed-collection' }> = { ...carrier, value, readOnlyView: true }
  const text = readOnlyMapViewText(carrier, viewed, receiverText)
  if (text === null)
    return refuse(`no read-only widening of "${representationKey(carrier.value)}" into "${representationKey(value)}" is licensed`)
  return { carrier: viewed, text }
}

/**
 * One native base's own prototype member, called on a receiver already viewed
 * as that base (`class-ref.nativeBase`): the keyed-collection and promise
 * renderers above, reached from a union arm that has no class body of its own
 * for the key. `null` where this file renders no such member.
 */
export const nativeBaseMethodCallText = (
  ctx: EmitContext,
  carrier: Representation,
  member: string,
  receiverText: string,
  args: readonly IrOperand[],
  result: IrResult | null,
  operation: CallOperation
): string | null => {
  if (carrier.kind === 'promise') {
    const render = promiseMethods.get(member)
    return render ? render(ctx, receiverText, args, result, carrier, operation) : null
  }
  if (carrier.kind !== 'keyed-collection' || !keyedCollectionPrototypeMethods(carrier.family).has(member)) return null
  const walked = walkedMapCarrier(ctx, carrier, member, receiverText, result)
  return keyedCollectionCallText(ctx, walked.carrier, member, walked.text, args, result, operation)
}

/** The keys `scalarMemberText` may defer off a number receiver -- one authority for "is this method implemented", as above. */

/**
 * `Object.prototype` methods reached through a `dictionary` receiver.
 *
 * A `{ [name: string]: V }` index signature covers every string key, so
 * `headers.hasOwnProperty(k)` LOOKS like a table read of the key
 * `"hasOwnProperty"`. It is not: the checker resolves that name against
 * `Object.prototype` and publishes the method's own signature -- a
 * `CallableObject<bool(PropertyKey)>` -- while the table would hand back a
 * `V`. Emitting the read is how a certified program produced
 * `CallableObject<...> = std::string`, so the access defers here instead and
 * the whole thing renders at the call, the same shape every other prototype
 * family uses.
 *
 * Only the members whose meaning survives the carrier are listed.
 * `hasOwnProperty` is exactly `has` on the table -- the own half, no prototype
 * chain, which is all a `std::map` has. `toString`/`valueOf`/`isPrototypeOf`
 * ask about an object identity a `dictionary` does not carry, so they stay
 * unclaimed and refuse at the read rather than compiling to something else.
 */

/**
 * The call text for a deferred `Object.prototype` read off a dictionary.
 *
 * The argument is a `PropertyKey` in the ambient declaration and the table is
 * keyed by one domain of it; `keyedTableKeyText` is the same reconciliation
 * every other use of the table goes through, so a number-keyed table asks the
 * key the identical question here that a subscript would.
 */
const dictionaryCallText = (
  ctx: EmitContext,
  member: string,
  receiverText: string,
  table: { readonly accessor: string; readonly key: 'string' | 'number' | 'symbol' },
  args: readonly IrOperand[]
): string => {
  if (member !== 'hasOwnProperty') {
    throw createCppEmitBlockedError(
      `host-invocation:Object.prototype.${member}`,
      `"${member}" was recorded as a deferred Object.prototype read off a dictionary but this file renders no call for it`
    )
  }
  const key = args[0]
  if (key === undefined) {
    throw createCppEmitBlockedError('call-abi:hasOwnProperty', '"Object.prototype.hasOwnProperty" was called with no key')
  }
  // A string table may be a Document viewing an instance (`hasOwn` excludes
  // the inherited getters `has` answers for the `in` operator).
  const method = table.key === 'string' ? 'hasOwn' : 'has'
  return `${receiverText}${table.accessor}${method}(${keyedTableKeyText(ctx, key, dictionaryKeyDomainOf(table.key, key.representation))})`
}

/**
 * The call text for a deferred String/Array prototype-method read, or `null`
 * when the callee is not one -- the ordinary invoke paths run unchanged.
 */
export const prototypeMethodCallText = (ctx: EmitContext, operation: CallOperation): string | NativeScalarCall | null => {
  const read = ctx.prototypeMethodReads.get(operation.callee.value)
  if (!read) return null
  // Spelled here, not at the access that recorded the read: the record names
  // the receiver's operand (`PrototypeMethodReceiver`) and this is the call
  // that fuses with it.
  const receiver = exactBorrowedArrayReceiverOf(read, operation)
  return renderPrototypeMethodCall(
    ctx,
    read,
    receiver ? operandText(ctx, receiver) : prototypeMethodReceiverText(ctx, read.receiver),
    operation
  )
}

/** The original Get selects the method. A borrowed call forwards its own
 * receiver, which can be a different allocation of the same native type. */
export const exactBorrowedArrayReceiverOf = (read: PrototypeMethodRead, operation: CallOperation): IrOperand | null => {
  const receiver = operation.thisArgument
  if (
    read.receiverKind !== 'array-object' ||
    read.receiver.kind !== 'operand' ||
    !read.arrayCarrier ||
    receiver?.representation.kind !== 'array-object' ||
    receiver.value === read.receiver.operand.value ||
    representationKey(receiver.representation) !== representationKey(read.arrayCarrier)
  )
    return null
  return receiver
}

/**
 * One deferred read, spelled against one receiver TEXT.
 *
 * Split from the entry point above so a union arm can be rendered as itself:
 * `mixed-union` below hands each arm its own recorded read and its own
 * `get<N>()` spelling, and the arm then renders through exactly the same
 * ladder a lone receiver of that carrier would -- rather than through a second
 * copy of it, which is the shape this file exists to avoid.
 */
const renderPrototypeMethodCall = (
  ctx: EmitContext,
  read: PrototypeMethodRead,
  receiverText: string,
  operation: CallOperation,
  mixedArm = false
): string | NativeScalarCall | null => {
  if (read.receiverKind === 'symbol') return read.member === 'valueOf' ? receiverText : `gea::symbolToString(${receiverText})`
  if (read.receiverKind === 'bigint') {
    if (read.member === 'valueOf') return receiverText
    const radix = operation.arguments[0]
    return radix === undefined || radix.representation.kind === 'undefined'
      ? `(${receiverText}).toString()`
      : `gea::host::BigIntConstructor::toStringRadix(${receiverText}, ${operandText(ctx, radix)})`
  }
  if (read.receiverKind === 'string') {
    // Lua's string library applies C locale casing to unsigned bytes.
    // JS toUpperCase/toLowerCase instead decode and map code points.
    if (ctx.hosts.tstlTables && (read.member === 'upper' || read.member === 'lower') && !operation.arguments.length) {
      return `([](std::string value) {
        for (auto& ch : value) ch = static_cast<char>(std::to${read.member}(static_cast<unsigned char>(ch)));
        return value;
      })(${receiverText})`
    }
    const render = stringMethods.get(read.member)
    if (!render) {
      throw createCppEmitBlockedError(
        `host-invocation:String.prototype.${read.member}`,
        `"${read.member}" was recorded as a deferred String.prototype read but this file renders no call for it`
      )
    }
    return render(ctx, receiverText, operation.arguments, operation.result, ctx.stringMetadataNames.get(operation.callee.value))
  }
  if (read.receiverKind === 'number') {
    const render = numberMethods.get(read.member)
    if (!render) {
      throw createCppEmitBlockedError(
        `host-invocation:Number.prototype.${read.member}`,
        `"${read.member}" was recorded as a deferred Number.prototype read but this file renders no call for it`
      )
    }
    return render(ctx, receiverText, operation.arguments)
  }
  if (read.receiverKind === 'promise') {
    const render = promiseMethods.get(read.member)
    if (!render) {
      throw createCppEmitBlockedError(
        `host-invocation:Promise.prototype.${read.member}`,
        `"${read.member}" was recorded as a deferred Promise.prototype read but this file renders no call for it`
      )
    }
    return render(ctx, receiverText, operation.arguments, operation.result, read.promiseCarrier, operation)
  }
  if (read.receiverKind === 'iterator') {
    return iteratorCallText(ctx, read.member, receiverText, read.iteratorCarrier, operation)
  }
  if (read.receiverKind === 'date') {
    // The whole table is `emit-prototype-date.ts`'s, the same way the String
    // and Array families own theirs; this file only routes.
    return dateCallText(ctx, read.member, receiverText, operation)
  }
  if (read.receiverKind === 'regexp') {
    return regexpMethodCallText(ctx, read.member, receiverText, operation.arguments, operation.result)
  }
  if (read.receiverKind === 'dictionary') {
    if (read.dictionaryTable === undefined) {
      throw createCppEmitBlockedError(
        `host-invocation:Object.prototype.${read.member}`,
        `"${read.member}" was recorded as a deferred dictionary read with no table spelling`
      )
    }
    return dictionaryCallText(ctx, read.member, receiverText, read.dictionaryTable, operation.arguments)
  }
  if (read.receiverKind === 'object-shape') {
    if (read.classStringMethods !== undefined) {
      const arms = read.classStringMethods.map(({ allocation, callable }) => {
        const type = cppClassName(allocation)
        return `if (gea::host::hasNativeClassLayoutRef<${type}>(obj)) return ${cppBodyName(callable)}(gea::host::downcastClassRef<${type}>(obj));`
      })
      return `([&](const auto& obj) -> std::string {
        if (!obj) return gea::host::throwGetPropertyOfNullish<std::string>("null");
        ${arms.join(' ')}
        return "[object Object]";
      })(${receiverText})`
    }
    if (read.nativeOwnMembership === true) return nativeOwnMembershipCallText(ctx, receiverText, operation.arguments[0])
    if (read.objectShapeFields === undefined || read.objectShapeAccessor === undefined) {
      throw createCppEmitBlockedError(
        `host-invocation:object-shape.${read.member}`,
        `"${read.member}" was recorded as a deferred object-shape read with no field list`
      )
    }
    return objectShapeCallText(
      ctx,
      read.member,
      receiverText,
      read.objectShapeAccessor,
      read.objectShapeFields,
      operation.arguments,
      read.objectShapeOwnExtension
    )
  }
  if (read.receiverKind === 'native-handle-shape') {
    if (read.intrinsicProtocol === undefined) {
      throw createCppEmitBlockedError(
        `host-invocation:native-handle-shape.${read.member}`,
        `"${read.member}" was recorded as a deferred native-handle read with no protocol name`
      )
    }
    return nativeHandleShapeCallText(ctx, read.member, read.intrinsicProtocol, operation.arguments)
  }
  if (read.receiverKind === 'callable-shape') {
    return callableShapeCallText(ctx, read.member, receiverText, operation.arguments)
  }
  if (read.receiverKind === 'dynamic-object') {
    return dynamicObjectCallText(ctx, read.member, receiverText, operation.arguments)
  }
  // The ECMA-262 binary family, rendered in `emit-buffers.ts` -- see that
  // file's header for why its members live together rather than with the
  // indexed access each carrier also has.
  if (read.receiverKind === 'data-view') {
    return dataViewCallText(ctx, read.member, receiverText, operation.arguments)
  }
  if (read.receiverKind === 'union-to-string') {
    if (read.receiver.kind !== 'operand') {
      throw createCppEmitBlockedError(
        'property-access:tagged-union:get:false',
        'a union "toString" read was recorded without the union operand its dispatch is built from'
      )
    }
    return unionToStringCallText(ctx, read.receiver.operand.representation, receiverText)
  }
  if (read.receiverKind === 'native-error') {
    return nativeErrorCallText(read.member, receiverText)
  }
  if (read.receiverKind === 'typed-array') {
    if (read.receiverElement === null) {
      throw createCppEmitBlockedError(
        `host-invocation:TypedArray.prototype.${read.member}`,
        `"${read.member}" was recorded as a deferred %TypedArray%.prototype read with no element spelling`
      )
    }
    if (read.member === 'keys' || read.member === 'entries')
      return arrayIteratorText(read.member, '23.2.3', true)(
        ctx,
        receiverText,
        { kind: 'scalar', domain: 'number' },
        operation.arguments,
        operation.result
      )
    const invocation = typedArrayCallText(ctx, read.member, receiverText, read.receiverElement, operation)
    // The mixed-union caller owns its per-arm result conversion.
    if (mixedArm) return invocation
    // A generic function may specialize its receiver to one numeric view
    // while publishing a union result. Preserve the width of that view.
    const source = read.receiver.kind === 'operand' ? read.receiver.operand.representation : undefined
    const target = operation.result?.representation
    if (
      source?.kind === 'typed-array' &&
      target?.kind === 'tagged-union' &&
      (read.member === 'slice' || read.member === 'subarray' || read.member === 'fill')
    ) {
      const converted = alignedValueText(ctx, 'prototype/emit-prototype-invoke.ts:682', source, target, invocation)
      if (converted === null) {
        throw createCppEmitBlockedError(
          `conversion:${representationKey(source)}->${representationKey(target)}`,
          `no union result arm accepts the receiver of TypedArray.${read.member}`
        )
      }
      return converted
    }
    return invocation
  }
  if (read.receiverKind === 'typed-array-union') {
    const carrier = read.typedArrayUnionCarrier
    if (!carrier || !carrier.arms.every((arm) => arm.value.kind === 'typed-array')) {
      throw createCppEmitBlockedError(
        `host-invocation:TypedArray.prototype.${read.member}`,
        `"${read.member}" was recorded as a typed-array union read without a typed-array-only carrier`
      )
    }
    const branches = carrier.arms.map((arm, index) => {
      if (arm.value.kind !== 'typed-array') {
        throw createCppEmitBlockedError(
          `host-invocation:TypedArray.prototype.${read.member}`,
          `"${read.member}" reached a non-typed-array arm after typed-array-union admission`
        )
      }
      const receiver = `${receiverText}.get<${index}>()`
      if (read.member === 'keys' || read.member === 'entries')
        return arrayIteratorText(read.member, '23.2.3', true)(
          ctx,
          receiver,
          { kind: 'scalar', domain: 'number' },
          operation.arguments,
          operation.result
        )
      const invocation = typedArrayCallText(ctx, read.member, receiver, typedArrayElementSpelling(arm.value), operation)
      // Even discarded branches of a C++ conditional need a common type.
      // View-returning methods preserve each arm's own element width.
      if (operation.result === null || operation.result.representation.kind === 'void') return `static_cast<void>(${invocation})`
      const source: Representation =
        read.member === 'set'
          ? { kind: 'undefined' }
          : read.member === 'toBase64' || read.member === 'toString'
            ? { kind: 'string' }
            : read.member === 'some' || read.member === 'every'
              ? { kind: 'scalar', domain: 'boolean' }
              : arm.value
      const converted = alignedValueText(ctx, 'prototype/emit-prototype-invoke.ts:682', source, operation.result.representation, invocation)
      if (converted === null) {
        throw createCppEmitBlockedError(
          `conversion:${representationKey(source)}->${representationKey(operation.result.representation)}`,
          `a typed-array union arm's "${read.member}" result carries "${representationKey(source)}" while the call publishes ` +
            `"${representationKey(operation.result.representation)}", and no installed conversion reconciles them`
        )
      }
      return converted
    })
    return branches.reduceRight<string>(
      (rest, branch, index) => (index === branches.length - 1 ? branch : `${receiverText}.is<${index}>() ? ${branch} : (${rest})`),
      ''
    )
  }
  if (read.receiverKind === 'mixed-union') {
    const carrier = read.mixedUnionCarrier
    const arms = read.mixedUnionArms
    if (!carrier || !arms || arms.length !== carrier.arms.length) {
      throw createCppEmitBlockedError(
        `host-invocation:union.${read.member}`,
        `"${read.member}" was recorded as a mixed-union call without a per-arm answer for every arm`
      )
    }
    const resultType = operation.result === null ? 'void' : cppTypeOf(operation.result.representation)
    // A discarded result and an absent arm cannot agree on a type by
    // themselves. The absent arm's `throwAbsentUnionMember<void>` is
    // `void` -- there is no result cell for
    // it to be instantiated at -- while a live arm still evaluates to whatever
    // its own method returns, and `Array.prototype.push` returns a number even
    // when nobody reads it. C++'s conditional operator has no common type for
    // `void` and `double`, so the whole statement was refused for a program
    // that is perfectly well formed: a query-string parser writing
    // `;(results[name] as string[]).push(value)` over a `string | string[]`,
    // where the `as` names the arm the author means and the string arm is
    // proved to have no `push`.
    //
    // Discarding both sides explicitly is what the statement already means --
    // 13.3.6.1 throws on the absent arm and 23.1.3.20 returns a length nobody
    // reads on the live one. Discarded slices also have different C++
    // result types even when every arm implements the method.
    const discardBranches =
      (operation.result === null || operation.result.representation.kind === 'void') &&
      (read.member === 'slice' || arms.some((armRead) => armRead === null))
    const branches = arms.map((armRead, index) => {
      const armCarrier = carrier.arms[index]?.value
      if (armRead === null) {
        // The arm the claim proved holds no callable of this name. 6.2.5.5
        // answers `undefined` for the read and 13.3.6.1 throws on the call --
        // one step later, and only if this arm is the live one.
        return (
          `gea::host::throwAbsentUnionMember<${resultType}>(${cppStringLiteral(read.member)}, ` +
          `${cppStringLiteral(armCarrier ? representationKey(armCarrier) : 'arm')})`
        )
      }
      const text = renderPrototypeMethodCall(ctx, armRead, `${receiverText}.get<${index}>()`, operation, true)
      if (typeof text !== 'string') {
        throw createCppEmitBlockedError(
          `host-invocation:union.${read.member}`,
          `a mixed-union arm's "${read.member}" renders as a native scalar call, which has no per-arm spelling here`
        )
      }
      if (discardBranches) return `(void)(${text})`
      if (read.member === 'slice' && armCarrier !== undefined && operation.result !== null) {
        const source = unionSliceResultOf(armRead.arrayCarrier ?? armCarrier)
        const target = operation.result.representation
        const converted = operationConversionText(ctx, operation, 'prototype-result', source, target, text)
        if (converted === null)
          throw createCppEmitBlockedError(
            'host-invocation:union.slice',
            `a slice arm cannot convert "${representationKey(source)}" to "${representationKey(target)}"`
          )
        return converted
      }
      // A primitive's `valueOf` answers the primitive itself, so each arm's
      // answer is that arm's own carrier and lands in its arm of the result --
      // the arms of `number | string` have no common C++ type to meet in.
      if (
        read.member === 'valueOf' &&
        armCarrier !== undefined &&
        operation.result !== null &&
        (armCarrier.kind === 'string' || armCarrier.kind === 'scalar')
      ) {
        const aligned = alignedValueText(
          ctx,
          'prototype/emit-prototype-invoke.ts:mixed-union-value-of',
          armCarrier,
          operation.result.representation,
          text
        )
        if (aligned === null) {
          throw createCppEmitBlockedError(
            `host-invocation:union.${read.member}`,
            `a "${representationKey(armCarrier)}" arm's valueOf cannot land in this call's "${representationKey(operation.result.representation)}" result`
          )
        }
        return aligned
      }
      return text
    })
    return branches.reduceRight<string>(
      (rest, branch, index) => (index === branches.length - 1 ? branch : `${receiverText}.is<${index}>() ? ${branch} : (${rest})`),
      ''
    )
  }
  if (read.receiverKind === 'array-buffer') {
    // ECMA-262 25.1.5.3 `ArrayBuffer.prototype.slice`: a fresh block holding a
    // COPY of the selected bytes, sharing nothing with the source. The
    // relative-index fold is the runtime's own -- the same one every ranged
    // method here uses -- and an omitted `end` is the buffer's own size, which
    // only this call site can supply.
    if (read.member !== 'slice') {
      throw createCppEmitBlockedError(
        `host-invocation:ArrayBuffer.prototype.${read.member}`,
        `"${read.member}" was recorded as a deferred ArrayBuffer.prototype read but this file renders no call for it`
      )
    }
    const start = operation.arguments[0] === undefined ? '0.0' : operandText(ctx, operation.arguments[0] as IrOperand)
    const end =
      operation.arguments[1] === undefined
        ? `static_cast<double>(${receiverText}->size())`
        : operandText(ctx, operation.arguments[1] as IrOperand)
    const sliced = `gea::detail::arrayBufferSlice(${receiverText}, ${start}, ${end})`
    // `view.buffer.slice(...)` is declared on `ArrayBufferLike`, so the call's
    // result may be held as `ArrayBuffer | SharedArrayBuffer` while this
    // receiver is the ArrayBuffer arm: the fresh block lands in its own arm.
    const held = operation.result?.representation
    if (held === undefined || held.kind === 'array-buffer') return sliced
    const aligned = alignedValueText(
      ctx,
      'prototype/emit-prototype-invoke.ts:array-buffer-slice',
      { kind: 'array-buffer', ownership: 'shared-refcount' },
      held,
      sliced
    )
    if (aligned === null) {
      throw createCppEmitBlockedError(
        'host-invocation:ArrayBuffer.prototype.slice',
        `ArrayBuffer.prototype.slice answers a fresh ArrayBuffer, which this call's result "${representationKey(held)}" cannot hold`
      )
    }
    return aligned
  }
  if (read.receiverKind === 'keyed-collection') {
    if (!read.collectionFamily) {
      throw createCppEmitBlockedError(
        `host-invocation:KeyedCollection.prototype.${read.member}`,
        `"${read.member}" was recorded as a deferred keyed-collection read with no family, and the four families' spellings differ`
      )
    }
    if (!keyedCollectionPrototypeMethods(read.collectionFamily).has(read.member)) {
      throw createCppEmitBlockedError(
        `host-invocation:${read.collectionFamily}.prototype.${read.member}`,
        `"${read.member}" was recorded as a deferred ${read.collectionFamily} read but this file renders no call for it`
      )
    }
    if (!read.collectionCarrier) {
      throw createCppEmitBlockedError(
        `host-invocation:${read.collectionFamily}.prototype.${read.member}`,
        `"${read.member}" was recorded as a deferred keyed-collection read with no carrier, and its arguments cannot be converted into slots this call cannot see`
      )
    }
    const walked = walkedMapCarrier(ctx, read.collectionCarrier, read.member, receiverText, operation.result)
    return keyedCollectionCallText(ctx, walked.carrier, read.member, walked.text, operation.arguments, operation.result, operation)
  }
  if (read.member === 'push.apply') {
    const targetArg = operation.arguments[0]
    const donorArg = operation.arguments[1]
    const carrier = read.arrayCarrier
    const fallbackReceiver =
      carrier && carrier.recursive && carrier.ownership === 'shared-refcount'
        ? `static_cast<gea::Ref<gea::ArrayObject<${cppTypeOf(carrier.element)}>>>(${receiverText})`
        : receiverText
    const targetText =
      targetArg && targetArg.representation.kind === 'array-object'
        ? operandText(ctx, targetArg)
        : targetArg && targetArg.representation.kind === 'optional' && targetArg.representation.payload.kind === 'array-object'
          ? `(*(${operandText(ctx, targetArg)}))`
          : fallbackReceiver
    if (!donorArg) return `static_cast<double>(${targetText}->length())`
    const donorText = operandText(ctx, donorArg)
    const appendDonor = (rep: Representation, expr: string): string => {
      if (rep.kind === 'array-object') return `__gea_t->appendRange(*(${expr}), 0);`
      if (rep.kind === 'optional' && rep.payload.kind === 'array-object')
        return `if ((${expr}).has_value()) __gea_t->appendRange(*(*(${expr})), 0);`
      if (rep.kind === 'null' || rep.kind === 'undefined') return ''
      if (rep.kind === 'dynamic')
        return (
          `{ const gea::Value __gea_dv = (${expr}); if (__gea_dv.tag() == gea::Value::Tag::Object) { ` +
          'gea::Value __gea_l = __gea_dv.getProperty(gea::PropertyKey::string("length")); if (__gea_l.tag() == gea::Value::Tag::Number) { ' +
          'std::size_t __gea_n = __gea_l.as<double>() > 0 ? static_cast<std::size_t>(__gea_l.as<double>()) : 0; ' +
          'for (std::size_t __gea_i = 0; __gea_i < __gea_n; ++__gea_i) __gea_t->push(__gea_dv.getProperty(gea::PropertyKey::string(std::to_string(__gea_i)))); } } }'
        )
      if (rep.kind === 'tagged-union') {
        return rep.arms
          .map((arm, idx) => `if ((${expr}).template is<${idx}>()) { ${appendDonor(arm.value, `(${expr}).template get<${idx}>()`)} }`)
          .join(' else ')
      }
      return ''
    }
    return `([&]() { const auto& __gea_t = ${targetText}; const auto& __gea_d = ${donorText}; ${appendDonor(donorArg.representation, '__gea_d')} return static_cast<double>(__gea_t->length()); })()`
  }
  const render = arrayMethods.get(read.member)
  if (!render) {
    throw createCppEmitBlockedError(
      `host-invocation:Array.prototype.${read.member}`,
      `"${read.member}" was recorded as a deferred Array.prototype read but this backend renders no call for it`
    )
  }
  // Every Array renderer needs the receiver's own ELEMENT carrier, not just
  // its `representationKey`: `join` and the comparator-less `sort` ask whether
  // the runtime can ToString it, `concat` asks whether the packed rest spreads
  // or appends, and `find`/`at`/`pop`/`shift` compare it against the call's own
  // optional result. `receiverElement` (a key string) answers only the last
  // kind of question, so the carrier travels with the read -- the identical
  // reason `collectionCarrier` does, stated at its own field.
  if (!read.arrayCarrier) {
    throw createCppEmitBlockedError(
      `host-invocation:Array.prototype.${read.member}`,
      `"${read.member}" was recorded as a deferred Array.prototype read with no receiver carrier, and its element carrier cannot be recovered at a call ` +
        'that no longer has the receiver'
    )
  }
  // A recursive array alias (`type X = { arms: X[] } | ...`) is carried as its
  // own wrapper class deriving from `ArrayObject<E>` (`recursive-containers.ts`).
  // Every runtime helper deduces `E` from `Ref<ArrayObject<E>>`, and template
  // deduction never looks through a base, so the receiver is handed over as
  // its base handle: the same object, so mutating members still mutate it.
  const carrier = read.arrayCarrier
  const receiver =
    carrier.recursive && carrier.ownership === 'shared-refcount'
      ? `static_cast<gea::Ref<gea::ArrayObject<${cppTypeOf(carrier.element)}>>>(${receiverText})`
      : receiverText
  if (operation.stockArrayPushApply) {
    const packed = operation.arguments[0]
    if (
      read.member !== 'push' ||
      packed?.representation.kind !== 'array-object' ||
      representationKey(packed.representation.element) !== representationKey(carrier.element)
    )
      throw createCppEmitBlockedError(
        'host-invocation:Array.prototype.push',
        'native push.apply needs its original receiver and a matching argument snapshot'
      )
    const prepared = operandText(ctx, packed)
    const snapshot =
      packed.representation.recursive && packed.representation.ownership === 'shared-refcount'
        ? `static_cast<gea::Ref<gea::ArrayObject<${cppTypeOf(carrier.element)}>>>(${prepared})`
        : prepared
    return `gea::runtime::array::pushFromApplyArguments(${receiver}, ${snapshot})`
  }
  const produced = render(ctx, receiver, carrier.element, operation.arguments, operation.result, operation)
  // `join` and `toString` answer a fresh string whatever holds it. A borrowed
  // call -- `Array.prototype.join.call(arguments, ':')` -- is typed by
  // `Function.prototype.call`'s own `any` result, so the call's result is
  // dynamic and the string must cross into it like any other written value.
  const held = operation.result?.representation
  // The mirror case: a fresh array stored where a recursive alias is carried.
  // The runtime builds a plain `ArrayObject<E>` no conversion turns into the
  // wrapper; the array is unobservable until returned, so it is adopted into
  // one (`adoptFresh`). Never for members that answer the receiver itself.
  const rendered =
    held?.kind === 'array-object' && held.recursive && held.ownership === 'shared-refcount' && arrayCreatingMembers.has(read.member)
      ? `gea::runtime::array::adoptFresh<${cppTypeOf(held)}>(${produced})`
      : produced
  if (!stringResultMembers.has(read.member) || held === undefined || held.kind === 'string') return rendered
  const aligned = alignedValueText(ctx, `prototype/emit-prototype-invoke.ts:array-${read.member}`, { kind: 'string' }, held, rendered)
  if (aligned === null) {
    throw createCppEmitBlockedError(
      `host-invocation:Array.prototype.${read.member}`,
      `Array.prototype.${read.member} answers a string, which this call's result "${representationKey(held)}" cannot hold`
    )
  }
  return aligned
}

const stringResultMembers: ReadonlySet<string> = new Set(['join', 'toString'])

/** The members whose result is a new array, never the receiver (ECMA-262 23.1.3: each creates it with ArraySpeciesCreate or ArrayCreate). */
const arrayCreatingMembers: ReadonlySet<string> = new Set(['map', 'filter', 'flatMap', 'slice', 'concat', 'flat', 'splice'])
