import ts from '#typescript'

// An assertion on an empty literal supplies no runtime elements. When its
// sole writer forwards an explicit any[] rest parameter, a checked unwrap
// to the asserted primitive would invent a type check for each item. Only
// these unchecked values enter the fresh array. Keep other fields native.
export function uncheckedArraySpread(checker: ts.TypeChecker, spread: ts.SpreadElement) {
  const call = spread.parent
  if (
    !ts.isCallExpression(call) ||
    ts.isOptionalChain(call) ||
    call.arguments.length !== 1 ||
    !ts.isPropertyAccessExpression(call.expression) ||
    ts.isOptionalChain(call.expression) ||
    call.expression.name.text !== 'push' ||
    !ts.isExpressionStatement(call.parent) ||
    !ts.isIdentifier(spread.expression)
  )
    return
  const receiver = call.expression.expression
  const base = ts.isPropertyAccessExpression(receiver) ? receiver.expression : receiver
  if (!ts.isIdentifier(base)) return
  const rest = checker.getSymbolAtLocation(spread.expression)?.valueDeclaration
  if (
    !rest ||
    !ts.isParameter(rest) ||
    !rest.dotDotDotToken ||
    !rest.type ||
    !ts.isArrayTypeNode(rest.type) ||
    rest.type.elementType.kind !== ts.SyntaxKind.AnyKeyword ||
    checker.getTypeAtLocation(spread.expression) !== checker.getTypeFromTypeNode(rest.type)
  )
    return
  const binding = checker.getSymbolAtLocation(base)?.valueDeclaration
  if (
    !binding ||
    !ts.isVariableDeclaration(binding) ||
    !ts.isIdentifier(binding.name) ||
    binding.type ||
    !binding.initializer ||
    !ts.isVariableDeclarationList(binding.parent) ||
    !(binding.parent.flags & ts.NodeFlags.Const) ||
    !ts.isVariableStatement(binding.parent.parent)
  )
    return
  const scope = binding.parent.parent.parent
  if (!ts.isBlock(scope) || !ts.isFunctionDeclaration(scope.parent) || scope.parent.type) return
  const last = scope.statements.at(-1)
  if (
    !last ||
    !ts.isReturnStatement(last) ||
    !last.expression ||
    !ts.isIdentifier(last.expression) ||
    checker.getSymbolAtLocation(last.expression)?.valueDeclaration !== binding
  )
    return
  let assertion = binding.initializer
  let key: string | undefined
  if (ts.isPropertyAccessExpression(receiver)) {
    const property = checker.getSymbolAtLocation(receiver.name)?.valueDeclaration
    if (
      !property ||
      !ts.isPropertyAssignment(property) ||
      property.parent !== binding.initializer ||
      !ts.isObjectLiteralExpression(binding.initializer) ||
      !binding.initializer.properties.every((p) => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text !== '__proto__')
    )
      return
    key = receiver.name.text
    assertion = property.initializer
  }
  if (
    !ts.isAsExpression(assertion) ||
    !ts.isArrayLiteralExpression(assertion.expression) ||
    assertion.expression.elements.length ||
    !ts.isArrayTypeNode(assertion.type)
  )
    return
  const element = assertion.type.elementType
  if (
    element.kind !== ts.SyntaxKind.StringKeyword &&
    element.kind !== ts.SyntaxKind.NumberKeyword &&
    element.kind !== ts.SyntaxKind.BooleanKeyword
  )
    return
  const signature = checker.getResolvedSignature(call)?.getDeclaration()
  if (
    !signature ||
    !signature.getSourceFile().hasNoDefaultLib ||
    !ts.isMethodSignature(signature) ||
    !ts.isInterfaceDeclaration(signature.parent) ||
    signature.parent.name.text !== 'Array' ||
    !checker.isArrayType(checker.getTypeAtLocation(receiver))
  )
    return

  // Check every occurrence during the existing second census. A shorthand
  // property or closure can leak the whole container just as an ordinary
  // alias can. Only direct assignments to a distinct sibling are harmless.
  const allowed = (id: ts.Identifier) => {
    if (id === base || id === binding.name || id === last.expression || id.pos < scope.pos || id.end > scope.end) return true
    const access = id.parent
    if (key === undefined || !ts.isPropertyAccessExpression(access) || access.expression !== id || access.name.text === key) return false
    const assignment = access.parent
    return ts.isBinaryExpression(assignment) && assignment.left === access && assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken
  }
  return { name: base.text, element, allowed }
}
