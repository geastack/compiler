import ts from '#typescript'
import { outermostErasureOf, unwrapErasedExpression } from '../producers/erasure.js'

/** Erased type wrappers do not change the source property key. */
export const literalSourcePropertyKeyOf = (node: ts.Expression): string | null => {
  const value = unwrapErasedExpression(node)
  return ts.isStringLiteralLike(value) || ts.isNumericLiteral(value) ? value.text : null
}

/** A named write whose assigned value also replaces its receiver's lexical binding. */
export const linkedNamedPropertyStoreOf = (access: ts.PropertyAccessExpression): ts.Identifier | null => {
  if (ts.isPropertyAccessChain(access) || !ts.isIdentifier(access.expression)) return null
  const member = outermostErasureOf(access)
  const inner = member.parent
  if (!ts.isBinaryExpression(inner) || inner.operatorToken.kind !== ts.SyntaxKind.EqualsToken || inner.left !== member) return null
  const assigned = outermostErasureOf(inner)
  const outer = assigned.parent
  return ts.isBinaryExpression(outer) &&
    outer.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    outer.right === assigned &&
    ts.isIdentifier(outer.left) &&
    outer.left.text === access.expression.text
    ? outer.left
    : null
}

/** A named read is the initializer of an ordinary literal's same-key slot. */
export const isSameNamedDataInitializer = (read: ts.PropertyAccessExpression): boolean => {
  if (ts.isPropertyAccessChain(read)) return false
  const expression = outermostErasureOf(read)
  const property = expression.parent
  return (
    property !== undefined &&
    ts.isPropertyAssignment(property) &&
    property.initializer === expression &&
    ts.isObjectLiteralExpression(property.parent) &&
    (ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name)) &&
    property.name.text === read.name.text
  )
}
