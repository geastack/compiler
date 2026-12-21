import type { DeclarationId, IrValueId } from '../identity/ids.js'
import type { ClassLayout } from '../projection/classes.js'
import { representationKey, type Representation } from '../representation/model.js'
import type { CallOperation, GetOperation, IrOperand, IrOperation } from './model.js'
import { nativePrototypeCallClaimsOf } from './native-prototype-calls.js'

/** A shared summary cell per entry carrier holds every callback stored at
 * every key in the tracked maps. A lookup compares keys by identity. */
export const nativeCallableMapValueOf = (carrier: Representation): Representation | null =>
  carrier.kind === 'keyed-collection' &&
  (carrier.family === 'weak-map' || carrier.family === 'map') &&
  carrier.ownership === 'shared-refcount' &&
  !carrier.readOnlyView &&
  !carrier.recursive &&
  carrier.key.kind === 'class-ref' &&
  carrier.value?.kind === 'function-value-dispatch'
    ? carrier.value
    : null

export interface NativeCallableMapAccess {
  readonly read: GetOperation
  readonly stored: IrOperand | null
  readonly readsValue: boolean
}

/** Only a fused native map frame with the original receiver can move a
 * callback into or out of a tracked cell. Iteration, adapters, extracted
 * methods and other observers still publish the collection. */
export const nativeCallableMapAccessOf = (
  operation: CallOperation,
  definitionOf: (id: IrValueId) => IrOperation | null,
  classes: ReadonlyMap<DeclarationId, ClassLayout>
): NativeCallableMapAccess | null => {
  const read = definitionOf(operation.callee.value)
  if (read?.kind !== 'get' || read.receiver.representation.kind !== 'keyed-collection') return null
  const map = read.receiver.representation
  const entry = nativeCallableMapValueOf(map)
  const key = operation.arguments[0]
  if (
    !entry ||
    !key ||
    operation.argumentsAreSpread ||
    operation.callee.value !== read.result.id ||
    (operation.thisArgument ?? operation.receiver)?.value !== read.receiver.value ||
    (operation.receiver !== null && operation.receiver.value !== read.receiver.value) ||
    representationKey(key.representation) !== representationKey(map.key)
  )
    return null
  const claims = nativePrototypeCallClaimsOf(operation, definitionOf, classes)
  const claim = claims?.[0]
  if (claims?.length !== 1 || claim?.kind !== 'keyed-collection' || representationKey(claim.carrier) !== representationKey(map)) return null
  const result = operation.result?.representation
  if (claim.member === 'set') {
    const stored = operation.arguments[1]
    if (operation.arguments.length !== 2 || !stored || representationKey(stored.representation) !== representationKey(entry) || result)
      return null
    return { read, stored, readsValue: false }
  }
  if (operation.arguments.length !== 1) return null
  if (
    claim.member === 'get' &&
    result?.kind === 'optional' &&
    result.absence === 'undefined' &&
    representationKey(result.payload) === representationKey(entry)
  )
    return { read, stored: null, readsValue: true }
  if ((claim.member === 'has' || claim.member === 'delete') && (!result || (result.kind === 'scalar' && result.domain === 'boolean')))
    return { read, stored: null, readsValue: false }
  return null
}
