import ts from '#typescript'

/** Separate a callback temporary when each new loop iteration resets the
 * parameter and the callback arm exits the loop. Keep the original assignment
 * spelling so the recipient sees the same inferred function name. */
export const reusedSwitchCallbackSourceTransform = ({
  fileName,
  text
}: {
  readonly fileName: string
  readonly text: string
}): string | null => {
  if (!/\.[cm]?jsx?$/i.test(fileName) || !text.includes('switch') || !text.includes('break')) return null
  const file = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true)
  let strict = ts.isExternalModule(file)
  for (const statement of file.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break
    const directive = statement.expression.getText(file)
    if (directive === "'use strict'" || directive === '"use strict"') strict = true
  }
  if (!strict) return null

  const edits: { offset: number; text: string }[] = []
  const assignmentOf = (statement: ts.Statement): ts.BinaryExpression | null =>
    ts.isExpressionStatement(statement) &&
    ts.isBinaryExpression(statement.expression) &&
    statement.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken
      ? statement.expression
      : null
  const split = (clause: ts.CaseOrDefaultClause): void => {
    const assigned = clause.statements.at(-3)
    const invoked = clause.statements.at(-2)
    const exited = clause.statements.at(-1)
    if (!assigned || !invoked || !exited || !ts.isBreakStatement(exited) || !exited.label) return
    const store = assignmentOf(assigned)
    if (!store || !ts.isIdentifier(store.left) || !ts.isFunctionExpression(store.right)) return
    if (!ts.isExpressionStatement(invoked) || !ts.isCallExpression(invoked.expression)) return
    const name = store.left.text
    const uses = invoked.expression.arguments.filter((argument) => ts.isIdentifier(argument) && argument.text === name)
    if (uses.length === 0) return

    const selection = clause.parent.parent
    const positioned = ts.isLabeledStatement(selection.parent) ? selection.parent : selection
    const resetBlock = positioned.parent
    if (!ts.isBlock(resetBlock)) return
    const reset = resetBlock.statements
      .slice(0, resetBlock.statements.indexOf(positioned))
      .map(assignmentOf)
      .find((write) => write && ts.isIdentifier(write.left) && write.left.text === name)
    if (!reset || !ts.isIdentifier(reset.right) || reset.right.text === name) return
    const guarded = resetBlock.parent
    if (!ts.isIfStatement(guarded) || guarded.thenStatement !== resetBlock || guarded.elseStatement) return
    const tryBlock = guarded.parent
    if (
      !ts.isBlock(tryBlock) ||
      !ts.isTryStatement(tryBlock.parent) ||
      tryBlock.parent.tryBlock !== tryBlock ||
      tryBlock.parent.finallyBlock
    )
      return
    const attempt = tryBlock.parent
    const loop = attempt.parent
    if (!ts.isDoStatement(loop) || !ts.isNumericLiteral(loop.expression) || !ts.isLabeledStatement(loop.parent)) return
    const label = loop.parent
    if (label.label.text !== exited.label.text || !ts.isBlock(label.parent)) return
    const owner = label.parent.parent
    if (!ts.isFunctionDeclaration(owner) || owner.body !== label.parent) return
    const parameter = owner.parameters.find((one) => ts.isIdentifier(one.name) && one.name.text === name)
    if (!parameter || parameter.initializer || parameter.dotDotDotToken) return

    // No captured or aliased parameter, no exceptional-path observation,
    // and no read before the reset on a subsequent iteration.
    const loopStart = loop.getStart(file)
    const resetStart = reset.getStart(file)
    const assignStart = assigned.getStart(file)
    const catchStart = attempt.catchClause?.getStart(file)
    const safe = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return false
      if (ts.isIdentifier(node) && node.text === name && node !== parameter.name) {
        if (ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) return true
        const start = node.getStart(file)
        if (
          ts.findAncestor(node, ts.isFunctionLike) !== owner ||
          start >= label.end ||
          (start >= loopStart && start < resetStart) ||
          (catchStart !== undefined && start >= catchStart && start < attempt.catchClause!.end) ||
          (start >= assignStart && start < exited.end && node !== store.left && !uses.some((use) => use === node)) ||
          ('name' in node.parent && node.parent.name === node)
        )
          return false
      }
      return ts.forEachChild(node, (child) => (safe(child) ? undefined : true)) !== true
    }
    if (!safe(owner)) return
    edits.push({ offset: assignStart, text: '{ let ' + name + '; ' }, { offset: exited.end, text: ' }' })
  }
  const visit = (node: ts.Node): void => {
    if (ts.isCaseClause(node) || ts.isDefaultClause(node)) split(node)
    ts.forEachChild(node, visit)
  }
  visit(file)
  if (edits.length === 0) return null
  let answer = text
  for (const { offset, text: insertion } of edits.sort((a, b) => b.offset - a.offset))
    answer = answer.slice(0, offset) + insertion + answer.slice(offset)
  return answer
}
