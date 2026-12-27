import type { ConversionNode } from './algebra.js'
import type { Representation } from '../representation/model.js'

/**
 * Whether a `gea::Value::box` holds the very value it boxes. A primitive's
 * ECMAScript value survives any envelope, and a shared class reference boxes
 * to that same object, so each arm of a sum of them does too. The box
 * allocates only its envelope: nothing another holder could write through is
 * copied, so a reader of the box observes what a reader of the source would.
 */
export const boxRetainsValue = (node: ConversionNode): boolean => {
  if (node.target.kind !== 'dynamic' || node.target.reason === 'untyped-callable' || node.capability.kind !== 'atom') return false
  const materializer = node.capability.materializer
  return materializer.id === 'gea::Value::box' && (materializer.primitiveIdentityTransport === 'preserved' || retained(node.source))
}

const retained = (value: Representation): boolean => {
  switch (value.kind) {
    case 'scalar':
    case 'string':
    case 'symbol':
    case 'null':
    case 'undefined':
      return true
    case 'class-ref':
      return value.ownership === 'shared-refcount'
    case 'optional':
      return retained(value.payload)
    case 'tagged-union':
      return value.arms.every((arm) => retained(arm.value))
    default:
      return false
  }
}
