import type { DeclarationId, IrValueId } from '../identity/ids.js'
import type { ConversionCensus } from '../conversion/nodes.js'
import type { ClassLayout } from '../projection/classes.js'
import type { RepresentationDeriver } from '../representation/derive.js'
import { representationKey, type Representation } from '../representation/model.js'
import { carriedNatively } from './call-entry.js'
import { flatMapFlatteningOf } from './flat-map-flattening.js'
import { nativePrototypeCallClaimsOf } from './native-prototype-calls.js'
import type { CallOperation, IrOperation } from './model.js'

/** The members whose callback answer is read only through ToBoolean, and what each makes of the elements. */
const predicateResults: ReadonlyMap<string, 'array' | 'optional' | 'boolean' | 'number'> = new Map([
  ['filter', 'array'],
  ['find', 'optional'],
  ['findIndex', 'number'],
  ['some', 'boolean'],
  ['every', 'boolean']
])

/**
 * Whether a call of an Array callback method is printed from a runtime
 * template that keeps the receiver, the elements and the result in their own
 * carriers.
 *
 * Such a call never enters the method's ambient signature, so matching that
 * signature is the wrong question. `lib.es5.d.ts` declares every predicate as
 * `(value: T, index: number, array: T[]) => unknown`, a callable with a boxed
 * result that no written predicate is. No conversion between the two is
 * published, because none is printed: `elementAdaptedCallbackText`
 * (emit-prototype-array.ts) hands the template the callback as it is and
 * applies ToBoolean to its own result carrier. Asked of the ambient signature,
 * `items.filter((item) => item.done)` was an open call that published the
 * element class and everything reachable from it.
 *
 * Stated here, following the template: the element enters the callback's first
 * formal in native storage, the index is its number, the array is the
 * receiver, and what the template returns enters the call's result in native
 * storage. A formal declared `any` takes a boxed element, a `thisArg` or a
 * callback receiver is not the template's plain call, and neither is a union
 * receiver: each answers `false` and the declared convention decides.
 */
export const nativeArrayCallbackFrameOf = (
  operation: CallOperation,
  definitionOf: (value: IrValueId) => IrOperation | null,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  deriver: RepresentationDeriver | null,
  conversions: Pick<ConversionCensus, 'nodeById'> | undefined
): boolean => {
  const callback = operation.arguments[0]?.representation
  if (operation.argumentsAreSpread || operation.arguments.length !== 1 || callback?.kind !== 'function-value-dispatch') return false
  const claims = nativePrototypeCallClaimsOf(operation, definitionOf, classes, deriver ?? undefined)
  const claim = claims?.length === 1 ? claims[0] : undefined
  const array = claim?.carrier
  if (claim?.kind !== 'array-object' || array?.kind !== 'array-object' || array.ownership !== 'shared-refcount') return false
  const element = array.element
  if (element.kind === 'dynamic') return false
  const native = (source: Representation, target: Representation): boolean =>
    carriedNatively(source, target, 'native-transfer', conversions)

  const { receiver, parameters, restFrom, result: answered } = callback.abi
  const [first, index, whole, ...beyond] = parameters
  if (receiver !== null || restFrom !== null || beyond.length > 0) return false
  if (first !== undefined && !native(element, first.value)) return false
  if (index !== undefined && !(index.value.kind === 'scalar' && index.value.domain === 'number')) return false
  if (whole !== undefined && representationKey(whole.value) !== representationKey(array)) return false

  const result = operation.result?.representation
  if (claim.member === 'flatMap') {
    if (result === undefined) return true
    const flattening = flatMapFlatteningOf(answered, result)
    return flattening !== null && (flattening.stated || flattening.deduced)
  }
  const produced = predicateResults.get(claim.member)
  if (produced === undefined) return false
  if (result === undefined) return true
  if (produced === 'array')
    return result.kind === 'array-object' && result.ownership === 'shared-refcount' && native(element, result.element)
  if (produced === 'optional') return native({ kind: 'optional', payload: element, absence: 'undefined' }, result)
  return result.kind === 'scalar' && result.domain === produced
}
