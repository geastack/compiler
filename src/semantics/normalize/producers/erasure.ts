import ts from '#typescript'

// Keep the classification loop off the TypeScript module's property lookups.
const { ParenthesizedExpression, NonNullExpression, AsExpression, SatisfiesExpression, TypeAssertionExpression } = ts.SyntaxKind

/**
 * The wrappers that erase at compile time.
 *
 * Parentheses change grouping only; `as`, `satisfies`, `<T>x`, and `!` are
 * assertions the runtime never evaluates as a step of their own. A producer
 * that built an operand from the wrapper instead of the wrapped expression
 * would cite a family the census never assigned, and the citation would name a
 * result nobody publishes.
 *
 * This lives alone, importing nothing but `typescript`, because three producers
 * had grown three private copies of it and the copies had already drifted: one
 * saw through `satisfies` and another did not, so the same expression was two
 * different expressions depending on which producer asked. A rule this small is
 * exactly the kind that gets re-typed rather than imported, and the drift is
 * silent -- so there is one, and it is the only one.
 */
export const unwrapErased = (node: ts.Node): ts.Node => {
  // One switch on the kind rather than five `ts.is*` calls: the value-flow
  // solver unwraps every expression it interns, hundreds of millions of times
  // on a large program, and almost none of them are wrapped.
  let current = node
  for (;;) {
    switch (current.kind) {
      case ParenthesizedExpression:
      case NonNullExpression:
      case AsExpression:
      case SatisfiesExpression:
      case TypeAssertionExpression:
        current = (current as ts.ParenthesizedExpression).expression
        continue
      default:
        return current
    }
  }
}

/** The same rule where the caller already knows it holds an expression. */
export const unwrapErasedExpression = (expression: ts.Expression): ts.Expression => unwrapErased(expression) as ts.Expression

/** Whether a non-null assertion is among the erased wrappers `unwrapErased` sees through from `node`. */
export const assertsPresence = (node: ts.Node): boolean => {
  let current = node
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isTypeAssertionExpression(current)
  ) {
    if (ts.isNonNullExpression(current)) return true
    current = current.expression
  }
  return false
}

/**
 * Whether one of the erased wrappers around `expression` is a type assertion
 * that names a type -- `SemanticOperand.asserted`. `as any`/`as unknown`
 * assert nothing about which arm a value holds, so they do not count; `!` and
 * `satisfies` are not assertions of a type at all.
 */
export const assertsType = (expression: ts.Expression, checker: ts.TypeChecker): boolean => {
  let current: ts.Node = expression
  for (;;) {
    if (ts.isAsExpression(current) || ts.isTypeAssertionExpression(current)) {
      if ((checker.getTypeFromTypeNode(current.type).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0) return true
    } else if (!ts.isParenthesizedExpression(current) && !ts.isNonNullExpression(current) && !ts.isSatisfiesExpression(current)) {
      return false
    }
    current = current.expression
  }
}

/**
 * Whether one of the erased wrappers around `expression` is a JSDoc type
 * assertion that names a type -- `/** @type {T} *\/ (x)` in a JavaScript
 * file, the same erased promise `x as T` makes in TypeScript
 * (`SemanticOperand.jsdocAsserted`). Kept apart from `assertsType` because
 * `asserted` already steers conversions a JSDoc cast never took; this mark is
 * read only where an operand would otherwise have no conversion at all.
 */
export const assertsJsDocType = (expression: ts.Expression, checker: ts.TypeChecker): boolean => {
  let current: ts.Node = expression
  for (;;) {
    if (ts.isParenthesizedExpression(current)) {
      const tag = ts.getJSDocTypeTag(current)
      if (tag?.typeExpression !== undefined)
        return (checker.getTypeFromTypeNode(tag.typeExpression.type).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0
    } else if (!ts.isNonNullExpression(current) && !ts.isSatisfiesExpression(current)) {
      return false
    }
    current = current.expression
  }
}

/**
 * Whether the checker's control flow narrowed a name to a type narrower than
 * the one it was declared with: `switch (logObject.name) { case X: use(logObject) }`
 * over `LoggableEvent | Record<string, any>` reads `logObject` as the one
 * event interface the case selects. That is the program stating which arm it
 * holds exactly as an `as T` does, so the operand carries the same
 * `SemanticOperand.asserted` mark -- consulted only where the census has no
 * sound per-arm answer, and then as a runtime-checked projection.
 */
export const flowNarrowsType = (expression: ts.Expression, checker: ts.TypeChecker): boolean => {
  const node = unwrapErasedExpression(expression)
  if (!ts.isIdentifier(node)) return false
  const symbol = checker.getSymbolAtLocation(node)
  const declaration = symbol?.valueDeclaration
  if (!symbol || !declaration || !(ts.isParameter(declaration) || ts.isVariableDeclaration(declaration))) return false
  const declared = checker.getTypeOfSymbol(symbol)
  if ((declared.flags & ts.TypeFlags.Union) === 0) return false
  const flow = checker.getTypeAtLocation(node)
  return flow !== declared && (flow.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) === 0
}

/**
 * The node whose PARENT decides this expression's syntactic position.
 *
 * `unwrapErased` answers "which expression really produces this value"; this
 * answers the mirror question, "which node really occupies this value's place
 * in its parent". `l[1]! += 5` is an assignment whose target is the element
 * access, but the access's own `parent` is the `!`, so a producer that read
 * `node.parent` to learn its position saw a `NonNullExpression` and concluded
 * it was in no assignment at all. The store was then published by nobody --
 * neither this family nor the binding family, which correctly declines a
 * property target -- and `l[1]! = 9` compiled to nothing at all. Silently: a
 * dropped write is not a diagnostic, it is a wrong answer.
 *
 * The walk is the exact inverse of `unwrapErased`'s, and stops at the same
 * five wrappers, so the two can never disagree about which nodes erase.
 */
export const outermostErasureOf = (node: ts.Node): ts.Node => {
  let current = node
  for (;;) {
    const parent: ts.Node | undefined = current.parent
    if (
      parent !== undefined &&
      (ts.isParenthesizedExpression(parent) ||
        ts.isNonNullExpression(parent) ||
        ts.isAsExpression(parent) ||
        ts.isSatisfiesExpression(parent) ||
        ts.isTypeAssertionExpression(parent)) &&
      parent.expression === current
    ) {
      current = parent
      continue
    }
    return current
  }
}

/**
 * The call-like expression this node is invoked through, seeing past the same
 * erasable wrappers `unwrapErased` sees through -- `(arr.map)(cb)` invokes
 * `arr.map` exactly as `arr.map(cb)` does, so a parenthesized or asserted
 * callee must resolve to the same call as an unwrapped one.
 *
 * One position question asked of `outermostErasureOf`'s answer: it finds the
 * node the call would actually see, and this asks whether that node is the
 * call's callee. It exists so a property access's own published value type can
 * ask "am I being invoked, and by which call" without a producer inventing its
 * own walk -- the exact kind of small, easily-drifted rule `unwrapErased`'s own
 * comment warns about.
 */
export const enclosingCallIfCallee = (node: ts.Node): ts.CallExpression | ts.NewExpression | ts.TaggedTemplateExpression | null => {
  const current = outermostErasureOf(node)
  const parent: ts.Node | undefined = current.parent
  if (parent === undefined) return null
  if ((ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.expression === current) return parent
  if (ts.isTaggedTemplateExpression(parent) && parent.tag === current) return parent
  return null
}

const isAssignmentOperator = (kind: ts.SyntaxKind): boolean => kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment

/** The access is written: an assignment target (directly or inside a destructuring pattern), `++`/`--`, or a loop head. */
export const isWriteTarget = (positioned: ts.Node): boolean => {
  let current = positioned
  let parent = current.parent
  while (
    (ts.isPropertyAssignment(parent) && parent.initializer === current) ||
    (ts.isShorthandPropertyAssignment(parent) && parent.name === current) ||
    ts.isSpreadAssignment(parent) ||
    ts.isSpreadElement(parent) ||
    ts.isObjectLiteralExpression(parent) ||
    ts.isArrayLiteralExpression(parent) ||
    ts.isParenthesizedExpression(parent)
  ) {
    current = parent
    parent = current.parent
  }
  if ((ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) && parent.operand === current)
    return parent.operator === ts.SyntaxKind.PlusPlusToken || parent.operator === ts.SyntaxKind.MinusMinusToken
  if ((ts.isForInStatement(parent) || ts.isForOfStatement(parent)) && parent.initializer === current) return true
  return ts.isBinaryExpression(parent) && parent.left === current && isAssignmentOperator(parent.operatorToken.kind)
}
