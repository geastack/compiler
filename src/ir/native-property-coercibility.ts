import { abiOfCallee } from '../projection/callee.js'
import { carriesNativeUndefined, type Representation } from '../representation/model.js'

/** Ordinary property access has no storage entry for these receivers. */
export const staticNullishPropertyReceiverOf = (receiver: Representation): 'null' | 'undefined' | null =>
  receiver.kind === 'null' ? 'null' : receiver.kind === 'undefined' || receiver.kind === 'void' ? 'undefined' : null

const admitsNativeAbsence = (receiver: Representation): boolean =>
  carriesNativeUndefined(receiver) ||
  (receiver.kind === 'optional' && admitsNativeAbsence(receiver.payload)) ||
  (receiver.kind === 'tagged-union' &&
    receiver.arms.some((arm) => staticNullishPropertyReceiverOf(arm.value) !== null || admitsNativeAbsence(arm.value)))

const carriesCallable = (result: Representation): boolean =>
  abiOfCallee(result) !== null ||
  (result.kind === 'optional' && carriesCallable(result.payload)) ||
  (result.kind === 'tagged-union' && result.arms.some((arm) => carriesCallable(arm.value)))

const sharedHostReceiverCanBeNullish = (receiver: Representation): boolean =>
  staticNullishPropertyReceiverOf(receiver) !== null ||
  receiver.kind === 'optional' ||
  (receiver.kind === 'native-handle' && !receiver.nonNullableCarrier) ||
  (receiver.kind === 'tagged-union' && receiver.arms.some((arm) => sharedHostReceiverCanBeNullish(arm.value)))

/** A deferred native function read must still perform the property's nullish check before invocation arguments. */
export const nativePropertyReadNeedsCoercibility = (
  receiver: Representation,
  result: Representation,
  methodPresenceTest = false,
  sharedNativeMethod = false
): boolean =>
  (sharedNativeMethod && sharedHostReceiverCanBeNullish(receiver)) ||
  (admitsNativeAbsence(receiver) && (methodPresenceTest || sharedNativeMethod || carriesCallable(result)))
