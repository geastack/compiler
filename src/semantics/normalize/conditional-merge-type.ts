import type { StructuralTypeId } from '../../identity/ids.js'
import type { StructuralTypeTable } from '../model/structural-type-table.js'

/** The published layout of a value selected from either branch. */
export const conditionalMergeTypeOf = (table: StructuralTypeTable, first: StructuralTypeId, second: StructuralTypeId): StructuralTypeId => {
  if (first === second) return first
  const shapeOf = (id: StructuralTypeId) => (table.isOpen(id) ? undefined : table.get(id).shape)
  // An empty array can be constructed directly in the other arm's array
  // carrier because it has no elements to convert.
  const elementless = (id: StructuralTypeId): boolean => {
    const shape = shapeOf(id)
    if (shape?.kind === 'tuple') return shape.elements.length === 0
    if (shape?.kind !== 'array') return false
    const element = shapeOf(shape.element)
    return element?.kind === 'primitive' && element.primitive === 'never'
  }
  const populatedArray = (id: StructuralTypeId): boolean => shapeOf(id)?.kind === 'array' && !elementless(id)
  if (elementless(second) && populatedArray(first)) return first
  if (elementless(first) && populatedArray(second)) return second
  return table.intern({ kind: 'union', members: [first, second] })
}

/** Recovery from checker erasure requires a settled carrier for every arm. */
export const recoveredConditionalMergeTypeOf = (
  table: StructuralTypeTable,
  first: StructuralTypeId,
  second: StructuralTypeId
): StructuralTypeId | null => {
  const seen = new Set<StructuralTypeId>()
  const settled = (id: StructuralTypeId): boolean => {
    if (seen.has(id)) return true
    if (table.isOpen(id)) return false
    seen.add(id)
    const shape = table.get(id).shape
    if (shape.kind === 'union') return shape.members.every(settled)
    return (
      shape.kind !== 'unresolved' &&
      shape.kind !== 'type-parameter' &&
      (shape.kind !== 'primitive' || !['any', 'unknown', 'never'].includes(shape.primitive))
    )
  }
  return settled(first) && settled(second) ? conditionalMergeTypeOf(table, first, second) : null
}
