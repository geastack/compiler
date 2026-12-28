import ts from '#typescript'
import { operationId, semanticResultId, type StructuralTypeId } from '../../../identity/ids.js'
import type { StructuralIndexShape } from '../../model/structural-types.js'
import type { NativeOwnAssignment, NativeOwnAssignmentValue, NativeOwnSlot, NativePairedStore } from '../../native-own-assignment.js'
import type { SemanticOperand } from '../../model/operands.js'
import type { ProducerContext } from '../producer-context.js'
import { sourceForValue } from './shared.js'
import { literalConstantOf } from './references.js'
import { freshOrdinaryObjectOf } from '../fresh-ordinary-object.js'

const storedValueOf = (context: ProducerContext, value: ts.Expression | ts.SignatureDeclaration): NativeOwnAssignmentValue | null => {
  // Flow-only constant witnesses may carry a parent or source range for
  // diagnostics. Only nodes in the actual source tree can cite an operation.
  if (!context.identities.hasNodeIdentity(value)) {
    if ((value.flags & ts.NodeFlags.Synthesized) === 0 || !ts.isExpression(value)) return null
    const absence = ts.isVoidExpression(value)
    const constant = absence ? ({ text: 'undefined', literal: 'undefined' } as const) : literalConstantOf(value)
    if (constant === null) return null
    return {
      type: context.table.intern({ kind: 'primitive', primitive: constant.literal }),
      source: { kind: 'constant', ...constant },
      ...(absence ? { absence: true as const } : {})
    }
  }
  if (ts.isExpression(value)) return { type: context.types.typeAt(value), source: sourceForValue(context, value) }
  if ((ts.isFunctionDeclaration(value) || ts.isMethodDeclaration(value)) && value.body)
    return { type: context.types.valueTypeAt(value), source: { kind: 'function', callable: context.identities.functionIdOf(value) } }
  return null
}

export const nativePairedStoreOf = (
  context: ProducerContext,
  access: ts.PropertyAccessExpression | ts.ElementAccessExpression,
  key: string
): NativePairedStore | null => {
  const pairs = context.pairedStoreAt?.(access)
  if (!pairs || pairs.size < 2) return null
  const routes: NativePairedStore['routes'][number][] = []
  for (const [receiver, payloads] of pairs) {
    if (receiver.kind === ts.SyntaxKind.NullKeyword || ts.isVoidExpression(receiver)) continue
    if (!ts.isObjectLiteralExpression(receiver) || !context.identities.hasNodeIdentity(receiver)) return null
    // The projected slot must be the one declared by the literal. A spread
    // or an open computed name can replace that declaration during creation.
    if (
      receiver.properties.some((property) => ts.isSpreadAssignment(property) || (property.name && ts.isComputedPropertyName(property.name)))
    )
      return null
    const members = receiver.properties.filter((property) => {
      const name = property.name
      return name && (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)) && name.text === key
    })
    if (members.length !== 1 || !(ts.isPropertyAssignment(members[0]!) || ts.isShorthandPropertyAssignment(members[0]!))) return null
    const values: NativeOwnAssignmentValue[] = []
    for (const payload of payloads) {
      const actual = storedValueOf(context, payload)
      if (actual === null) return null
      values.push(actual)
    }
    if (values.length === 0) return null
    routes.push({
      receiver: semanticResultId(operationId(context.identities.nodeIdOf(receiver), 'allocation', 0), 'value'),
      values
    })
  }
  return routes.length > 1 ? { key, routes } : null
}

/** Direct reads and writes replay the same source closure as Object.assign. */
export const nativeOwnSlotOf = (
  context: ProducerContext,
  expression: ts.Expression,
  key: string,
  read?: ts.PropertyAccessExpression | ts.ElementAccessExpression,
  requireOrdinaryRead = false
): NativeOwnSlot | null => {
  const source = context.ownSlotAt?.(expression, key, read, requireOrdinaryRead)
  if (!source || source.key !== key) return null
  const roots: NativeOwnSlot['roots'][number][] = []
  for (const root of source.roots) {
    if (!context.identities.hasNodeIdentity(root.root) || root.writes.some((write) => !context.identities.hasNodeIdentity(write)))
      return null
    const literal = ts.isObjectLiteralExpression(root.root)
    if (!literal && !freshOrdinaryObjectOf(context, root.root)) return null
    const values = root.values.map((value) => storedValueOf(context, value))
    if (values.some((value) => value === null)) return null
    roots.push({
      allocation: semanticResultId(operationId(context.identities.nodeIdOf(root.root), literal ? 'allocation' : 'invocation', 0), 'value'),
      values: values.filter((value): value is NativeOwnAssignmentValue => value !== null),
      writers: root.writes.map((write) => operationId(context.identities.nodeIdOf(write), 'property', 0))
    })
  }
  return roots.length === 0
    ? null
    : {
        key,
        roots,
        ...(source.sealedOrdinaryRead ? { sealedOrdinaryRead: true as const } : {}),
        ...(source.sealedOrdinaryWrite ? { sealedOrdinaryWrite: true as const } : {})
      }
}

/** A source's own data keys, read from the structural type its
 * representation is laid out under -- the one key authority both the IR's
 * copy and the session's absence obligation range over. Nullish arms copy
 * nothing; any arm that is not a plain data record (a typed index, an accessor,
 * a symbol key, dropped callable members, a type parameter) bounds no key set.
 */
const representedDataKeysOf = (context: ProducerContext, expression: ts.Expression): readonly string[] | null => {
  const keys = new Set<string>()
  const declaredAnyStringIndex = (index: StructuralIndexShape): boolean => {
    const value = context.table.get(index.value).shape
    return index.key === 'string' && value.kind === 'primitive' && value.primitive === 'any'
  }
  const visit = (id: StructuralTypeId, depth: number): boolean => {
    if (depth > 16) return false
    const shape = context.table.get(id).shape
    switch (shape.kind) {
      case 'primitive':
        // The wrapper objects for non-string scalars have no enumerable own keys.
        return ['null', 'undefined', 'void', 'number', 'boolean', 'bigint', 'symbol'].includes(shape.primitive)
      case 'literal':
        return shape.primitive !== 'string'
      case 'union':
        return shape.members.every((member) => visit(member, depth + 1))
      case 'declared':
      case 'object-anchor':
        return shape.body !== null && visit(shape.body, depth + 1)
      case 'intersection':
        return shape.resolved !== null && visit(shape.resolved, depth + 1)
      case 'object':
        // A string index of declared `any` entries owes no typed storage for
        // any key: each run-time key it holds is copied as the Value it
        // already is (the described source's open, unknown-key write).
        if (shape.index.some((index) => !declaredAnyStringIndex(index)) || shape.membersDropped) return false
        for (const member of shape.members) {
          if (member.accessor !== null || member.key.kind === 'symbol') return false
          keys.add(String(member.key.value))
        }
        return true
      default:
        return false
    }
  }
  return visit(context.types.typeAt(expression), 0) ? [...keys] : null
}

const reportedCopyStages = new WeakMap<ts.CallExpression, Set<string>>()

/** The source session's closed current slot family sizes copied native
 * storage; where no closed family describes a source, its represented data
 * keys (`representedDataKeysOf`) do, and the session publishes only their
 * prototype-absence obligation. The actual argument and allocation citations
 * remain on this fact so final SSA receipts can independently replay their
 * ownership.
 */
export const nativeOwnAssignmentOf = (
  context: ProducerContext,
  node: ts.CallExpression,
  operands: readonly SemanticOperand[]
): NativeOwnAssignment | null => {
  const watched = process.env.GEA_DEBUG_NATIVE_COPY
  const trace = watched && context.identities.nodeIdOf(node).endsWith(`|${watched}`)
  const report = (stage: string, details?: unknown): null => {
    if (trace) {
      let stages = reportedCopyStages.get(node)
      if (!stages) reportedCopyStages.set(node, (stages = new Set()))
      const description = JSON.stringify(details)
      const signature = `${stage} ${description}`
      if (!stages.has(signature)) {
        stages.add(signature)
        console.error('[NATIVE-COPY-SEMANTIC]', context.identities.nodeIdOf(node), stage, description)
      }
    }
    return null
  }
  const source = context.ownAssignmentAt?.(node, context.path, (expression) => representedDataKeysOf(context, expression))
  if (!source || source.call !== node) return report('source-receipt')
  const target = operands.find((operand) => operand.role === 'argument' && operand.ordinal === 0)
  if (target?.source.kind !== 'result') return report('target-operand')
  // Expression operands must cite the last initialization so its effects stay
  // ordered. Storage ownership names the allocation instead; both identities
  // are independently minted by the object literal's allocation producer.
  const allocationResultOf = (root: ts.ObjectLiteralExpression) =>
    semanticResultId(operationId(context.identities.nodeIdOf(root), 'allocation', 0), 'value')
  const targets = source.targets.map(allocationResultOf)
  const targetSlots: NativeOwnAssignment['targetSlots'][number][] = []
  for (const target of source.targetSlots) {
    const allocation = allocationResultOf(target.root)
    const slots: NativeOwnAssignment['targetSlots'][number]['slots'][number][] = []
    for (const slot of target.slots) {
      const values = slot.values.map((value) => storedValueOf(context, value))
      if (values.length === 0 || values.some((value) => value === null))
        return report('target-slot-value', { key: slot.key, kinds: slot.values.map((value) => ts.SyntaxKind[value.kind]) })
      slots.push({
        key: slot.key,
        values: values.filter((value): value is NativeOwnAssignmentValue => value !== null),
        ...(slot.readers?.length
          ? { readers: slot.readers.map((read) => operationId(context.identities.nodeIdOf(read), 'property', 0)) }
          : {})
      })
    }
    targetSlots.push({ allocation, slots })
  }
  const sources: NativeOwnAssignment['sources'][number][] = []
  for (const argument of source.sources) {
    const operand = operands.find((operand) => operand.role === 'argument' && operand.ordinal === argument.ordinal)
    if (!operand) return report('source-operand', { ordinal: argument.ordinal })
    const actualArgument = sourceForValue(context, argument.expression)
    if (
      actualArgument.kind !== operand.source.kind ||
      (actualArgument.kind === 'result' && (operand.source.kind !== 'result' || actualArgument.result !== operand.source.result)) ||
      (actualArgument.kind === 'constant' &&
        (operand.source.kind !== 'constant' ||
          actualArgument.literal !== operand.source.literal ||
          actualArgument.text !== operand.source.text))
    )
      return report('source-identity', { ordinal: argument.ordinal, actual: actualArgument.kind, operand: operand.source.kind })
    const roots: NativeOwnAssignment['sources'][number]['roots'][number][] = []
    for (const root of argument.roots) {
      const allocation = allocationResultOf(root.root)
      const slots: NativeOwnAssignment['sources'][number]['roots'][number]['slots'][number][] = []
      for (const slot of root.slots) {
        const values: NativeOwnAssignmentValue[] = []
        for (const value of slot.values) {
          const actual = storedValueOf(context, value)
          if (actual === null)
            return report('source-slot-value', { ordinal: argument.ordinal, key: slot.key, kind: ts.SyntaxKind[value.kind] })
          values.push(actual)
        }
        if (values.length === 0) return report('source-slot-empty', { ordinal: argument.ordinal, key: slot.key })
        slots.push({
          key: slot.key,
          values,
          copyPresent: slot.copyPresent,
          ...(slot.writers === undefined
            ? {}
            : { writers: slot.writers.map((write) => operationId(context.identities.nodeIdOf(write), 'property', 0)) })
        })
      }
      roots.push({ allocation, slots })
    }
    sources.push({
      ordinal: argument.ordinal,
      source: operand.source,
      nullable: argument.nullable,
      roots,
      ...(argument.described === undefined ? {} : { described: { ...argument.described, keys: [...argument.described.keys] } })
    })
  }
  if (sources.length !== operands.filter((operand) => operand.role === 'argument').length - 1) return report('argument-count')
  if (trace)
    report('published', {
      target: targetSlots.map((root) => root.slots.map(({ key }) => key)),
      sources: source.sources.map((argument) => ({
        ordinal: argument.ordinal,
        type: context.types.typeAt(argument.expression),
        roots: argument.roots.map(({ root }) => ({ allocation: allocationResultOf(root), type: context.types.typeAt(root) }))
      }))
    })
  return {
    targets,
    targetSlots,
    prototype: 'ordinary-intact-absent',
    sources
  }
}
