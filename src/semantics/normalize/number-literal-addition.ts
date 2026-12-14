import ts from '#typescript'
import { checkerUnionOf } from '../checker-union.js'

/** A Number literal and a dynamic operand produce a Number or a String on
 * normal completion. BigInt and Symbol cannot complete the numeric branch. */
export const mixedNumberLiteralAdditionTypeOf = (
  checker: ts.TypeChecker,
  node: ts.Node,
  inferredTypeAt: (node: ts.Node) => ts.Type | null
): ts.Type | null => {
  if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.PlusToken) return null
  if ((checker.getTypeAtLocation(node).flags & ts.TypeFlags.Any) === 0) return null
  const dynamic = ts.isNumericLiteral(node.left) ? node.right : ts.isNumericLiteral(node.right) ? node.left : null
  if (dynamic === null || ((inferredTypeAt(dynamic) ?? checker.getTypeAtLocation(dynamic)).flags & ts.TypeFlags.Any) === 0) return null
  return checkerUnionOf(checker, [checker.getNumberType(), checker.getStringType()])
}
