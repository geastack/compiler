import type { GetOperation } from '../../../ir/model.js'
import type { ClassMethod } from '../../../projection/classes.js'
import type { CallableAbi, Representation } from '../../../representation/model.js'
import { classAbstractMemberMissesAt, classMethodFieldShadowerOf, classPrototypeMethodValueArmsOf } from '../../../projection/dispatch.js'
import {
  heldMethodCopyOf as projectedHeldMethodCopyOf,
  publishedMethodCopyOf as projectedPublishedMethodCopyOf
} from '../../../projection/method-values.js'
import { abiOfCallee } from '../../../projection/callee.js'
import { createCppEmitBlockedError, operandText, type EmitContext } from '../emit-context.js'
import { cppClassName } from '../types.js'

/** Render the projected read-time selection using the native allocation header.
 * Each arm returns the ordinary method object, preserving its exact thunk and
 * environment even when Function.call later supplies a different receiver.
 */
export const computedOverriddenMethodValueText = (
  ctx: EmitContext,
  operation: GetOperation,
  key: string,
  materialize: (method: ClassMethod) => { readonly text: string; readonly type: string }
): { readonly text: string; readonly type: string } => {
  return overriddenMethodValueText(
    ctx,
    operation.receiver.representation,
    operandText(ctx, operation.receiver),
    key,
    materialize,
    abiOfCallee(operation.result.representation),
    operation.result.representation
  )
}

/** A tagged-union leaf uses the same allocation-selected method as a computed
 * read on a lone class; the static arm is not the allocation's exact class.
 */
export const overriddenMethodValueText = (
  ctx: EmitContext,
  receiver: Representation,
  receiverText: string,
  key: string,
  materialize: (method: ClassMethod) => { readonly text: string; readonly type: string },
  held: CallableAbi | null = null,
  carrier: Representation | null = null
): { readonly text: string; readonly type: string } => {
  const arms = receiver.kind === 'class-ref' ? classPrototypeMethodValueArmsOf(ctx.classes, receiver.declaration, key) : null
  const complete =
    arms !== null &&
    arms.some((arm) => arm.method !== null) &&
    arms.every((arm) => (arm.method !== null && arm.owner !== null) || classAbstractMemberMissesAt(ctx.classes, arm.allocation, key))
  const shadower = !complete && receiver.kind === 'class-ref' ? classMethodFieldShadowerOf(ctx.classes, receiver.declaration, key) : null
  if (shadower !== null)
    throw createCppEmitBlockedError(
      'property-access:computed-class-method-virtual',
      `method "${key}" is read as a value, and ${shadower}'s own field shadows it with a value no prototype selection holds`
    )
  if (!complete)
    throw createCppEmitBlockedError(
      'property-access:computed-class-method-virtual',
      `computed method "${key}" has no complete native prototype selection for this family`
    )
  const values = arms.map((arm) => {
    if (arm.method === null) return { ...arm, text: null, type: null }
    const method = held === null ? arm.method : heldMethodCopyOf(ctx, arm.method, key, held)
    return { ...arm, ...materialize(method) }
  })
  const type = values.find((arm) => arm.type !== null)!.type!
  // An instance of the abstract class itself reads `undefined`; the empty
  // callable is that value, and calling it raises the TypeError JS raises for
  // calling `undefined` -- after the arguments are evaluated, as JS orders it.
  if (values.some((arm) => arm.text === null) && carrier?.kind !== 'function-value-dispatch')
    throw createCppEmitBlockedError(
      'property-access:computed-class-method-virtual',
      `computed method "${key}" misses on an abstract allocation, and its carrier has no empty callable to stand for undefined`
    )
  const branches = values.map(
    (arm) => `if (gea::host::hasNativeClassLayoutRef<${cppClassName(arm.allocation)}>(${receiverText})) return ${arm.text ?? `${type}()`};`
  )
  return { type, text: `([&]() -> ${type} { ${branches.join(' ')} std::abort(); })()` }
}

/**
 * The copy of a generic method's arm the read holds: the projected selection
 * names the owning class's first same-key method, and a generic method's
 * copies all share that key (a generic `get<T>` method, read at
 * several `T`), so the copy is re-chosen by convention among the owner's own.
 */
export const heldMethodCopyOf = (ctx: EmitContext, method: ClassMethod, key: string, held: CallableAbi): ClassMethod => {
  return projectedHeldMethodCopyOf(ctx.classes, ctx.abiOfCallable, method, key, held)
}

/**
 * `heldMethodCopyOf` for a union arm's read, whose published carrier may be a
 * sum of callables -- one per receiver arm whose convention differs (an
 * override states its own receiver). The copy is the one every published
 * callable that selects any copy agrees on; where they disagree no copy is
 * chosen and the class's own first stands, which the conversion refuses.
 */
export const publishedMethodCopyOf = (ctx: EmitContext, method: ClassMethod, key: string, published: Representation): ClassMethod => {
  return projectedPublishedMethodCopyOf(ctx.classes, ctx.abiOfCallable, method, key, published)
}
