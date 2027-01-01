import { abiOfCallee } from '../projection/callee.js'
import { hasWeakKeyIdentity } from '../representation/collections.js'
import { keyedCollectionForEachArguments, setAlgebraMethods } from '../representation/prototype-domains.js'
import type { Representation } from '../representation/model.js'
import type { CallOperation } from './model.js'
import type { NativePrototypeCallClaim } from './native-prototype-calls.js'
import type { OperationConversionInput } from './operation-conversions.js'

/** Native collection slots and callback frames; ambient interface formals are not entered. */
export const nativePrototypeConversionInputsOf = (
  operation: CallOperation,
  claims: readonly NativePrototypeCallClaim[]
): readonly OperationConversionInput[] => {
  const inputs: OperationConversionInput[] = []
  const add = (role: OperationConversionInput['role'], source: Representation, target: Representation): void => {
    inputs.push({ role, source, target })
  }
  for (const claim of claims) {
    const carrier = claim.carrier
    if (claim.nativeReceiver) add('native-base-view', claim.nativeReceiver, carrier)
    if (carrier.kind === 'typed-array' && (claim.member === 'some' || claim.member === 'every' || claim.member === 'map')) {
      const callback = operation.arguments[0]?.representation
      const input = callback?.kind === 'function-value-dispatch' ? callback.abi.parameters[0]?.value : undefined
      if (input?.kind === 'dynamic' && input.reason === 'declared-any-never-narrowed')
        add('prototype-callback', { kind: 'scalar', domain: 'number' }, input)
    }
    if (carrier.kind !== 'keyed-collection') continue
    // Set algebra receives the other collection itself, never a key to
    // convert into the receiver's element slot.
    if (carrier.family === 'set' && setAlgebraMethods.has(claim.member)) continue
    if (claim.member === 'forEach') {
      const callback = operation.arguments[0]
      const abi = callback && abiOfCallee(callback.representation)
      const argumentsFromCollection = keyedCollectionForEachArguments(carrier)
      if (!abi || abi.restFrom !== null || !argumentsFromCollection || operation.arguments.length > 2) continue
      for (const [index, parameter] of abi.parameters.entries())
        add('prototype-callback', argumentsFromCollection[index] ?? { kind: 'undefined' }, parameter.value)
      if (abi.receiver) add('prototype-callback', operation.arguments[1]?.representation ?? { kind: 'undefined' }, abi.receiver)
      continue
    }
    if (carrier.family === 'weak-ref') {
      if (claim.member === 'deref' && operation.result && operation.result.representation.kind !== 'void')
        add('prototype-result', { kind: 'optional', payload: carrier.key, absence: 'undefined' }, operation.result.representation)
      continue
    }
    if (carrier.family === 'finalization-registry') {
      // The target and the unregister token are observed by identity, never stored as a carrier: only the held value is.
      const held = operation.arguments[1]
      if (claim.member === 'register' && held) add('prototype-argument', held.representation, carrier.key)
      continue
    }
    const expected = claim.member === 'set' ? 2 : ['clear', 'entries', 'keys', 'values'].includes(claim.member) ? 0 : 1
    if (operation.arguments.length !== expected) continue
    for (const [index, argument] of operation.arguments.entries()) {
      if (index === 0 && (carrier.family === 'weak-map' || carrier.family === 'weak-set') && hasWeakKeyIdentity(argument.representation))
        continue
      if (
        carrier.family === 'set' &&
        claim.member === 'has' &&
        !carrier.recursive &&
        carrier.key.kind === 'dictionary' &&
        carrier.key.key === 'string' &&
        carrier.key.value.kind === 'dynamic' &&
        argument.representation.kind === 'dynamic'
      )
        continue
      add('prototype-argument', argument.representation, index === 1 && carrier.value ? carrier.value : carrier.key)
    }
    if (claim.member === 'get' && carrier.value && operation.result && operation.result.representation.kind !== 'void')
      add('prototype-result', { kind: 'optional', payload: carrier.value, absence: 'undefined' }, operation.result.representation)
  }
  return inputs
}
