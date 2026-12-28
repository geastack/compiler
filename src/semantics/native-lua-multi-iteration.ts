import ts from '#typescript'
import { luaIterationAt, luaMultiPayload, luaOperatorAt } from './normalize/lua-operators.js'

// A multi-value iterator can exhaust its sequence without yielding a row.
// Recover the tuple layout from its declared protocol, then check every
// row of a private literal array against it when the source is rechecked.
export function nativeMultiIteration(checker: ts.TypeChecker, collectors: ((node: ts.Node) => void)[], fresh: () => string) {
  function tupleAt(node: ts.TypeNode) {
    if (luaIterationAt(checker, node) !== 'MultiIterable') return
    const type = checker.getReturnTypeOfSignature(checker.getTypeFromTypeNode(node).getCallSignatures()[0]!)
    const tuple = type.isIntersection() && luaMultiPayload(checker, type)
    if (!tuple || !checker.isTupleType(tuple)) return
    const flags = (tuple as ts.TupleTypeReference).target.elementFlags
    if (!flags.length || flags.some((f) => f !== ts.ElementFlags.Required)) return
    return { type: checker.typeToString(tuple, node, ts.TypeFormatFlags.NoTruncation), arity: flags.length }
  }
  const sources = new Map<ts.Node, string>()
  const rows = new Set<ts.Node>()
  const calls = new Map<ts.Node, string>()
  const closures = new Map<ts.Node, ts.ArrowFunction>()
  function collect(node: ts.Node) {
    if (!ts.isAsExpression(node) || node.type.kind !== ts.SyntaxKind.AnyKeyword || !ts.isReturnStatement(node.parent)) return
    const owner = ts.findAncestor(node.parent, ts.isFunctionLike)
    if (!owner || !ts.isFunctionLike(owner) || !owner.type) return
    const tuple = tupleAt(owner.type)
    if (!tuple) return
    let fn = node.expression
    while (ts.isParenthesizedExpression(fn)) fn = fn.expression
    if (!ts.isArrowFunction(fn) || fn.parameters.length || fn.modifiers?.length || !ts.isBlock(fn.body)) return
    // Find the sole value-producing return independent of declaration and
    // guard order. The rechecked body must narrow the row before spreading.
    const returns: ts.Expression[] = []
    function collectReturns(n: ts.Node) {
      if (ts.isFunctionLike(n)) return
      if (ts.isReturnStatement(n) && n.expression) returns.push(n.expression)
      ts.forEachChild(n, collectReturns)
    }
    collectReturns(fn.body)
    const result = returns[0]
    if (
      returns.length !== 1 ||
      !result ||
      !ts.isCallExpression(result) ||
      luaOperatorAt(checker, result, new Set())?.name !== 'MultiFunction'
    )
      return
    const [spread] = result.arguments
    if (!spread || !ts.isSpreadElement(spread) || !ts.isIdentifier(spread.expression)) return
    const row = checker.getSymbolAtLocation(spread.expression)?.valueDeclaration
    if (
      !row ||
      !ts.isVariableDeclaration(row) ||
      !ts.isIdentifier(row.name) ||
      row.type ||
      !(row.parent.flags & ts.NodeFlags.Const) ||
      !row.initializer ||
      !ts.isElementAccessExpression(row.initializer) ||
      !ts.isIdentifier(row.initializer.expression) ||
      ts.findAncestor(row, ts.isFunctionLike) !== fn
    )
      return
    const data = checker.getSymbolAtLocation(row.initializer.expression)?.valueDeclaration
    if (
      !data ||
      !ts.isVariableDeclaration(data) ||
      !ts.isIdentifier(data.name) ||
      data.type ||
      !(data.parent.flags & ts.NodeFlags.Const) ||
      !data.initializer ||
      !ts.isArrayLiteralExpression(data.initializer) ||
      ts.findAncestor(data, ts.isFunctionLike) !== owner
    )
      return
    if (
      !data.initializer.elements.every(
        (e) =>
          ts.isArrayLiteralExpression(e) &&
          e.elements.length === tuple.arity &&
          e.elements.every((v) => !ts.isSpreadElement(v) && !ts.isOmittedExpression(v))
      )
    )
      return
    const read = row.initializer,
      dataName = data.name
    const rowName = row.name,
      spreadName = spread.expression
    let shared = false
    function uses(n: ts.Node) {
      if (
        ts.isIdentifier(n) &&
        n.text === dataName.text &&
        n !== dataName &&
        n !== read.expression &&
        checker.getSymbolAtLocation(n)?.valueDeclaration === data
      )
        shared = true
      if (
        ts.isIdentifier(n) &&
        n.text === rowName.text &&
        n !== rowName &&
        n !== spreadName &&
        checker.getSymbolAtLocation(n)?.valueDeclaration === row
      ) {
        const p = n.parent
        if (!ts.isIfStatement(p) && !(ts.isPrefixUnaryExpression(p) && p.operator === ts.SyntaxKind.ExclamationToken)) shared = true
      }
      ts.forEachChild(n, uses)
    }
    uses(owner)
    if (
      shared ||
      !checker.isArrayType(checker.getTypeAtLocation(read.expression)) ||
      !(checker.getTypeAtLocation(read.argumentExpression).flags & ts.TypeFlags.NumberLike)
    )
      return
    sources.set(data.name, `${data.name.text}:(${tuple.type})[]`)
    rows.add(read)
    const name = row.name.text
    calls.set(result, `([${Array.from({ length: tuple.arity }, (_, i) => name + '[' + i + ']').join(',')}] as ${tuple.type})`)
    closures.set(node, fn)
  }
  collectors.push(collect)
  return (
    node: ts.Node,
    render: (node: ts.Node) => string,
    guarded: (node: ts.ElementAccessExpression, render: (node: ts.Node) => string) => string
  ): string | undefined => {
    if (sources.has(node)) return sources.get(node)
    if (calls.has(node)) return calls.get(node)
    const closure = closures.get(node)
    if (closure) return '(' + render(closure) + ')'
    if (ts.isElementAccessExpression(node) && rows.has(node)) return `(()=>{${guarded(node, render)}})()`
    if (ts.isTypeReferenceNode(node)) {
      const tuple = tupleAt(node)
      if (tuple) return `(()=>(${tuple.type})|undefined)`
    }
    if (
      ts.isVariableDeclaration(node) &&
      !node.type &&
      ts.isArrayBindingPattern(node.name) &&
      node.initializer &&
      ts.isCallExpression(node.initializer) &&
      luaIterationAt(checker, node.initializer.expression) === 'MultiIterable' &&
      node.name.elements.every((e) => ts.isBindingElement(e) && ts.isIdentifier(e.name) && !e.initializer && !e.dotDotDotToken)
    ) {
      const temp = fresh()
      return [temp + '=' + render(node.initializer), ...node.name.elements.map((e, i) => render(e) + '=' + temp + '?.[' + i + ']')].join(
        ','
      )
    }
    return
  }
}
