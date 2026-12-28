import type ts from 'typescript'
import type { StructuralTypeId } from '../../../identity/ids.js'
import type { StructuralTypeTable } from '../../model/structural-type-table.js'
import { structuralDisagreementsEnabled, structuralFormAuditEnabled } from '../structural-rules.js'

// One producer set serves one specialization after the host facts have
// settled. A reference and its consumer can ask about the very same node.
// Keep recursive mapper walks and lookups through other views independent.
export const producerTypeAt = <Node extends ts.Node, Answer extends StructuralTypeId | null>(
  resolve: (node: Node) => Answer,
  table: StructuralTypeTable
): ((node: Node) => Answer) => {
  if (structuralDisagreementsEnabled() || structuralFormAuditEnabled()) return resolve
  const answers = new WeakMap<Node, Answer>()
  return (node) => {
    const known = answers.get(node)
    if (known != null && table.reusable(known)) return known
    const type = resolve(node)
    if (type !== null && !table.isOpen(type) && table.reusable(type)) answers.set(node, type)
    return type
  }
}
