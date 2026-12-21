import type { FunctionId, IrValueId } from '../identity/ids.js'
import { representationKey } from '../representation/model.js'
import type { AwaitOperation, CallOperation, IrBody, IrOperation } from './model.js'

/** Resuming a native async call gives the exact Function payload of the
 * coroutine's own Promise. An adopted thenable, host result, Promise subclass
 * or adjusted payload has no such identity proof. */
export const nativeCallableAwaitSourceOf = (
  operation: AwaitOperation,
  producerOf: (value: IrValueId) => IrOperation | undefined,
  bodyOf: (source: FunctionId) => IrBody | null | undefined
): CallOperation | null => {
  const promise = operation.operand.representation
  if (promise.kind !== 'promise' || operation.result === null) return null
  const payload = promise.value
  const owner = payload.kind === 'optional' ? payload.payload : payload
  if (owner.kind !== 'function-value-dispatch' || representationKey(payload) !== representationKey(operation.result.representation))
    return null
  const call = producerOf(operation.operand.value)
  if (
    call?.kind !== 'call' ||
    call.target?.kind !== 'direct' ||
    call.argumentsAreSpread ||
    call.result?.id !== operation.operand.value ||
    representationKey(call.result.representation) !== representationKey(promise)
  )
    return null
  const body = bodyOf(call.target.functionId)
  return body?.async &&
    body.sourceOwner === call.target.functionId &&
    body.abi &&
    representationKey(body.abi.result) === representationKey(promise)
    ? call
    : null
}
