import ts from '#typescript'
import { outermostErasureOf } from '../producers/erasure.js'

/** The operand that supplies the value of a simple assignment or a sequence
 * after all of its effects complete normally. */
export const forwardedBinaryResultOf = (expression: ts.BinaryExpression): ts.Expression | null =>
  expression.operatorToken.kind === ts.SyntaxKind.EqualsToken || expression.operatorToken.kind === ts.SyntaxKind.CommaToken
    ? expression.right
    : null

/**
 * Whether normal evaluation discards this result. Evaluation itself may
 * still access properties, call code or throw. A condition or the left
 * operand of a short-circuit operator consumes its result to choose a path.
 */
export const expressionResultIsDiscarded = (expression: ts.Expression): boolean => {
  let result = outermostErasureOf(expression)
  for (;;) {
    const parent = result.parent
    if (!parent) return false
    if (ts.isExpressionStatement(parent) || ts.isVoidExpression(parent)) return true
    if (ts.isForStatement(parent)) return parent.initializer === result || parent.incrementor === result
    if (ts.isConditionalExpression(parent)) {
      if (parent.condition === result) return false
    } else if (ts.isBinaryExpression(parent)) {
      switch (parent.operatorToken.kind) {
        case ts.SyntaxKind.CommaToken:
          if (parent.left === result) return true
          break
        case ts.SyntaxKind.AmpersandAmpersandToken:
        case ts.SyntaxKind.BarBarToken:
        case ts.SyntaxKind.QuestionQuestionToken:
          if (parent.right !== result) return false
          break
        default:
          return false
      }
    } else return false
    result = outermostErasureOf(parent)
  }
}
