import ts from '#typescript'

/** The statement either completes here or exits the frame, without jumping past a later exit. */
export const cannotBypassExit = (statement: ts.Statement): boolean => {
  if (
    ts.isExpressionStatement(statement) ||
    ts.isVariableStatement(statement) ||
    ts.isEmptyStatement(statement) ||
    ts.isReturnStatement(statement) ||
    ts.isThrowStatement(statement)
  )
    return true
  if (ts.isBlock(statement)) return statement.statements.every(cannotBypassExit)
  if (ts.isSwitchStatement(statement)) return statement.caseBlock.clauses.every((clause) => clause.statements.every(cannotBypassExit))
  if (ts.isForStatement(statement) || ts.isWhileStatement(statement) || ts.isDoStatement(statement))
    return cannotBypassExit(statement.statement)
  return (
    ts.isIfStatement(statement) &&
    cannotBypassExit(statement.thenStatement) &&
    (!statement.elseStatement || cannotBypassExit(statement.elseStatement))
  )
}

/**
 * Whether control can fall off the end of these statements without hitting a
 * `return`/`throw`.
 *
 * Deliberately conservative: only a `return`, a `throw`, a `Block` whose own
 * statements definitely exit, and an `if`/`else` where BOTH arms definitely
 * exit are recognised as definitely exiting. A `try` with no `finally`
 * qualifies when both its body and its handler definitely exit. A switch
 * with a default can also exit through any clause's fallthrough. A loop
 * that might definitely exit is answered `false` -- not because it cannot,
 * but because proving it needs real control-flow analysis this module does
 * not build, and under-approximating here only ever REFUSES a function this
 * compiler could have resolved, never accepts one it should not have. See
 * `isUnusableEvidence`'s sibling reasoning: refusing is always the safe
 * default in this module.
 */
const definitelyExits = (node: ts.Statement): boolean => {
  if (ts.isReturnStatement(node) || ts.isThrowStatement(node)) return true
  if (ts.isBlock(node)) return definitelyReturns(node.statements)
  if (ts.isIfStatement(node))
    return node.elseStatement !== undefined && definitelyExits(node.thenStatement) && definitelyExits(node.elseStatement)
  if (ts.isTryStatement(node) && node.finallyBlock === undefined && node.catchClause !== undefined)
    return definitelyExits(node.tryBlock) && definitelyExits(node.catchClause.block)
  if (ts.isSwitchStatement(node)) {
    const clauses = node.caseBlock.clauses
    if (!clauses.some(ts.isDefaultClause)) return false
    const hasJump = (child: ts.Node): boolean =>
      ts.isBreakStatement(child) ||
      ts.isContinueStatement(child) ||
      (!ts.isFunctionLike(child) && ts.forEachChild(child, (part) => hasJump(part) || undefined) === true)
    // A break or continue can bypass the final return in its clause.
    return !hasJump(node.caseBlock) && definitelyReturns(clauses.at(-1)!.statements)
  }
  return false
}

export const definitelyReturns = (statements: readonly ts.Statement[]): boolean => {
  const last = statements[statements.length - 1]
  return last !== undefined && definitelyExits(last)
}

/** Whether a statement's completion always leaves its enclosing statement list. */
export const alwaysAbrupt = (statement: ts.Statement | undefined): boolean => {
  if (!statement) return false
  if (ts.isBlock(statement)) return statement.statements.some(alwaysAbrupt)
  if (ts.isIfStatement(statement)) return alwaysAbrupt(statement.thenStatement) && alwaysAbrupt(statement.elseStatement)
  if (ts.isTryStatement(statement)) {
    return (
      alwaysAbrupt(statement.finallyBlock) ||
      (alwaysAbrupt(statement.tryBlock) && (!statement.catchClause || alwaysAbrupt(statement.catchClause.block)))
    )
  }
  if (ts.isSwitchStatement(statement)) return definitelyReturns([statement])
  return (
    ts.isBreakStatement(statement) || ts.isReturnStatement(statement) || ts.isThrowStatement(statement) || ts.isContinueStatement(statement)
  )
}

/**
 * An unreachable lexical initializer cannot run, but its binding can still
 * shadow an outer name, including in another clause of the same switch.
 * Prune only when no other syntax in that lexical scope mentions the name.
 * Any possible direct eval or destructured binding keeps its declaration.
 */
const unusedLexicalDeclaration = (statement: ts.VariableStatement): boolean => {
  const list = statement.declarationList
  if (!(list.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const)) || list.flags & ts.NodeFlags.Using) return false
  const names = new Set<string>()
  for (const declaration of list.declarations) {
    if (!ts.isIdentifier(declaration.name)) return false
    names.add(declaration.name.text)
  }
  const scope = ts.isBlock(statement.parent) ? statement.parent : statement.parent.parent
  const referenced = (node: ts.Node): boolean => {
    if (node === statement) return false
    if (ts.isIdentifier(node) && (names.has(node.text) || node.text === 'eval')) return true
    return ts.forEachChild(node, (child) => referenced(child) || undefined) === true
  }
  return !referenced(scope)
}

/** A later statement cannot execute if a preceding sibling has no normal completion. */
export const unreachableExpressionStatementsOf = (files: readonly ts.SourceFile[]): ReadonlySet<ts.Node> => {
  const dead = new Set<ts.Node>()
  const visit = (node: ts.Node): void => {
    if (ts.isBlock(node) || ts.isCaseClause(node) || ts.isDefaultClause(node)) {
      if (ts.isCaseClause(node)) visit(node.expression)
      let abrupt = false
      for (const statement of node.statements) {
        if (abrupt && (ts.isExpressionStatement(statement) || (ts.isVariableStatement(statement) && unusedLexicalDeclaration(statement))))
          dead.add(statement)
        else visit(statement)
        if (!abrupt) abrupt = alwaysAbrupt(statement)
      }
    } else ts.forEachChild(node, visit)
  }
  for (const file of files) if (!file.isDeclarationFile) visit(file)
  return dead
}
