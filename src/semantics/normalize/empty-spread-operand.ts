import ts from '#typescript'
import { unwrapErasedExpression } from './producers/erasure.js'

// CopyDataProperties copies no keys from nullish values or non-string
// primitive literals. Follow only short-circuit branches known to return
// the literal itself, so no work or abrupt completion can be discarded.
export function emptySpreadOperand(checker: ts.TypeChecker, expression: ts.Expression): boolean {
  const value = unwrapErasedExpression(expression)
  if (
    value.kind === ts.SyntaxKind.NullKeyword ||
    value.kind === ts.SyntaxKind.TrueKeyword ||
    value.kind === ts.SyntaxKind.FalseKeyword ||
    ts.isNumericLiteral(value) ||
    ts.isBigIntLiteral(value)
  )
    return true
  if (ts.isIdentifier(value) && value.text === 'undefined') {
    const symbol = checker.getSymbolAtLocation(value)
    return !!symbol && checker.isUndefinedSymbol(symbol)
  }
  if (!ts.isBinaryExpression(value)) return false
  const left = unwrapErasedExpression(value.left)
  return (
    (value.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && left.kind === ts.SyntaxKind.FalseKeyword) ||
    (value.operatorToken.kind === ts.SyntaxKind.BarBarToken && left.kind === ts.SyntaxKind.TrueKeyword)
  )
}
