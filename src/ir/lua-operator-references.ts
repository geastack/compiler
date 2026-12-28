import type { IrValueId } from '../identity/ids.js'
import { allOperationsOf, type IrBody } from './model.js'
import { operandsOfIrOperation } from './queries.js'

// An extension's interface member exists only to select the operator. Even
// its overloaded signatures have no stored Function to fetch or adapt.
// Demand a direct reference and prove that every use consumes it as syntax.
const references = new WeakMap<IrBody, ReadonlySet<IrValueId>>()
export function luaOperatorReferences(body: IrBody): ReadonlySet<IrValueId> {
  const known = references.get(body)
  if (known) return known
  const selected = new Set<IrValueId>()
  for (const block of body.blocks.values())
    for (const op of block.operations)
      if ((op.kind === 'call' && op.luaOperator) || (op.kind === 'construct' && op.luaTableNew)) selected.add(op.callee.value)
  if (selected.size) {
    const definitions = new Set<IrValueId>()
    for (const block of body.blocks.values())
      for (const op of allOperationsOf(block)) {
        if ((op.kind === 'get' || op.kind === 'binding-read' || op.kind === 'unresolvable-reference') && selected.has(op.result.id))
          definitions.add(op.result.id)
        for (const arg of operandsOfIrOperation(op))
          if (
            selected.has(arg.value) &&
            !(op.kind === 'call' && op.luaOperator && op.callee === arg) &&
            !(op.kind === 'construct' && op.luaTableNew && (op.callee === arg || op.newTarget === arg))
          )
            selected.delete(arg.value)
      }
    for (const id of selected) if (!definitions.has(id)) selected.delete(id)
  }
  references.set(body, selected)
  return selected
}
