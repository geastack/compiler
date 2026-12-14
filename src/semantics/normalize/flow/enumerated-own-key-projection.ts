import ts from '#typescript'
import { privateDirectArgumentsOf } from '../property-key-domain.js'
import { unwrapErasedExpression } from '../producers/erasure.js'
import type { ValueFlowIndex } from './model.js'

/** Project a bounded inventory of possible enumerable keys without solving the values of other arguments or fields. */
export const projectEnumeratedOwnKeysOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  source: ts.Expression,
  initializerOf: (reference: ts.Identifier) => ts.Expression | null,
  allocationKeysOf: (allocation: ts.ObjectLiteralExpression | ts.CallExpression) => readonly string[] | null,
  selectedSourcesOf: (reference: ts.Identifier | ts.PropertyAccessExpression) => readonly ts.Expression[] | null,
  reportRefusal?: (reason: string, expression: ts.Expression) => void
): readonly string[] | null => {
  const refuse = (reason: string, expression: ts.Expression): null => {
    reportRefusal?.(reason, expression)
    return null
  }
  const pending = new Set([unwrapErasedExpression(source)])
  const allocations: (ts.ObjectLiteralExpression | ts.CallExpression)[] = []
  for (const expression of pending) {
    if (pending.size > 24) return refuse('source budget', expression)
    if (ts.isObjectLiteralExpression(expression) || ts.isCallExpression(expression)) {
      allocations.push(expression)
      continue
    }
    if (expression.kind === ts.SyntaxKind.NullKeyword) continue
    if (ts.isConditionalExpression(expression)) {
      pending.add(unwrapErasedExpression(expression.whenTrue))
      pending.add(unwrapErasedExpression(expression.whenFalse))
      continue
    }
    if (!ts.isIdentifier(expression) && !ts.isPropertyAccessExpression(expression))
      return refuse('unsupported source expression', expression)
    const initializer = ts.isIdentifier(expression) ? initializerOf(expression) : null
    // A selected snapshot must retain its identifier and the control
    // context at the read, before following its property initializer.
    const selected = !initializer || ts.isPropertyAccessExpression(initializer) ? selectedSourcesOf(expression) : null
    if (selected) {
      for (const candidate of selected) pending.add(unwrapErasedExpression(candidate))
      continue
    }
    if (initializer) {
      pending.add(unwrapErasedExpression(initializer))
      continue
    }
    if (!ts.isIdentifier(expression)) return refuse('missing own-read writer sources', expression)
    const binding = flow.targetOf(expression)?.declaration
    if (!binding || !ts.isParameter(binding)) return refuse('missing binding writer sources', expression)
    const actuals = privateDirectArgumentsOf(checker, flow, binding, expression)
    if (!actuals?.length) return refuse('open direct callers', expression)
    for (const actual of actuals) pending.add(unwrapErasedExpression(actual))
  }
  // A cycle alone cannot establish the projection. Every allocation still
  // proves its exact receiver surface and late uses under the current ledger.
  if (!allocations.length) return refuse('no allocated source', source)
  const keys = new Set<string>()
  for (const allocation of allocations) {
    const ownKeys = allocationKeysOf(allocation)
    if (ownKeys === null) return refuse('open allocation keys', allocation)
    for (const key of ownKeys) keys.add(key)
  }
  return [...keys]
}
