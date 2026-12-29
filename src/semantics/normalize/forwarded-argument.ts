import ts from '#typescript'
import { unwrapErasedExpression } from './producers/erasure.js'

// Resolve only a pure projection. A parameter annotation is erased even
// when a call through any supplies a value outside the annotated domain.
function returned(node: ts.Expression) {
  const fn = unwrapErasedExpression(node)
  if (!(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) || fn.asteriskToken || fn.modifiers?.length) return null
  const body = fn.body
  const first = ts.isBlock(body) ? body.statements[0] : undefined
  const value = ts.isBlock(body)
    ? body.statements.length === 1 && first && ts.isReturnStatement(first)
      ? first.expression
      : undefined
    : body
  if (!value || fn.parameters.some((p) => !ts.isIdentifier(p.name) || p.initializer || p.modifiers?.length)) return null
  const firstName = fn.parameters[0]?.name
  const parameters = firstName && ts.isIdentifier(firstName) && firstName.text === 'this' ? fn.parameters.slice(1) : fn.parameters
  return { parameters, value: unwrapErasedExpression(value) }
}

/** A local immutable rest forwarder invoking a fresh projection function
 * cannot observe or change any other argument. The call site still
 * evaluates every argument, including the ones the projection ignores. */
export function forwardedArgument(checker: ts.TypeChecker, call: ts.CallExpression): number | undefined {
  const first = call.arguments[0]
  if (!first || call.questionDotToken || !ts.isIdentifier(call.expression) || call.arguments.length < 2) return
  const callback = unwrapErasedExpression(first)
  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback)) return
  const declaration = checker.getSymbolAtLocation(call.expression)?.valueDeclaration
  if (
    !declaration ||
    !ts.isVariableDeclaration(declaration) ||
    declaration.type?.kind !== ts.SyntaxKind.AnyKeyword ||
    !ts.isIdentifier(declaration.name) ||
    !declaration.initializer ||
    !ts.isVariableDeclarationList(declaration.parent) ||
    !(declaration.parent.flags & ts.NodeFlags.Const) ||
    !ts.isVariableStatement(declaration.parent.parent) ||
    !ts.isBlock(declaration.parent.parent.parent) ||
    call.arguments.some(ts.isSpreadElement)
  )
    return
  // A nested closure can execute before initialization. Only fold
  // after a completed declaration in the same execution context.
  const owner = declaration.parent.parent.parent
  if (
    call.pos < declaration.parent.parent.end ||
    ts.findAncestor(call, (n) => ts.isBlock(n) || ts.isFunctionLike(n) || ts.isClassLike(n)) !== owner
  )
    return
  const forward = returned(declaration.initializer)
  const projection = returned(callback)
  if (
    !forward ||
    forward.parameters.length !== 2 ||
    !projection ||
    !ts.isIdentifier(projection.value) ||
    projection.parameters.some((p) => p.dotDotDotToken)
  )
    return
  const [fn, tail] = forward.parameters
  const invoke = forward.value
  if (
    !fn ||
    !tail?.dotDotDotToken ||
    !ts.isCallExpression(invoke) ||
    invoke.questionDotToken ||
    invoke.arguments.length !== 1 ||
    !ts.isIdentifier(invoke.expression) ||
    checker.getSymbolAtLocation(invoke.expression)?.valueDeclaration !== fn
  )
    return
  const spread = invoke.arguments[0]!
  if (
    !ts.isSpreadElement(spread) ||
    !ts.isIdentifier(spread.expression) ||
    checker.getSymbolAtLocation(spread.expression)?.valueDeclaration !== tail
  )
    return
  const param = checker.getSymbolAtLocation(projection.value)?.valueDeclaration
  const index = projection.parameters.findIndex((p) => p === param)
  if (index >= 0 && index + 1 < call.arguments.length) return index + 1
}
