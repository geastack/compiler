import type { CallOperation, ConstructOperation } from './model.js'
import type { Representation } from '../representation/model.js'

type Form = 'length' | 'items' | 'unknown'

const singleArgument = (value: Representation): Form => {
  if (value.kind === 'dynamic' || value.kind === 'unresolved') return 'unknown'
  if (value.kind === 'scalar') return value.domain === 'boolean' || value.domain === 'bigint' ? 'items' : 'length'
  if (value.kind === 'optional') return singleArgument(value.payload) === 'items' ? 'items' : 'unknown'
  if (value.kind === 'tagged-union') {
    const kinds = new Set(value.arms.map((arm) => singleArgument(arm.value)))
    return kinds.size === 1 ? [...kinds][0]! : 'unknown'
  }
  return 'items'
}

// Array and new Array have identical length-vs-element semantics. Only a
// single Number requests holes. The two forms owe different conversions.
export function arrayConstructionForm(operation: CallOperation | ConstructOperation): Form {
  if (operation.kind === 'call' && operation.argumentsAreSpread) return 'unknown'
  const first = operation.arguments[0]
  return first && operation.arguments.length === 1 ? singleArgument(first.representation) : 'items'
}
