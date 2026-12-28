import ts from '#typescript'
import { luaIterationAt } from './normalize/lua-operators.js'

function concretePairs(checker: ts.TypeChecker, type: ts.Type, at: ts.Node) {
  const member = checker.getPropertyOfType(type, '__pairs')
  if (!member?.declarations?.some((decl) => ts.isMethodDeclaration(decl) && decl.body)) return false
  const factory = checker.getTypeOfSymbolAtLocation(member, at).getCallSignatures()
  if (factory.length !== 1 || factory[0]!.parameters.length) return false
  const next = checker.getReturnTypeOfSignature(factory[0]!).getCallSignatures()
  return next.length === 1 && !next[0]!.parameters.length
}

export function nativePairs(
  checker: ts.TypeChecker,
  node: ts.Node,
  render: (node: ts.Node) => string,
  fresh: () => string,
  objectMembers: Set<string>
) {
  if (ts.isAsExpression(node)) {
    const kind = luaIterationAt(checker, node)
    if (kind !== 'Pairs' && kind !== 'PairsKey') return
    let expr = node.expression
    while (ts.isParenthesizedExpression(expr) || (ts.isAsExpression(expr) && expr.type.kind === ts.SyntaxKind.UnknownKeyword))
      expr = expr.expression
    if (concretePairs(checker, checker.getTypeAtLocation(expr), expr)) return '(' + render(expr) + ')'
    // Keep an asserted data literal in its own typed representation.
    if (
      ts.isObjectLiteralExpression(expr) &&
      expr.properties.every((p) => ts.isPropertyAssignment(p) && !ts.isComputedPropertyName(p.name))
    )
      return '(' + render(expr) + ')'
    return
  }
  if (!ts.isForOfStatement(node) || node.awaitModifier) return
  const kind = luaIterationAt(checker, node.expression)
  if (kind !== 'Pairs' && kind !== 'PairsKey') return
  const variable = ts.isVariableDeclarationList(node.initializer)
  const binding = variable ? node.initializer.declarations[0]!.name : node.initializer
  const wholePair = kind === 'Pairs' && ts.isIdentifier(binding)
  if (kind === 'Pairs' && !wholePair && !ts.isArrayBindingPattern(binding) && !ts.isArrayLiteralExpression(binding)) return
  const collection = render(node.expression),
    target = render(node.initializer),
    body = render(node.statement)
  const type = checker.getTypeAtLocation(node.expression)
  if (concretePairs(checker, type, node.expression)) {
    const iter = fresh(),
      result = fresh()
    const value = kind === 'Pairs' ? result : result + '[0]'
    const bind = variable ? target + '=' + value : '(' + target + '=' + value + ')'
    const key = checker.getTypeAtLocation(binding)
    const guard =
      kind === 'PairsKey' && key.flags & ts.TypeFlags.StringLike
        ? `if(typeof ${result}[0]!=="string")throw "invalid string key from __pairs";`
        : ''
    return `for(const ${iter}=(${collection}).__pairs();;){
      const ${result}=${iter}();
      if(${result}==null||${result}[0]==null)break;
      ${guard}${bind};${body}
    }`
  }
  const declaredKey =
    type.aliasTypeArguments?.[0] ?? (type.flags & ts.TypeFlags.Object ? checker.getTypeArguments(type as ts.TypeReference)[0] : undefined)
  if (!declaredKey || !(declaredKey.flags & ts.TypeFlags.StringLike)) return
  const object = checker.resolveName('Object', node, ts.SymbolFlags.Value, false)
  if (!object?.declarations?.every((d) => d.getSourceFile().hasNoDefaultLib)) return
  if (ts.isLabeledStatement(node.parent)) return
  // The extension library itself overloads Object.keys for pairs, so
  // that member cannot certify a standard own-key enumeration. Snapshot
  // the enumerable own keys directly, then read each value when visited.
  objectMembers.add('hasOwn')
  const data = fresh(),
    key = fresh(),
    keys = fresh()
  const snapshot = `const ${data}=(${collection});const ${keys}:string[]=[];
    for(const ${key} in ${data})if(Object.hasOwn(${data},${key}))${keys}[${keys}.length]=${key};`
  if (kind === 'PairsKey') return `{${snapshot}for(${target} of ${keys})${body}}`
  // Iterable<[K, V]> gives each step a fresh mutable pair. Keep the
  // key and value separately typed without casting either to a wider type.
  const pair = `[${key},${data}[${key} as keyof typeof ${data}]]`
  const value = wholePair ? pair + ' satisfies [unknown, unknown]' : pair + ' as const'
  const bind = variable ? target + '=' + value : '(' + target + '=' + value + ')'
  return `{${snapshot}for(const ${key} of ${keys}){
    ${bind};${body}
  }}`
}
