import ts from '#typescript'
import { isAmbientDeclaration } from './ambient.js'
import { luaMultiType } from './normalize/lua-operators.js'

// Lua's select("#", ...) observes the arity of the argument frame, including
// nil values. In an extension-enabled module the ambient count overload is
// a host declaration. A user function, a script global with mutable aliases,
// or an escaped reference does not establish that contract.
export function nativeLuaSelect(checker: ts.TypeChecker, file: ts.SourceFile, collectors: ((node: ts.Node) => void)[]) {
  const identifiers = (file as ts.SourceFile & { identifiers?: ReadonlyMap<string, string> }).identifiers
  if (!ts.isExternalModule(file) || identifiers?.has('select') === false) return
  let host: ts.Symbol | undefined
  const escaped = new Set<ts.Symbol>()
  collectors.push((node) => {
    if (!ts.isIdentifier(node) || node.text !== 'select') return
    const parent = node.parent
    if (ts.isCallExpression(parent) && parent.expression === node) return
    const symbol = ts.isShorthandPropertyAssignment(parent)
      ? checker.getShorthandAssignmentValueSymbol(parent)
      : checker.getSymbolAtLocation(node)
    if (!symbol) return
    if (!ts.isFunctionDeclaration(parent) || parent.name !== node) {
      escaped.add(symbol)
      return
    }
    if (
      parent.parent !== file ||
      parent.body ||
      !isAmbientDeclaration(parent) ||
      parent.modifiers?.some((m) => m.kind !== ts.SyntaxKind.DeclareKeyword) ||
      symbol.declarations?.length !== 1 ||
      parent.parameters.length !== 3 ||
      parent.typeParameters?.length !== 1 ||
      parent.type?.kind !== ts.SyntaxKind.NumberKeyword
    )
      return
    const [self, index, rest] = parent.parameters
    if (
      !self ||
      !ts.isIdentifier(self.name) ||
      self.name.text !== 'this' ||
      self.type?.kind !== ts.SyntaxKind.VoidKeyword ||
      !index?.type ||
      index.questionToken ||
      !ts.isLiteralTypeNode(index.type) ||
      !ts.isStringLiteral(index.type.literal) ||
      index.type.literal.text !== '#' ||
      !rest?.dotDotDotToken ||
      !rest.type ||
      !ts.isArrayTypeNode(rest.type) ||
      checker.getTypeAtLocation(rest.type.elementType) !== checker.getTypeAtLocation(parent.typeParameters[0]!)
    )
      return
    host = symbol
  })
  return (node: ts.CallExpression, render: (node: ts.Node) => string) => {
    if (
      !host ||
      escaped.has(host) ||
      !ts.isIdentifier(node.expression) ||
      node.expression.text !== 'select' ||
      node.questionDotToken ||
      checker.getSymbolAtLocation(node.expression) !== host
    )
      return
    const [mode, ...values] = node.arguments
    if (!mode || !ts.isStringLiteralLike(mode) || mode.text !== '#') return
    // A normal argument holds one value even when its type is a branded
    // tuple. Only explicit spread forwards the iterator's multiple results.
    let tail = ''
    const last = values.at(-1)
    if (last && ts.isSpreadElement(last)) {
      if (!ts.isCallExpression(last.expression) || !luaMultiType(checker, checker.getTypeAtLocation(last.expression))) return
      values.pop()
      tail = ' + (' + render(last.expression) + ').length'
    }
    if (values.some(ts.isSpreadElement)) return
    const effects = values.map((value) => 'void (' + render(value) + ')')
    return '(' + [...effects, '(' + values.length + ' as number)' + tail].join(', ') + ')'
  }
}
