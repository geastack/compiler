import type { StructuralTypeId } from '../identity/ids.js'
import type { Representation } from '../representation/model.js'
import { representationKey } from '../representation/model.js'
import type { RepresentationDeriver } from '../representation/derive.js'
import type { CallOperation } from './model.js'

type FlatPlan =
  | { kind: 'append'; value: Representation }
  | { kind: 'union'; arms: FlatPlan[] }
  | { kind: 'array'; element: FlatPlan; retained: Representation | null }

// A numeric depth can stop at any layer. Admit it when every possible
// retained layer fits the published result. Omitted and undefined depth
// both stop after the first level, regardless of the checker overload.
export function flatteningOf(
  call: CallOperation,
  source: Representation,
  deriver: RepresentationDeriver,
  literalDepth?: string
): FlatPlan | null {
  const result = call.result?.representation
  if (result?.kind !== 'array-object' || result.ownership !== 'shared-refcount' || call.arguments.length > 1) return null
  const depth = call.arguments[0]?.representation
  const numeric = depth !== undefined && depth.kind !== 'undefined'
  if (numeric && !(depth.kind === 'scalar' && depth.domain === 'number')) return null
  const stop = !numeric
    ? 1
    : literalDepth !== undefined && Number.isFinite(Number(literalDepth))
      ? Math.max(0, Math.trunc(Number(literalDepth)))
      : null
  const variable = stop === null
  const target = result.element
  const fits = (value: Representation) =>
    representationKey(target) === representationKey(value) ||
    (target.kind === 'tagged-union' && target.arms.some((arm) => representationKey(arm.value) === representationKey(value)))
  const active = new Set<Representation>()
  function visit(value: Representation, layer: number): FlatPlan | null {
    if (active.has(value)) return null
    if ((stop !== null && layer >= stop) || (value.kind !== 'tagged-union' && value.kind !== 'array-object')) {
      if (stop !== 0 && (layer === 0 || variable)) {
        if (
          value.kind === 'dynamic' ||
          value.kind === 'optional' ||
          ((value.kind === 'record' || value.kind === 'native-record-ref') && deriver.isTupleShape(value.shapeId as StructuralTypeId))
        )
          return null
      }
      return fits(value) ? { kind: 'append', value } : null
    }
    active.add(value)
    try {
      if (value.kind === 'tagged-union') {
        const arms: FlatPlan[] = []
        for (const arm of value.arms) {
          const child = visit(arm.value, layer)
          if (!child) return null
          arms.push(child)
        }
        return { kind: 'union', arms }
      }
      if (value.ownership !== 'shared-refcount' || value.recursive || value.extension !== null || (variable && !fits(value))) return null
      const element = visit(value.element, layer + 1)
      return element ? { kind: 'array', element, retained: variable ? value : null } : null
    } finally {
      active.delete(value)
    }
  }
  return visit(source, 0)
}

export function flatStores(plan: FlatPlan): Representation[] {
  if (plan.kind === 'append') return [plan.value]
  if (plan.kind === 'union') return plan.arms.flatMap(flatStores)
  return [...(plan.retained ? [plan.retained] : []), ...flatStores(plan.element)]
}
