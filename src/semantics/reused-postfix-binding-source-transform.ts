import ts from '#typescript'

/** A function-local var can reuse its name for incompatible temporaries in
 * the two arms of a conditional. Split the overwritten live ranges while
 * keeping each postfix evaluation in its original arm and position. */
export const reusedPostfixBindingSourceTransform = ({
  fileName,
  text
}: {
  readonly fileName: string
  readonly text: string
}): string | null => {
  if (!/\.[cm]?jsx?$/i.test(fileName) || !text.includes('++')) return null
  const file = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true)
  const claimed = new Set<ts.VariableDeclaration>()
  const edits: { start: number; end: number; text: string }[] = []
  const unwrap = (node: ts.Expression): ts.Expression => {
    while (ts.isParenthesizedExpression(node)) node = node.expression
    return node
  }
  const resetOf = (input: ts.Expression): ts.BinaryExpression | null => {
    const node = unwrap(input)
    return ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(node.left) &&
      ts.isPostfixUnaryExpression(unwrap(node.right))
      ? node
      : null
  }
  const split = (node: ts.IfStatement): void => {
    const { thenStatement: then, elseStatement: alternate } = node
    if (!ts.isBlock(then) || !alternate || !ts.isExpressionStatement(alternate)) return
    const sequence = alternate.expression
    if (!ts.isBinaryExpression(sequence) || sequence.operatorToken.kind !== ts.SyntaxKind.CommaToken) return
    const otherReset = resetOf(sequence.left)
    if (!otherReset || !ts.isIdentifier(otherReset.left)) return
    const name = otherReset.left.text
    const index = then.statements.findIndex((statement) => {
      if (!ts.isExpressionStatement(statement)) return false
      const reset = resetOf(statement.expression)
      return reset && ts.isIdentifier(reset.left) && reset.left.text === name
    })
    if (index < 0) return
    const statement = then.statements[index]!
    if (!ts.isExpressionStatement(statement)) return
    const first = resetOf(statement.expression)!
    if (first !== statement.expression) return
    const owner = ts.findAncestor(node.parent, ts.isFunctionLike)
    if (!owner || ts.findAncestor(node.parent, (parent) => (parent === owner ? 'quit' : ts.isIterationStatement(parent, false)))) return
    let declaration: ts.VariableDeclaration | undefined
    let closed = true
    const reads: ts.Identifier[] = []
    const scan = (child: ts.Node): void => {
      if (!closed) return
      if (ts.isWithStatement(child) || (ts.isIdentifier(child) && child.text === 'eval')) {
        closed = false
        return
      }
      if (ts.isIdentifier(child) && child.text === name) {
        const parent = child.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === child) return
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) {
          closed = false
          return
        }
        if (ts.isVariableDeclaration(parent) && parent.name === child) {
          if (declaration) closed = false
          declaration = parent
        } else if (
          ('name' in parent && parent.name === child) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        ) {
          closed = false
        } else if (child !== first.left && child !== otherReset.left) {
          const start = child.getStart(file)
          if (start >= first.getStart(file) && start < first.end) closed = false
          else if (start >= first.end && start < then.end) reads.push(child)
          else if (start >= sequence.right.getStart(file) && start < alternate.end) reads.push(child)
          else if (start >= first.getStart(file)) closed = false
        }
      }
      ts.forEachChild(child, scan)
    }
    ts.forEachChild(owner, scan)
    if (!closed || !declaration?.initializer || declaration.getStart(file) >= first.getStart(file)) return
    if (!ts.isVariableDeclarationList(declaration.parent) || (declaration.parent.flags & ts.NodeFlags.BlockScoped) !== 0) return
    if (ts.getJSDocType(declaration) || claimed.has(declaration)) return
    claimed.add(declaration)
    let fresh = '__gea_postfix_' + name
    while (text.includes(fresh)) fresh += '_'
    const add = (start: number, end: number, replacement: string): void => {
      edits.push({ start, end, text: replacement })
    }
    add(first.left.getStart(file), first.left.end, 'let ' + fresh)
    add(alternate.getStart(file), sequence.right.getStart(file), '{ let ' + fresh + ' = ' + otherReset.right.getText(file) + '; ')
    add(alternate.end, alternate.end, ' }')
    for (const read of reads) add(read.getStart(file), read.end, fresh)
  }
  const visit = (node: ts.Node): void => {
    if (ts.isIfStatement(node)) split(node)
    ts.forEachChild(node, visit)
  }
  visit(file)
  if (!edits.length) return null
  let rewritten = text
  for (const edit of edits.sort((left, right) => right.start - left.start)) {
    rewritten = rewritten.slice(0, edit.start) + edit.text + rewritten.slice(edit.end)
  }
  return rewritten
}
