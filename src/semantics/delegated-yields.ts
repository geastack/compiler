import ts from '#typescript'
import { resolve } from 'node:path'

// Express whole-statement delegates as ordinary iteration and generator IR.
// An iterable such as a Set must acquire its iterator via for-of. Only a
// generator supplies next(input) and a completion value directly.
export function delegatedYields(program: ts.Program) {
  const prepared = new Map<string, string>()
  const checker = program.getTypeChecker()
  // Generator<T,void,unknown> alone cannot prove that the delegate ignores
  // next(v). Check the actual declaration before choosing for-of.
  const yieldsOnly = (operand: ts.Expression) => {
    if (!ts.isCallExpression(operand)) return false
    const declaration = checker.getResolvedSignature(operand)?.getDeclaration()
    if (!declaration || !ts.isFunctionDeclaration(declaration) || !declaration.asteriskToken || !declaration.body) return false
    if (declaration.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)) return false
    let valid = true
    const inspect = (node: ts.Node) => {
      if (ts.isFunctionLike(node)) return
      if (ts.isReturnStatement(node) && node.expression) valid = false
      if (ts.isYieldExpression(node) && (node.asteriskToken || !ts.isExpressionStatement(node.parent))) valid = false
      ts.forEachChild(node, inspect)
    }
    inspect(declaration.body)
    return valid
  }
  for (const file of program.getSourceFiles()) {
    if (file.isDeclarationFile || !file.text.includes('yield')) continue
    const text = file.text
    const edits: { start: number; end: number; value: string }[] = []
    const edit = (start: number, end: number, value: string) => edits.push({ start, end, value })
    let suffix = 0
    function fresh() {
      while (text.includes('__geaItem' + suffix)) suffix++
      return '__geaItem' + suffix++
    }
    function visit(n: ts.Node) {
      if (ts.isYieldExpression(n) && n.asteriskToken && !ts.isExpressionStatement(n.parent)) {
        const operand = n.expression
        const context = n.parent
        const binding =
          ts.isVariableDeclaration(context) &&
          context.initializer === n &&
          ts.isVariableDeclarationList(context.parent) &&
          context.parent.declarations.length === 1 &&
          ts.isVariableStatement(context.parent.parent) &&
          ts.isBlock(context.parent.parent.parent)
            ? context.parent.parent
            : null
        // Only hoist a whole initializer or return expression. Hoisting part
        // of a larger expression could reorder side effects or cross a guard.
        if (!operand || (!binding && !ts.isReturnStatement(context))) return
        else {
          const it = fresh(),
            step = fresh()
          const start = (binding ?? context).getStart(file)
          const prefix = binding ? text.slice(start, n.getStart(file)) : 'return '
          const block = binding ? '' : '{'
          const end = binding ? '' : ';}'
          const type = checker.getTypeAtLocation(operand)
          const symbol = type.getSymbol()
          const collection =
            symbol &&
            ['Set', 'Map', 'ReadonlySet', 'ReadonlyMap'].includes(symbol.name) &&
            symbol.declarations?.some((decl) => program.isSourceFileDefaultLibrary(decl.getSourceFile()))
          if (
            checker.isArrayType(type) ||
            checker.isTupleType(type) ||
            type.flags & ts.TypeFlags.StringLike ||
            collection ||
            yieldsOnly(operand)
          ) {
            edit(start, operand.getStart(file), block + 'for(const ' + it + ' of (')
            const completion = binding ? prefix + '(void 0)' : 'return;}'
            edit(operand.end, binding ? n.end : context.end, ')) { yield ' + it + '; } ' + completion)
          } else if (
            symbol?.name === 'Generator' &&
            symbol.declarations?.some((decl) => program.isSourceFileDefaultLibrary(decl.getSourceFile()))
          ) {
            edit(start, operand.getStart(file), block + 'const ' + it + '=(')
            edit(
              operand.end,
              binding ? n.end : context.end,
              ');let ' +
                step +
                '=' +
                it +
                '.next();while(' +
                step +
                '.done!==true){' +
                step +
                '=' +
                it +
                '.next(yield ' +
                step +
                '.value);}' +
                prefix +
                step +
                '.value' +
                end
            )
          }
        }
      }
      if (ts.isExpressionStatement(n) && ts.isYieldExpression(n.expression) && n.expression.asteriskToken && n.expression.expression) {
        const item = fresh()
        const expression = n.expression.expression
        edit(n.getStart(file), expression.getStart(file), 'for(const ' + item + ' of (')
        edit(expression.end, n.end, ')) { yield ' + item + '; }')
      }

      ts.forEachChild(n, visit)
    }
    visit(file)
    if (!edits.length || program.getSemanticDiagnostics(file).some((d) => d.category === ts.DiagnosticCategory.Error)) continue
    let output = '',
      cursor = 0
    for (const e of edits.sort((a, b) => a.start - b.start || a.end - b.end)) {
      if (e.start < cursor) {
        cursor = -1
        break
      }
      output += text.slice(cursor, e.start) + e.value
      cursor = e.end
    }
    if (cursor >= 0) prepared.set(resolve(file.fileName), output + text.slice(cursor))
  }
  return prepared
}
