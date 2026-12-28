import ts from '#typescript'

/**
 * A tagged call supplies one cooked template array and one actual
 * argument per substitution. A rest index beyond that frame reads
 * undefined even if noUncheckedIndexedAccess is off. Preserve that
 * possibility through the inferred return and its callers. Only widen
 * the view at the read, leaving the actual rest array packed as T[].
 */
export function taggedRestReads(program: ts.Program): Map<string, string> {
  const prepared = new Map<string, string>()
  if (program.getCompilerOptions().noUncheckedIndexedAccess) return prepared
  for (const file of program.getSourceFiles()) {
    if (
      file.isDeclarationFile ||
      !(file.fileName.endsWith('.ts') || file.fileName.endsWith('.tsx')) ||
      !file.text.includes('...') ||
      !file.text.includes('`')
    )
      continue
    const reads = new Map<number, ts.Identifier>()
    const inspect = (call: ts.TaggedTemplateExpression) => {
      const checker = program.getTypeChecker()
      const fn = checker.getResolvedSignature(call)?.getDeclaration()
      if (
        !fn ||
        fn.getSourceFile() !== file ||
        !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn) || ts.isFunctionDeclaration(fn) || ts.isMethodDeclaration(fn)) ||
        fn.type ||
        !fn.body
      )
        return
      const rest = fn.parameters.at(-1)
      if (!rest?.dotDotDotToken || !ts.isIdentifier(rest.name) || !rest.type || !ts.isArrayTypeNode(rest.type)) return
      const body = fn.body
      const statement = ts.isBlock(body) && body.statements.length === 1 ? body.statements[0] : undefined
      const value = ts.isBlock(body) ? (statement && ts.isReturnStatement(statement) ? statement.expression : undefined) : body
      if (
        !value ||
        !ts.isElementAccessExpression(value) ||
        !ts.isIdentifier(value.expression) ||
        !ts.isNumericLiteral(value.argumentExpression)
      )
        return
      if (checker.getSymbolAtLocation(value.expression) !== checker.getSymbolAtLocation(rest.name)) return
      const count = 1 + (ts.isTemplateExpression(call.template) ? call.template.templateSpans.length : 0)
      const fixed = fn.parameters.length - 1 - (fn.parameters[0]?.name.getText(file) === 'this' ? 1 : 0)
      if (Number(value.argumentExpression.text) >= Math.max(0, count - fixed)) reads.set(value.expression.getStart(file), value.expression)
    }
    const walk = (n: ts.Node): void => {
      if (ts.isTaggedTemplateExpression(n)) inspect(n)
      ts.forEachChild(n, walk)
    }
    walk(file)
    if (!reads.size) continue
    let text = file.text
    for (const [start, node] of [...reads].sort(([a], [b]) => b - a)) {
      const name = node.getText(file)
      text = text.slice(0, start) + '(' + name + ' as (typeof ' + name + '[number] | undefined)[])' + text.slice(node.end)
    }
    prepared.set(file.fileName, text)
  }
  return prepared
}
