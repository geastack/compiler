import type { IrOperand, IrTerminatorOperation } from '../../ir/model.js'
import { representationKey, type Representation } from '../../representation/model.js'
import { settlesOverPayloadOrPromise } from '../../projection/slots.js'
import type { EmitContext } from './emit-context.js'
import { operandText, createCppEmitBlockedError, cppReceiverName } from './emit-context.js'
import { cppTypeOf, cppUndefinedIn } from './types.js'
import { alignedValueText, dynamicPromiseAdoptionText, recipeText } from './emit-narrowing.js'
import { structuralRecordViewText } from './emit-record-view.js'
import { awaitTickText } from './prototype/emit-prototype-promise.js'

/**
 * The settle of an async `return` of an `any` through the payload conversion
 * lowering certified for it (an `async (value: any): Promise<R> => value`
 * over an open document type, which is a live document view rather than the
 * exact boxed `R` a layout-free unbox demands). A boxed promise is still
 * adopted first, so the recipe sees only a settled value.
 */
const certifiedDynamicAdoptionText = (ctx: EmitContext, value: IrOperand, result: Representation, dynamic: IrOperand): string | null => {
  if (result.kind !== 'promise' || result.value.kind === 'void' || value.representation.kind === 'dynamic') return null
  const id = ctx.conversionUses.get(value.value)
  const node = id === undefined ? null : ctx.conversions.nodeById(id)
  if (
    node === null ||
    node.source.kind !== 'dynamic' ||
    representationKey(node.source) !== representationKey(dynamic.representation) ||
    representationKey(node.target) !== representationKey(result.value)
  )
    return null
  const settled = recipeText(ctx, node, 'gea_settled')
  if (settled === null) return null
  const type = cppTypeOf(result.value)
  return `gea::detail::promiseFromDynamic<${type}>(${operandText(ctx, dynamic)}, [](const gea::Value& gea_settled) -> ${type} { return ${settled}; })`
}

/**
 * The `return` terminator: the one place a body's own value meets the calling
 * convention its callers were compiled against.
 *
 * Three ABI results make different demands here -- a generator (`co_return`,
 * and no completion value), a promise (a SETTLED value rather than a converted
 * one), and everything else (an ordinary two-direction reconciliation) -- which
 * is why this lives beside `emit.ts` rather than inside its terminator switch.
 */
/**
 * A derived constructor's own completion rules (ECMA-262 10.2.2 step 13),
 * decided statically. A body with no `super-initialize` anywhere never binds
 * `this`, so every normal completion is the ReferenceError the language
 * throws; a `return` of a primitive is the TypeError. Both were silently
 * rendered as an ordinary construction before, which is a wrong answer, not
 * a refusal. `undefined`/`void` returns are the ordinary case and fall
 * through; a `return` of an OBJECT other than the receiver itself is the
 * return-override this backend does not implement, and is refused by name
 * rather than discarded.
 */
const constructorCompletionText = (ctx: EmitContext, value: IrOperand | null): string | null => {
  const owning = ctx.constructorOf
  if (owning === null) return null
  if (owning.derived && !owning.callsSuper) {
    return (
      'gea::host::throwRuntimeError("ReferenceError", "Must call super constructor in derived class before accessing \'this\' or ' +
      'returning from derived constructor");'
    )
  }
  const kind = value?.representation.kind
  if (value === null || kind === undefined || kind === 'void' || kind === 'undefined' || ctx.receiverValues.has(value.value)) return null
  if (kind === 'string' || kind === 'scalar' || kind === 'null') {
    if (!owning.derived) return null
    return `(void)(${operandText(ctx, value)}); gea::host::throwRuntimeError("TypeError", "Derived constructors may only return object or undefined");`
  }
  throw createCppEmitBlockedError(
    'call-abi:constructor-return-override',
    `a constructor of class ${owning.layout.declaration} returns a "${representationKey(value.representation)}" value, which would ` +
      'replace the constructed instance ([[Construct]] step 10.a); this backend does not implement a constructor return override'
  )
}

/**
 * What an async coroutine's `return` settles its promise WITH, as statements to
 * run first plus the operand `co_return` takes.
 *
 * `co_return v` hands `v` to the promise's `return_value`, which resolves with a
 * payload and ADOPTS a `gea::Promise` (ECMA-262 27.2.1.3.2: resolving with a
 * thenable follows it). So the reconciliation is against the payload `V`, never
 * against `Promise<V>` the way the plain-function rendering below has to build
 * one -- except where the value already is a promise, whose adoption is exactly
 * what the language asks for. `payload` is `null` for a promise that fulfills
 * with nothing: `co_return;`.
 *
 * `adopts` marks a payload that is itself a promise, which a caller holding the
 * value in a payload-typed slot (`emit-exceptions.ts`'s finally that suspends)
 * cannot store.
 */
export interface CoroutineReturn {
  readonly statements: readonly string[]
  readonly payload: string | null
  readonly adopts: boolean
  /** A direct promise, before the normal return adapter awaits a void result. */
  readonly promise?: string
}

/**
 * Resolving with a promise follows it. A `Promise<void>` coroutine takes only
 * `co_return;`, so a promise of nothing is followed by awaiting it first.
 */
const adoptionOf = (payload: Representation, promise: string): CoroutineReturn =>
  payload.kind === 'void'
    ? { statements: [`co_await ${promise};`], payload: null, adopts: false, promise }
    : { statements: [], payload: promise, adopts: true, promise }

/**
 * What a valueless `return` hands `co_return` when the coroutine completes with
 * a non-void carrier: that carrier's `undefined`. Shared by an async body's
 * promise payload and a generator's completion channel. A carrier with no
 * `undefined` gets `unreachableValue<T>()`, as the plain rendering in
 * `emitReturn` does: in a checked program that point follows a `never` call,
 * which does not return. Where TypeScript does not check the return
 * (`strictNullChecks` off, or a suppressed error), the point is reachable and
 * throws an InternalError there, the same as a plain function.
 */
const valuelessCompletionText = (carrier: Representation): string =>
  cppUndefinedIn(carrier) ?? `gea::host::unreachableValue<${cppTypeOf(carrier)}>()`

export const coroutineReturnOf = (ctx: EmitContext, terminator: Extract<IrTerminatorOperation, { kind: 'return' }>): CoroutineReturn => {
  const result = ctx.abi?.result
  if (result?.kind !== 'promise') {
    throw createCppEmitBlockedError(
      'runtime-helper:boundary:async-resume',
      `an async coroutine body's calling convention returns "${result ? representationKey(result) : 'nothing'}" rather than a promise`
    )
  }
  const payload = result.value
  if (!terminator.value) {
    if (payload.kind === 'void') return { statements: [], payload: null, adopts: false }
    return { statements: [], payload: valuelessCompletionText(payload), adopts: false }
  }
  const text = operandText(ctx, terminator.value)
  const dynamicSource =
    terminator.value.representation.kind === 'dynamic' ? terminator.value : (ctx.conversionSources.get(terminator.value.value) ?? null)
  if (dynamicSource?.representation.kind === 'dynamic') {
    const adopted =
      certifiedDynamicAdoptionText(ctx, terminator.value, result, dynamicSource) ??
      dynamicPromiseAdoptionText(result, operandText(ctx, dynamicSource), ctx.layouts)
    if (adopted !== null) return adoptionOf(payload, adopted)
  }
  if (terminator.value.representation.kind === 'promise') {
    const converted = alignedValueText(ctx, 'emit-return.ts:coroutine-adopt', terminator.value.representation, result, text)
    if (converted === null) {
      throw createCppEmitBlockedError(
        `conversion:${representationKey(terminator.value.representation)}->${representationKey(result)}`,
        `returns a ${representationKey(terminator.value.representation)} from an async body whose promise is ${representationKey(result)}, ` +
          'and no conversion is installed between them'
      )
    }
    return adoptionOf(payload, converted)
  }
  // A union of the payload and a promise of it (`projection/slots.ts`'s
  // `settlesOverPayloadOrPromise`, which is also what routed this operand here
  // unconverted rather than into the payload's own slot): neither arm is
  // provably live, so the union is handed to `co_return` WHOLE rather than
  // narrowed to one arm first. `return_value(U&& value)` (`runtime/
  // gea_runtime.h`) already dispatches a `TaggedUnion` argument through
  // `settleCoroutineResult`/`settleFromUnionArm` -- resolving a plain-value arm
  // and adopting a promise arm from the live tag, the same split
  // `PromiseConstructor`'s own executor makes.
  //
  // `adopts: true` regardless of which arm turns out live: which one that is
  // is not known here, and a suspending finally clause (`emit-exceptions.ts`)
  // has no payload-typed slot to park a union in either way, so it refuses
  // rather than mis-typing one.
  if (terminator.value.representation.kind === 'tagged-union' && settlesOverPayloadOrPromise(terminator.value.representation, payload)) {
    return { statements: [], payload: text, adopts: true }
  }
  if (payload.kind === 'void') return { statements: [`(void)(${text});`], payload: null, adopts: false }
  const converted =
    alignedValueText(ctx, 'emit-return.ts:coroutine', terminator.value.representation, payload, text) ??
    structuralRecordViewText(ctx, terminator.value.representation, payload, text)
  if (converted === null) {
    throw createCppEmitBlockedError(
      `conversion:${representationKey(terminator.value.representation)}->${representationKey(payload)}`,
      `returns a ${terminator.value.representation.kind} where this async body's promise settles ${payload.kind}, ` +
        'and no conversion is installed between them'
    )
  }
  // `return_value` takes the payload, so a widening `convertedValueText`
  // leaves implicit is the argument's one user-defined conversion -- unless
  // `return_value` is itself overloaded for adoption, where an implicit
  // widening would compete with it. Naming the payload type settles which.
  const same = representationKey(terminator.value.representation) === representationKey(payload)
  return { statements: [], payload: same ? converted : `${cppTypeOf(payload)}(${converted})`, adopts: false }
}

/**
 * What a generator body's `return` completes with: the value `co_return`
 * takes (awaited first in an `async function*`), with the completion channel
 * it fills, or `null` for a valueless `return` into a channel that stores
 * nothing. Shared by `emitReturn` and by a suspending finally clause
 * (`emit-exceptions.ts`), which parks the value while the clause runs.
 */
export const generatorCompletionOf = (
  ctx: EmitContext,
  terminator: Extract<IrTerminatorOperation, { kind: 'return' }>
): { readonly text: string; readonly completion: Representation } | null => {
  const cursor = ctx.abi?.result
  // An `async function*` completes through the same `co_return`; its
  // completion settles the pending `next()` promise with `{ value, done:
  // true }` (ECMA-262 27.6.3.7 AsyncGeneratorCompleteStep).
  if (cursor?.kind !== 'iterator' && cursor?.kind !== 'async-generator') {
    throw createCppEmitBlockedError(
      'runtime-helper:boundary:generator-resume',
      `a generator body's calling convention returns "${cursor ? representationKey(cursor) : 'nothing'}" rather than an iterator cursor`
    )
  }
  const storesNothing = cursor.completion.kind === 'void' || cursor.completion.kind === 'undefined'
  if (!terminator.value) {
    if (storesNothing) return null
    // A fall-off or bare `return` completes with `undefined`, so a
    // `Generator<T, R | void>` fills its completion slot with the absent value.
    // The promise type has `return_value` only, and C++ forbids a promise type
    // to declare `return_void` beside it. No await either: in an
    // `async function*`, a `return` awaits only an expression it carries.
    return { text: valuelessCompletionText(cursor.completion), completion: cursor.completion }
  }
  if (storesNothing) {
    throw createCppEmitBlockedError(
      'runtime-helper:boundary:generator-resume',
      'returns a value from a generator body whose completion channel is "undefined" -- either TReturn never resolved to a native ' +
        'carrier, or this generator is not annotated as one -- and this cursor has no storage to fill with it'
    )
  }
  const text = operandText(ctx, terminator.value)
  const converted = alignedValueText(ctx, 'emit-return.ts:92', terminator.value.representation, cursor.completion, text)
  if (converted === null) {
    throw createCppEmitBlockedError(
      `conversion:${representationKey(terminator.value.representation)}->${representationKey(cursor.completion)}`,
      `returns a ${terminator.value.representation.kind} where this generator's completion channel is ${cursor.completion.kind}, ` +
        'and no conversion is installed between them'
    )
  }
  // `return x` in an `async function*` awaits `x` first (ECMA-262 15.6.2,
  // ReturnStatement evaluation), and the runtime adds no Await of its own.
  // A `.return(v)` delivered at a yield was awaited before the yield resumed
  // (27.6.3.7), so the synthetic return `emitYield` writes for it takes none.
  const delivered = ctx.deliveredReturnValues.has(terminator.value.value)
  return {
    text: cursor.kind === 'async-generator' && !delivered ? awaitTickText(cursor.completion, converted) : converted,
    completion: cursor.completion
  }
}

/** A returned value, copied where a finally guard would otherwise read the cell after C++ implicitly moved it; see `EmitContext.returnsUnderFinallyGuard`. */
const returnedCellText = (ctx: EmitContext, text: string): string =>
  ctx.returnsUnderFinallyGuard ? `gea::detail::returnCopy(${text})` : text

export const emitReturn = (ctx: EmitContext, lines: string[], terminator: Extract<IrTerminatorOperation, { kind: 'return' }>): void => {
  const completion = constructorCompletionText(ctx, terminator.value ?? null)
  if (completion !== null) {
    lines.push(completion)
    return
  }
  // A coroutine may not use `return` at all ([stmt.return.coroutine]); every
  // exit of an async coroutine, the fall-off included, is a `co_return`.
  if (ctx.asyncCoroutineBody) {
    const returned = coroutineReturnOf(ctx, terminator)
    lines.push(...returned.statements)
    lines.push(returned.payload === null ? 'co_return;' : `co_return ${returnedCellText(ctx, returned.payload)};`)
    return
  }
  // A coroutine may not use `return` at all -- C++20 [stmt.return] makes it
  // ill-formed inside one -- so a generator body's every return, implicit
  // fall-off included, spells `co_return`. A generator's completion VALUE
  // (`return v` inside a `function*`) is carried when the cursor's own
  // `completion` slot is a real native carrier (`representation/derive.ts`'s
  // `GeneratorDeclarationPolicy`, `runtime/gea_runtime.h`'s
  // `promise_type::return_value`) -- otherwise (an unresolved/dynamic
  // `TReturn`, collapsed to `undefined` on purpose rather than boxed) a
  // valued return is refused, since there is no storage to fill with it.
  //
  // Keyed on the BODY's own generator-ness, never on its result carrier: an
  // ordinary `function makeGen() { return g() }` returns the identical
  // `iterator(source: generator)` cursor a `function*` does, and spelling its
  // `return` as `co_return` (or refusing it for lacking a completion channel)
  // mistook the value's shape for the frame's.
  if (ctx.generatorBody) {
    const completion = generatorCompletionOf(ctx, terminator)
    lines.push(completion === null ? 'co_return;' : `co_return ${returnedCellText(ctx, completion.text)};`)
    return
  }
  if (ctx.returnsOwnReceiver && terminator.value != null) {
    lines.push(`return ${cppReceiverName};`)
    return
  }
  // Narrowed through a local: a narrowed property path (`ctx.abi.result`)
  // passed on as a whole `Representation` has no native widening.
  const declaredResult = ctx.abi ? ctx.abi.result : null
  if (!terminator.value) {
    // `Promise<void>` is a real class type, not the literal `void` -- a
    // bare `return;` inside a function whose ABI result is
    // `Promise<void>` is a C++ compile error (returning nothing from a
    // function declared to return a class). `T === void` is the only
    // payload for which a `return` terminator carries no value operand
    // at all here, so this is reached exactly once per such function, at
    // its implicit or explicit valueless return.
    if (declaredResult?.kind === 'promise' && declaredResult.value.kind === 'void') {
      lines.push(`return ${cppTypeOf(declaredResult)}::settled_value();`)
      return
    }
    if (ctx.abi != null && ctx.abi.result.kind !== 'void') {
      const result = ctx.abi.result
      const payload = result.kind === 'promise' ? result.value : result
      const absent = cppUndefinedIn(payload)
      if (absent === null) {
        // A valueless return into a result with no absence value is the one
        // shape TypeScript admits only at an unreachable point: `return
        // fail(...)` where `fail(): never`. The lowering drops the `never`
        // carrier (it names no value), the call itself was rendered as its
        // own statement and does not return, and this is the point after it
        // -- `[[noreturn]]`, so the function's own result type needs no
        // value here (`emit-callable.ts` renders an unreachable argument the
        // same way).
        lines.push(`return gea::host::unreachableValue<${cppTypeOf(result)}>();`)
        return
      }
      lines.push(result.kind === 'promise' ? `return ${cppTypeOf(result)}(${absent});` : `return ${absent};`)
      return
    }
    lines.push('return;')
    return
  }

  const text = operandText(ctx, terminator.value)
  // The body's own declared ABI result is the "held" side of the same
  // reconciliation `emit-bindings.ts` already applies to a binding cell -- see
  // citations.md finding 1. `ctx.abi` is `null` only for an uncalled region,
  // which never has a `return` with a value to widen.
  //
  // `convertedValueText`, not `widenedStoreText`: the store direction alone
  // answers only a value WIDENING into the declared result, and returns `null`
  // for the mirror case -- a `dynamic` value returned where the ABI result is
  // concrete. That `null` then fell through to the bare `text`, emitting
  // `return gea_arg_1;` from a `gea::Value` into a
  // `gea::TaggedUnion<std::string, double>` with no conversion at all: a
  // certified, preflight-clean program that clang rejects. A JSDoc
  // `@returns {number|string}` on a JS function whose parameter's call sites
  // disagree is enough to reach it. `convertedValueText` is the general
  // reconciliation in both directions -- it asks `unboxedLoadText` for a
  // dynamic source and falls through to the same `widenedStoreText` otherwise
  // -- and is already what every argument slot (`emit-callable.ts`) uses.
  //
  // An async body's ABI result is `Promise<V>` while its `return v` carries a
  // bare `V`: that pair is a RESOLUTION, not a conversion, and `Promise`'s
  // converting constructor exists for this one site and no other -- its own
  // class comment says so ("TypeScript never lets an ordinary binding or field
  // hold a bare `T` where `Promise<T>` is declared -- so this is reached only
  // from a function whose declared return type is `Promise<T>`"). Verified by
  // RUNNING it: an async arrow returning an awaited `number` emits `return
  // total;` from a `gea::Promise<double>` function and prints the right answer.
  // Reconciling against the promise's PAYLOAD rather than against the promise
  // keeps the guard below fail-closed on the part that really is a conversion.
  // Returning an already-promise value (a pass-through) reconciles against the
  // promise itself, so it is left to the general path.
  // A DYNAMIC value may itself be a promise (a method that returns an
  // `any`-typed cached body), and an async return adopts one rather
  // than fulfilling with it (ECMA-262 27.2.1.3.2) -- decided at run time.
  // Lowering already converted the value toward the payload, so the dynamic
  // operand is the convert's source.
  const dynamicSource =
    terminator.value.representation.kind === 'dynamic' ? terminator.value : (ctx.conversionSources.get(terminator.value.value) ?? null)
  if (declaredResult?.kind === 'promise' && dynamicSource?.representation.kind === 'dynamic') {
    const adopted =
      (terminator.value ? certifiedDynamicAdoptionText(ctx, terminator.value, declaredResult, dynamicSource) : null) ??
      dynamicPromiseAdoptionText(declaredResult, operandText(ctx, dynamicSource), ctx.layouts)
    if (adopted !== null) {
      lines.push(`return ${adopted};`)
      return
    }
  }
  // A union of the payload and a promise of it (`projection/slots.ts`'s
  // `settlesOverPayloadOrPromise`, which is also why this operand reached here
  // unconverted rather than narrowed into the payload below): neither arm is
  // provably live, so `alignedValueText` below must not pick one. This body
  // never became a real coroutine (`coroutineReturnOf`'s own branch above
  // handles the same shape when it did -- `ctx.asyncCoroutineBody` is false
  // here, an optimization for a body with no actual suspension), so there is
  // no `co_return`/`return_value` to dispatch through; `settleCoroutineResult`
  // (`runtime/gea_runtime.h`, the same one `return_value` calls) is invoked
  // directly instead, over a fresh `Promise` this expression settles and hands
  // back.
  if (declaredResult?.kind === 'promise' && settlesOverPayloadOrPromise(terminator.value.representation, declaredResult.value)) {
    const resultType = cppTypeOf(declaredResult)
    // A `const&` parameter, not a forwarding `&&` moved into: the operand's
    // text may itself be a borrowed formal already carried by `const&` (the
    // `_stable_borrow` entry, `borrowed-call-entry.ts`), which cannot bind to
    // an rvalue reference. `settleFromUnionArm` reads its argument by `const&`
    // for the same reason and copies the live arm's payload regardless.
    lines.push(
      `return [](const ${cppTypeOf(terminator.value.representation)}& gea_arm) { ${resultType} gea_settled; ` +
        `gea::detail::settleCoroutineResult(gea_settled, gea_arm); return gea_settled; }(${text});`
    )
    return
  }
  const settlesIntoPromise = ctx.abi !== null && ctx.abi.result.kind === 'promise' && terminator.value.representation.kind !== 'promise'
  const abiResult = settlesIntoPromise && ctx.abi != null ? ctx.abi.result.value : (ctx.abi?.result ?? null)
  // `Promise<void>` carries no payload at all (`cppResultTypeOf` elides
  // `void`), so a valued return whose value is itself `void` -- `return f()`
  // where `f` completes without producing one -- has nothing to settle WITH.
  // The evaluation still has to happen for its effects, so it is discarded
  // explicitly and the settled promise minted by the same named factory the
  // valueless return above uses.
  if (declaredResult !== null && declaredResult.kind === 'promise' && abiResult != null && abiResult.kind === 'void') {
    lines.push(`(void)(${text});`)
    lines.push(`return ${cppTypeOf(declaredResult)}::settled_value();`)
    return
  }
  // A value-returning source statement may still implement a `void` ABI:
  // `return undefined` and `return sideEffect()` both evaluate an expression,
  // then expose no result to the caller. Preserve that evaluation and discard
  // its value explicitly. Passing `void` into the general conversion below is
  // invalid by construction -- it has no C++ value type for `cppTypeOf` to
  // compare -- and previously crashed the entire emission after lowering had
  // already accepted the body.
  if (abiResult?.kind === 'void') {
    lines.push(`(void)(${text});`)
    lines.push('return;')
    return
  }
  // The same two-step an ARGUMENT already takes (`alignedText`, emit-callable.
  // ts): `convertedValueText` first, and only when it refuses, the view that
  // needs both LAYOUTS in hand. A `native-record-ref` carries a shape id and no
  // field list, so the general conversion cannot reach the target's members --
  // this is the one place the deriver is available to resolve them. `return
  // options` out of a method declared to return an overlapping named shape is
  // ordinary TypeScript, and options-heavy libraries are built out of it.
  const converted = abiResult
    ? (alignedValueText(ctx, 'emit-return.ts:202', terminator.value.representation, abiResult, text) ??
      structuralRecordViewText(ctx, terminator.value.representation, abiResult, text))
    : null
  // FAIL CLOSED. `convertedValueText` answers `text` unchanged whenever the two
  // carriers already agree, so `null` here means no recipe exists for this pair
  // -- and emitting the bare operand anyway is how a `gea::Value` came to be
  // returned from a function declared `gea::TaggedUnion<std::string, double>`:
  // certified, preflight-clean, and rejected by clang. A missing conversion is
  // a refusal, not a silently unconverted store.
  if (abiResult != null && converted === null) {
    throw createCppEmitBlockedError(
      `conversion:${representationKey(terminator.value.representation)}->${representationKey(abiResult)}`,
      `returns a ${terminator.value.representation.kind} where this body's ABI result is ${abiResult.kind}, ` +
        'and no conversion is installed between them'
    )
  }
  // ONE user-defined conversion, and the promise already spends it.
  //
  // Reconciling against the payload is right, but it leaves the step from the
  // payload to the promise implicit -- and `convertedValueText` renders a
  // widening that `gea::Optional<T>`'s (or any other) converting constructor
  // performs as the operand text UNCHANGED, because for an ordinary store that
  // single implicit conversion is exactly what happens. Stacked, they are two:
  // `return v3;` from a `double` in a body whose result is
  // `gea::Promise<gea::Optional<double>>` needs `double` -> `Optional<double>`
  // -> `Promise<Optional<double>>`, and C++ [over.ics.user] permits one
  // user-defined conversion per implicit sequence. clang rejected it -- "no
  // viable conversion from returned value of type 'double'" -- on a body that
  // certified clean and emitted. `async next(): Promise<number | null>` with
  // `return this.index++` is the whole program it takes; a cursor's async
  // `next()` is the same shape.
  //
  // Naming the promise explicitly spends the sequence's one slot on the
  // payload widening instead, which is the step that actually needs it. The
  // file's own optional-target comment makes the same argument at the other
  // end of the same pair.
  if (settlesIntoPromise && declaredResult !== null) {
    lines.push(`return ${cppTypeOf(declaredResult)}(${converted ?? text});`)
    return
  }
  lines.push(`return ${returnedCellText(ctx, unmovedLocalReturn(converted ?? text, terminator.value.representation, abiResult))};`)
}

/**
 * `return std::move(local)` of a local already of the result's C++ type: two
 * representations can spell one type (a record and its plain native-ref), and
 * the conversion between them renders as a move. A returned local is moved
 * implicitly, so the explicit move only blocks copy elision -- gcc's
 * -Wpessimizing-move, an error under the boards' -Werror.
 */
const unmovedLocalReturn = (text: string, held: Representation, result: Representation | null): string => {
  if (result === null || cppTypeOf(held) !== cppTypeOf(result)) return text
  let inner = text
  while (inner.startsWith('(') && inner.endsWith(')')) inner = inner.slice(1, -1)
  if (!inner.startsWith('std::move(') || !inner.endsWith(')')) return text
  const name = inner.slice('std::move('.length, -1)
  const identifier = (character: string, first: boolean): boolean =>
    character === '_' ||
    (character >= 'a' && character <= 'z') ||
    (character >= 'A' && character <= 'Z') ||
    (!first && character >= '0' && character <= '9')
  return name.length > 0 && [...name].every((character, index) => identifier(character, index === 0)) ? name : text
}
