import ts from '#typescript'
import { sourceNativeResultAbsenceKnown, sourceNativeSingletonAbsenceKnown } from '../../host-declaration-provenance.js'
import { outermostErasureOf, unwrapErasedExpression } from '../producers/erasure.js'
import type { ValueFlowIndex } from './model.js'
import type { SourceValueSession } from './source-value-session.js'
import { callableCompletionSummaryOf } from './callable-completions.js'
import { sourceInvocationFrameLayoutOf } from './source-invocation-frame-layout.js'
import { functionLocalBindingWritesAreComplete } from './value-provenance.js'

const scopeOf = (node: ts.Node): ts.SignatureDeclaration | ts.SourceFile | null => {
  for (let current = node.parent; current; current = current.parent) {
    if (ts.isClassLike(current)) return null
    if (ts.isFunctionLike(current)) return current as ts.SignatureDeclaration
    if (ts.isSourceFile(current)) return current
  }
  return null
}

/** A try boundary may catch the abrupt completion, or run a finally that
 * resumes normal execution. Nested deferred bodies have a separate scope. */
const propagatesToScope = (node: ts.Node, scope: ts.Node): boolean => {
  for (let current: ts.Node | undefined = node.parent; current && current !== scope; current = current.parent)
    if (ts.isTryStatement(current) || ts.isFunctionLike(current) || ts.isClassLike(current)) return false
  return true
}

/** Prove an exact nullish Get is reached on every normal route through this
 * expression. Strict equality, comma, typeof and a non-optional Get cannot
 * bypass an abrupt operand. The native name only nominates a small candidate:
 * the complete evaluated receiver values decide whether anything can remain. */
const strictExpressionNeverCompletes = (
  flow: ValueFlowIndex,
  expression: ts.Expression,
  valuesOf: (expression: ts.Expression) => readonly ts.Node[] | null
): boolean => {
  const node = unwrapErasedExpression(expression)
  if (ts.isTypeOfExpression(node)) return strictExpressionNeverCompletes(flow, node.expression, valuesOf)
  if (
    ts.isBinaryExpression(node) &&
    (node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
      node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
      node.operatorToken.kind === ts.SyntaxKind.CommaToken)
  )
    return strictExpressionNeverCompletes(flow, node.left, valuesOf) || strictExpressionNeverCompletes(flow, node.right, valuesOf)
  if (!ts.isPropertyAccessExpression(node) || ts.isPropertyAccessChain(node)) return false
  const receiver = unwrapErasedExpression(node.expression)
  if (
    ts.isPropertyAccessExpression(receiver) &&
    (sourceNativeSingletonAbsenceKnown(flow, receiver.name.text) || sourceNativeResultAbsenceKnown(flow, receiver.name.text))
  ) {
    const roots = valuesOf(receiver)
    if (roots?.length && roots.every((root) => root.kind === ts.SyntaxKind.NullKeyword || ts.isVoidExpression(root)))
      return valuesOf(node)?.length === 0
  }
  return strictExpressionNeverCompletes(flow, receiver, valuesOf)
}

/** At a direct read immediately after try/catch, a fully abrupt initializer
 * cannot supply the returned boolean. Every normally completing catch route
 * ends with the final exact boolean assignment. Earlier effects still run. */
export const sourceCaughtStrictConditionOf = (
  flow: ValueFlowIndex,
  read: ts.Identifier,
  valuesOf: (expression: ts.Expression) => readonly ts.Node[] | null,
  truthOf: (expression: ts.Expression) => boolean | null
): boolean | null => {
  const condition = outermostErasureOf(read)
  const branch = condition.parent
  if (!ts.isIfStatement(branch) || branch.expression !== condition || !ts.isBlock(branch.parent)) return null
  const siblings = branch.parent.statements
  const previous = siblings[siblings.indexOf(branch) - 1]
  if (!previous || !ts.isTryStatement(previous) || !previous.catchClause || previous.finallyBlock) return null
  const tryStatements = previous.tryBlock.statements
  const catchStatements = previous.catchClause.block.statements
  const initialization = tryStatements.at(-1)
  const final = catchStatements.at(-1)
  const declaration = flow.targetOf(read)?.declaration
  if (
    !declaration ||
    !ts.isVariableDeclaration(declaration) ||
    !declaration.initializer ||
    !functionLocalBindingWritesAreComplete(flow, declaration) ||
    !initialization ||
    !ts.isVariableStatement(initialization) ||
    initialization.declarationList.declarations.length !== 1 ||
    initialization.declarationList.declarations[0] !== declaration ||
    !tryStatements.slice(0, -1).every(ts.isExpressionStatement) ||
    !catchStatements.slice(0, -1).every(ts.isExpressionStatement) ||
    !final ||
    !ts.isExpressionStatement(final)
  )
    return null
  const write = unwrapErasedExpression(final.expression)
  if (!ts.isBinaryExpression(write) || write.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return null
  const target = unwrapErasedExpression(write.left)
  const truth = truthOf(write.right)
  if (
    !ts.isIdentifier(target) ||
    flow.targetOf(target)?.declaration !== declaration ||
    truth === null ||
    !flow.writesToDeclaration(declaration).every((one) => one.slot !== 'whole' || one.site === declaration || one.site === write)
  )
    return null
  return strictExpressionNeverCompletes(flow, declaration.initializer, valuesOf) ? truth : null
}

/** Exclude an effect only when its execution necessarily aborts every closed
 * synchronous caller route before the queried boundary can complete normally.
 * This uses the same admitted caller/frame graph as value transport; neither
 * an asserted never type nor an unknown caller can supply an abrupt witness.
 * @semanticCategory generic-primitive
 */
export const sourceEffectCannotPrecedeNormalBoundaryOf = (
  flow: ValueFlowIndex,
  session: SourceValueSession,
  effect: ts.Node,
  boundary: ts.Node
): boolean => {
  const indexed = (node: ts.Node): boolean =>
    flow.calls.some((site) => site.call === node) || flow.allWrites.some((write) => write.site === node)
  if (!indexed(effect) || !indexed(boundary)) return false
  const origin = scopeOf(effect)
  const destination = scopeOf(boundary)
  if (origin === null || destination === null || ts.isSourceFile(origin) || !propagatesToScope(effect, origin)) return false
  const summary = callableCompletionSummaryOf(flow, origin)
  if (summary?.execution !== 'sync') return false
  let throws = !summary.mayCompleteUndefined && !summary.mayFallThrough && summary.values.length === 0
  for (let current: ts.Node | undefined = effect.parent; current && current !== origin; current = current.parent)
    if (ts.isThrowStatement(current)) throws = true
  if (!throws) return false

  const file = boundary.getSourceFile()
  const answers = new Map<ts.SignatureDeclaration, boolean>()
  const pending = new Set<ts.SignatureDeclaration>()
  const reachesFile = (scope: ts.SignatureDeclaration | ts.SourceFile): boolean => {
    if (ts.isSourceFile(scope)) return scope === file
    if (pending.has(scope)) return false
    const previous = answers.get(scope)
    if (previous !== undefined) return previous
    if (callableCompletionSummaryOf(flow, scope)?.execution !== 'sync') return false
    pending.add(scope)
    let answer = false
    try {
      const callers = session.callerSitesOf(scope)
      if (callers === null) return false
      for (const call of callers) {
        if (!ts.isCallExpression(call)) return false
        const targets = session.invocationTargetsOf(call)
        if (targets?.length !== 1 || targets[0] !== scope) return false
        const candidate = session.candidateOrdinaryOwnCallableOperandsOf(call)
        const admitted = session.ordinaryOwnCallableOperandsOf(call)
        if (candidate !== admitted) return false
        const operands = admitted ?? session.explicitThisOperandsOf(call)
        if (sourceInvocationFrameLayoutOf(flow, call, scope, operands ?? undefined) === null) return false
        const caller = scopeOf(call)
        if (caller === null || !propagatesToScope(call, caller) || !reachesFile(caller)) return false
      }
      answer = true
      return true
    } finally {
      pending.delete(scope)
      answers.set(scope, answer)
    }
  }
  // The boundary cannot be scheduled through an opaque or deferred consumer
  // after somebody outside this source realm catches the failed execution.
  return reachesFile(destination) && reachesFile(origin)
}
