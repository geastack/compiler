import ts from '#typescript'
import { operationId, semanticResultId, type StructuralTypeId } from '../../../identity/ids.js'
import type { AllocationOperation, BindingOperation, PropertyOperation } from '../../model/operations.js'
import { normalCompletion, pureEffects, type OperandSource } from '../../model/operands.js'
import type { CensusCandidate } from '../census.js'
import type { CandidateContribution } from '../contribution.js'
import type { ProducerContext } from '../producer-context.js'
import { mintOperationId, mintResult, operand } from './mint.js'
import { asBlocked, valueEdgesInto } from './shared.js'
import { citeExpressionResult } from './references.js'

const objectTypeOf = (node: ts.EnumDeclaration, context: ProducerContext): StructuralTypeId | null => {
  const symbol = context.checker.getSymbolAtLocation(node.name)
  return symbol ? context.types.typeOf(context.checker.getTypeOfSymbolAtLocation(symbol, node)) : null
}

const memberKeyOf = (member: ts.EnumMember): string | null => {
  const name = member.name
  if (!ts.isComputedPropertyName(name)) return name.text
  return ts.isStringLiteralLike(name.expression) ? name.expression.text : null
}

const enumObjectSource = (node: ts.EnumDeclaration, context: ProducerContext): OperandSource => ({
  kind: 'result',
  result: semanticResultId(operationId(context.identities.nodeIdOf(node), 'binding', 0), 'value')
})

/** Enums are ordinary native records with a numeric index sidecar for reverse names. */
export const contributeEnumDeclaration = (
  candidate: CensusCandidate,
  node: ts.EnumDeclaration,
  context: ProducerContext
): CandidateContribution => {
  if ((ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Ambient) !== 0) return { kind: 'operations', operations: [], edges: [] }
  const symbol = context.checker.getSymbolAtLocation(node.name)
  const shape = objectTypeOf(node, context)
  if (shape === null) return asBlocked(candidate.id, candidate.family, 'enum object has no checker value symbol', null)
  // Sibling declarations execute in source order. The first allocates
  // the object and later declarations append to the same live value. A
  // namespace merge or a split across scripts has no such ordering proof.
  if (symbol?.declarations?.length !== 1) {
    const first = symbol?.declarations?.[0]
    if (
      !first ||
      !symbol ||
      !ts.isEnumDeclaration(first) ||
      first !== symbol.valueDeclaration ||
      !(ts.isBlock(node.parent) || ts.isSourceFile(node.parent)) ||
      !symbol.declarations?.every(
        (part) =>
          ts.isEnumDeclaration(part) && part.parent === node.parent && !(ts.getCombinedModifierFlags(part) & ts.ModifierFlags.Ambient)
      )
    )
      return asBlocked(candidate.id, candidate.family, 'merged enum declarations require shared conditional object initialization', null)
    if (node !== first) {
      const id = mintOperationId(context.ordinals, candidate.id, 'binding')
      const read: BindingOperation = {
        id,
        family: 'binding',
        action: 'read',
        declaration: context.identities.declarationIdOf(first),
        mutable: true,
        temporalDeadZone: false,
        caller: candidate.caller,
        operands: [],
        results: [mintResult(id, 'value', shape)],
        completion: normalCompletion,
        effects: { ...pureEffects, readsMutableState: true },
        evaluationOrdinal: candidate.evaluationOrdinal
      }
      return { kind: 'operations', operations: [read], edges: [] }
    }
  }
  const allocationId = mintOperationId(context.ordinals, candidate.id, 'allocation')
  const allocation: AllocationOperation = {
    id: allocationId,
    family: 'allocation',
    allocated: 'object-literal',
    shape,
    callable: null,
    caller: candidate.caller,
    operands: [],
    results: [mintResult(allocationId, 'value', shape)],
    completion: normalCompletion,
    effects: { ...pureEffects, allocates: true },
    evaluationOrdinal: candidate.evaluationOrdinal
  }
  const id = mintOperationId(context.ordinals, candidate.id, 'binding')
  const operands = [operand('initializer', 0, { kind: 'result', result: allocation.results[0]!.id }, shape)]
  const binding: BindingOperation = {
    id,
    family: 'binding',
    action: 'initialize',
    declaration: context.identities.declarationIdOf(node),
    mutable: true,
    temporalDeadZone: false,
    caller: candidate.caller,
    operands,
    results: [mintResult(id, 'value', shape)],
    completion: normalCompletion,
    effects: { ...pureEffects, writesMutableState: true },
    evaluationOrdinal: candidate.evaluationOrdinal
  }
  return { kind: 'operations', operations: [allocation, binding], edges: valueEdgesInto(id, operands) }
}

/**
 * The next member may name the value just installed, before any other
 * initialization runs. Retain the evaluated number for both installations:
 * the enum record itself starts empty, so an arbitrary read of it still
 * carries undefined. Restrict reuse to a fresh local enum, a direct chain of
 * aliases and a numeric local load or update. Calls and arbitrary computed
 * initializers could have observed or modified the partially built object.
 */
const precedingNumericValue = (member: ts.EnumMember, context: ProducerContext): ts.Expression | null => {
  const owner = member.parent
  if (!ts.isBlock(owner.parent) || context.checker.getSymbolAtLocation(owner.name)?.declarations?.length !== 1) return null
  let index = owner.members.indexOf(member)
  let expression = member.initializer
  while (index > 0 && expression && ts.isIdentifier(expression)) {
    const previous = owner.members[index - 1]
    if (!previous || context.checker.getSymbolAtLocation(expression)?.valueDeclaration !== previous) return null
    expression = previous.initializer
    index--
  }
  if (index !== 0 || !expression || expression === member.initializer) return null
  const local = ts.isPostfixUnaryExpression(expression) || ts.isPrefixUnaryExpression(expression) ? expression.operand : expression
  if (!ts.isIdentifier(local) || !(context.checker.getTypeAtLocation(local).flags & ts.TypeFlags.NumberLike)) return null
  const declaration = context.checker.getSymbolAtLocation(local)?.valueDeclaration
  if (!declaration || !ts.isVariableDeclaration(declaration) || declaration.parent.parent.parent !== owner.parent) return null
  return expression
}

export const contributeEnumMember = (candidate: CensusCandidate, node: ts.EnumMember, context: ProducerContext): CandidateContribution => {
  const owner = node.parent
  if ((ts.getCombinedModifierFlags(owner) & ts.ModifierFlags.Ambient) !== 0) return { kind: 'operations', operations: [], edges: [] }
  const shape = objectTypeOf(owner, context)
  const key = memberKeyOf(node)
  if (shape === null || key === null)
    return asBlocked(candidate.id, candidate.family, 'enum member requires a resolved object and literal member key', null)
  const constant = context.checker.getConstantValue(node)
  let value: OperandSource
  let valueType: StructuralTypeId
  if (constant !== undefined) {
    const literal = typeof constant === 'number' ? 'number' : 'string'
    value = { kind: 'constant', text: String(constant), literal }
    valueType = context.table.intern({ kind: 'primitive', primitive: literal })
  } else if (node.initializer) {
    const expression = precedingNumericValue(node, context) ?? node.initializer
    const cited = citeExpressionResult(expression, context)
    if (cited.kind === 'unmodelled') return asBlocked(candidate.id, candidate.family, cited.reason, null)
    value = cited.source
    valueType = context.types.typeAt(expression)
  } else {
    return asBlocked(candidate.id, candidate.family, 'enum member has neither a constant value nor an initializer', null)
  }
  const stringType = context.table.intern({ kind: 'primitive', primitive: 'string' })
  const receiver = operand('receiver', 0, enumObjectSource(owner, context), shape)
  const id = mintOperationId(context.ordinals, candidate.id, 'property')
  const operands = [
    receiver,
    operand('key', 0, { kind: 'constant', text: key, literal: 'string' }, stringType),
    operand('value', 0, value, valueType)
  ]
  const forward: PropertyOperation = {
    id,
    family: 'property',
    internalMethod: 'set',
    strict: true,
    keyIsComputed: false,
    descriptor: null,
    caller: candidate.caller,
    operands,
    conversionRoles: [{ role: 'value', ordinal: 0, owner: 'declared-field', type: context.types.typeAt(node.name) }],
    results: [mintResult(id, 'value', valueType)],
    completion: normalCompletion,
    effects: { ...pureEffects, writesMutableState: true },
    evaluationOrdinal: candidate.evaluationOrdinal
  }
  const operations: PropertyOperation[] = [forward]
  const edges = valueEdgesInto(id, operands)
  // Only numeric members have reverse entries. In particular, a string that
  // happens to contain digits must never overwrite a forward property.
  if (typeof constant !== 'string') {
    const reverseId = mintOperationId(context.ordinals, candidate.id, 'property')
    const reverseOperands = [
      receiver,
      operand('key', 0, value, valueType),
      operand('value', 0, { kind: 'constant', text: key, literal: 'string' }, stringType)
    ]
    operations.push({
      ...forward,
      id: reverseId,
      keyIsComputed: true,
      operands: reverseOperands,
      conversionRoles: [{ role: 'value', ordinal: 0, owner: 'declared-field', type: stringType }],
      results: [mintResult(reverseId, 'value', stringType)]
    })
    edges.push(...valueEdgesInto(reverseId, reverseOperands), { kind: 'evaluation', from: id, to: reverseId })
  }
  return { kind: 'operations', operations, edges }
}

/** A bare member in an enum initializer reads the same property as E.member. */
export const enumMemberReference = (
  candidate: CensusCandidate,
  member: ts.EnumMember,
  valueType: StructuralTypeId,
  context: ProducerContext
): CandidateContribution => {
  const shape = objectTypeOf(member.parent, context)
  const key = memberKeyOf(member)
  const owner = context.checker.getSymbolAtLocation(member.parent.name)?.valueDeclaration
  if (shape === null || key === null || !owner || !ts.isEnumDeclaration(owner))
    return asBlocked(candidate.id, candidate.family, 'enum member reference has no resolved object or literal key', null)
  const stringType = context.table.intern({ kind: 'primitive', primitive: 'string' })
  const readId = mintOperationId(context.ordinals, candidate.id, 'binding')
  const receiverId = mintOperationId(context.ordinals, candidate.id, 'binding')
  const receiver: BindingOperation = {
    id: receiverId,
    family: 'binding',
    action: 'read',
    declaration: context.identities.declarationIdOf(owner),
    mutable: true,
    temporalDeadZone: false,
    caller: candidate.caller,
    operands: [],
    results: [mintResult(receiverId, 'value', shape)],
    completion: normalCompletion,
    effects: { ...pureEffects, readsMutableState: true },
    evaluationOrdinal: candidate.evaluationOrdinal
  }
  const operands = [
    operand('receiver', 0, { kind: 'result', result: receiver.results[0]!.id }, shape),
    operand('key', 0, { kind: 'constant', text: key, literal: 'string' }, stringType)
  ]
  const read: PropertyOperation = {
    id: readId,
    family: 'property',
    internalMethod: 'get',
    strict: true,
    keyIsComputed: false,
    descriptor: null,
    caller: candidate.caller,
    operands,
    results: [mintResult(readId, 'value', valueType)],
    completion: normalCompletion,
    effects: { ...pureEffects, readsMutableState: true },
    evaluationOrdinal: candidate.evaluationOrdinal
  }
  return { kind: 'operations', operations: [receiver, read], edges: valueEdgesInto(readId, operands) }
}
