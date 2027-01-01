import ts from '#typescript'
import { resolve } from 'node:path'
import { declaredIntegerWidthOf } from './declared-integers.js'

// Read the versioned unique-symbol payload through the checker. A user's
// unrelated numeric alias (including one named fixed) has no such payload.
function fractionOf(checker: ts.TypeChecker, type: ts.Type): number | undefined {
  if (!type.isIntersection() || !type.types.some((t) => t.flags & ts.TypeFlags.Number)) return
  for (const prop of checker.getPropertiesOfType(type)) {
    const decl = prop.declarations?.[0]
    if (!decl || !ts.isPropertySignature(decl) || !ts.isComputedPropertyName(decl.name)) continue
    const tuple = checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(prop, decl))
    if (!checker.isTupleType(tuple)) continue
    const [tag, width, f] = checker.getTypeArguments(tuple as ts.TypeReference)
    if (!tag?.isStringLiteral() || tag.value !== 'gea.fixed.v1') continue
    if (
      !width?.isNumberLiteral() ||
      width.value !== 32 ||
      !f?.isNumberLiteral() ||
      !Number.isInteger(f.value) ||
      f.value < 0 ||
      f.value > 30
    )
      throw new Error('fixed requires signed width 32 and a literal fractional width from 0 to 30')
    return f.value
  }
}

// Exact signed product followed by nearest rounding, ties toward +infinity.
// Decompose both words so even the residue product plus bias fits signed
// i32. High terms only need their low 32 bits. No double intermediates.
function product(x: string, y: string, s: number) {
  const mask = 2 ** s - 1
  const bias = 2 ** (s - 1)
  return `((((${x} >> ${s}) * ${y}) + ((${x} & ${mask}) * (${y} >> ${s})) + ((((${x} & ${mask}) * (${y} & ${mask})) + ${bias}) >> ${s})) | 0)`
}

export function prepareFixedPoint(program: ts.Program): Map<string, string> {
  const checker = program.getTypeChecker()
  const changed = new Map<string, string>()
  for (const file of program.getSourceFiles()) {
    if (file.isDeclarationFile) continue
    const scales = new Map<ts.Symbol, number>()
    function collect(node: ts.Node): void {
      if (ts.isVariableDeclaration(node) && node.type && ts.isTypeReferenceNode(node.type)) {
        const f = fractionOf(checker, checker.getTypeFromTypeNode(node.type))
        if (f !== undefined) {
          if (
            !ts.isIdentifier(node.name) ||
            !node.initializer ||
            !ts.isVariableDeclarationList(node.parent) ||
            !(node.parent.flags & ts.NodeFlags.Const) ||
            !ts.findAncestor(node, ts.isFunctionLike)
          )
            throw new Error('fixed storage requires an initialized local const')
          const symbol = checker.getSymbolAtLocation(node.name)
          if (!symbol) throw new Error('missing fixed binding identity')
          scales.set(symbol, f)
        }
      }
      ts.forEachChild(node, collect)
    }
    collect(file)
    if (!scales.size) continue
    function scale(node: ts.Node) {
      if (!ts.isIdentifier(node)) return
      const symbol = checker.getSymbolAtLocation(node)
      return symbol && scales.get(symbol)
    }
    function number(node: ts.Expression) {
      if (ts.isNumericLiteral(node)) return Number(node.text)
      if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(node.operand))
        return -Number(node.operand.text)
      return NaN
    }
    // Substitute only checker-resolved reads. Preserve evaluation order
    // and never duplicate an expression with effects.
    function render(node: ts.Node): string {
      if (ts.isVariableDeclaration(node) && node.type && node.initializer) {
        const f = scale(node.name)
        if (f !== undefined) return node.name.getText(file) + ': i32 = ' + encode(node.initializer, f)
      }
      if (ts.isShorthandPropertyAssignment(node)) {
        const sym = checker.getShorthandAssignmentValueSymbol(node)
        const f = sym && scales.get(sym)
        if (f !== undefined) return node.name.getText(file) + ': (' + node.name.getText(file) + ' / ' + 2 ** f + ')'
      }
      // In plain JS an explicit round at the raw boundary is useful.
      // In native code the stored numerator is already a signed integer.
      if (ts.isCallExpression(node) && node.arguments.length === 1 && ts.isPropertyAccessExpression(node.expression)) {
        const arg = node.arguments[0]!
        if (ts.isBinaryExpression(arg) && arg.operatorToken.kind === ts.SyntaxKind.AsteriskToken) {
          const f = scale(arg.left)
          const target = checker.getSymbolAtLocation(node.expression.name)
          const math = checker.resolveName('Math', node, ts.SymbolFlags.Value, false)
          if (
            f !== undefined &&
            number(arg.right) === 2 ** f &&
            math?.valueDeclaration &&
            program.isSourceFileDefaultLibrary(math.valueDeclaration.getSourceFile()) &&
            checker.getSymbolAtLocation(node.expression.expression) === math &&
            target === checker.getPropertyOfType(checker.getTypeAtLocation(node.expression.expression), 'round')
          )
            return arg.left.getText(file)
        }
      }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AsteriskToken) {
        const f = scale(node.left)
        if (f !== undefined && number(node.right) === 2 ** f) return node.left.getText(file)
      }
      const f = scale(node)
      if (f !== undefined && !ts.isTypeNode(node.parent)) return '(' + node.getText(file) + ' / ' + 2 ** f + ')'
      let cursor = node.getStart(file)
      let result = ''
      ts.forEachChild(node, (child) => {
        result += file.text.slice(cursor, child.getStart(file)) + render(child)
        cursor = child.end
      })
      return result + file.text.slice(cursor, node.end)
    }
    function encode(node: ts.Expression, f: number): string {
      if (ts.isParenthesizedExpression(node)) return encode(node.expression, f)
      const unit = 2 ** f
      const value = number(node)
      if (Number.isFinite(value)) return String(Math.round(value * unit) | 0)
      if (scale(node) === f) return node.getText(file)
      if (ts.isBinaryExpression(node)) {
        const { left, right, operatorToken } = node
        if (
          operatorToken.kind === ts.SyntaxKind.SlashToken &&
          number(right) === unit &&
          declaredIntegerWidthOf(checker.getTypeAtLocation(left)) === 'int32'
        )
          return render(left)
        const a = scale(left),
          b = scale(right)
        if (a !== undefined && b !== undefined) {
          const x = left.getText(file),
            y = right.getText(file)
          if (operatorToken.kind === ts.SyntaxKind.AsteriskToken) {
            const s = a + b - f
            if (s > 0 && s <= 15) return product(x, y, s)
            if (s <= 0) return `((${x} * ${y}) << ${-s})`
          }
          if (a === f && b === f && (operatorToken.kind === ts.SyntaxKind.PlusToken || operatorToken.kind === ts.SyntaxKind.MinusToken))
            return `((${x} ${operatorToken.kind === ts.SyntaxKind.PlusToken ? '+' : '-'} ${y}) | 0)`
        }
      }
      const math = checker.resolveName('Math', node, ts.SymbolFlags.Value, false)
      if (!math?.valueDeclaration?.getSourceFile().isDeclarationFile) throw new Error('fixed conversion requires the intrinsic Math object')
      return '(Math.round((' + render(node) + ') * ' + unit + ') | 0)'
    }
    changed.set(resolve(file.fileName), file.text.slice(0, file.getStart(file)) + render(file))
  }
  return changed
}
