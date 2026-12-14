import { operationOfResult, type StructuralTypeId } from '../identity/ids.js'
import type { SemanticGraph } from '../semantics/model/graph.js'
import type { RepresentationDeriver } from '../representation/derive.js'
import { representationKey, type Representation } from '../representation/model.js'
import { describedFieldRepresentationOf } from '../projection/native-object-data.js'
import type { SetOperation } from './model.js'

/** Project source pairs onto the physical slots of the original allocations. */
export const pairedPropertyStoreRoutesOf = (
  graph: SemanticGraph,
  operation: SetOperation,
  key: string,
  deriver: RepresentationDeriver
): ReadonlyMap<string, { readonly target: Representation; readonly sources: ReadonlySet<string> }> | null => {
  const semantic = graph.operations.get(operationOfResult(operation.lineage))
  const proof = semantic?.family === 'property' && semantic.internalMethod === 'set' ? semantic.nativePairedStore : undefined
  if (!proof || proof.key !== key) return null
  const groups = new Map<string, { target: Representation; sources: Set<string> }>()
  for (const route of proof.routes) {
    const allocation = graph.operations.get(operationOfResult(route.receiver))
    if (allocation?.family !== 'allocation') return null
    const receiver = allocation.results.find((result) => result.id === route.receiver)?.type
    if (receiver === undefined) return null
    const target = describedFieldRepresentationOf(deriver, receiver, key)
    if (target === null) return null
    const name = representationKey(target)
    let group = groups.get(name)
    if (!group) groups.set(name, (group = { target, sources: new Set() }))
    for (const value of route.values) {
      const type = value.source.kind === 'result' ? graph.operations.get(operationOfResult(value.source.result)) : undefined
      const sourceType: StructuralTypeId =
        type?.results.find((result) => value.source.kind === 'result' && result.id === value.source.result)?.type ?? value.type
      group.sources.add(representationKey(deriver.derive(sourceType)))
    }
  }
  return groups.size > 1 ? groups : null
}
