import type { StructuralTypeId } from '../identity/ids.js'
import type { SemanticGraph } from '../semantics/model/graph.js'
import { operandOf } from '../semantics/model/operands.js'

/** Positional record layouts cannot supply an Array iterator method.
 * The callback sees the union of the positions, as for an open tuple. */
export const iteratedTuplesOf = (graph: SemanticGraph): ReadonlySet<StructuralTypeId> => {
  const ids = new Set<StructuralTypeId>()
  for (const operation of graph.operations.values()) {
    if (operation.family !== 'invocation' || !operation.tupleArrayIteration) continue
    const id = operandOf(operation, 'receiver', 0)?.type
    if (id) ids.add(id)
  }
  return ids
}

/**
 * An optional field initialized from an optional array of instances can
 * keep the caller's slots instead of manufacturing an array of structural
 * records. This is a storage selection, not permission to convert a value.
 * All producers and stores must still enter that exact representation.
 * A conflicting initializer or a separate populated literal vetoes it.
 */
export const arrayFieldStorageOf = (graph: SemanticGraph): ReadonlyMap<StructuralTypeId, StructuralTypeId> => {
  const choices = new Map<StructuralTypeId, StructuralTypeId>()
  const conflicts = new Set<StructuralTypeId>()
  const instanceArrays = new Set<StructuralTypeId>()
  // An interface parameter may be retained by the callee. A class-backed
  // array field cannot then use a temporary reader: aliases must still see
  // element replacements and mutations. Select the concrete storage only
  // for matching data fields. This changes no conversion rules: all writes,
  // including those through other aliases, must certify against those slots.
  const instanceFields = (source: StructuralTypeId, target: StructuralTypeId): void => {
    const declared = graph.structuralTypes.get(target)?.shape
    if (declared?.kind !== 'declared' || !declared.body) return
    const actual = graph.structuralTypes.get(source)?.shape
    if (actual?.kind !== 'class-instance' || !actual.body) return
    const view = graph.structuralTypes.get(declared.body)?.shape
    const stored = graph.structuralTypes.get(actual.body)?.shape
    if (view?.kind !== 'object' || stored?.kind !== 'object') return
    for (const field of view.members) {
      if (field.optional || field.accessor || field.key.kind !== 'string') continue
      const array = graph.structuralTypes.get(field.type)?.shape
      if (array?.kind !== 'array' || array.extension.length) continue
      const element = graph.structuralTypes.get(array.element)?.shape
      if (element?.kind !== 'declared' || !element.body) continue
      const contract = graph.structuralTypes.get(element.body)?.shape
      if (contract?.kind !== 'object' || !contract.members.length || contract.index.length || contract.membersDropped) continue
      const key = field.key.value
      const member = stored.members.find((m) => m.key.kind === 'string' && m.key.value === key)
      const slots = member && graph.structuralTypes.get(member.type)?.shape
      const instance = slots?.kind === 'array' && graph.structuralTypes.get(slots.element)?.shape
      if (
        !member ||
        member.optional ||
        member.accessor ||
        slots?.kind !== 'array' ||
        slots.extension.length ||
        !instance ||
        instance.kind !== 'class-instance' ||
        !instance.body ||
        (choices.has(field.type) && choices.get(field.type) !== slots.element)
      ) {
        conflicts.add(field.type)
        continue
      }
      const body = graph.structuralTypes.get(instance.body)?.shape
      if (
        body?.kind !== 'object' ||
        !contract.members.every((m) => {
          if (m.optional || m.accessor || m.key.kind !== 'string') return false
          const name = m.key.value
          return body.members.some(
            (p) => p.key.kind === 'string' && p.key.value === name && !p.optional && !p.accessor && p.type === m.type
          )
        })
      ) {
        conflicts.add(field.type)
        continue
      }
      choices.set(field.type, slots.element)
      instanceArrays.add(field.type)
    }
  }
  const optionalArray = (id: StructuralTypeId) => {
    const shape = graph.structuralTypes.get(id)?.shape
    if (shape?.kind !== 'union' || shape.members.length !== 2) return null
    const present = shape.members.filter((member) => {
      const arm = graph.structuralTypes.get(member)?.shape
      return arm?.kind !== 'primitive' || arm.primitive !== 'undefined'
    })
    if (present.length !== 1 || !present[0]) return null
    const array = graph.structuralTypes.get(present[0])?.shape
    return array?.kind === 'array' && !array.extension.length ? { id: present[0], element: array.element } : null
  }
  for (const operation of graph.operations.values()) {
    if (operation.family === 'invocation') {
      // When a method accepts a readonly interface array and the only
      // concrete input is a richer record array, keep those native slots.
      // Unlike a projected reader, a callee can then retain the entire
      // array. Each indexed write must satisfy the full stored layout.
      for (const operand of operation.operands) {
        if (operand.role !== 'argument') continue
        const role = operation.conversionRoles?.find(
          (r) => r.role === 'argument' && r.ordinal === operand.ordinal && r.owner === 'parameter-slot'
        )
        if (!role || role.type === operand.type) continue
        instanceFields(operand.type, role.type)
        if (!operand.readonlyArrayFieldInput) continue
        const from = graph.structuralTypes.get(operand.type)?.shape
        const to = graph.structuralTypes.get(role.type)?.shape
        if (from?.kind !== 'array' || to?.kind !== 'array' || from.extension.length || to.extension.length) continue
        const stored = graph.structuralTypes.get(from.element)?.shape
        const declared = graph.structuralTypes.get(to.element)?.shape
        if (stored?.kind !== 'object' || declared?.kind !== 'declared' || !declared.body) continue
        const view = graph.structuralTypes.get(declared.body)?.shape
        if (
          view?.kind !== 'object' ||
          view.members.length === 0 ||
          stored.members.length <= view.members.length ||
          !view.members.every((m) => !m.optional && !m.accessor && graph.structuralTypes.get(m.type)?.shape.kind === 'class-instance')
        )
          continue
        if (choices.has(role.type) && choices.get(role.type) !== from.element) conflicts.add(role.type)
        else choices.set(role.type, from.element)
      }
    }
    if (operation.family === 'allocation' && operation.operands.length) for (const result of operation.results) conflicts.add(result.type)
    if (operation.family !== 'property' || operation.internalMethod !== 'define-own-property') continue
    const role = operation.conversionRoles?.find((entry) => entry.role === 'value' && entry.owner === 'declared-field')
    if (!role) continue
    const target = optionalArray(role.type)
    if (!target || graph.structuralTypes.get(target.element)?.shape.kind !== 'object') continue
    const value = operandOf(operation, 'value', 0)
    const source = value && optionalArray(value.type)
    if (
      !source ||
      graph.structuralTypes.get(source.element)?.shape.kind !== 'class-instance' ||
      (choices.has(target.id) && choices.get(target.id) !== source.element)
    ) {
      conflicts.add(target.id)
      continue
    }
    choices.set(target.id, source.element)
  }
  // A structurally valid record written through the public array need not
  // originate from an instance. A checked class-origin conversion is not
  // a total writer for it. Restrict this selection to reads of the slots;
  // writing through a retrieved instance is still a live field operation.
  if (instanceArrays.size > 0) {
    for (const operation of graph.operations.values()) {
      for (const operand of operation.operands) {
        if (!instanceArrays.has(operand.type)) continue
        if (operation.family === 'property' && operation.internalMethod === 'get' && operand.role === 'receiver') continue
        conflicts.add(operand.type)
      }
    }
  }
  for (const key of conflicts) choices.delete(key)
  return choices
}
