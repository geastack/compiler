import type { OperationFamily, OperationId, RegionId, SemanticResultId, StructuralTypeId } from '../../identity/ids.js'
import { operationOfResult } from '../../identity/ids.js'
import type { SemanticEdges } from './edges.js'
import { edgeSource } from './edges.js'
import type { FamilyReport } from './coverage.js'
import { validateFamilyReport } from './coverage.js'
import type { SemanticOperation } from './operations.js'
import { operandOf, type SemanticCaller } from './operands.js'
import type { StructuralType } from './structural-types.js'

/**
 * The sealed semantic-operation graph.
 *
 * This is the frontend/backend boundary. Everything after it consumes these
 * four tables and the coverage reports; nothing after it may open a TypeScript
 * AST or ask the checker a question. That restriction is the whole point: it is
 * what stops two layers from answering the same question differently.
 */

/** A non-function execution context. */
export interface SemanticRegion {
  readonly id: RegionId
  readonly role: 'module-body' | 'field-initializer' | 'static-block' | 'class-evaluation' | 'global'
  /** The executable subtree, distinct from the declaration that owns it. */
  readonly bodyNode: string
  readonly caller: SemanticCaller | null
}

export interface SemanticGraph {
  readonly regions: ReadonlyMap<RegionId, SemanticRegion>
  readonly structuralTypes: ReadonlyMap<StructuralTypeId, StructuralType>
  readonly operations: ReadonlyMap<OperationId, SemanticOperation>
  readonly edges: SemanticEdges
  readonly coverage: ReadonlyMap<OperationFamily, FamilyReport>
  /** Every published result, so a consumer never re-derives one from an operation. */
  readonly results: SemanticResultIndex
}

/** Source-proven Boolean truth after the original condition completes.
 * The comma retains that evaluation, including any abrupt effects. */
export const sealedBooleanGuardOf = (graph: SemanticGraph, guard: SemanticResultId): boolean | undefined => {
  const producer = graph.operations.get(operationOfResult(guard))
  if (producer?.family !== 'computation' || producer.form !== 'comma' || producer.operands.length !== 2) return undefined
  const [evaluated, answer] = producer.operands
  if (evaluated?.source.kind !== 'result' || answer?.source.kind !== 'constant' || answer.source.literal !== 'boolean') return undefined
  return answer.source.text === 'true'
}

/** Read the same guard coordinate used by lowering, for source operations
 * whose effects cannot execute on any normal completion of the condition. */
export const operationsExcludedBySealedGuards = (graph: SemanticGraph): ReadonlySet<OperationId> => {
  const guards = new Map<SemanticResultId, boolean>()
  for (const operation of graph.operations.values()) {
    if (
      !(operation.family === 'control' && operation.form === 'branch') &&
      !(operation.family === 'computation' && (operation.form === 'conditional' || operation.form === 'logical'))
    )
      continue
    const guard = operandOf(operation, 'condition')?.source
    if (guard?.kind !== 'result' || guards.has(guard.result)) continue
    const truth = sealedBooleanGuardOf(graph, guard.result)
    if (truth !== undefined) guards.set(guard.result, truth)
  }
  const excluded = new Set<OperationId>()
  if (guards.size === 0) return excluded
  for (const edge of graph.edges) {
    if (edge.kind !== 'conditional' || (edge.takenWhen !== 'truthy' && edge.takenWhen !== 'falsy')) continue
    const truth = guards.get(edge.guard)
    if (truth !== undefined && truth !== (edge.takenWhen === 'truthy')) excluded.add(edge.to)
  }
  return excluded
}

/**
 * The sealed graph's result index, as every consumer reads it: lookup, size
 * and registration-order iteration. A plain `Map` is one; `PublishedResults`
 * is the sealed graph's own. Not `ReadonlyMap` itself: a native build lays
 * that out as its own keyed collection, which a class instance cannot become
 * (the same reason `SemanticEdges` is not an array type). `keys` states the
 * iterator both implementations return: declared as a bare `Iterable`, a
 * native build had no conversion from the class's generator to it.
 */
export interface SemanticResultIndex extends Iterable<[SemanticResultId, OperationId]> {
  readonly size: number
  get(result: SemanticResultId): OperationId | undefined
  has(result: SemanticResultId): boolean
  keys(): MapIterator<SemanticResultId>
}

/**
 * The sealed graph's result index, read off its operation table.
 *
 * A result's identity names its operation (`semanticResultId`), so the
 * operation table already answers "who publishes this result" -- a second
 * map from every result to its operation was 14 MB for a 48K-line app, held
 * from normalization to certification to repeat what the identities say.
 * Only a result whose identity does not name its own publisher is kept
 * explicitly. Iteration visits operations in table order and each one's
 * results in its own order: exactly the order the results were registered in.
 */
export class PublishedResults implements SemanticResultIndex {
  readonly size: number

  constructor(
    private readonly operations: ReadonlyMap<OperationId, SemanticOperation>,
    private readonly foreign: ReadonlyMap<SemanticResultId, OperationId>,
    size: number
  ) {
    this.size = size
  }

  get(result: SemanticResultId): OperationId | undefined {
    const operation = this.operations.get(operationOfResult(result))
    if (operation !== undefined) for (const published of operation.results) if (published.id === result) return operation.id
    return this.foreign.get(result)
  }

  has(result: SemanticResultId): boolean {
    return this.get(result) !== undefined
  }

  *entries(): MapIterator<[SemanticResultId, OperationId]> {
    for (const operation of this.operations.values()) for (const result of operation.results) yield [result.id, operation.id]
  }

  *keys(): MapIterator<SemanticResultId> {
    for (const operation of this.operations.values()) for (const result of operation.results) yield result.id
  }

  [Symbol.iterator](): MapIterator<[SemanticResultId, OperationId]> {
    return this.entries()
  }
}

/** Adjacency built once from the edge table, for authority-connected traversal. */
export interface SemanticConnectivity {
  readonly outgoing: ReadonlyMap<OperationId, readonly OperationId[]>
  readonly incoming: ReadonlyMap<OperationId, readonly OperationId[]>
}

export const buildConnectivity = (graph: SemanticGraph): SemanticConnectivity => {
  const outgoing = new Map<OperationId, OperationId[]>()
  const incoming = new Map<OperationId, OperationId[]>()
  for (const operation of graph.operations.keys()) {
    outgoing.set(operation, [])
    incoming.set(operation, [])
  }
  const link = (from: OperationId, to: OperationId): void => {
    outgoing.get(from)?.push(to)
    incoming.get(to)?.push(from)
  }
  for (const edge of graph.edges) link(edgeSource(edge, operationOfResult), edge.to)

  // An operand naming another operation's result is an authority link, whether
  // or not an edge was also minted for it. Reading only the edge table would put
  // a call and its own callee in different components, which makes a component
  // one operation and per-component publication meaningless.
  for (const [id, operation] of graph.operations) {
    for (const operand of operation.operands) {
      if (operand.source.kind !== 'result') continue
      const producer = graph.results.get(operand.source.result)
      if (producer !== undefined && producer !== id) link(producer, id)
    }
  }
  return { outgoing, incoming }
}

/**
 * The authority-connected component containing `seed`.
 *
 * Traversal is undirected because a diagnostic must reach the producer that
 * failed as well as every consumer left without an answer. The result is sorted
 * so before/after component counts are comparable across runs.
 */
export const authorityComponent = (connectivity: SemanticConnectivity, seed: OperationId): readonly OperationId[] => {
  const seen = new Set<OperationId>([seed])
  const pending = [seed]
  while (pending.length > 0) {
    const current = pending.pop()
    if (current === undefined) break
    for (const neighbour of [...(connectivity.outgoing.get(current) ?? []), ...(connectivity.incoming.get(current) ?? [])]) {
      if (seen.has(neighbour)) continue
      seen.add(neighbour)
      pending.push(neighbour)
    }
  }
  return [...seen].sort()
}

/**
 * The partition of one sealed graph, computed once for it.
 *
 * Three stages independently ask for this same answer -- carrier publication,
 * the capability census, and the diagnostic sweep -- and each was paying for its
 * own full connectivity build plus a sort of every operation identity in the
 * program. It is a pure function of a graph that is sealed before any of them
 * runs, so the second and third callers were re-deriving a fact that could not
 * have changed. Remembered by the graph rather than threaded through three
 * signatures because the graph is the thing the answer belongs to, and because
 * a `WeakMap` cannot outlive the compilation that built it.
 */
const partitions = new WeakMap<SemanticGraph, readonly (readonly OperationId[])[]>()

export const partitionAuthorityComponents = (graph: SemanticGraph): readonly (readonly OperationId[])[] => {
  const remembered = partitions.get(graph)
  if (remembered) return remembered
  const computed = computeAuthorityPartition(graph)
  partitions.set(graph, computed)
  return computed
}

const computeAuthorityPartition = (graph: SemanticGraph): readonly (readonly OperationId[])[] => {
  const connectivity = buildConnectivity(graph)
  const assigned = new Set<OperationId>()
  const components: (readonly OperationId[])[] = []
  for (const operation of [...graph.operations.keys()].sort()) {
    if (assigned.has(operation)) continue
    const component = authorityComponent(connectivity, operation)
    for (const member of component) assigned.add(member)
    components.push(component)
  }
  return components
}

/**
 * Structural validation of a sealed graph.
 *
 * Every check here is an invariant a consumer would otherwise have to re-prove.
 * A dangling edge, an unpublished result, or a family whose census does not add
 * up is a producer defect, and finding it at the boundary is far cheaper than
 * finding it as a wrong answer in emitted C++.
 */
export const validateGraph = (graph: SemanticGraph): void => {
  for (const report of graph.coverage.values()) validateFamilyReport(report)

  for (const [id, operation] of graph.operations) {
    if (operation.id !== id) throw new Error(`operation table key ${id} disagrees with operation identity ${operation.id}`)
    for (const result of operation.results) {
      const owner = graph.results.get(result.id)
      if (owner !== id) throw new Error(`result ${result.id} of operation ${id} is registered to ${owner ?? 'nothing'}`)
      if (!graph.structuralTypes.has(result.type))
        throw new Error(`result ${result.id} names structural type ${result.type} that is not interned`)
    }
    for (const operand of operation.operands) {
      if (!graph.structuralTypes.has(operand.type)) {
        throw new Error(`operand ${operand.role}#${operand.ordinal} of ${id} names structural type ${operand.type} that is not interned`)
      }
      if (operand.source.kind !== 'result') continue
      if (!graph.results.has(operand.source.result)) {
        throw new Error(`operand ${operand.role}#${operand.ordinal} of ${id} consumes unpublished result ${operand.source.result}`)
      }
    }
  }

  for (const edge of graph.edges) {
    const from = edgeSource(edge, operationOfResult)
    if (!graph.operations.has(from)) throw new Error(`edge of kind ${edge.kind} originates at unknown operation ${from}`)
    if (!graph.operations.has(edge.to)) throw new Error(`edge of kind ${edge.kind} terminates at unknown operation ${edge.to}`)
  }
}
