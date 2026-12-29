import ts from '#typescript'
import { operationId, regionId, semanticResultId } from '../../../identity/ids.js'
import type { SemanticEdge } from '../../model/edges.js'
import type { SemanticResultId, StructuralTypeId } from '../../../identity/ids.js'
import type { BindingOperation, DestructuringOperation, PropertyOperation } from '../../model/operations.js'
import { normalCompletion, throwingCompletion, pureEffects, type OperandSource } from '../../model/operands.js'
import {
  arrayAssignmentTargetOf,
  arrayAssignmentSource,
  objectAssignmentDefault,
  objectAssignmentSource,
  type ObjectAssignmentElement
} from '../assignment-patterns.js'
import type { CensusCandidate } from '../census.js'
import type { CandidateContribution } from '../contribution.js'
import { memberTypeOf } from '../derived-expression-type.js'
import type { ProducerContext } from '../producer-context.js'
import { bindingKindOf } from './binding-kind.js'
import { unwrapErasedExpression } from './erasure.js'
import { mintOperationId, mintResult, operand } from './mint.js'
import { citeExpressionResult } from './references.js'
import { asBlocked, isStrictContext, valueEdgesInto } from './shared.js'

interface ObjectAssignmentSource {
  readonly source: OperandSource
  readonly structuralType: StructuralTypeId
  readonly rawType: ts.Type
}

/**
 * This object pattern's own source, in whichever of the two shapes it
 * takes: an ordinary `=` right-hand side (`objectAssignmentSource`), or a
 * for-of LOOP-HEAD pattern (`for ({ x, y } of points)`), which has no `=` at
 * all -- ECMA-262 assigns it from the loop's own IteratorStep, cited by the
 * SAME fixed ordinal `producers/destructuring.ts`'s `arrayAssignmentSourceInfo`
 * already cites for the array-literal sibling of this identical shape
 * (`mintIteratorSteps` reserves `next` at ordinal 2 for exactly this). The
 * loop's own ITERABLE states the per-iteration element -- never the pattern
 * node's own checker type, which for a literal written as an assignment
 * target is a contextually-typed shape matching the TARGET, not the source,
 * the same trap that function's header documents at length.
 *
 * A nested pattern reads the outer element's existing extraction. Only the
 * source type is recovered here; no second property read is scheduled.
 */
const objectAssignmentSourceOf = (context: ProducerContext, pattern: ts.ObjectLiteralExpression): ObjectAssignmentSource | null => {
  const direct = objectAssignmentSource(pattern)
  if (direct) {
    const cited = citeExpressionResult(direct, context)
    if (cited.kind === 'unmodelled') return null
    return {
      source: cited.source,
      structuralType: context.types.typeAt(direct),
      rawType: context.checker.getNonNullableType(context.types.rawTypeAt(direct))
    }
  }
  const parent = pattern.parent
  if (ts.isPropertyAssignment(parent)) return nestedObjectAssignmentSource(context, parent)
  const nested = arrayAssignmentTargetOf(pattern)
  if (nested && !nested.defaulted) {
    const source = arrayAssignmentSource(nested.pattern)
    const outer = ts.isPropertyAssignment(nested.pattern.parent) ? nestedObjectAssignmentSource(context, nested.pattern.parent) : null
    const rawBase = source ? context.types.rawTypeAt(source) : outer?.rawType
    const baseType = source ? context.types.typeAt(source) : outer?.structuralType
    if (!rawBase || !baseType) return null
    const base = context.checker.getNonNullableType(rawBase)
    const raw =
      base.flags & ts.TypeFlags.Any
        ? base
        : context.checker.isTupleType(base)
          ? context.checker.getTypeArguments(base as ts.TupleTypeReference)[nested.position]
          : context.checker.getIndexTypeOfType(base, ts.IndexKind.Number)
    if (!raw) return null
    // A runtime array can run out before this position. Match the outer
    // step's carrier, including absence, until RequireObjectCoercible runs.
    const shape = context.table.get(baseType).shape
    const structuralType =
      shape.kind === 'array'
        ? context.table.intern({ kind: 'union', members: [shape.element, context.types.typeOf(context.checker.getUndefinedType())] })
        : context.types.typeOf(raw)
    return {
      source: { kind: 'result', result: semanticResultId(operationId(context.identities.nodeIdOf(pattern), 'destructuring', 0), 'value') },
      structuralType,
      rawType: raw
    }
  }
  if (!ts.isForOfStatement(parent) || parent.initializer !== pattern) return null
  const id = operationId(context.identities.nodeIdOf(parent), 'protocol', 2)
  const iterableRaw = context.checker.getNonNullableType(context.types.rawTypeAt(parent.expression))
  const elementRaw = context.checker.getIndexTypeOfType(iterableRaw, ts.IndexKind.Number)
  if (!elementRaw) return null
  const nonNullElement = context.checker.getNonNullableType(elementRaw)
  return {
    source: { kind: 'result', result: semanticResultId(id, 'value') },
    structuralType: context.types.typeOf(elementRaw),
    rawType: nonNullElement
  }
}

export const nestedObjectAssignmentSource = (context: ProducerContext, parent: ts.PropertyAssignment): ObjectAssignmentSource | null => {
  if (!ts.isObjectLiteralExpression(parent.parent)) return null
  const outer = objectAssignmentSourceOf(context, parent.parent)
  const key = staticPropertyName(parent.name)
  if (!outer || key === null) return null
  const raw =
    outer.rawType.flags & ts.TypeFlags.Any
      ? outer.rawType
      : (memberTypeOf(context.checker, outer.rawType, key, parent) ??
        context.checker.getIndexTypeOfType(outer.rawType, ts.IndexKind.String))
  if (!raw) return null
  return {
    source: { kind: 'result', result: semanticResultId(operationId(context.identities.nodeIdOf(parent), 'destructuring', 0), 'value') },
    structuralType: context.types.typeOf(raw),
    rawType: raw
  }
}

/** Assignment patterns use the same reads and writes as ordinary expressions. */
export const contributeObjectAssignmentSource = (
  context: ProducerContext,
  candidate: CensusCandidate,
  node: ts.ObjectLiteralExpression
): CandidateContribution => {
  if (
    node.properties.some(
      (property) => !ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property) && !ts.isSpreadAssignment(property)
    )
  ) {
    return asBlocked(candidate.id, 'destructuring', 'unsupported object assignment member', null)
  }
  const info = objectAssignmentSourceOf(context, node)
  if (!info) return asBlocked(candidate.id, 'destructuring', 'nested object assignment sources are not yet modelled', null)
  const id = mintOperationId(context.ordinals, candidate.id, 'destructuring')
  const op: DestructuringOperation = {
    id,
    family: 'destructuring',
    form: 'object-source',
    caller: candidate.caller,
    evaluationOrdinal: candidate.evaluationOrdinal,
    operands: [operand('base', 0, info.source, info.structuralType)],
    results: [mintResult(id, 'value', info.structuralType)],
    completion: throwingCompletion,
    effects: pureEffects
  }
  return { kind: 'operations', operations: [op], edges: valueEdgesInto(id, op.operands) }
}

const staticPropertyName = (name: ts.PropertyName): string | null =>
  ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name) ? name.text : null

export const contributeObjectAssignmentElement = (
  context: ProducerContext,
  candidate: CensusCandidate,
  node: ObjectAssignmentElement,
  contributeDefault: (
    candidate: CensusCandidate,
    source: ts.Node,
    extracted: SemanticResultId,
    type: StructuralTypeId,
    initializer: ts.Expression,
    fallback: StructuralTypeId
  ) => (DestructuringOperation & { readonly edges: readonly SemanticEdge[] }) | { readonly blocked: string }
): CandidateContribution => {
  const refuse = (reason: string): CandidateContribution => asBlocked(candidate.id, 'destructuring', reason, null)
  const pattern = node.parent
  if (!ts.isObjectLiteralExpression(pattern)) return refuse('object assignment element has no object pattern')
  const info = objectAssignmentSourceOf(context, pattern)
  if (!info) return refuse('nested object assignment sources are not yet modelled')
  const initializer = objectAssignmentDefault(node)
  const target = unwrapErasedExpression(
    initializer && ts.isPropertyAssignment(node) && ts.isBinaryExpression(node.initializer)
      ? node.initializer.left
      : ts.isPropertyAssignment(node)
        ? node.initializer
        : node.name
  )
  const key = staticPropertyName(node.name)
  const computed = ts.isComputedPropertyName(node.name) ? node.name.expression : null
  const cited = computed ? citeExpressionResult(computed, context) : null
  if (cited?.kind === 'unmodelled') return refuse(cited.reason)
  const keys = computed && context.computedKeyTextsOf?.(computed)
  const computedKeyText = keys?.length === 1 ? keys[0] : undefined
  if (key === null && computedKeyText === undefined && (!computed || !(context.types.rawTypeAt(computed).flags & ts.TypeFlags.StringLike)))
    return refuse('unsupported object assignment source key')
  const stringType = context.table.intern({ kind: 'primitive', primitive: 'string' })
  const sourceType = info.structuralType
  const rawSource = info.rawType
  const rawMember =
    (key !== null ? memberTypeOf(context.checker, rawSource, key, node) : undefined) ??
    context.checker.getIndexTypeOfType(rawSource, ts.IndexKind.String)
  // The extracted property's type belongs to the source, not to the target
  // slot. A real conversion between those two is audited at the store.
  // A member the source DECLARES but the checker types `any` -- a JavaScript
  // field assigned from an unannotated parameter -- is unusable evidence to
  // `memberTypeOf`, never an absent one: reading it as `undefined` made the
  // store's value a dead `unreachableValue` that threw on the first run.
  // It reads as the dynamic value it is, and the store converts it.
  const declared =
    (rawSource.flags & ts.TypeFlags.Any) !== 0 || (key !== null && context.checker.getPropertyOfType(rawSource, key) !== undefined)
  if (key === null && !rawMember && !declared) return refuse('computed source key requires an index signature')
  const rawRead = rawMember ?? (declared ? context.checker.getAnyType() : context.checker.getUndefinedType())
  const optional = key === null ? undefined : context.checker.getPropertyOfType(rawSource, key)?.flags
  const readType =
    initializer && (key === null || rawRead.flags & ts.TypeFlags.Undefined || (optional && optional & ts.SymbolFlags.Optional))
      ? context.checker.getNullableType(
          rawRead.flags & ts.TypeFlags.Undefined ? context.types.rawTypeAt(initializer) : rawRead,
          ts.TypeFlags.Undefined
        )
      : rawRead
  const extractedType = context.types.typeOf(context.types.dictionaryAssignmentReadAt(node) ?? readType)
  const sourceResult = semanticResultId(
    operationId(context.identities.nodeIdOf(pattern), 'destructuring', arrayAssignmentTargetOf(pattern) ? 1 : 0),
    'value'
  )
  const getId = mintOperationId(context.ordinals, candidate.id, 'destructuring')
  const get: DestructuringOperation = {
    id: getId,
    family: 'destructuring',
    form: 'object-pattern',
    ...(computedKeyText !== undefined ? { computedKeyText } : {}),
    caller: candidate.caller,
    evaluationOrdinal: candidate.evaluationOrdinal,
    operands: [
      operand('base', 0, { kind: 'result', result: sourceResult }, sourceType),
      operand(
        'key',
        0,
        cited ? cited.source : { kind: 'constant', text: key!, literal: 'string' },
        computed ? context.types.typeAt(computed) : stringType
      )
    ],
    results: [mintResult(getId, 'value', extractedType)],
    completion: throwingCompletion,
    effects: { readsMutableState: true, writesMutableState: false, allocates: false, callsUserCode: true }
  }
  const reads: DestructuringOperation[] = [get]
  const edges: SemanticEdge[] = [...valueEdgesInto(getId, get.operands)]
  if (!initializer && (ts.isObjectLiteralExpression(target) || ts.isArrayLiteralExpression(target)))
    return { kind: 'operations', operations: reads, edges }
  if (!ts.isIdentifier(target) && !ts.isPropertyAccessExpression(target) && !ts.isElementAccessExpression(target))
    return refuse('unsupported object assignment target')
  let valueType = extractedType
  if (initializer) {
    valueType = rawRead.flags & ts.TypeFlags.Undefined ? context.types.typeAt(initializer) : context.types.typeAt(target)
    const fallback = contributeDefault(
      candidate,
      node,
      semanticResultId(getId, 'value'),
      valueType,
      initializer,
      context.types.typeAt(initializer)
    )
    if ('blocked' in fallback) return refuse(fallback.blocked)
    reads.push(fallback)
    edges.push(...fallback.edges, { kind: 'evaluation', from: getId, to: fallback.id })
  }
  return contributeObjectWrite(context, candidate, node, target, valueType, reads, edges)
}

export const contributeObjectAssignmentRest = (
  context: ProducerContext,
  candidate: CensusCandidate,
  node: ts.SpreadAssignment
): CandidateContribution => {
  const refuse = (reason: string) => asBlocked(candidate.id, 'destructuring', reason, null)
  const pattern = node.parent
  const target = unwrapErasedExpression(node.expression)
  if (
    !ts.isObjectLiteralExpression(pattern) ||
    (!ts.isIdentifier(target) && !ts.isPropertyAccessExpression(target) && !ts.isElementAccessExpression(target))
  )
    return refuse('unsupported object rest assignment target')
  const info = objectAssignmentSourceOf(context, pattern)
  if (!info) return refuse('no rest assignment source')
  const sourceResult = semanticResultId(
    operationId(context.identities.nodeIdOf(pattern), 'destructuring', arrayAssignmentTargetOf(pattern) ? 1 : 0),
    'value'
  )
  const stringType = context.table.intern({ kind: 'primitive', primitive: 'string' })
  const operands = [operand('base', 0, { kind: 'result', result: sourceResult }, info.structuralType)]
  const excluded = new Set<string>()
  for (const property of pattern.properties) {
    if (property === node) break
    const name = property.name && staticPropertyName(property.name)
    if (name === null || name === undefined) return refuse('computed object assignment rest exclusion')
    excluded.add(name)
    operands.push(operand('excluded-key', operands.length - 1, { kind: 'constant', literal: 'string', text: name }, stringType))
  }
  const id = mintOperationId(context.ordinals, candidate.id, 'destructuring')
  const type = context.types.typeAt(target)
  // A narrower destination cannot dictate which keys CopyDataProperties
  // copies. The closed-record lowering reads exactly its result fields.
  const destination = context.table.get(type).shape
  if (destination.kind === 'object' && !destination.index.length) {
    const source = context.table.get(info.structuralType).shape
    if (source.kind !== 'object' || source.membersDropped || source.index.length)
      return refuse('object rest assignment requires a closed source for a closed destination')
    const copied = new Set<string>()
    for (const member of source.members) {
      if (member.key.kind === 'symbol') return refuse('symbol in closed object rest assignment')
      if (!excluded.has(String(member.key.value))) copied.add(String(member.key.value))
    }
    if (
      destination.members.length !== copied.size ||
      destination.members.some(({ key }) => key.kind === 'symbol' || !copied.has(String(key.value)))
    )
      return refuse('object rest assignment destination does not describe the copied keys')
  }
  const rest: DestructuringOperation = {
    id,
    family: 'destructuring',
    form: 'rest-element',
    caller: candidate.caller,
    evaluationOrdinal: candidate.evaluationOrdinal,
    operands,
    results: [mintResult(id, 'value', type)],
    completion: throwingCompletion,
    effects: { readsMutableState: true, writesMutableState: false, allocates: true, callsUserCode: true }
  }
  return contributeObjectWrite(context, candidate, node, target, type, [rest], valueEdgesInto(id, operands))
}

const contributeObjectWrite = (
  context: ProducerContext,
  candidate: CensusCandidate,
  node: ObjectAssignmentElement | ts.SpreadAssignment,
  target: ts.Identifier | ts.PropertyAccessExpression | ts.ElementAccessExpression,
  valueType: StructuralTypeId,
  reads: DestructuringOperation[],
  edges: SemanticEdge[]
): CandidateContribution => {
  const refuse = (reason: string) => asBlocked(candidate.id, 'destructuring', reason, null)
  const pattern = node.parent
  if (!ts.isObjectLiteralExpression(pattern)) return refuse('missing object assignment pattern')
  const resultId = reads[reads.length - 1]!.id
  const stringType = context.table.intern({ kind: 'primitive', primitive: 'string' })
  const value: OperandSource = { kind: 'result', result: semanticResultId(resultId, 'value') }
  let write: BindingOperation | PropertyOperation
  if (ts.isIdentifier(target)) {
    // Shorthand keys have their own symbol. The value symbol names the cell.
    const symbol = ts.isShorthandPropertyAssignment(node)
      ? context.checker.getShorthandAssignmentValueSymbol(node)
      : context.checker.getSymbolAtLocation(target)
    const declaration = symbol ? context.identities.symbolDeclarationId(symbol) : null
    const declarationNode = symbol ? context.identities.declarationOfSymbol(symbol) : null
    if (!declaration || !declarationNode) return refuse('object assignment target has no declared binding cell')
    const id = mintOperationId(context.ordinals, candidate.id, 'binding')
    const targetType = context.types.typeAt(target)
    write = {
      id,
      family: 'binding',
      action: 'write',
      declaration,
      ...bindingKindOf(declarationNode),
      ...(context.commonJsBindings.has(declaration)
        ? {
            commonJs: {
              global: context.commonJsBindings.get(declaration) as 'require' | 'exports' | 'module',
              owner: regionId(context.identities.nodeIdOf(target.getSourceFile()), 'module-body')
            }
          }
        : {}),
      caller: candidate.caller,
      evaluationOrdinal: candidate.evaluationOrdinal,
      operands: [operand('value', 0, value, targetType)],
      results: [mintResult(id, 'value', targetType)],
      completion: normalCompletion,
      effects: { ...pureEffects, writesMutableState: true }
    }
  } else {
    const receiver = citeExpressionResult(target.expression, context)
    if (receiver.kind === 'unmodelled') return refuse(receiver.reason)
    const targetKey = ts.isPropertyAccessExpression(target)
      ? target.name.text
      : ts.isStringLiteralLike(target.argumentExpression) || ts.isNumericLiteral(target.argumentExpression)
        ? target.argumentExpression.text
        : null
    if (targetKey === null) return refuse('computed object assignment target keys are not yet modelled')
    const id = mintOperationId(context.ordinals, candidate.id, 'property')
    const receiverType = context.types.typeAt(target.expression)
    write = {
      id,
      family: 'property',
      internalMethod: 'set',
      strict: isStrictContext(target, context.buildIsStrict),
      keyIsComputed: false,
      descriptor: null,
      caller: candidate.caller,
      evaluationOrdinal: candidate.evaluationOrdinal,
      operands: [
        operand('receiver', 0, receiver.source, receiverType, { kind: 'provenance' }),
        operand('key', 0, { kind: 'constant', text: targetKey, literal: 'string' }, stringType),
        operand('value', 0, value, valueType)
      ],
      results: [mintResult(id, 'value', receiverType)],
      completion: throwingCompletion,
      effects: { readsMutableState: false, writesMutableState: true, allocates: false, callsUserCode: true }
    }
  }
  edges.push(...valueEdgesInto(write.id, write.operands), { kind: 'evaluation', from: resultId, to: write.id })
  // The write orders BEFORE the enclosing `=` expression's own value -- real
  // only when this pattern IS the left side of one (`({ a } = src)` reads as
  // the whole expression producing `src`, so every write must precede that).
  // A for-of LOOP-HEAD pattern has no such enclosing expression at all: the
  // pattern is the loop's own initializer, and citing a nonexistent
  // `computation` operation at the loop statement's node id pointed this
  // edge at whatever real operation happens to share that identity instead
  // -- silently, and only visible as an unrelated evaluation-graph cycle at
  // lowering.
  const assignmentSource = objectAssignmentSource(pattern)
  if (assignmentSource) {
    edges.push({ kind: 'evaluation', from: write.id, to: operationId(context.identities.nodeIdOf(pattern.parent), 'computation', 0) })
  }
  return { kind: 'operations', operations: [...reads, write], edges }
}
