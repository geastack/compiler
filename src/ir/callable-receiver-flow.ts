import { nativeCallableLogicalReceiverTransportMatches } from '../conversion/native-callable-adapter.js'
import type { ConversionCensus } from '../conversion/nodes.js'
import type { DeclarationId, IrValueId } from '../identity/ids.js'
import type { BindingPlacement } from '../projection/bindings.js'
import type { IrOperation } from './model.js'

// One node per binding keeps N writes and M reads linear. An empty input
// list is a direct proof. A missing rule means no proof is available.
interface Binding {
  readonly declaration: DeclarationId
}
type Key = IrValueId | Binding
type Rules = Map<Key, readonly Key[]>
interface Solution {
  readonly bindings: Map<DeclarationId, Binding>
  readonly rules: Rules
  readonly users: Map<Key, Set<Key>>
  readonly proven: Set<Key>
}

const direct: readonly Key[] = []
const solutions = new WeakMap<ReadonlyMap<DeclarationId, BindingPlacement>, Solution>()

const receiverRuleHolds = (inputs: readonly Key[], proven: ReadonlySet<Key>): boolean => inputs.every((input) => proven.has(input))

// Retain the graph for one generation, without retaining its bodies, operations
// or conversion objects. Edits replace only the changed incoming edges.
const settleReceiverRules = (state: Solution, rules: Rules): void => {
  const { users, proven } = state
  const dirty = new Set<Key>()
  for (const [result, prior] of state.rules) {
    const next = rules.get(result)
    if (next && prior.length === next.length && prior.every((source, i) => source === next[i])) continue
    dirty.add(result)
    for (const source of prior) {
      const bucket = users.get(source)
      if (!bucket) continue
      bucket.delete(result)
      if (!bucket.size) users.delete(source)
    }
  }
  for (const [result, inputs] of rules) {
    if (!dirty.has(result) && state.rules.has(result)) continue
    dirty.add(result)
    for (const source of inputs) {
      let bucket = users.get(source)
      if (!bucket) users.set(source, (bucket = new Set()))
      bucket.add(result)
    }
  }

  // Retract the entire dependent slice first. A backedge must never keep
  // a revoked seed alive by citing its previous iteration.
  for (const key of dirty) {
    proven.delete(key)
    for (const user of users.get(key) ?? []) dirty.add(user)
  }
  const ready: Key[] = []
  for (const key of dirty) {
    const inputs = rules.get(key)
    if (inputs && receiverRuleHolds(inputs, proven)) ready.push(key)
  }
  for (const key of ready) {
    if (proven.has(key)) continue
    proven.add(key)
    for (const user of users.get(key) ?? []) {
      if (!proven.has(user) && receiverRuleHolds(rules.get(user)!, proven)) ready.push(user)
    }
  }
}

export const propagateIgnoredReceivers = (
  seeds: Set<IrValueId>,
  operations: readonly IrOperation[],
  placements: ReadonlyMap<DeclarationId, BindingPlacement>,
  conversions: Pick<ConversionCensus, 'nodeById'> | undefined
): void => {
  const previous = solutions.get(placements)
  const bindings = new Map<DeclarationId, Binding>()
  const rules: Rules = new Map()
  const writes = new Map<DeclarationId, IrValueId[]>()
  for (const operation of operations) {
    if (operation.kind === 'binding-write') {
      let values = writes.get(operation.declaration)
      if (!values) writes.set(operation.declaration, (values = []))
      values.push(operation.value.value)
    } else if (operation.kind === 'binding-read') {
      const id = operation.declaration
      const storage = placements.get(id)?.storage.kind
      if (storage !== 'local' && storage !== 'region') continue
      let binding = bindings.get(id)
      if (!binding) bindings.set(id, (binding = previous?.bindings.get(id) ?? { declaration: id }))
      rules.set(operation.result.id, [binding])
    } else if (operation.kind === 'phi' && operation.incoming.length) {
      rules.set(
        operation.result.id,
        operation.incoming.map((edge) => edge.value.value)
      )
    } else if (
      operation.kind === 'convert' &&
      nativeCallableLogicalReceiverTransportMatches(
        operation.source.representation,
        operation.result.representation,
        conversions?.nodeById(operation.conversionUse)
      )
    ) {
      rules.set(operation.result.id, [operation.source.value])
    }
  }
  for (const [id, binding] of bindings) {
    const inputs = writes.get(id)
    if (inputs) rules.set(binding, inputs)
  }
  for (const id of seeds) rules.set(id, direct)
  const state: Solution = previous ?? { bindings, rules: new Map(), users: new Map(), proven: new Set() }
  settleReceiverRules(state, rules)
  solutions.set(placements, { bindings, rules, users: state.users, proven: state.proven })
  for (const key of state.proven) if (typeof key === 'string') seeds.add(key)
}
