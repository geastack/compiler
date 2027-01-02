import ts from '#typescript'
import { unwrapErasedExpression } from './producers/erasure.js'

// An empty set of inferred calls cannot retire a declaration whose value
// escapes in a returned record. A caller of the factory can enter its methods
// later, through another closure. Retain their direct callees transitively,
// without turning a closed cycle of dead callers into a root.
export const retainedCallableDeclarations = (
  unentered: ReadonlySet<ts.Node>,
  checker: ts.TypeChecker,
  excluded: (site: ts.Expression) => boolean
): ReadonlySet<ts.FunctionDeclaration> => {
  const retained = new Set<ts.FunctionDeclaration>()
  const pending = new Set<ts.FunctionDeclaration>()
  const files = new Set<ts.SourceFile>()
  for (const body of unentered) if (ts.isFunctionDeclaration(body)) files.add(body.getSourceFile())
  const enqueue = (value: ts.Expression): void => {
    const name = unwrapErasedExpression(value)
    if (!ts.isIdentifier(name)) return
    // The shorthand's property symbol is distinct from its local value.
    const symbol = ts.isShorthandPropertyAssignment(name.parent)
      ? checker.getShorthandAssignmentValueSymbol(name.parent)
      : checker.getSymbolAtLocation(name)
    const body = symbol?.valueDeclaration
    if (body && ts.isFunctionDeclaration(body) && body.body && !excluded(name)) pending.add(body)
  }
  const publication = (node: ts.Node): void => {
    const expression = ts.isReturnStatement(node)
      ? node.expression
      : ts.isArrowFunction(node) && !ts.isBlock(node.body)
        ? node.body
        : undefined
    if (!expression) return
    const record = unwrapErasedExpression(expression)
    if (!ts.isObjectLiteralExpression(record)) return
    for (const property of record.properties) {
      if (ts.isShorthandPropertyAssignment(property)) enqueue(property.name)
      else if (ts.isPropertyAssignment(property)) enqueue(property.initializer)
    }
  }
  const roots = (node: ts.Node): void => {
    if (unentered.has(node)) return
    publication(node)
    ts.forEachChild(node, roots)
  }
  for (const file of files) roots(file)
  const walk = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return
    publication(node)
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) enqueue(node.expression)
    ts.forEachChild(node, walk)
  }
  for (const owner of pending) {
    if (unentered.has(owner)) retained.add(owner)
    if (owner.body) walk(owner.body)
  }
  return retained
}
