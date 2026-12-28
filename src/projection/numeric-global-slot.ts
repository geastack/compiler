import { coercionTargetOf } from '../conversion/nodes.js'
import { operandOf } from '../semantics/model/operands.js'
import type { DeclarationId } from '../identity/ids.js'
import type { SlotHook } from './slots.js'

// The standard library types isNaN and isFinite as taking numbers.
// Their actual argument slot performs ToNumber. Number's predicates and
// local functions with the same spelling retain their own signatures.
export function numericGlobalSlot(standard: ReadonlySet<DeclarationId>): SlotHook {
  return ({ input }, op, arg) => {
    if (op.family !== 'invocation' || op.internalMethod !== 'call' || arg.role !== 'argument' || arg.ordinal !== 0) return null
    const callee = operandOf(op, 'callee')
    if (callee?.source.kind !== 'result') return null
    const id = input.graph.results.get(callee.source.result)
    const read = id && input.graph.operations.get(id)
    if (!read || read.family !== 'binding' || read.action !== 'read' || !standard.has(read.declaration)) return null
    const host = input.placements.get(read.declaration)?.storage
    if (host?.kind !== 'host-function' || !['isFinite', 'isNaN'].includes(host.linkageName)) return null
    return { kind: 'coerce', operation: 'ToNumber', representation: coercionTargetOf('ToNumber') }
  }
}
