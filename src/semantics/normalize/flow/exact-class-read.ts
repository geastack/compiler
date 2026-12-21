import ts from '#typescript'
import type { ValueFlowIndex } from './model.js'
import { closedClassAllocationOriginsOf } from './callable-reach.js'
import { sourceClassFamilyOf } from './owned-class-receivers.js'

const TO_PRIMITIVE_BINARY_OPERATORS: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.PlusToken,
  ts.SyntaxKind.MinusToken,
  ts.SyntaxKind.AsteriskToken,
  ts.SyntaxKind.AsteriskAsteriskToken,
  ts.SyntaxKind.SlashToken,
  ts.SyntaxKind.PercentToken,
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.AmpersandToken,
  ts.SyntaxKind.BarToken,
  ts.SyntaxKind.CaretToken,
  ts.SyntaxKind.LessThanLessThanToken,
  ts.SyntaxKind.GreaterThanGreaterThanToken,
  ts.SyntaxKind.GreaterThanGreaterThanGreaterThanToken
])

/**
 * Whether `read` is the operand of an operator that runs ToPrimitive on it
 * (ECMA-262 7.1.1): unary `+`/`-`/`~`, a template substitution, an arithmetic,
 * relational or loose-equality operand, or the first argument of a global
 * standard library function or constructor (`String`, `Number`, `BigInt`).
 */
const isToPrimitiveOperand = (
  checker: ts.TypeChecker,
  read: ts.Identifier,
  isStandardLibrary: (file: ts.SourceFile) => boolean
): boolean => {
  // TypeScript erases these wrappers, so the operator converts the binding itself.
  let operand: ts.Expression = read
  while (
    ts.isParenthesizedExpression(operand.parent) ||
    ts.isAsExpression(operand.parent) ||
    ts.isTypeAssertionExpression(operand.parent) ||
    ts.isNonNullExpression(operand.parent) ||
    ts.isSatisfiesExpression(operand.parent)
  )
    operand = operand.parent
  const use = operand.parent
  if (ts.isPrefixUnaryExpression(use))
    return (
      use.operator === ts.SyntaxKind.PlusToken || use.operator === ts.SyntaxKind.MinusToken || use.operator === ts.SyntaxKind.TildeToken
    )
  if (ts.isTemplateSpan(use)) return use.expression === operand
  if (ts.isBinaryExpression(use)) return TO_PRIMITIVE_BINARY_OPERATORS.has(use.operatorToken.kind)
  if ((ts.isCallExpression(use) || ts.isNewExpression(use)) && ts.isIdentifier(use.expression) && use.arguments?.[0] === operand) {
    const callee = checker.getSymbolAtLocation(use.expression)?.valueDeclaration
    return callee !== undefined && isStandardLibrary(callee.getSourceFile())
  }
  return false
}

/** The source class a class INSTANCE type belongs to -- never `typeof C`, never a library class. */
const instanceClassOf = (type: ts.Type): ts.ClassLikeDeclaration | null => {
  if ((type.flags & ts.TypeFlags.Object) === 0) return null
  const target = ((type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) !== 0 ? (type as ts.TypeReference).target! : type
  if (!target.isClassOrInterface() || (target.objectFlags & ts.ObjectFlags.Class) === 0) return null
  const declaration = target.getSymbol()?.valueDeclaration
  if (!declaration || !ts.isClassLike(declaration)) return null
  return declaration.getSourceFile().isDeclarationFile ? null : declaration
}

/**
 * The one class every allocation that can reach `read` constructs, for a
 * ToPrimitive operand typed as a source class that has a subclass: the case
 * where the type alone leaves open which class's `valueOf`, `toString` or
 * `[Symbol.toPrimitive]` answers. The answer is the shared closed
 * allocation-origin proof (`closedClassAllocationOriginsOf`), so a parameter,
 * a reassigned cell or an escaped value answers only when every source it can
 * hold is accounted for. A live re-parent of the constructed object is not
 * considered; the consumer subtracts those classes.
 */
export const exactClassReadOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  read: ts.Identifier,
  isStandardLibrary: (file: ts.SourceFile) => boolean
): ts.ClassLikeDeclaration | null => {
  if (!isToPrimitiveOperand(checker, read, isStandardLibrary)) return null
  const declared = instanceClassOf(checker.getTypeAtLocation(read))
  if (!declared || sourceClassFamilyOf(checker, flow, new Set([declared]))?.size === 1) return null
  const origins = closedClassAllocationOriginsOf(checker, flow, read)
  if (origins?.classes.size !== 1) return null
  const [only] = origins.classes
  return only !== undefined && ts.isClassLike(only) ? only : null
}
