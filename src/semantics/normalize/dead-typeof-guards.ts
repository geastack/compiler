import ts from '#typescript'
import type { OperationId } from '../../identity/ids.js'
import type { AbsentGlobalCensus } from './absent-globals.js'
import type { IdentityTable } from './identities.js'

/**
 * Provably-dead consequents of a host-absence `typeof` guard.
 *
 * `absent-globals.ts` answers "is this value/type absent" at a POSITION. This
 * answers a different question: is a whole REGION of code unreachable,
 * because the guard that would have to pass for it to run cannot pass on
 * this host. The two are not the same fact and must not share a mechanism --
 * see the doc comment on `isDeadOperation` below for why.
 *
 * A strict comparison of `typeof` against a string can prove a guard false
 * when the operand is a host-declared absent global. A conjunction needs
 * one false operand and a disjunction needs all operands to be false.
 * The condition remains evaluated and the else branch remains reachable.
 */
export interface DeadTypeofGuardCensus {
  readonly isDeadNode: (node: ts.Node) => boolean
  /**
   * Whether an operation's own source position falls inside a proven-dead
   * guard consequent.
   *
   * Keyed on the OPERATION's identity, not on any operand's structural type.
   * That is the fix for the defect the prior (reverted) rule had: a
   * structural `never` is a single, shape-only fact that TypeScript's own
   * (sometimes unsound) inference produces just as often as a host-absence
   * proof does, and once interned every occurrence collapses to the SAME
   * structural type id -- there is no way to tell, from a `StructuralTypeId`
   * alone, which `never` a given position's is. Reachability, by contrast,
   * is a property of WHERE in the source an operation sits, which this
   * census proves directly from the guard's own AST shape and the host's own
   * absence statement, never from what type anything infers to.
   */
  readonly isDeadOperation: (id: OperationId) => boolean
  /** How many qualifying guards were found, for measurement. */
  readonly guardCount: number
}

export const emptyDeadTypeofGuardCensus: DeadTypeofGuardCensus = {
  isDeadNode: () => false,
  isDeadOperation: () => false,
  guardCount: 0
}

/** A false comparison of a proven absent operand is sufficient to
 * falsify an && guard. The condition still runs, including its other operands. */
const absenceGuardIsFalse = (expression: ts.Expression, absentOperand: (node: ts.Expression) => boolean): boolean => {
  const node = unwrapParens(expression)
  if (!ts.isBinaryExpression(node)) return false
  const kind = node.operatorToken.kind
  if (kind === ts.SyntaxKind.AmpersandAmpersandToken)
    return absenceGuardIsFalse(node.left, absentOperand) || absenceGuardIsFalse(node.right, absentOperand)
  if (kind === ts.SyntaxKind.BarBarToken)
    return absenceGuardIsFalse(node.left, absentOperand) && absenceGuardIsFalse(node.right, absentOperand)
  if (kind !== ts.SyntaxKind.EqualsEqualsEqualsToken && kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken) return false
  const left = unwrapParens(node.left)
  const right = unwrapParens(node.right)
  const [probe, literal] = ts.isTypeOfExpression(left) ? [left, right] : [right, left]
  return (
    ts.isTypeOfExpression(probe) &&
    ts.isStringLiteralLike(literal) &&
    (literal.text === 'undefined') !== (kind === ts.SyntaxKind.EqualsEqualsEqualsToken) &&
    absentOperand(unwrapParens(probe.expression))
  )
}

/** Whether `expr` is the string literal `'undefined'`. */
const unwrapParens = (expr: ts.Expression): ts.Expression => {
  let current = expr
  while (ts.isParenthesizedExpression(current)) current = current.expression
  return current
}

/**
 * `typeof <operand> !== 'undefined'`, where `<operand>` resolves BY SYMBOL
 * (through `absent.typeAt`, the same resolution `absent-globals.ts` already
 * uses everywhere else) to a host-declared-absent ambient value -- or `null`
 * when `expr` is not that shape, or resolves to nothing this host denied.
 *
 * A program's own same-named local is untouched: `typeAt` only answers for a
 * reference whose SYMBOL is the standard library's ambient declaration a host
 * listed, exactly as every other consumer of `AbsentGlobalCensus` requires.
 */
const absentTypeofOperand = (expr: ts.Expression, absent: AbsentGlobalCensus): ts.Expression | null => {
  if (!ts.isBinaryExpression(expr)) return null
  if (expr.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken) return null
  const left = expr.left
  const right = expr.right
  const typeofExpr = ts.isTypeOfExpression(left) ? left : ts.isTypeOfExpression(right) ? right : null
  const literal = typeofExpr === null ? null : typeofExpr === left ? right : left
  if (!typeofExpr || !literal) return null
  if (!ts.isStringLiteralLike(literal) || literal.text !== 'undefined') return null
  return absent.typeAt(typeofExpr.expression) !== null ? typeofExpr.expression : null
}

/**
 * `<expr> instanceof <name>`, where `<name>` ALSO resolves by symbol to a
 * host-declared-absent value -- checked independently of, not merely
 * spelling-matched against, the `typeof` guard's own operand. Two conjuncts
 * that each independently name an absent global is at least as strong a
 * proof as one that textually repeats a name, and it costs nothing extra:
 * `absent.typeAt` is already the one authority for "is this reference
 * absent," so asking it twice is asking the same question at two positions,
 * never a second question.
 */
const isInstanceofAbsentName = (expr: ts.Expression, absent: AbsentGlobalCensus): boolean =>
  ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword && absent.typeAt(expr.right) !== null

/**
 * Whether this condition is PROVABLY FALSE from the host's own absence
 * statement -- one `typeof X !== 'undefined' && v instanceof X` conjunction,
 * or a `||` chain of them where EVERY disjunct is one.
 *
 * A `resizeImage(image)` helper in a graphics library is the disjunctive form, and it
 * is the shape that matters: four clauses, one each for `HTMLImageElement`,
 * `HTMLCanvasElement`, `ImageBitmap` and `VideoFrame`, all four host-absent.
 * A disjunction is false exactly when every disjunct is false, so the warrant
 * is unchanged and the consequent is as dead as a single conjunction's -- the
 * shape was simply not matched. Its `return canvas` then stops counting as
 * evidence about what the function returns, and the remaining returns can
 * agree.
 *
 * Requiring EVERY disjunct is what keeps this sound: one live clause makes the
 * whole condition possibly true, and there is no partial credit to take.
 *
 * WHAT IT IS WORTH, MEASURED: a dozen fewer obligations on one program and
 * nothing else. missingRows is unchanged, so none of them were mandatory, and
 * the boxed count does not move.
 *
 * ⛔ The obvious next step does NOT pay, and this is the place to say so. It
 * looks as though `return-bindings.ts` should consult reachability -- a `return`
 * inside a proven-dead branch is not evidence about what a function returns, and
 * `resizeImage` is exactly that shape: `return canvas`
 * inside this guard, refusing the census against the other returns. It gains
 * nothing. `resizeImage`'s other two returns are both `return image`, and
 * `image` is its own unannotated parameter, so the census refuses on `any` with
 * or without the dead arm excluded. The dead arm was never the binding
 * constraint. Threading a node-level reachability predicate into the return
 * census (which would also mean building `absent` before the census chain) buys
 * nothing until the parameter underneath it is typed.
 *
 * ⛔ Read `dead-typeof-guards`'s own header before widening this further. The
 * warrant is the HOST'S STATEMENT about a global it declares absent -- never a
 * type. A previous rule keyed on a `never` operand marked LIVE code satisfied,
 * because TypeScript produces `never` from its own unsound inferences (an
 * empty array literal, most memorably) just as readily as an absence proof
 * does, and once interned the two are the same structural id. Reachability is
 * a property of WHERE an operation sits, proven here from the guard's AST
 * shape and the host's own list.
 */
const isProvablyFalseGuard = (expr: ts.Expression, absent: AbsentGlobalCensus): boolean => {
  const condition = unwrapParens(expr)
  if (!ts.isBinaryExpression(condition)) return false
  if (condition.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
    return isProvablyFalseGuard(condition.left, absent) && isProvablyFalseGuard(condition.right, absent)
  }
  if (condition.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return false
  return absentTypeofOperand(unwrapParens(condition.left), absent) !== null && isInstanceofAbsentName(unwrapParens(condition.right), absent)
}

/**
 * The census for one program.
 *
 * `emptyDeadTypeofGuardCensus` is returned unchanged when the host census
 * itself is empty (`absent.absentCount === 0`): nothing is absent, so no
 * `typeof` guard on this program can ever be proven dead by this rule, and
 * walking every file to confirm that would be pure cost.
 */
export const censusDeadTypeofGuards = (
  files: readonly ts.SourceFile[],
  absent: AbsentGlobalCensus,
  identities: IdentityTable,
  absentOperand?: (node: ts.Expression) => boolean
): DeadTypeofGuardCensus => {
  if (absent.absentCount === 0 && absentOperand === undefined) return emptyDeadTypeofGuardCensus

  const deadSitePrefixes: string[] = []
  const deadNodes = new WeakSet<ts.Node>()
  let guardCount = 0

  const markDead = (node: ts.Node): void => {
    deadNodes.add(node)
    deadSitePrefixes.push(`op|${identities.nodeIdOf(node)}|`)
    ts.forEachChild(node, markDead)
  }

  const operandIsAbsent = (operand: ts.Expression): boolean => absent.typeAt(operand) !== null || absentOperand?.(operand) === true
  for (const file of files) {
    const visit = (node: ts.Node): void => {
      if (ts.isIfStatement(node) && absenceGuardIsFalse(node.expression, operandIsAbsent)) {
        markDead(node.thenStatement)
        guardCount += 1
      }
      ts.forEachChild(node, visit)
    }
    visit(file)
  }

  // `OperationId` is `op|<NodeId>|<family>|<ordinal>`, and a `NodeId` embeds
  // its own unescaped `|`s (`identity/ids.ts`'s `operationId`/`nodeId`), so
  // the operation id cannot be split apart and reassembled -- exactly the
  // hazard `identity/ids.ts`'s own `operationOfResult` comment names. A
  // prefix test sidesteps it entirely: `deadSitePrefixes` holds full,
  // independently-computed `op|<deadNodeId>|` strings, and `startsWith`
  // matches an operation to one of them without parsing anything.
  const isDeadOperation = (id: OperationId): boolean => deadSitePrefixes.some((prefix) => (id as string).startsWith(prefix))

  return { isDeadOperation, isDeadNode: (node) => deadNodes.has(node), guardCount }
}
