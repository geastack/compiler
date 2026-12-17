import type { GetOperation, IrBody } from '../../ir/model.js'
import { allOperationsOf } from '../../ir/model.js'
import type { WriteEffects } from '../../ir/write-effects.js'
import type { IrValueId } from '../../identity/ids.js'
import { createCppEmitBlockedError, type EmitContext } from './emit-context.js'
import type { CallableAbi } from '../../representation/model.js'
import { immediateVirtualCalleesOf } from '../../projection/immediate-callees.js'
import { classFamilyOverridesOf, classFieldImplementorAt } from '../../projection/dispatch.js'
import { virtualCalleeClaim } from './class-properties/emit-class-properties.js'

/**
 * Whether a dispatched call of `key` off `get`'s receiver may reach a class
 * whose own field implements it: that member reads the field when it runs.
 */
const fieldMayAnswer = (ctx: EmitContext, get: GetOperation, key: string): boolean => {
  const read = get.receiver.representation
  const receiver = read.kind === 'class-ref' ? read : read.kind === 'optional' && read.payload.kind === 'class-ref' ? read.payload : null
  if (receiver === null) return false
  if (classFieldImplementorAt(ctx.classes, receiver.declaration, key) !== null) return true
  return classFamilyOverridesOf(ctx.classes, receiver.declaration, key).some(
    (candidate) => classFieldImplementorAt(ctx.classes, candidate, key) !== null
  )
}

/**
 * Whether code between `get` and the call consuming it, in the same block,
 * may store `key`. JavaScript selects the callee at the Get, before the
 * arguments run; a field implementor's member reads the field at the call,
 * after them, so a store from an argument would be called in place of the
 * value the Get selected. A call in another block is a window this cannot
 * see across, and answers that it may.
 */
const argumentsMayReplace = (body: IrBody, get: GetOperation, key: string, writeEffects: WriteEffects): boolean => {
  for (const block of body.blocks.values()) {
    const start = block.operations.indexOf(get)
    if (start === -1) continue
    for (const operation of block.operations.slice(start + 1)) {
      if (operation.kind === 'call' && operation.callee.value === get.result.id) return false
      if (writeEffects.mayStore(body, operation, key)) return true
    }
    return true
  }
  return true
}

/**
 * Every method read in one body that has to be DISPATCHED through the object,
 * settled before the body renders a line.
 *
 * Which reads are consumed only as an immediate virtual callee is the
 * projection's answer (`immediateVirtualCalleesOf`); the class claim decides
 * which of those use the family dispatch members. `virtualCalleesUsed`
 * stays where it is -- it is a proof buffer, filled as each call consumes an
 * entry and checked once the body has finished, which is what a buffer is.
 */
export const virtualCalleesOf = (
  ctx: EmitContext,
  body: IrBody,
  writeEffects: WriteEffects
): ReadonlyMap<IrValueId, { readonly member: string; readonly abi: CallableAbi }> => {
  const callees = new Map<IrValueId, { readonly member: string; readonly abi: CallableAbi }>()
  const immediate = immediateVirtualCalleesOf(body)
  for (const block of body.blocks.values()) {
    for (const operation of allOperationsOf(block)) {
      if (operation.kind !== 'get' || !immediate.has(operation.result.id)) continue
      const claim = virtualCalleeClaim(ctx, operation)
      if (claim === null) continue
      const key = ctx.staticKeyTexts.get(operation.key.value)
      if (key !== undefined && fieldMayAnswer(ctx, operation, key) && argumentsMayReplace(body, operation, key, writeEffects))
        throw createCppEmitBlockedError(
          'call-abi:field-callee-stored-by-arguments',
          `a call of "${key}", which a subclass field implements, has arguments that may store "${key}": the dispatch member reads the field after them, where the language calls the value read before`
        )
      callees.set(operation.result.id, claim)
    }
  }
  return callees
}
