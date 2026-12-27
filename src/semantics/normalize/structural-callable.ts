import ts from '#typescript'
import type { StructuralTypeId } from '../../identity/ids.js'
import type { StructuralTypeTable } from '../model/structural-type-table.js'
import type { SignatureShape } from '../model/structural-types.js'
import type { ValueFlowIndex } from './flow/model.js'
import { sourceValueSessionOf } from './flow/source-value-session.js'
import type { SourceCallableObject } from './flow/source-callable-own-data.js'

/** @semanticCategory generic-primitive */
export interface StructuralOwnCallableInvocation {
  readonly body: SourceCallableObject
  readonly signature: ts.Signature
  readonly type: StructuralTypeId
  readonly frame: SignatureShape
  readonly observedResult: StructuralTypeId
}

export const isStructuralOwnCallableInvocationCandidate = (node: ts.Node): node is ts.CallExpression =>
  ts.isCallExpression(node) && !node.questionDotToken && !node.typeArguments?.length

/** The installed source, rather than an inherited library member or an
 * asserted alias, owns every slot of this executable frame.
 */
export const createStructuralOwnCallableInvocationResolver = (
  checker: ts.TypeChecker,
  table: StructuralTypeTable,
  flow: ValueFlowIndex | undefined,
  project: (signature: ts.Signature) => SignatureShape,
  admittedSourceOf?: (call: ts.CallExpression) => SourceCallableObject | null
): ((node: ts.Node) => StructuralOwnCallableInvocation | null) => {
  const pending = new Set<ts.Node>()
  return (node) => {
    if (!flow || !isStructuralOwnCallableInvocationCandidate(node) || pending.has(node)) return null
    pending.add(node)
    try {
      const body = admittedSourceOf ? admittedSourceOf(node) : sourceValueSessionOf(checker, flow).ordinaryOwnCallableSourceOf(node)
      if (!body || body.typeParameters?.length) return null
      const signature = checker.getSignatureFromDeclaration(body)
      if (!signature) return null
      const frame = project(signature)
      const result = table.get(frame.result).shape
      const observedResult =
        result.kind === 'primitive' && result.primitive === 'void'
          ? table.intern({ kind: 'primitive', primitive: 'undefined' })
          : frame.result
      return { body, signature, frame, observedResult, type: table.intern({ kind: 'signature', call: [frame], construct: [] }) }
    } finally {
      pending.delete(node)
    }
  }
}

/** TypeScript's unchecked-call placeholder has no physical declaration. */
export const isFabricatedSignatureShape = (checker: ts.TypeChecker, signature: ts.Signature): boolean =>
  signature.declaration === undefined &&
  signature.getParameters().length === 0 &&
  (checker.getReturnTypeOfSignature(signature).flags & ts.TypeFlags.Any) !== 0

/** Every alternative must actually declare one callable frame. */
export const structuralCallSignatures = (
  table: StructuralTypeTable,
  id: StructuralTypeId,
  seen: ReadonlySet<StructuralTypeId> = new Set<StructuralTypeId>()
): readonly SignatureShape[] | null => {
  // During recursive translation the enclosing walk still owns open anchors.
  if (seen.has(id) || table.isOpen(id) || !table.reusable(id)) return null
  const next = new Set(seen).add(id)
  const shape = table.get(id).shape
  if (shape.kind === 'declared') return shape.body ? structuralCallSignatures(table, shape.body, next) : null
  if (shape.kind === 'signature') return shape.call.length === 1 && shape.construct.length === 0 ? shape.call : null
  if (shape.kind !== 'union') return null
  const arms = shape.members.map((member) => structuralCallSignatures(table, member, next))
  return arms.length && arms.every((arm) => arm !== null) ? arms.flatMap((arm) => arm ?? []) : null
}

/** A selected callable retains its result; a callable sum retains each
 * arm's complete result, including undefined for a completed void call. */
export const structuralCallCompletionResult = (
  table: StructuralTypeTable,
  signatures: readonly SignatureShape[]
): StructuralTypeId | null => {
  const first = signatures[0]
  if (!first) return null
  if (signatures.length === 1) return first.result
  const members = new Set<StructuralTypeId>()
  for (const signature of signatures) {
    if (table.isOpen(signature.result)) return null
    const result = table.get(signature.result).shape
    // Both Void and Never currently use a void physical ABI. Keep an
    // undefined-capable result until an abrupt arm has its own IR receipt.
    members.add(
      result.kind === 'primitive' && (result.primitive === 'void' || result.primitive === 'never')
        ? table.intern({ kind: 'primitive', primitive: 'undefined' })
        : signature.result
    )
  }
  return members.size === 1 ? ([...members][0] ?? null) : table.intern({ kind: 'union', members: [...members] })
}

/** A native constructor choice returns every arm's instance, even when the checker merges their identical shapes. */
export const createStructuralConstructResultResolver = (
  table: StructuralTypeTable,
  read: (node: ts.Node) => StructuralTypeId
): ((node: ts.Node) => StructuralTypeId | null) => {
  const pending = new Set<ts.Node>()
  return (node) => {
    if (!ts.isNewExpression(node) || pending.has(node)) return null
    pending.add(node)
    try {
      const callee = table.get(read(node.expression)).shape
      if (callee.kind !== 'union' || callee.members.length < 2) return null
      const results: StructuralTypeId[] = []
      for (const member of callee.members) {
        if (table.isOpen(member)) return null
        const arm = table.get(member).shape
        if (arm.kind !== 'class-constructor' || arm.construct === null || table.isOpen(arm.construct)) return null
        const frame = table.get(arm.construct).shape
        if (frame.kind !== 'signature' || frame.construct.length !== 1) return null
        const signature = frame.construct[0]
        if (!signature) return null
        results.push(signature.result)
      }
      return table.intern({ kind: 'union', members: results })
    } finally {
      pending.delete(node)
    }
  }
}

/** An unchecked call through known native alternatives returns their results. */
export const createStructuralCallResultResolver = (
  checker: ts.TypeChecker,
  table: StructuralTypeTable,
  read: (node: ts.Node) => StructuralTypeId,
  ownInvocationAt?: (node: ts.Node) => StructuralOwnCallableInvocation | null
): ((node: ts.Node) => StructuralTypeId | null) => {
  const pending = new Set<ts.Node>()
  return (node) => {
    if (!ts.isCallExpression(node) || node.questionDotToken || pending.has(node)) return null
    const own = ownInvocationAt?.(node)
    if (own) return own.observedResult
    // Function.prototype.call/apply is generic in the library and loses the
    // return when its receiver is a union with no joined signature. Read the
    // authenticated callable receiver directly. Asking the checker to resolve
    // every arbitrary call here recursively instantiated a library's conditional
    // types until the host stack overflowed.
    if (ts.isIdentifier(node.expression)) {
      const resultType = checker.getTypeAtLocation(node)
      const symbolName = resultType.getSymbol()?.getName()
      if (symbolName === 'Map' || symbolName === 'Set' || symbolName === 'WeakMap' || symbolName === 'WeakSet') {
        pending.add(node)
        const calls = structuralCallSignatures(table, read(node.expression))
        pending.delete(node)
        if (calls?.length === 1) {
          const shape = table.get(calls[0]!.result).shape
          if (shape.kind === 'declared') return calls[0]!.result
        }
      }
      return null
    }
    if (!ts.isPropertyAccessExpression(node.expression)) return null
    const explicitThis = node.expression.name.text === 'call' || node.expression.name.text === 'apply'
    if (!explicitThis && (checker.getTypeAtLocation(node).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0) return null
    pending.add(node)
    const calls = structuralCallSignatures(table, read(explicitThis ? node.expression.expression : node.expression))
    pending.delete(node)
    if (!calls) return null
    if (!explicitThis) {
      // An arm that itself returns `any` or `unknown` absorbs every other
      // arm's result, so the join states nothing the checker's own `unknown`
      // does not -- and publishing `undefined | unknown` beside a selected
      // signature returning `unknown` was two answers for one call.
      const vacuous = calls.some((call) => {
        const result = table.get(call.result).shape
        return result.kind === 'primitive' && (result.primitive === 'any' || result.primitive === 'unknown')
      })
      return calls.length > 1 && !vacuous ? structuralCallCompletionResult(table, calls) : null
    }
    const members = calls.map((call) => {
      const result = table.get(call.result).shape
      return result.kind === 'primitive' && result.primitive === 'void'
        ? table.intern({ kind: 'primitive', primitive: 'undefined' })
        : call.result
    })
    return members.length === 1 ? (members[0] ?? null) : table.intern({ kind: 'union', members })
  }
}
