import type { ConversionCensus } from '../conversion/nodes.js'
import type { Representation } from '../representation/model.js'
import { carriedNatively } from './call-entry.js'
import type { ConstructOperation } from './model.js'

type Collection = Extract<Representation, { kind: 'keyed-collection' }>

/**
 * Whether `new Set(source)`, `new Map(entries)` and their weak forms are
 * printed as a walk of the source that keeps every element in native storage.
 *
 * The constructor's ambient formal is `Iterable<T> | null | undefined`, a
 * structural record holding a `[Symbol.iterator]` method. No Array, Set or Map
 * is ever converted into it, so no conversion between the two is published and
 * matching that frame (`nativeHostConstructionOf`) reads the construction as
 * open: `new Set(items)` published the element class and everything reachable
 * from it.
 *
 * Emission never enters that frame. `emitKeyedCollectionConstruct`
 * (emit-callable.ts) walks the source's own storage and carries each element
 * into the collection's key or value carrier through the `collection-seed`
 * conversions `operation-conversions.ts` publishes. This asks for exactly those
 * edges, source form by source form; a boxed edge, or a source this does not
 * name, leaves the construction open.
 *
 * `nativeMapSeedFrameOf` (representation/collections.ts) already states the
 * exact-carrier Array-of-tuples Map as a frame of its own; a seed it leaves on
 * the ambient frame is asked about here.
 *
 * A written generator stays open although emission can drain it: its steps run
 * the program's own code, which the iterator census answers for.
 */
export const nativeCollectionSeedOf = (operation: ConstructOperation, conversions?: Pick<ConversionCensus, 'nodeById'>): boolean => {
  const target = operation.result.representation
  const source = operation.arguments[0]?.representation
  if (operation.callee.representation.kind !== 'native-handle' || operation.newTarget.value !== operation.callee.value) return false
  if (target.kind !== 'keyed-collection' || target.ownership !== 'shared-refcount') return false
  if (operation.arguments.length !== 1 || source === undefined) return false
  // A live view's entries answer through its routes, each a conversion of its own.
  if (operation.nativeEntryFieldReads !== undefined) return false
  return seedsNatively(target, source, conversions)
}

const seedsNatively = (target: Collection, source: Representation, conversions?: Pick<ConversionCensus, 'nodeById'>): boolean => {
  if (source.kind === 'undefined' || source.kind === 'null') return false
  if (source.kind === 'optional') return seedsNatively(target, source.payload, conversions)
  if (source.kind === 'tagged-union')
    return source.arms.length > 0 && source.arms.every((arm) => seedsNatively(target, arm.value, conversions))

  const native = (from: Representation, to: Representation): boolean => carriedNatively(from, to, 'native-transfer', conversions)
  if (target.family === 'set' || target.family === 'weak-set') {
    if (source.kind === 'array-object') return source.ownership === 'shared-refcount' && native(source.element, target.key)
    if (source.kind === 'keyed-collection')
      return source.family === 'set' && source.ownership === 'shared-refcount' && native(source.key, target.key)
    if (target.family === 'set' && source.kind === 'iterator') return source.source === 'sequence' && native(source.element, target.key)
    return false
  }
  if ((target.family !== 'map' && target.family !== 'weak-map') || target.value === null) return false
  if (source.kind === 'keyed-collection')
    return (
      source.family === 'map' &&
      source.ownership === 'shared-refcount' &&
      source.value !== null &&
      native(source.key, target.key) &&
      native(source.value, target.value)
    )
  if (source.kind !== 'array-object' || source.ownership !== 'shared-refcount') return false
  const pair = source.element
  // Two halves of one carrier are held as an Array rather than a positional record.
  if (pair.kind === 'array-object')
    return pair.ownership === 'shared-refcount' && native(pair.element, target.key) && native(pair.element, target.value)
  if (pair.kind !== 'record' || pair.fields.length !== 2) return false
  const [first, second] = pair.fields
  return (
    first?.key === '0' &&
    second?.key === '1' &&
    first.required &&
    second.required &&
    native(first.value, target.key) &&
    native(second.value, target.value)
  )
}
