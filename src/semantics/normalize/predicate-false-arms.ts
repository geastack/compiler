import ts from '#typescript'

/**
 * The arms a user type predicate's FALSE answer removed from a read, when the
 * value can still hold them there.
 *
 * A predicate `p(v): v is T` is an annotation. TypeScript trusts it both ways:
 * once `p(v)` answered false, every constituent of `v` assignable to `T` is
 * gone. Nothing at run time keeps that promise. three's
 * `isUniformNumberArray(value): value is number[]` answers false for `[]` on
 * purpose -- an empty array names no element kind -- and the function goes on
 * to `Array.isArray(value) && value.length > 0` and finally `return value`.
 * A carrier selected from the checker's narrowed type has no arm for `[]`, and
 * the native selection into it aborts on a value the program legitimately
 * holds.
 *
 * So a read under such a false answer keeps the removed arms the binding
 * declares, as long as every OTHER fact known on the path still admits them
 * (`Array.isArray(v)` true keeps only arrays, `v instanceof C` false drops
 * `C`), and as long as the read is one the arm can serve unchanged:
 * - a value handed on (a `return`, an argument, an initializer) into a place
 *   whose type accepts the arm;
 * - the receiver of a plain property read (`v.length`) the arm also has, at a
 *   type the read already answers.
 * Any other use -- a method call, an element read, an operator -- keeps the
 * narrowed carrier: there the program stated what it expects.
 *
 * Fail-closed: a condition on the path that mentions the binding and is not
 * one of the shapes understood here (a type-predicate call on the binding
 * itself, or `binding instanceof C`) leaves the read as the checker typed it.
 * Only predicates the program DEFINES (a body in a source file) are taken as
 * possibly wrong; a library predicate such as `Array.isArray` is exact.
 */
export const predicateFalseArmsAt = (checker: ts.TypeChecker, node: ts.Node): readonly ts.Type[] | null => {
  if (!ts.isIdentifier(node)) return null
  const symbol = checker.getSymbolAtLocation(node)
  const declaration = symbol?.valueDeclaration
  if (!symbol || !declaration || !(ts.isParameter(declaration) || ts.isVariableDeclaration(declaration))) return null
  if (!ts.isIdentifier(declaration.name)) return null
  const facts = factsAt(node)
  if (facts.length === 0) return null
  const doubted: ts.Type[] = []
  const constraints: Array<(part: ts.Type) => boolean> = []
  for (const fact of facts) {
    const reading = readFact(checker, fact, symbol)
    if (reading === 'unknown') return null
    if (reading === null) continue
    if ('doubted' in reading) doubted.push(reading.doubted)
    else constraints.push(reading.admits)
  }
  if (doubted.length === 0) return null
  const serves = useOf(checker, node)
  if (!serves) return null
  const read = checker.getTypeAtLocation(node)
  const readParts: readonly ts.Type[] = read.isUnion() ? read.types : [read]
  const declared = checker.getTypeOfSymbolAtLocation(symbol, declaration.name)
  const declaredParts: readonly ts.Type[] = declared.isUnion() ? declared.types : [declared]
  const restored = declaredParts.filter(
    (part) =>
      !readParts.includes(part) &&
      doubted.some((predicate) => checker.isTypeAssignableTo(part, predicate)) &&
      constraints.every((admits) => admits(part)) &&
      serves(part)
  )
  return restored.length === 0 ? null : restored
}

interface Fact {
  readonly expression: ts.Expression
  readonly outcome: boolean
}

type FactReading = { readonly doubted: ts.Type } | { readonly admits: (part: ts.Type) => boolean } | null | 'unknown'

/** How the read hands its value on, as a test of whether an arm serves it unchanged; null when it is used as its narrowed type. */
const useOf = (checker: ts.TypeChecker, node: ts.Identifier): ((part: ts.Type) => boolean) | null => {
  const parent = node.parent
  if (ts.isPropertyAccessExpression(parent) && parent.expression === node) {
    if (ts.isCallExpression(parent.parent) && parent.parent.expression === parent) return null
    if (isWritten(parent)) return null
    const name = parent.name.text
    const answered = checker.getTypeAtLocation(parent)
    return (part) => {
      const property = part.getProperty(name)
      return property !== undefined && checker.isTypeAssignableTo(checker.getTypeOfSymbolAtLocation(property, parent), answered)
    }
  }
  const context = checker.getContextualType(node)
  if (!context) return null
  return (part) => checker.isTypeAssignableTo(part, context)
}

const isWritten = (access: ts.Expression): boolean => {
  const parent = access.parent
  if (ts.isBinaryExpression(parent) && parent.left === access)
    return parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment
  return (
    (ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) &&
    (parent.operator === ts.SyntaxKind.PlusPlusToken || parent.operator === ts.SyntaxKind.MinusMinusToken)
  )
}

const strip = (expression: ts.Expression): ts.Expression => {
  let current = expression
  while (ts.isParenthesizedExpression(current)) current = current.expression
  return current
}

const mentions = (checker: ts.TypeChecker, expression: ts.Node, symbol: ts.Symbol): boolean => {
  if (ts.isIdentifier(expression) && checker.getSymbolAtLocation(expression) === symbol) return true
  return ts.forEachChild(expression, (child) => mentions(checker, child, symbol) || undefined) === true
}

const isSourceDefined = (declaration: ts.Declaration | undefined): boolean =>
  declaration !== undefined &&
  !declaration.getSourceFile().isDeclarationFile &&
  (ts.isFunctionDeclaration(declaration) ||
    ts.isFunctionExpression(declaration) ||
    ts.isArrowFunction(declaration) ||
    ts.isMethodDeclaration(declaration)) &&
  declaration.body !== undefined

const readFact = (checker: ts.TypeChecker, fact: Fact, symbol: ts.Symbol): FactReading => {
  const expression = strip(fact.expression)
  if (!mentions(checker, expression, symbol)) return null
  if (ts.isCallExpression(expression)) {
    const signature = checker.getResolvedSignature(expression)
    const predicate = signature ? checker.getTypePredicateOfSignature(signature) : undefined
    if (predicate?.kind !== ts.TypePredicateKind.Identifier || predicate.type === undefined) return 'unknown'
    const argument = expression.arguments[predicate.parameterIndex]
    if (!argument || !ts.isIdentifier(argument) || checker.getSymbolAtLocation(argument) !== symbol) return 'unknown'
    if (expression.arguments.some((other) => other !== argument && mentions(checker, other, symbol))) return 'unknown'
    const type = predicate.type
    if (!fact.outcome && isSourceDefined(signature?.declaration)) return { doubted: type }
    return { admits: (part) => checker.isTypeAssignableTo(part, type) === fact.outcome }
  }
  if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword) {
    const left = strip(expression.left)
    if (!ts.isIdentifier(left) || checker.getSymbolAtLocation(left) !== symbol) return 'unknown'
    if (mentions(checker, expression.right, symbol)) return 'unknown'
    const instance = checker.getTypeAtLocation(expression.right).getConstructSignatures()[0]?.getReturnType()
    if (!instance) return 'unknown'
    return { admits: (part) => checker.isTypeAssignableTo(part, instance) === fact.outcome }
  }
  return 'unknown'
}

const isBoundary = (node: ts.Node): boolean => ts.isFunctionLike(node) || ts.isClassStaticBlockDeclaration(node) || ts.isSourceFile(node)

/** Whether running `statement` to its end can never fall through to the next one. */
const exits = (statement: ts.Statement): boolean => {
  if (
    ts.isReturnStatement(statement) ||
    ts.isThrowStatement(statement) ||
    ts.isBreakStatement(statement) ||
    ts.isContinueStatement(statement)
  )
    return true
  if (ts.isBlock(statement)) return statement.statements.some(exits)
  if (ts.isIfStatement(statement))
    return statement.elseStatement !== undefined && exits(statement.thenStatement) && exits(statement.elseStatement)
  return false
}

/** The leaf conditions known to have answered `outcome` when `condition` evaluated to `outcome`. */
const collect = (condition: ts.Expression, outcome: boolean, out: Fact[]): void => {
  const expression = strip(condition)
  if (ts.isPrefixUnaryExpression(expression) && expression.operator === ts.SyntaxKind.ExclamationToken) {
    collect(expression.operand, !outcome, out)
    return
  }
  if (ts.isBinaryExpression(expression)) {
    const operator = expression.operatorToken.kind
    if (operator === ts.SyntaxKind.BarBarToken || operator === ts.SyntaxKind.AmpersandAmpersandToken) {
      // `a && b` true and `a || b` false fix both sides; the other two fix neither.
      if ((operator === ts.SyntaxKind.BarBarToken) !== outcome) {
        collect(expression.left, outcome, out)
        collect(expression.right, outcome, out)
      }
      return
    }
  }
  out.push({ expression, outcome })
}

/** Every condition known on every path from the enclosing function's entry to `read`. */
const factsAt = (read: ts.Node): readonly Fact[] => {
  const out: Fact[] = []
  let child: ts.Node = read
  let parent: ts.Node | undefined = read.parent
  while (parent && !isBoundary(parent)) {
    if (ts.isIfStatement(parent)) {
      if (child === parent.thenStatement) collect(parent.expression, true, out)
      else if (child === parent.elseStatement) collect(parent.expression, false, out)
    } else if (ts.isConditionalExpression(parent)) {
      if (child === parent.whenTrue) collect(parent.condition, true, out)
      else if (child === parent.whenFalse) collect(parent.condition, false, out)
    } else if (ts.isBinaryExpression(parent) && child === parent.right) {
      const operator = parent.operatorToken.kind
      if (operator === ts.SyntaxKind.AmpersandAmpersandToken) collect(parent.left, true, out)
      else if (operator === ts.SyntaxKind.BarBarToken) collect(parent.left, false, out)
    } else if (ts.isBlock(parent) || ts.isCaseClause(parent) || ts.isDefaultClause(parent)) {
      for (const statement of parent.statements) {
        if (statement === child) break
        if (!ts.isIfStatement(statement)) continue
        const thenExits = exits(statement.thenStatement)
        const elseExits = statement.elseStatement !== undefined && exits(statement.elseStatement)
        if (thenExits && !elseExits) collect(statement.expression, false, out)
        else if (elseExits && !thenExits) collect(statement.expression, true, out)
      }
    }
    child = parent
    parent = parent.parent
  }
  return out
}
