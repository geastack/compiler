import type { StructuralTypeId } from '../../../identity/ids.js'
import type { SemanticOperand } from '../../model/operands.js'
import type { ProducerContext } from '../producer-context.js'

export const containsArrayOperandArm = (context: ProducerContext, id: StructuralTypeId): boolean => {
  if (!context.table.reusable(id) || context.table.isOpen(id)) return false
  const shape = context.table.get(id).shape
  return shape.kind === 'array' || (shape.kind === 'union' && shape.members.some((member) => containsArrayOperandArm(context, member)))
}

/** Project only existing leaves at a source-proved text conversion use. */
export const projectTextOperand = (
  context: ProducerContext,
  operand: SemanticOperand,
  guard: NonNullable<SemanticOperand['guardedTextOperand']>
): SemanticOperand => {
  const project = (id: StructuralTypeId): StructuralTypeId | null => {
    if (!context.table.reusable(id) || context.table.isOpen(id)) return null
    const shape = context.table.get(id).shape
    if (shape.kind === 'union') {
      const members = shape.members.map(project).filter((member) => member !== null)
      if (members.length === 0) return null
      if (members.length === 1) return members[0]!
      if (members.length === shape.members.length && members.every((member, index) => member === shape.members[index])) return id
      return context.table.intern({ kind: 'union', members })
    }
    if (guard.kind === 'non-array') return shape.kind === 'array' ? null : id
    return (shape.kind === 'primitive' || shape.kind === 'literal') && guard.types.includes(shape.primitive) ? id : null
  }
  const type = project(operand.type)
  return type === null || type === operand.type ? operand : { ...operand, type, guardedTextOperand: guard }
}
