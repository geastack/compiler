// SPDX-License-Identifier: Apache-2.0
import ts from '#typescript'
import { cannotBypassExit } from './normalize/return-paths.js'

interface Edit {
  readonly start: number
  readonly end: number
  readonly text: string
}

const normalNumericValue = (expression: ts.Expression): boolean => {
  const value = unwrapParentheses(expression)
  if (ts.isNumericLiteral(value)) return true
  if (ts.isConditionalExpression(value)) return normalNumericValue(value.whenTrue) && normalNumericValue(value.whenFalse)
  // A Number operand in subtraction either produces a Number or throws
  // when the other operand converts to BigInt.
  return (
    ts.isBinaryExpression(value) &&
    value.operatorToken.kind === ts.SyntaxKind.MinusToken &&
    (ts.isNumericLiteral(unwrapParentheses(value.left)) || ts.isNumericLiteral(unwrapParentheses(value.right)))
  )
}

const numericResetTargets = (initializer: ts.Expression): readonly ts.Identifier[] => {
  const reset: ts.Identifier[] = []
  let value = initializer
  while (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(value.left)) {
    reset.push(value.left)
    value = value.right
  }
  return normalNumericValue(value) ? reset : []
}

const isInside = (node: ts.Node, scope: ts.Node): boolean =>
  node === scope || ts.findAncestor(node.parent, (ancestor) => ancestor === scope) !== undefined

const unwrapParentheses = (expression: ts.Expression): ts.Expression => {
  while (ts.isParenthesizedExpression(expression)) expression = expression.expression
  return expression
}

const directive = (statement: ts.Statement): statement is ts.ExpressionStatement & { expression: ts.StringLiteral } =>
  ts.isExpressionStatement(statement) && ts.isStringLiteral(statement.expression)

const hasStrictDirective = (statements: readonly ts.Statement[], file: ts.SourceFile): boolean => {
  for (const candidate of statements) {
    if (!directive(candidate)) return false
    const source = candidate.expression.getText(file)
    if (source === '"use strict"' || source === "'use strict'") return true
  }
  return false
}

const isBooleanInitializer = (expression: ts.Expression): boolean => {
  const value = unwrapParentheses(expression)
  return (
    value.kind === ts.SyntaxKind.TrueKeyword ||
    value.kind === ts.SyntaxKind.FalseKeyword ||
    (ts.isPrefixUnaryExpression(value) && value.operator === ts.SyntaxKind.ExclamationToken) ||
    (ts.isBinaryExpression(value) &&
      (value.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        value.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken))
  )
}

const plainStoreTo = (name: ts.Identifier | undefined): ts.BinaryExpression | null => {
  const store = name?.parent
  return store && ts.isBinaryExpression(store) && store.left === name && store.operatorToken.kind === ts.SyntaxKind.EqualsToken
    ? store
    : null
}

const conditionStoreLoop = (store: ts.BinaryExpression): ts.ForStatement | null => {
  const loop = ts.findAncestor(store.parent, ts.isForStatement)
  if (!loop?.condition || loop.initializer || loop.incrementor || !ts.isBlock(loop.parent)) return null
  const test = unwrapParentheses(loop.condition)
  if (!ts.isBinaryExpression(test) || test.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return null
  const rhs = unwrapParentheses(test.right)
  return ts.isBinaryExpression(rhs) && rhs.operatorToken.kind === ts.SyntaxKind.CommaToken && unwrapParentheses(rhs.left) === store
    ? loop
    : null
}

const enclosingSwitchClause = (node: ts.Node, block?: ts.CaseBlock): ts.CaseOrDefaultClause | undefined =>
  ts.findAncestor(
    node.parent,
    (ancestor): ancestor is ts.CaseOrDefaultClause =>
      (ts.isCaseClause(ancestor) || ts.isDefaultClause(ancestor)) && (!block || ancestor.parent === block)
  )

/** Preserve the per-iteration value across the nullish test without
 * narrowing an earlier hoisted scratch cell. Retain the original store. */
const splitGuardedEnumerationSwitchValue = (fileName: string, text: string, freshName: (base: string) => string): string => {
  if (!/hasOwnProperty\s*\([^)]*\)\s*&&\s*\(+\s*[\w$]+\s*=/.test(text)) return text
  const file = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true)
  const edits: Edit[] = []
  const visit = (node: ts.Node): void => {
    ts.forEachChild(node, visit)
    if (!ts.isForInStatement(node) || !ts.isIfStatement(node.statement) || node.statement.elseStatement) return
    const branch = node.statement
    const selection = branch.thenStatement
    const guard = unwrapParentheses(branch.expression)
    const source = unwrapParentheses(node.expression)
    const head = node.initializer
    const key = ts.isVariableDeclarationList(head) && head.declarations.length === 1 ? head.declarations[0]!.name : head
    if (
      !ts.isIdentifier(source) ||
      !ts.isIdentifier(key) ||
      !ts.isSwitchStatement(selection) ||
      !ts.isIdentifier(selection.expression) ||
      selection.expression.text !== key.text ||
      !ts.isBinaryExpression(guard) ||
      guard.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken
    )
      return
    const check = unwrapParentheses(guard.left)
    const sequence = unwrapParentheses(guard.right)
    if (
      !ts.isCallExpression(check) ||
      ts.isCallChain(check) ||
      !ts.isPropertyAccessExpression(check.expression) ||
      ts.isPropertyAccessChain(check.expression) ||
      check.expression.name.text !== 'hasOwnProperty' ||
      !ts.isIdentifier(check.expression.expression) ||
      check.expression.expression.text !== source.text ||
      check.arguments.length !== 1 ||
      !ts.isIdentifier(check.arguments[0]!) ||
      check.arguments[0]!.text !== key.text ||
      !ts.isBinaryExpression(sequence) ||
      sequence.operatorToken.kind !== ts.SyntaxKind.CommaToken
    )
      return
    const store = unwrapParentheses(sequence.left)
    const test = unwrapParentheses(sequence.right)
    if (
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      store.left.text === key.text ||
      store.left.text === source.text ||
      !ts.isElementAccessExpression(store.right) ||
      ts.isElementAccessChain(store.right) ||
      !ts.isIdentifier(store.right.expression) ||
      store.right.expression.text !== source.text ||
      !ts.isIdentifier(store.right.argumentExpression) ||
      store.right.argumentExpression.text !== key.text ||
      !ts.isBinaryExpression(test) ||
      test.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsToken
    )
      return
    const name = store.left.text
    const checked =
      test.left.kind === ts.SyntaxKind.NullKeyword ? test.right : test.right.kind === ts.SyntaxKind.NullKeyword ? test.left : null
    if (!checked || !ts.isIdentifier(checked) || checked.text !== name) return
    const owner = ts.findAncestor(node, ts.isFunctionLike)
    if (!owner || edits.some((edit) => edit.start < branch.end && edit.end > branch.getStart(file))) return
    let declaration: ts.VariableDeclaration | undefined
    const reads: ts.Identifier[] = []
    const opens = (current: ts.Node): boolean => {
      if (ts.isWithStatement(current) || (ts.isIdentifier(current) && current.text === 'eval')) return true
      if (ts.isIdentifier(current) && current.text === name) {
        const parent = current.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === current) return false
        if (ts.findAncestor(parent, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === current) {
          if (
            declaration ||
            !ts.isVariableDeclarationList(parent.parent) ||
            (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
            parent.type ||
            ts.getJSDocType(parent)
          )
            return true
          declaration = parent
        } else if (isInside(current, selection)) {
          const read =
            (ts.isCallExpression(parent) && parent.arguments.some((argument) => argument === current)) ||
            (ts.isBinaryExpression(parent) &&
              ((parent.right === current && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) ||
                (parent.operatorToken.kind >= ts.SyntaxKind.EqualsEqualsToken &&
                  parent.operatorToken.kind <= ts.SyntaxKind.ExclamationEqualsEqualsToken)))
          if (!read) return true
          reads.push(current)
        } else if (
          ('name' in parent && parent.name === current) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          return true
      }
      return ts.forEachChild(current, opens) === true
    }
    if (opens(owner) || !declaration || reads.length === 0) return
    const fresh = freshName(name)
    const start = selection.getStart(file)
    let selected = selection.getText(file)
    for (const read of reads.reverse()) selected = selected.slice(0, read.getStart(file) - start) + fresh + selected.slice(read.end - start)
    const condition = test.left === checked ? `${fresh} != null` : `null != ${fresh}`
    edits.push({
      start: branch.getStart(file),
      end: branch.end,
      text: `{ if (${guard.left.getText(file)}) { const ${fresh} = ${store.right.getText(file)}; ${name} = ${fresh}; if (${condition}) ${selected} } }`
    })
  }
  visit(file)
  let rewritten = text
  for (const edit of edits.sort((left, right) => right.start - left.start))
    rewritten = rewritten.slice(0, edit.start) + edit.text + rewritten.slice(edit.end)
  return rewritten
}

/** A tuple can be reused for the selected element. Keep the initializer's
 * array reads on the old binding and give its successor a separate cell. */
const splitTupleSelection = (fileName: string, text: string, freshName: (base: string) => string): string | null => {
  if (!/\?\s*[\w$]+\s*\[/.test(text)) return null
  const file = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true)
  const edits: Edit[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isBlock(node))
      for (const [index, statement] of node.statements.entries()) {
        if (!ts.isVariableStatement(statement) || (statement.declarationList.flags & ts.NodeFlags.Const) !== 0) continue
        const declaration = statement.declarationList.declarations.at(-1)
        const next = node.statements[index + 1]
        if (
          !declaration ||
          !ts.isIdentifier(declaration.name) ||
          declaration.type ||
          ts.getJSDocType(declaration) ||
          !declaration.initializer ||
          (!ts.isCallExpression(declaration.initializer) && !ts.isArrayLiteralExpression(declaration.initializer)) ||
          !next ||
          !ts.isExpressionStatement(next)
        )
          continue
        const store = unwrapParentheses(next.expression)
        const name = declaration.name.text
        if (
          !ts.isBinaryExpression(store) ||
          store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
          !ts.isIdentifier(store.left) ||
          store.left.text !== name ||
          !ts.isConditionalExpression(store.right)
        )
          continue
        let selectsElement = false
        const selection = (input: ts.Expression): boolean => {
          const value = unwrapParentheses(input)
          if (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.BarBarToken)
            return selection(value.left) && selection(value.right)
          if (ts.isCallExpression(value)) return true
          if (
            !ts.isElementAccessExpression(value) ||
            !ts.isIdentifier(value.expression) ||
            value.expression.text !== name ||
            !ts.isNumericLiteral(value.argumentExpression)
          )
            return false
          selectsElement = true
          return true
        }
        if (!selection(store.right.whenTrue) || !selection(store.right.whenFalse) || !selectsElement) continue
        const owner = ts.findAncestor(node.parent, ts.isFunctionLike)
        if (!owner) continue
        const uses: ts.Identifier[] = []
        const refused = (child: ts.Node): boolean => {
          if (ts.isWithStatement(child) || (ts.isIdentifier(child) && child.text === 'eval')) return true
          if (ts.isIdentifier(child) && child.text === name && child !== declaration.name && child !== store.left) {
            const parent = child.parent
            if (ts.isPropertyAccessExpression(parent) && parent.name === child) return false
            if (ts.findAncestor(parent, ts.isFunctionLike) !== owner || ('name' in parent && parent.name === child)) return true
            if (child.getStart(file) >= store.end) {
              if (!isInside(child, node)) return true
              uses.push(child)
            }
          }
          return ts.forEachChild(child, refused) === true
        }
        if (refused(owner) || !uses.length) continue
        const fresh = freshName(name)
        edits.push({ start: store.left.getStart(file), end: store.left.end, text: `let ${fresh}` })
        for (const use of uses) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
      }
    ts.forEachChild(node, visit)
  }
  visit(file)
  for (const edit of edits.sort((left, right) => right.start - left.start))
    text = text.slice(0, edit.start) + edit.text + text.slice(edit.end)
  return edits.length ? text : null
}

/** A JavaScript local reused as a loop counter has a new, independent live
 * range when the first write in the loop header replaces it and the old
 * binding has no observer after that point. Separate the two live ranges
 * before the checker fixes the numeric reads to the first value's type. */
export const reusedNumericLoopBindingSourceTransform = ({
  fileName,
  text
}: {
  readonly fileName: string
  readonly text: string
}): string | null => {
  if (
    !/\.[cm]?jsx?$/i.test(fileName) ||
    (!/(?:\b(?:for|switch)\s*\(|\bdo\s*\{|\bvoid\b|\breturn\s*\(|\btypeof\b|\bin\s+[\w$]+\s*\?|\?\s*[\w$]+\s*\[)/.test(text) &&
      !/(?:\b[\w$]+\s*=|\breturn)\s*(?:\(\s*)*new\s+[\w$]+\s*\(/.test(text) &&
      !(/\breturn\s*(?:\(\s*)*\{/.test(text) && /\b[\w$]+\s*=\s*[\w$]+\s*\(/.test(text)) &&
      !/&&\s*(?:\(\s*)+[\w$]+\s*=/.test(text) &&
      !/\b([\w$]+)\s*&&\s*\1\s*\(/.test(text) &&
      !/:\s*\(*\s*[\w$]+\s*=\s*(?:!|true\b|false\b)/.test(text) &&
      !/\bif\s*\(\s*(?:\(\s*)*[\w$]+\s*=(?!=|>)/.test(text) &&
      !/(?:^|[^\w$])([\w$]+)\s*=\s*\1\s*\./.test(text) &&
      !/\b([\w$]+)\s*=\s*\(+\s*\1\s*=/.test(text) &&
      !/[?:]\s*\(+\s*([\w$]+)\s*=\s*[\w$]+\(\s*\1\s*\)/.test(text) &&
      !/\b([\w$]+)\s*=\s*[\w$]+\.[\w$]+\([^;\n]*\b\1\b/.test(text) &&
      !/\b([\w$]+)\s*=\s*[\w$.]+\[\s*\1\s*\]/.test(text) &&
      !/\(\s*[\w$]+\s*=\s*[\w$]+\.[\w$]+\s*\)\s*,/.test(text) &&
      !/\?\s*[\w$]+(?:\s*\.\s*[\w$]+)+\s*:\s*[\w$]+/.test(text) &&
      !/\b([\w$]+)\s*=\s*[\w$]+\(\s*\1\s*\)\s*;?\s*if\s*\(/.test(text) &&
      !/\b([\w$]+)\s*=\s*[\w$]+\(\s*\1\s*\)\s*;?\s*(?:var|let|const)\s+[\w$]+\s*=\s*\1\s*\./.test(text) &&
      !/\b([\w$]+)\s*=\s*[\w$]+\(\s*\1\b[^;]*\)\s*;\s*0\s*<\s*\1\.length\s*&&/.test(text) &&
      !(/(?:\bnull\s*!==|!==\s*null\b)/.test(text) && /&&/.test(text) && /\b[\w$]+\s*=\s*[\w$]+\s*\(/.test(text)) &&
      !/\b([\w$]+)\s*=\s*[\w$]+\s*\.\s*[\w$]+\s*;?\s*(?:var|let|const)\s+[\w$]+\s*=\s*[\w$]+\(\s*\1\b/.test(text) &&
      !/\bif\s*\(\s*(?:null\s*===\s*[\w$]+|[\w$]+\s*===\s*null)\s*\)\s*return\b/.test(text) &&
      !/(?:null\s*===\s*[\w$]+|[\w$]+\s*===\s*null)\s*\?\s*null\s*:/.test(text) &&
      !(/\b[\w$]+\s*=\s*[\w$.]+\s*\(/.test(text) && /\breturn\s+[\w$]+\s*(?:;|})/.test(text)) &&
      !(/\btry\s*\{/.test(text) && /\b[\w$]+\s*=\s*null\b/.test(text)) &&
      !/\b(?:var|let|const)\s+[\w$]+\s*=\s*\(+\s*[\w$]+\s*=\s*null\b/.test(text) &&
      !(/\b[\w$]+\s*=\s*\{/.test(text) && /\breturn\s+[\w$]+\s*(?:;|})/.test(text)) &&
      !(/\b(?:var|let)\s+[\w$]+\s*=\s*\[/.test(text) && /\bif\s*\(/.test(text)))
  )
    return null
  const file = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true)
  // These names nominate a replacement range. The typed analysis still
  // follows the actual callee and its writes to choose a carrier.
  const declarations = new Map<string, ts.FunctionDeclaration>()
  const unstable = new Set<string>()
  for (const statement of file.statements) {
    if (!ts.isFunctionDeclaration(statement) || !statement.name || !statement.body) continue
    const name = statement.name.text
    if (declarations.has(name)) unstable.add(name)
    else declarations.set(name, statement)
  }
  const names = new Set<string>()
  let dynamicLookup = false
  const collectNames = (node: ts.Node) => {
    if (ts.isWithStatement(node)) dynamicLookup = true
    if (ts.isIdentifier(node)) {
      names.add(node.text)
      const directCall = ts.isCallExpression(node.parent) && node.parent.expression === node
      if (directCall && node.text === 'eval') dynamicLookup = true
      const declaration = declarations.get(node.text)
      if (declaration && declaration.name !== node && !directCall) unstable.add(node.text)
    }
    ts.forEachChild(node, collectNames)
  }
  collectNames(file)
  const stableFactory = (declaration: ts.FunctionDeclaration): boolean =>
    !dynamicLookup && declarations.get(declaration.name!.text) === declaration && !unstable.has(declaration.name!.text)
  const directlyAllocatedRecords = new Map<string, ReadonlySet<string>>()
  for (const [name, declaration] of declarations) {
    if (
      !stableFactory(declaration) ||
      declaration.asteriskToken ||
      ts.getModifiers(declaration)?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)
    )
      continue
    const body = declaration.body!.statements
    const returned = body.length === 1 && ts.isReturnStatement(body[0]!) && body[0]!.expression
    const result = returned && unwrapParentheses(returned)
    if (!result || !ts.isObjectLiteralExpression(result) || !result.properties.length) continue
    const keys = new Set<string>()
    for (const property of result.properties) {
      if (
        !ts.isPropertyAssignment(property) ||
        (!ts.isIdentifier(property.name) && !ts.isStringLiteralLike(property.name)) ||
        property.name.text === '__proto__' ||
        keys.has(property.name.text)
      )
        break
      keys.add(property.name.text)
    }
    if (keys.size === result.properties.length) directlyAllocatedRecords.set(name, keys)
  }
  const allocatingFunctions = new Set(directlyAllocatedRecords.keys())
  for (const statement of file.statements) {
    if (!ts.isFunctionDeclaration(statement) || !statement.name || statement.asteriskToken) continue
    if (ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)) continue
    const body = statement.body?.statements
    if (!body?.length) continue
    const last = body[body.length - 1]!
    if (!ts.isReturnStatement(last) || !last.expression) continue
    const result = unwrapParentheses(last.expression)
    if (body.length === 1 && ts.isNewExpression(result)) {
      allocatingFunctions.add(statement.name.text)
      continue
    }
    if (!ts.isIdentifier(result)) continue
    const first = body[0]!
    const assignment = ts.isExpressionStatement(first) ? unwrapParentheses(first.expression) : undefined
    const declaration =
      ts.isVariableStatement(first) && first.declarationList.declarations.length === 1 ? first.declarationList.declarations[0] : undefined
    const initializer =
      declaration && ts.isIdentifier(declaration.name) && declaration.name.text === result.text
        ? declaration.initializer
        : assignment &&
            ts.isBinaryExpression(assignment) &&
            assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            ts.isIdentifier(assignment.left) &&
            assignment.left.text === result.text &&
            statement.parameters.some((parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === result.text)
          ? assignment.right
          : undefined
    if (!initializer) continue
    const allocated = unwrapParentheses(initializer)
    if (!ts.isNewExpression(allocated)) {
      const keys =
        ts.isCallExpression(allocated) &&
        !ts.isCallChain(allocated) &&
        ts.isIdentifier(allocated.expression) &&
        directlyAllocatedRecords.get(allocated.expression.text)
      if (!keys || !stableFactory(statement)) continue
      const preservesReturnedRecord = (item: ts.Statement): boolean => {
        const store = ts.isExpressionStatement(item) ? unwrapParentheses(item.expression) : null
        if (!store || !ts.isBinaryExpression(store) || store.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return false
        const target = store.left
        if (
          !ts.isPropertyAccessExpression(target) ||
          ts.isPropertyAccessChain(target) ||
          !ts.isIdentifier(target.expression) ||
          target.expression.text !== result.text ||
          !keys.has(target.name.text)
        )
          return false
        const exposesResult = (node: ts.Node): boolean =>
          (ts.isIdentifier(node) && (node.text === result.text || node.text === 'eval' || node.text === 'arguments')) ||
          ts.forEachChild(node, exposesResult) === true
        return !exposesResult(store.right)
      }
      if (body.slice(1, -1).every(preservesReturnedRecord)) allocatingFunctions.add(statement.name.text)
      continue
    }
    const mayChangeResult = (node: ts.Node): boolean => {
      if (ts.isReturnStatement(node) || ts.isWithStatement(node)) return true
      if (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments')) return true
      if (ts.isIdentifier(node) && node.text === result.text) {
        // The middle statements may initialize fields or publish the value,
        // but the returned binding itself must keep its constructor result.
        const parent = node.parent
        if (
          !ts.isPropertyAccessExpression(parent) &&
          !ts.isElementAccessExpression(parent) &&
          !(ts.isBinaryExpression(parent) && parent.right === node && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken)
        )
          return true
      }
      return ts.forEachChild(node, mayChangeResult) === true
    }
    if (!body.slice(1, -1).some(mayChangeResult)) allocatingFunctions.add(statement.name.text)
  }
  const edits: Edit[] = []
  const claimed = new Set<ts.VariableDeclaration>()
  const lastArrayRegionEnd = new Map<ts.VariableDeclaration, number>()
  const freshName = (base: string): string => {
    let name = `__gea_loop_${base}`
    while (names.has(name)) name += '_'
    names.add(name)
    return name
  }
  // A minifier can give a later value the loop binding's function-scoped
  // var. A dominating standalone overwrite introduces the later range.
  const splitDeclaredLoopBinding = (loop: ts.ForStatement | ts.ForInStatement, list: ts.VariableDeclarationList): void => {
    if ((list.flags & ts.NodeFlags.BlockScoped) !== 0) return
    const owner = ts.findAncestor(loop.parent, ts.isFunctionLike)
    if (!owner || ts.findAncestor(loop.parent, (parent) => (parent === owner ? 'quit' : ts.isIterationStatement(parent, false)))) return
    for (const declaration of list.declarations) {
      if (!ts.isIdentifier(declaration.name)) continue
      const initializer = declaration.initializer && unwrapParentheses(declaration.initializer)
      const memberSnapshot =
        ts.isForStatement(loop) &&
        initializer !== undefined &&
        ts.isPropertyAccessExpression(initializer) &&
        !ts.isPropertyAccessChain(initializer)
      if (
        ts.isForInStatement(loop)
          ? declaration.initializer !== undefined
          : !memberSnapshot && (!declaration.initializer || !ts.isNumericLiteral(declaration.initializer))
      )
        continue
      if (claimed.has(declaration) || declaration.type || ts.getJSDocType(declaration)) continue
      const name = declaration.name.text
      const loopReads: ts.Identifier[] = []
      const later: ts.Identifier[] = []
      let closed = true
      const collect = (node: ts.Node): void => {
        if (!closed) return
        if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) {
          closed = false
          return
        }
        if (ts.isIdentifier(node) && node.text === name && node !== declaration.name) {
          const parent = node.parent
          if (ts.isPropertyAccessExpression(parent) && parent.name === node) return
          if (
            ts.findAncestor(parent, ts.isFunctionLike) !== owner ||
            ('name' in parent && parent.name === node) ||
            ts.isLabeledStatement(parent) ||
            ts.isBreakStatement(parent) ||
            ts.isContinueStatement(parent)
          ) {
            closed = false
            return
          }
          if (isInside(node, loop)) loopReads.push(node)
          else later.push(node)
        }
        ts.forEachChild(node, collect)
      }
      ts.forEachChild(owner, collect)
      const firstStore = plainStoreTo(later[0])
      if (!closed || !loopReads.length || !firstStore || firstStore.getStart(file) < loop.end) continue
      const counterClause = enclosingSwitchClause(loop)
      // The member Get supplies only the loop's cell. A straight-line
      // replacement in the same block must precede every remaining observer.
      if (
        memberSnapshot &&
        (counterClause ||
          !ts.isExpressionStatement(firstStore.parent) ||
          firstStore.parent.parent !== loop.parent ||
          [declaration.name, ...loopReads, firstStore.left].some((use) =>
            edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file))
          ))
      )
        continue
      if (counterClause) {
        const firstByClause = new Map<ts.CaseOrDefaultClause, ts.Identifier>()
        for (const use of later) {
          const clause = enclosingSwitchClause(use, counterClause.parent)
          if (!clause || clause === counterClause || clause.parent !== counterClause.parent) {
            closed = false
            break
          }
          if (!firstByClause.has(clause)) firstByClause.set(clause, use)
        }
        if (
          !closed ||
          [...firstByClause].some(([clause, use]) => {
            const store = plainStoreTo(use)
            return (
              !store ||
              !ts.isExpressionStatement(store.parent) ||
              store.parent.parent !== clause ||
              later.some(
                (read) => read !== use && enclosingSwitchClause(read, counterClause.parent) === clause && read.getStart(file) < store.end
              )
            )
          })
        )
          continue
        // Each observing arm overwrites the var on entry to its live range,
        // whether the switch entered that arm directly or fell through.
        claimed.add(declaration)
        const counter = freshName(name)
        for (const use of [declaration.name, ...loopReads]) edits.push({ start: use.getStart(file), end: use.end, text: counter })
        const start = firstStore.left.getStart(file)
        edits.push({ start, end: firstStore.left.end, text: `var ${name}` })
        continue
      }
      let reset = firstStore
      let conditionLoop: ts.ForStatement | null = null
      const conditionUses: ts.Identifier[] = []
      let rest = later.slice(1)
      if (!ts.isExpressionStatement(firstStore.parent)) {
        conditionLoop = conditionStoreLoop(firstStore)
        if (!conditionLoop || !isInside(loop, conditionLoop.parent)) continue
        const splitAt = rest.findIndex((use) => !isInside(use, conditionLoop!))
        conditionUses.push(...(splitAt < 0 ? rest : rest.slice(0, splitAt)))
        if (conditionUses.some((use) => use.getStart(file) < firstStore.end)) continue
        // The loop condition may skip the assignment when it is false.
        // Before any later reader, a direct store must replace that value.
        if (splitAt < 0) continue
        const afterLoop = plainStoreTo(rest[splitAt])
        if (!afterLoop || afterLoop.getStart(file) < conditionLoop.end || afterLoop.parent.parent !== conditionLoop.parent) continue
        reset = afterLoop
        rest = rest.slice(splitAt + 1)
      }
      if (!ts.isExpressionStatement(reset.parent) || !ts.isBlock(reset.parent.parent)) continue
      const block = reset.parent.parent
      if (!isInside(loop, block) || rest.some((use) => use.getStart(file) < reset.end || !isInside(use, block))) continue
      claimed.add(declaration)
      const counter = freshName(name)
      for (const use of [declaration.name, ...loopReads]) edits.push({ start: use.getStart(file), end: use.end, text: counter })
      if (conditionLoop) {
        const current = freshName(name)
        const position = conditionLoop.getStart(file)
        edits.push({ start: position, end: position, text: `let ${current}; ` })
        for (const use of [firstStore.left, ...conditionUses]) edits.push({ start: use.getStart(file), end: use.end, text: current })
      }
      edits.push({ start: reset.left.getStart(file), end: reset.left.end, text: `var ${name}` })
    }
  }
  const splitParameterReset = (statement: ts.ExpressionStatement, store: ts.BinaryExpression): void => {
    const block = statement.parent
    if (!ts.isBlock(block) || !ts.isIdentifier(store.left)) return
    const owner = ts.findAncestor(block, ts.isFunctionLike)
    if (!owner || !('body' in owner) || !owner.body || !ts.isBlock(owner.body)) return
    const nested = block !== owner.body
    const name = store.left.text
    const parameter = owner.parameters.find((item) => ts.isIdentifier(item.name) && item.name.text === name)
    if (!parameter || parameter.dotDotDotToken || parameter.type || ts.getJSDocType(parameter)) return
    const right = unwrapParentheses(store.right)
    const constructorReset =
      ts.isNewExpression(right) &&
      ts.isIdentifier(right.expression) &&
      right.arguments !== undefined &&
      !right.arguments.some(ts.isSpreadElement) &&
      right.arguments.some((argument) => {
        const value = unwrapParentheses(argument)
        return ts.isIdentifier(value) && value.text === name
      })
    const propertyReset = ts.isPropertyAccessExpression(right) && ts.isIdentifier(right.expression) && right.expression.text === name
    const position = block.statements.indexOf(statement)
    const strict = ts.isExternalModule(file) || hasStrictDirective(file.statements, file) || hasStrictDirective(owner.body.statements, file)
    const strictHandoff = !nested && !parameter.initializer && block.statements.slice(0, position).every(directive) && strict
    const indexedResultHandoff =
      strictHandoff &&
      ts.isElementAccessExpression(right) &&
      !ts.isElementAccessChain(right) &&
      ts.isIdentifier(right.argumentExpression) &&
      right.argumentExpression.text === name
    const returnedRecordHandoff = (() => {
      if (!strict || nested || parameter.initializer || !ts.isObjectLiteralExpression(right)) return null
      const tail = block.statements.at(-1)
      if (!tail || !ts.isReturnStatement(tail) || !tail.expression) return null
      const returned = unwrapParentheses(tail.expression)
      if (!ts.isIdentifier(returned) || returned.text !== name) return null
      const orderedChoice = block.statements
        .slice(0, position)
        .some(
          (item) =>
            ts.isSwitchStatement(item) &&
            ts.isIdentifier(item.expression) &&
            item.expression.text === name &&
            item.caseBlock.clauses.every((clause) => ts.isDefaultClause(clause) || ts.isNumericLiteral(clause.expression))
        )
      if (!orderedChoice) return null
      const keys = new Set<string>()
      let keepsInput = false
      for (const property of right.properties) {
        if (
          !ts.isPropertyAssignment(property) ||
          (!ts.isIdentifier(property.name) && !ts.isStringLiteralLike(property.name)) ||
          property.name.text === '__proto__' ||
          keys.has(property.name.text)
        )
          return null
        keys.add(property.name.text)
        const value = unwrapParentheses(property.initializer)
        keepsInput ||= ts.isIdentifier(value) && value.text === name
      }
      return keepsInput ? returned : null
    })()
    const next = block.statements[position + 1]
    const nullRecordHandoff =
      strict && !nested && !parameter.initializer && !ts.getJSDocParameterTags(parameter).length && right.kind === ts.SyntaxKind.NullKeyword
    const numericHandoff = strict && ts.isNumericLiteral(right) && next !== undefined && ts.isIterationStatement(next, false)
    const tailResult = next && ts.isReturnStatement(next) && next.expression ? unwrapParentheses(next.expression) : null
    const tailTest = tailResult && ts.isConditionalExpression(tailResult) ? unwrapParentheses(tailResult.condition) : null
    const localValueHandoff =
      strict &&
      !parameter.initializer &&
      ts.isIdentifier(right) &&
      right.text !== name &&
      next === block.statements.at(-1) &&
      tailTest !== null &&
      ts.isBinaryExpression(tailTest) &&
      (tailTest.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        tailTest.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken) &&
      [tailTest.left, tailTest.right].some((operand) => ts.isIdentifier(operand) && operand.text === name)
    const ownMember = (expression: ts.Expression): boolean => {
      const value = unwrapParentheses(expression)
      return (
        ts.isPropertyAccessExpression(value) &&
        !ts.isPropertyAccessChain(value) &&
        ts.isIdentifier(value.expression) &&
        value.expression.text === name
      )
    }
    const logicalPrefix = (expression: ts.Expression): boolean => {
      const value = unwrapParentheses(expression)
      return (
        ownMember(value) ||
        (ts.isBinaryExpression(value) &&
          value.operatorToken.kind === ts.SyntaxKind.BarBarToken &&
          logicalPrefix(value.left) &&
          ownMember(value.right))
      )
    }
    const selectorReturn = (candidate: ts.Statement): boolean => {
      if (!ts.isReturnStatement(candidate) || !candidate.expression) return false
      const result = unwrapParentheses(candidate.expression)
      if (!ts.isConditionalExpression(result)) return false
      const test = unwrapParentheses(result.condition)
      return (
        ts.isBinaryExpression(test) &&
        (test.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
          test.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken) &&
        (ownMember(test.left) || ownMember(test.right)) &&
        [result.whenTrue, result.whenFalse].some((arm) => ts.isIdentifier(arm) && arm.text === name)
      )
    }
    const logicalHandoff =
      strictHandoff &&
      ts.isBinaryExpression(right) &&
      right.operatorToken.kind === ts.SyntaxKind.BarBarToken &&
      ts.isIdentifier(right.right) &&
      right.right.text !== name &&
      logicalPrefix(right.left) &&
      block.statements.slice(position + 1).some(selectorReturn)
    const defaultReset =
      ts.isBinaryExpression(right) &&
      right.operatorToken.kind === ts.SyntaxKind.BarBarToken &&
      ts.isIdentifier(right.left) &&
      right.left.text === name &&
      ts.isConditionalExpression(unwrapParentheses(right.right))
    const ownMemberPath = (expression: ts.Expression): boolean => {
      const value = unwrapParentheses(expression)
      return (
        ts.isPropertyAccessExpression(value) && !ts.isPropertyAccessChain(value) && (ownMember(value) || ownMemberPath(value.expression))
      )
    }
    const conditionalHandoff =
      strictHandoff &&
      ts.isConditionalExpression(right) &&
      [right.whenTrue, right.whenFalse].some((arm, index, arms) => {
        const other = unwrapParentheses(arms[1 - index]!)
        return ownMemberPath(arm) && ts.isIdentifier(other) && other.text !== name
      })
    const factoryReset =
      ts.isCallExpression(right) &&
      !ts.isCallChain(right) &&
      ts.isIdentifier(right.expression) &&
      allocatingFunctions.has(right.expression.text) &&
      !right.arguments.some(ts.isSpreadElement)
    const resetTest = next && ts.isIfStatement(next) ? unwrapParentheses(next.expression) : null
    const comparesParameterToNull = (test: ts.Expression | null): boolean =>
      test !== null &&
      ts.isBinaryExpression(test) &&
      ((test.left.kind === ts.SyntaxKind.NullKeyword && ts.isIdentifier(test.right) && test.right.text === name) ||
        (test.right.kind === ts.SyntaxKind.NullKeyword && ts.isIdentifier(test.left) && test.left.text === name))
    const terminalCallResultHandoff =
      nested &&
      strict &&
      !parameter.initializer &&
      ts.isIfStatement(block.parent) &&
      ts.isCallExpression(right) &&
      !ts.isCallChain(right) &&
      ts.isIdentifier(right.expression) &&
      !right.arguments.some(ts.isSpreadElement) &&
      next !== undefined &&
      next === block.statements.at(-1) &&
      ts.isIfStatement(next) &&
      !next.elseStatement &&
      ts.isReturnStatement(next.thenStatement) &&
      resetTest !== null &&
      ts.isBinaryExpression(resetTest) &&
      resetTest.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken &&
      comparesParameterToNull(resetTest) &&
      !ts.findAncestor(block, (scope) => (scope === owner ? 'quit' : ts.isTryStatement(scope) || ts.isIterationStatement(scope, false)))
    const branchEnd = (() => {
      // The null arm falls out of the selected branch. A later observation
      // could therefore see the original parameter's store.
      if (terminalCallResultHandoff) return block.end
      if (!nested || !factoryReset || !strict) return null
      const suffix = block.statements.slice(position + 1)
      const exit = suffix.at(-1)
      if (
        !exit ||
        !suffix.slice(0, -1).every(ts.isExpressionStatement) ||
        ts.findAncestor(block, (scope) => (scope === owner ? 'quit' : ts.isTryStatement(scope)))
      )
        return null
      if (ts.isReturnStatement(exit)) return owner.end
      if (!ts.isBreakStatement(exit) || exit.label) return null
      const goal = ts.findAncestor(block.parent, (scope) =>
        scope === owner ? 'quit' : ts.isIterationStatement(scope, false) || ts.isSwitchStatement(scope)
      )
      if (!goal || !ts.isIterationStatement(goal, false)) return null
      // A suspended outer loop can revisit earlier reads after this break.
      if (ts.findAncestor(goal.parent, (scope) => (scope === owner ? 'quit' : ts.isIterationStatement(scope, false)))) return null
      return goal.end
    })()
    if (nested && branchEnd === null) return
    const memberCallReset =
      strict &&
      ts.isCallExpression(right) &&
      !ts.isCallChain(right) &&
      ts.isPropertyAccessExpression(right.expression) &&
      !ts.isPropertyAccessChain(right.expression) &&
      !right.arguments.some(ts.isSpreadElement) &&
      right.arguments.some((argument) => {
        const value = unwrapParentheses(argument)
        return ts.isIdentifier(value) && value.text === name
      })
    const nextExpression = next && ts.isExpressionStatement(next) ? unwrapParentheses(next.expression) : null
    const storedConditional =
      nextExpression &&
      ts.isBinaryExpression(nextExpression) &&
      nextExpression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(nextExpression.left)
        ? unwrapParentheses(nextExpression.right)
        : null
    const storedTest =
      storedConditional && ts.isConditionalExpression(storedConditional) ? unwrapParentheses(storedConditional.condition) : null
    const memberSnapshotHandoff =
      strict &&
      !nested &&
      !parameter.initializer &&
      ts.isPropertyAccessExpression(right) &&
      !ts.isPropertyAccessChain(right) &&
      ts.isIdentifier(right.expression) &&
      right.expression.text !== name &&
      storedTest !== null &&
      ts.isBinaryExpression(storedTest) &&
      storedTest.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
      comparesParameterToNull(storedTest)
    const logicalResetTest =
      nextExpression && ts.isBinaryExpression(nextExpression) && nextExpression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
        ? unwrapParentheses(nextExpression.left)
        : null
    const fieldInitializedBeforeCallReset =
      strict &&
      !parameter.initializer &&
      ts.isCallExpression(right) &&
      !ts.isCallChain(right) &&
      ts.isIdentifier(right.expression) &&
      !right.arguments.some(ts.isSpreadElement) &&
      logicalResetTest !== null &&
      ts.isBinaryExpression(logicalResetTest) &&
      logicalResetTest.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken &&
      comparesParameterToNull(logicalResetTest)
    const lengthGuardedCallResultHandoff =
      strict &&
      !nested &&
      !parameter.initializer &&
      ts.isCallExpression(right) &&
      !ts.isCallChain(right) &&
      ts.isIdentifier(right.expression) &&
      !right.arguments.some(ts.isSpreadElement) &&
      right.arguments.some((argument) => ts.isIdentifier(argument) && argument.text === name) &&
      next === block.statements.at(-1) &&
      logicalResetTest !== null &&
      ts.isBinaryExpression(logicalResetTest) &&
      logicalResetTest.operatorToken.kind === ts.SyntaxKind.LessThanToken &&
      ts.isNumericLiteral(logicalResetTest.left) &&
      logicalResetTest.left.text === '0' &&
      ts.isPropertyAccessExpression(logicalResetTest.right) &&
      ownMember(logicalResetTest.right) &&
      logicalResetTest.right.name.text === 'length'
    const directCallResultHandoff =
      strict &&
      !parameter.initializer &&
      ts.isCallExpression(right) &&
      !ts.isCallChain(right) &&
      ts.isIdentifier(right.expression) &&
      right.arguments.length === 1 &&
      ts.isIdentifier(right.arguments[0]!) &&
      right.arguments[0]!.text === name &&
      resetTest &&
      ts.isBinaryExpression(resetTest) &&
      (resetTest.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        resetTest.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken) &&
      comparesParameterToNull(resetTest) &&
      block.statements.slice(0, position).every((item) => {
        if (directive(item)) return true
        if (!ts.isExpressionStatement(item)) return false
        const clear = unwrapParentheses(item.expression)
        return (
          ts.isBinaryExpression(clear) &&
          clear.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          ts.isIdentifier(clear.left) &&
          clear.left.text !== name &&
          clear.right.kind === ts.SyntaxKind.NullKeyword
        )
      })
    const firstPostResetInitializer = next && ts.isVariableStatement(next) ? next.declarationList.declarations[0]?.initializer : undefined
    const soleCallArgument = ts.isCallExpression(right) && right.arguments.length === 1 ? unwrapParentheses(right.arguments[0]!) : null
    const tailRelayHandoff =
      strictHandoff &&
      ts.isCallExpression(right) &&
      !ts.isCallChain(right) &&
      ts.isIdentifier(right.expression) &&
      soleCallArgument !== null &&
      ts.isIdentifier(soleCallArgument) &&
      soleCallArgument.text === name &&
      next === block.statements.at(-1) &&
      tailResult !== null &&
      ts.isCallExpression(tailResult) &&
      !ts.isCallChain(tailResult) &&
      ts.isIdentifier(tailResult.expression) &&
      tailResult.arguments.length === 1 &&
      ts.isIdentifier(tailResult.arguments[0]!) &&
      tailResult.arguments[0]!.text === name
    const callResultFieldHandoff =
      strictHandoff &&
      ts.isCallExpression(right) &&
      !ts.isCallChain(right) &&
      ts.isIdentifier(right.expression) &&
      soleCallArgument !== null &&
      ts.isIdentifier(soleCallArgument) &&
      soleCallArgument.text === name &&
      firstPostResetInitializer !== undefined &&
      ownMember(firstPostResetInitializer)
    const initializedCallResultHandoff = (() => {
      if (
        !strictHandoff ||
        !ts.isCallExpression(right) ||
        ts.isCallChain(right) ||
        !ts.isIdentifier(right.expression) ||
        right.arguments.some(ts.isSpreadElement)
      )
        return false
      const callee = declarations.get(right.expression.text)
      if (
        !callee ||
        !stableFactory(callee) ||
        callee === owner ||
        !right.arguments.some((argument) => ts.isIdentifier(argument) && argument.text === name)
      )
        return false
      const returned = block.statements.at(-1)
      if (!returned || !ts.isReturnStatement(returned) || !returned.expression) return false
      const result = unwrapParentheses(returned.expression)
      if (!ts.isIdentifier(result) || result.text !== name) return false
      const fields = block.statements.slice(position + 1, -1)
      return (
        fields.length >= 2 &&
        fields.every((field) => {
          if (!ts.isExpressionStatement(field)) return false
          const write = unwrapParentheses(field.expression)
          if (!ts.isBinaryExpression(write) || write.operatorToken.kind !== ts.SyntaxKind.EqualsToken || !ownMember(write.left))
            return false
          const value = unwrapParentheses(write.right)
          return (
            value.kind === ts.SyntaxKind.NullKeyword ||
            value.kind === ts.SyntaxKind.TrueKeyword ||
            value.kind === ts.SyntaxKind.FalseKeyword ||
            ts.isNumericLiteral(value) ||
            ts.isStringLiteralLike(value)
          )
        })
      )
    })()
    if (
      !constructorReset &&
      !propertyReset &&
      !defaultReset &&
      !factoryReset &&
      !memberCallReset &&
      !directCallResultHandoff &&
      !tailRelayHandoff &&
      !callResultFieldHandoff &&
      !initializedCallResultHandoff &&
      !fieldInitializedBeforeCallReset &&
      !lengthGuardedCallResultHandoff &&
      !indexedResultHandoff &&
      !logicalHandoff &&
      !conditionalHandoff &&
      !localValueHandoff &&
      !memberSnapshotHandoff &&
      !terminalCallResultHandoff &&
      !returnedRecordHandoff &&
      !numericHandoff &&
      !nullRecordHandoff
    )
      return
    const computedWrite = (node: ts.Node): boolean => {
      if (ts.isFunctionLike(node)) return false
      return (
        (ts.isBinaryExpression(node) &&
          node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          ts.isElementAccessExpression(node.left) &&
          ts.isIdentifier(node.left.expression) &&
          node.left.expression.text === name) ||
        ts.forEachChild(node, computedWrite) === true
      )
    }
    if (propertyReset && !(strictHandoff && ownMember(right))) {
      if (!next || !ts.isIfStatement(next) || !computedWrite(next)) return
    }
    const reads: ts.Identifier[] = []
    let writesRecordAfterReset = false
    let usedBeforeReset = false
    let initializesEarlierField = false
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== parameter.name && node !== store.left) {
        const parent = node.parent
        if ((ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent)) && parent.name === node) return false
        if (
          ts.findAncestor(parent, ts.isFunctionLike) !== owner ||
          ('name' in parent && parent.name === node) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          return true
        if (node.getStart(file) >= store.end) {
          if (branchEnd !== null && !isInside(node, block)) return node.getStart(file) >= branchEnd
          if (terminalCallResultHandoff && parent !== resetTest && !(ts.isCallExpression(parent) && parent.arguments.includes(node)))
            return true
          if (returnedRecordHandoff && node !== returnedRecordHandoff) {
            const member = ts.isPropertyAccessExpression(parent) && parent.expression === node
            const argument = ts.isCallExpression(parent) && parent.arguments.includes(node)
            const comparison =
              ts.isBinaryExpression(parent) &&
              (parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
                parent.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken)
            if (!member && !argument && !comparison) return true
          }
          if (
            nullRecordHandoff &&
            ts.isBinaryExpression(parent) &&
            parent.left === node &&
            parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
            parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment
          ) {
            const assigned = unwrapParentheses(parent.right)
            if (ts.isArrowFunction(assigned) || ((ts.isFunctionExpression(assigned) || ts.isClassExpression(assigned)) && !assigned.name))
              return true
            writesRecordAfterReset ||= parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isObjectLiteralExpression(assigned)
          }
          if (
            (directCallResultHandoff || callResultFieldHandoff || fieldInitializedBeforeCallReset || indexedResultHandoff) &&
            ts.isBinaryExpression(parent) &&
            parent.left === node
          ) {
            const assigned = unwrapParentheses(parent.right)
            if (ts.isArrowFunction(assigned) || ((ts.isFunctionExpression(assigned) || ts.isClassExpression(assigned)) && !assigned.name))
              return true
          }
          reads.push(node)
        } else {
          usedBeforeReset = true
          initializesEarlierField ||= node.end < store.getStart(file) && ts.isPropertyAssignment(parent) && parent.initializer === node
        }
      }
      return ts.forEachChild(node, observes) === true
    }
    if (
      observes(owner) ||
      reads.length === 0 ||
      (nullRecordHandoff && !writesRecordAfterReset) ||
      (lengthGuardedCallResultHandoff &&
        !reads.every(
          (use) =>
            use.parent === logicalResetTest.right ||
            (ts.isPropertyAssignment(use.parent) && use.parent.initializer === use && next && isInside(use, next))
        )) ||
      ((factoryReset || localValueHandoff || numericHandoff) && !usedBeforeReset) ||
      (memberSnapshotHandoff &&
        (!usedBeforeReset ||
          !storedConditional ||
          reads.some(
            (use) =>
              use.parent !== storedTest &&
              (!isInside(use, storedConditional) || !ts.isPropertyAccessExpression(use.parent) || use.parent.expression !== use)
          ))) ||
      ((terminalCallResultHandoff || (fieldInitializedBeforeCallReset && !factoryReset)) && !initializesEarlierField)
    )
      return
    if ([store.left, ...reads].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    // An unconditional overwrite at the beginning of the last loop to use the parameter
    // starts a fresh lifetime every iteration. Keep the loop header and
    // any observer after the loop out of this split.
    const tailLoop = propertyReset && strictHandoff ? block.statements.filter(ts.isForStatement).at(-1) : undefined
    const tailBody = tailLoop && ts.isBlock(tailLoop.statement) ? tailLoop.statement : null
    const head = tailBody?.statements[0]
    const reset = head && ts.isExpressionStatement(head) ? unwrapParentheses(head.expression) : null
    const perIteration =
      tailLoop &&
      tailBody &&
      reset &&
      ts.isBinaryExpression(reset) &&
      reset.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(reset.left) &&
      reset.left.text === name &&
      ts.isIdentifier(reset.right) &&
      reset.right.text !== name &&
      reads.every((use) => use.end <= tailLoop.getStart(file) || isInside(use, tailBody))
        ? reset
        : null
    // The initializer still reads the incoming parameter. Only uses after
    // the whole RHS completes belong to the new local's lifetime.
    const fresh = freshName(name)
    const iteration = perIteration ? freshName(name) : null
    edits.push({
      start: store.left.getStart(file),
      end: store.left.end,
      text: `${returnedRecordHandoff || initializedCallResultHandoff || lengthGuardedCallResultHandoff ? 'const' : 'let'} ${fresh}`
    })
    for (const use of reads) {
      const text = iteration && use === perIteration?.left ? `let ${iteration}` : iteration && isInside(use, tailBody!) ? iteration : fresh
      edits.push({ start: use.getStart(file), end: use.end, text })
    }
  }
  const inSeparateBranch = (position: ts.Node, use: ts.Node, boundary: ts.Node): boolean => {
    for (let node: ts.Node = position; node !== boundary; node = node.parent) {
      const parent = node.parent
      if (ts.isIfStatement(parent)) {
        const other = parent.thenStatement === node ? parent.elseStatement : parent.elseStatement === node ? parent.thenStatement : null
        if (other && isInside(use, other)) return true
      }
      if (ts.isConditionalExpression(parent)) {
        const other = parent.whenTrue === node ? parent.whenFalse : parent.whenFalse === node ? parent.whenTrue : null
        if (other && isInside(use, other)) return true
      }
    }
    return false
  }
  const startsIndependentCommaRange = (use: ts.Identifier, boundary: ts.Node): boolean => {
    const overwrites = (expression: ts.Expression): boolean => {
      const value = unwrapParentheses(expression)
      if (!ts.isBinaryExpression(value)) return false
      return (
        (value.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(value.left) && value.left.text === use.text) ||
        (value.operatorToken.kind === ts.SyntaxKind.CommaToken && (overwrites(value.left) || overwrites(value.right)))
      )
    }
    if (ts.isBinaryExpression(use.parent) && use.parent.left === use && use.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken)
      return true
    for (let node: ts.Node = use; node !== boundary; node = node.parent) {
      const parent = node.parent
      if (
        ts.isBinaryExpression(parent) &&
        parent.operatorToken.kind === ts.SyntaxKind.CommaToken &&
        parent.right === node &&
        overwrites(parent.left)
      )
        return true
    }
    return false
  }
  const splitSwitchParameterReset = (statement: ts.ExpressionStatement, store: ts.BinaryExpression): void => {
    if (!ts.isIdentifier(store.left)) return
    const block = statement.parent
    const right = unwrapParentheses(store.right)
    const sameReceiverFallback =
      ts.isBinaryExpression(right) &&
      right.operatorToken.kind === ts.SyntaxKind.BarBarToken &&
      ts.isPropertyAccessExpression(right.left) &&
      !ts.isPropertyAccessChain(right.left) &&
      ts.isIdentifier(right.left.expression) &&
      right.left.expression.text === store.left.text &&
      ts.isIdentifier(right.right) &&
      right.right.text === store.left.text
    const terminalAlias =
      (ts.isCaseClause(block) || ts.isDefaultClause(block)) &&
      ts.isIdentifier(right) &&
      right.text !== store.left.text &&
      block.statements.slice(block.statements.indexOf(statement) + 1, -1).every(ts.isExpressionStatement)
    const isolatedCase = sameReceiverFallback || terminalAlias
    if (!isolatedCase && (!ts.isPropertyAccessExpression(store.right) || !ts.isBlock(block))) return
    const label = ts.isBlock(block) && ts.isLabeledStatement(block.parent) && block.statements[0] === statement ? block.parent : null
    const scope = label && ts.isBlock(label.parent) ? label.parent : block
    const arm =
      ts.isCaseClause(block) || ts.isDefaultClause(block)
        ? block
        : ts.findAncestor(block, (node) => ts.isCaseClause(node) || ts.isDefaultClause(node))
    if (!arm || !(ts.isCaseClause(arm) || ts.isDefaultClause(arm))) return
    const switchStatement = arm.parent.parent
    const last = arm.statements.at(-1)
    if (!last || (!ts.isReturnStatement(last) && (!ts.isBreakStatement(last) || last.label))) return
    const owner = ts.findAncestor(statement, ts.isFunctionLike)
    if (!owner || ts.findAncestor(block, (node) => node === owner || ts.isIterationStatement(node, false)) !== owner) return
    if (
      isolatedCase &&
      (block !== arm ||
        !ts.isReturnStatement(last) ||
        (!ts.isExternalModule(file) && !hasStrictDirective(file.statements, file)) ||
        ts.findAncestor(arm, (node) => node === owner || ts.isTryStatement(node)) !== owner)
    )
      return
    const name = store.left.text
    const parameter = owner.parameters.find((candidate) => ts.isIdentifier(candidate.name) && candidate.name.text === name)
    if (!parameter || parameter.dotDotDotToken || !isInside(block, arm)) return
    const reads: ts.Identifier[] = []
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== parameter.name && node !== store.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner || ('name' in parent && parent.name === node)) return true
        if (!isolatedCase && node.getStart(file) >= switchStatement.end) return true
        if (isInside(node, arm) && node.getStart(file) >= store.end) {
          if (!isInside(node, scope)) return !inSeparateBranch(store, node, arm) && !startsIndependentCommaRange(node, arm)
          reads.push(node)
        }
      }
      return ts.forEachChild(node, observes) === true
    }
    if (observes(owner) || reads.length === 0) return
    const changed = [store.left, ...reads]
    if (changed.some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    const fresh = freshName(name)
    if (scope !== block && label) {
      const position = label.getStart(file)
      if (edits.some((edit) => edit.start <= position && edit.end > position)) return
      edits.push({ start: position, end: position, text: `let ${fresh}; ` })
    }
    edits.push({ start: store.left.getStart(file), end: store.left.end, text: scope === block ? `let ${fresh}` : fresh })
    const branch = ts.isBlock(block) && block.statements.at(-1)
    if (branch && ts.isIfStatement(branch) && branch.elseStatement && ts.isBlock(branch.thenStatement)) {
      const statements = branch.thenStatement.statements
      const first = statements[0]
      const penultimate = statements.at(-2)
      const last = statements.at(-1)
      const stores = [first, penultimate].map((candidate) => {
        if (!candidate || !ts.isExpressionStatement(candidate)) return null
        const write = unwrapParentheses(candidate.expression)
        return ts.isBinaryExpression(write) &&
          write.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          ts.isIdentifier(write.left) &&
          write.left.text === name
          ? write
          : null
      })
      const [present, verdict] = stores
      const predicate = verdict && unwrapParentheses(verdict.right)
      const terminal = last && ts.isExpressionStatement(last) && unwrapParentheses(last.expression)
      if (
        present &&
        verdict &&
        present !== verdict &&
        ts.isPropertyAccessExpression(present.right) &&
        !ts.isPropertyAccessChain(present.right) &&
        predicate &&
        ts.isConditionalExpression(predicate) &&
        isBooleanInitializer(predicate.whenTrue) &&
        isBooleanInitializer(predicate.whenFalse) &&
        terminal &&
        ts.isBinaryExpression(terminal) &&
        terminal.operatorToken.kind === ts.SyntaxKind.BarBarToken &&
        ts.isIdentifier(terminal.left) &&
        terminal.left.text === name
      ) {
        const ownerReads = reads.filter(
          (read) =>
            isInside(read, branch.thenStatement) && read.getStart(file) >= present.end && read.end < verdict.end && read !== verdict.left
        )
        if (
          ownerReads.some((read) => ts.isElementAccessExpression(read.parent) && read.parent.expression === read) &&
          ownerReads.every(
            (read) =>
              (ts.isPropertyAccessExpression(read.parent) || ts.isElementAccessExpression(read.parent)) && read.parent.expression === read
          ) &&
          reads
            .filter((read) => isInside(read, branch.thenStatement) && read.getStart(file) >= verdict.end)
            .every((read) => read === terminal.left)
        ) {
          // Each write remains at its evaluated source point. The terminal
          // branch owns these two values, while its fallback retains the
          // earlier snapshot and does not observe either reassignment.
          const ownerName = freshName(name)
          const statusName = freshName(name)
          edits.push({ start: present.left.getStart(file), end: present.left.end, text: `const ${ownerName}` })
          edits.push({ start: verdict.left.getStart(file), end: verdict.left.end, text: `const ${statusName}` })
          edits.push({ start: terminal.left.getStart(file), end: terminal.left.end, text: statusName })
          for (const read of ownerReads) edits.push({ start: read.getStart(file), end: read.end, text: ownerName })
          const handled = new Set([present.left, verdict.left, terminal.left, ...ownerReads])
          const fallback = branch.elseStatement
          if (ts.isExpressionStatement(fallback)) {
            let comma = fallback.expression
            while (
              ts.isBinaryExpression(comma) &&
              comma.operatorToken.kind === ts.SyntaxKind.CommaToken &&
              ts.isBinaryExpression(comma.left) &&
              comma.left.operatorToken.kind === ts.SyntaxKind.CommaToken
            )
              comma = comma.left
            if (ts.isBinaryExpression(comma) && comma.operatorToken.kind === ts.SyntaxKind.CommaToken) {
              const store = unwrapParentheses(comma.left)
              if (
                ts.isBinaryExpression(store) &&
                store.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                ts.isIdentifier(store.left) &&
                store.left.text === name &&
                ts.isCallExpression(store.right) &&
                !ts.isCallChain(store.right)
              ) {
                const uses = reads.filter((read) => isInside(read, fallback) && read.getStart(file) >= comma.operatorToken.end)
                const replaceHead = { start: fallback.getStart(file), end: store.right.getStart(file) }
                const replaceComma = { start: store.right.end, end: comma.operatorToken.end }
                if (
                  uses.some((read) => ts.isElementAccessExpression(read.parent) && read.parent.expression === read) &&
                  uses.every(
                    (read) =>
                      ((ts.isPropertyAccessExpression(read.parent) || ts.isElementAccessExpression(read.parent)) &&
                        read.parent.expression === read) ||
                      (ts.isBinaryExpression(read.parent) &&
                        read.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                        read.parent.right === read)
                  ) &&
                  !edits.some((edit) => [replaceHead, replaceComma].some((range) => edit.start < range.end && edit.end > range.start))
                ) {
                  // The initializer still reads the pre-branch snapshot.
                  // Only the discarded comma expression's suffix sees the
                  // newly created value.
                  const created = freshName(name)
                  edits.push(
                    { ...replaceHead, text: `{ const ${created} = ` },
                    { ...replaceComma, text: '; ' },
                    { start: fallback.end, end: fallback.end, text: ' }' }
                  )
                  handled.add(store.left)
                  for (const read of uses) {
                    handled.add(read)
                    edits.push({ start: read.getStart(file), end: read.end, text: created })
                  }
                }
              }
            }
          }
          for (const read of reads) if (!handled.has(read)) edits.push({ start: read.getStart(file), end: read.end, text: fresh })
          return
        }
      }
    }
    for (const read of reads) edits.push({ start: read.getStart(file), end: read.end, text: fresh })
  }
  const splitGuardedSwitchLifetime = (statement: ts.ExpressionStatement, store: ts.BinaryExpression): void => {
    const block = statement.parent
    if (
      !ts.isIdentifier(store.left) ||
      !ts.isIdentifier(unwrapParentheses(store.right)) ||
      !ts.isBlock(block) ||
      block.statements[0] !== statement ||
      !ts.isIfStatement(block.parent) ||
      block.parent.thenStatement !== block
    )
      return
    const tail = block.statements.at(-1)!
    const selection = ts.isLabeledStatement(tail) ? tail.statement : tail
    if (!ts.isSwitchStatement(selection)) return
    const owner = ts.findAncestor(block, ts.isFunctionLike)
    if (
      !owner ||
      !('body' in owner) ||
      !owner.body ||
      !ts.isBlock(owner.body) ||
      !(ts.isExternalModule(file) || hasStrictDirective(file.statements, file) || hasStrictDirective(owner.body.statements, file))
    )
      return
    const name = store.left.text
    const parameter = owner.parameters.find((candidate) => ts.isIdentifier(candidate.name) && candidate.name.text === name)
    if (!parameter || parameter.type || ts.getJSDocType(parameter) || parameter.dotDotDotToken || parameter.initializer) return
    const continuations: {
      readonly target: ts.Identifier
      readonly statement: ts.ExpressionStatement
      readonly clause: ts.CaseOrDefaultClause
      readonly exit: ts.BreakOrContinueStatement | ts.ReturnStatement
    }[] = []
    for (const clause of selection.caseBlock.clauses) {
      const last = clause.statements.at(-1)
      if (!last || !(ts.isBreakStatement(last) || ts.isReturnStatement(last))) continue
      for (const [position, item] of clause.statements.entries()) {
        if (!ts.isExpressionStatement(item)) continue
        const command = unwrapParentheses(item.expression)
        if (
          ts.isBinaryExpression(command) &&
          command.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          ts.isIdentifier(command.left) &&
          command.left.text === name &&
          ts.isFunctionExpression(unwrapParentheses(command.right)) &&
          clause.statements.slice(position + 1, -1).every(ts.isExpressionStatement)
        )
          continuations.push({ target: command.left, statement: item, clause, exit: last })
      }
    }
    if (continuations.length !== 1) return
    const { target: reset, statement: resetStatement, clause, exit } = continuations[0]!
    const resetStore = reset.parent
    let enclosingLoop: ts.IterationStatement | null = null
    for (let frame = block.parent.parent; frame !== owner; frame = frame.parent) {
      if (ts.isIterationStatement(frame, false)) enclosingLoop = frame
    }
    const firstReads: ts.Identifier[] = []
    const laterReads: ts.Identifier[] = []
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== parameter.name && node !== store.left && node !== reset) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (
          ts.findAncestor(parent, ts.isFunctionLike) !== owner ||
          ('name' in parent && parent.name === node) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          return true
        if (node.getStart(file) < store.end) return enclosingLoop !== null && isInside(node, enclosingLoop)
        if (!isInside(node, block)) return true
        if (isInside(node, clause) && node.getStart(file) >= resetStore.end) laterReads.push(node)
        else firstReads.push(node)
      }
      return ts.forEachChild(node, observes) === true
    }
    if (observes(owner) || firstReads.length === 0 || laterReads.length === 0) return
    const changed = [store.left, resetStatement, ...firstReads, ...laterReads, exit]
    if (changed.some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    const first = freshName(name)
    // Both initializers stay at their original evaluation points. The
    // continuation's direct break/return prevents this write reaching a
    // sibling clause. Keep the continuation's identifier spelling so
    // anonymous function name inference remains unchanged.
    edits.push({ start: store.left.getStart(file), end: store.left.end, text: `let ${first}` })
    edits.push({ start: reset.getStart(file), end: reset.end, text: `{ let ${name}` })
    edits.push({ start: exit.end, end: exit.end, text: ' }' })
    for (const use of firstReads) edits.push({ start: use.getStart(file), end: use.end, text: first })
  }
  const splitStandaloneReset = (statement: ts.ExpressionStatement, store: ts.BinaryExpression): void => {
    if (!ts.isIdentifier(store.left)) return
    const block = statement.parent
    const caseArm = ts.isCaseClause(block) || ts.isDefaultClause(block) ? block : null
    if (!ts.isBlock(block) && !ts.isCaseClause(block) && !ts.isDefaultClause(block)) return
    const numeric = ts.isNumericLiteral(store.right)
    const next = block.statements[block.statements.indexOf(statement) + 1]
    const returned = next && ts.isReturnStatement(next) && next.expression ? unwrapParentheses(next.expression) : null
    const condition = returned && ts.isConditionalExpression(returned) ? unwrapParentheses(returned.condition) : null
    const name = store.left.text
    const isName = (value: ts.Expression): boolean => ts.isIdentifier(value) && value.text === name
    const comparedCallSnapshot = (() => {
      const read = unwrapParentheses(store.right)
      if (!ts.isBlock(block) || !ts.isFunctionLike(block.parent) || !ts.isPropertyAccessExpression(read) || ts.isPropertyAccessChain(read))
        return null
      if (!next || !ts.isVariableStatement(next) || next.declarationList.declarations.length !== 1) return null
      const result = next.declarationList.declarations[0]!
      const call = result.initializer && unwrapParentheses(result.initializer)
      if (!ts.isIdentifier(result.name) || result.name.text === name || !call || !ts.isCallExpression(call) || ts.isCallChain(call))
        return null
      const argument = call.arguments.find(isName)
      const last = block.statements.at(-1)
      if (!argument || block.statements.indexOf(next) !== block.statements.length - 2 || !last || !ts.isExpressionStatement(last))
        return null
      const guarded = unwrapParentheses(last.expression)
      const test =
        ts.isBinaryExpression(guarded) && guarded.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
          ? unwrapParentheses(guarded.left)
          : null
      if (!test || !ts.isBinaryExpression(test) || test.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken) return null
      const compared = isName(test.left) ? test.left : isName(test.right) ? test.right : null
      const other = compared === test.left ? test.right : test.left
      return compared && ts.isIdentifier(other) && other.text === result.name.text ? [argument, compared] : null
    })()
    const terminalCallPropertyStore = (() => {
      if (!ts.isBlock(block) || !ts.isIfStatement(block.parent) || block.parent.thenStatement !== block) return null
      const call = unwrapParentheses(store.right)
      if (
        !ts.isCallExpression(call) ||
        ts.isCallChain(call) ||
        !ts.isIdentifier(call.expression) ||
        !call.arguments.some(isName) ||
        call.arguments.some(ts.isSpreadElement)
      )
        return null
      const tail = block.statements.slice(block.statements.indexOf(statement) + 1)
      const exit = tail.at(-1)
      const publication = tail.at(-2)
      if (
        !exit ||
        !ts.isReturnStatement(exit) ||
        !publication ||
        !ts.isExpressionStatement(publication) ||
        !tail.slice(0, -1).every(ts.isExpressionStatement)
      )
        return null
      const assignment = unwrapParentheses(publication.expression)
      return ts.isBinaryExpression(assignment) &&
        assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(assignment.left) &&
        !ts.isPropertyAccessChain(assignment.left) &&
        ts.isIdentifier(assignment.left.expression) &&
        !isName(assignment.left.expression) &&
        isName(assignment.right)
        ? assignment.right
        : null
    })()
    const terminalBoundResult = (() => {
      if (!ts.isBlock(block) || !ts.isIfStatement(block.parent) || block.parent.thenStatement !== block) return false
      const call = unwrapParentheses(store.right)
      const lookup = ts.isCallExpression(call) && !ts.isCallChain(call) ? unwrapParentheses(call.expression) : null
      if (!lookup || !ts.isPropertyAccessExpression(lookup) || ts.isPropertyAccessChain(lookup) || lookup.name.text !== 'bind') return false
      const tail = block.statements.slice(block.statements.indexOf(statement) + 1)
      const exit = tail.at(-1)
      return exit !== undefined && ts.isReturnStatement(exit) && tail.slice(0, -1).every(ts.isExpressionStatement)
    })()
    const guardedMemberReset = (() => {
      if (
        !ts.isBlock(block) ||
        !ts.isIfStatement(block.parent) ||
        block.parent.thenStatement !== block ||
        !ts.isPropertyAccessExpression(store.right) ||
        !isName(store.right.expression)
      )
        return false
      let test = unwrapParentheses(block.parent.expression)
      while (ts.isBinaryExpression(test) && test.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
        test = unwrapParentheses(test.left)
      return isName(test)
    })()
    const collectsNullableArray = (node: ts.Node): boolean => {
      if (ts.isFunctionLike(node)) return false
      if (ts.isConditionalExpression(node)) {
        const test = unwrapParentheses(node.condition)
        const initialize = unwrapParentheses(node.whenTrue)
        const append = unwrapParentheses(node.whenFalse)
        if (
          ts.isBinaryExpression(test) &&
          test.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
          ((isName(test.left) && test.right.kind === ts.SyntaxKind.NullKeyword) ||
            (isName(test.right) && test.left.kind === ts.SyntaxKind.NullKeyword)) &&
          ts.isBinaryExpression(initialize) &&
          initialize.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          isName(initialize.left) &&
          ts.isArrayLiteralExpression(unwrapParentheses(initialize.right)) &&
          ts.isCallExpression(append) &&
          !ts.isCallChain(append) &&
          ts.isPropertyAccessExpression(append.expression) &&
          !ts.isPropertyAccessChain(append.expression) &&
          append.expression.name.text === 'push' &&
          isName(append.expression.expression)
        )
          return true
      }
      return ts.forEachChild(node, collectsNullableArray) === true
    }
    const nullableArrayAccumulator =
      !caseArm && store.right.kind === ts.SyntaxKind.NullKeyword && next && ts.isForStatement(next) && collectsNullableArray(next.statement)
    const previous = block.statements[block.statements.indexOf(statement) - 1]
    const loopCursorDeclarationOf = (loop: ts.ForStatement): ts.VariableDeclaration | null => {
      const initializer = loop.initializer
      if (
        !initializer ||
        !ts.isVariableDeclarationList(initializer) ||
        (initializer.flags & ts.NodeFlags.BlockScoped) !== 0 ||
        initializer.declarations.length !== 1
      )
        return null
      const cursor = initializer.declarations[0]!
      return ts.isIdentifier(cursor.name) && isName(cursor.name) ? cursor : null
    }
    // A hoisted loop cursor can be reused after the loop's guarded region.
    // Keep the new Get in place and let the normal reference scan prove that
    // no observer crosses the reset.
    const guardedLoopCursor = (() => {
      if (
        !ts.isBlock(block) ||
        !ts.isFunctionLike(block.parent) ||
        !previous ||
        !ts.isIfStatement(previous) ||
        previous.elseStatement ||
        !ts.isForStatement(previous.thenStatement) ||
        !next ||
        !ts.isIfStatement(next)
      )
        return null
      const read = unwrapParentheses(store.right)
      if (
        !ts.isPropertyAccessExpression(read) ||
        ts.isPropertyAccessChain(read) ||
        !ts.isIdentifier(read.expression) ||
        isName(read.expression)
      )
        return null
      const test = unwrapParentheses(next.expression)
      if (
        !ts.isBinaryExpression(test) ||
        test.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken ||
        !(
          (isName(test.left) && test.right.kind === ts.SyntaxKind.NullKeyword) ||
          (isName(test.right) && test.left.kind === ts.SyntaxKind.NullKeyword)
        )
      )
        return null
      return loopCursorDeclarationOf(previous.thenStatement)
    })()
    const memberSeedAfterNullGuard = (() => {
      if (
        !ts.isBlock(block) ||
        !ts.isFunctionLike(block.parent) ||
        !previous ||
        !ts.isIfStatement(previous) ||
        previous.elseStatement ||
        !next ||
        !ts.isIfStatement(next) ||
        !next.elseStatement
      )
        return null
      const read = unwrapParentheses(store.right)
      if (
        !ts.isPropertyAccessExpression(read) ||
        ts.isPropertyAccessChain(read) ||
        !ts.isIdentifier(read.expression) ||
        isName(read.expression)
      )
        return null
      const guard = unwrapParentheses(previous.expression)
      if (
        !ts.isBinaryExpression(guard) ||
        guard.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken ||
        !(
          (isName(guard.left) && guard.right.kind === ts.SyntaxKind.NullKeyword) ||
          (isName(guard.right) && guard.left.kind === ts.SyntaxKind.NullKeyword)
        )
      )
        return null
      const initializers = block.statements[block.statements.indexOf(previous) - 1]
      if (!initializers || !ts.isVariableStatement(initializers)) return null
      const seedReceiver = read.expression.text
      return (
        initializers.declarationList.declarations.find((candidate) => {
          if (!ts.isIdentifier(candidate.name) || !isName(candidate.name) || !candidate.initializer) return false
          const original = unwrapParentheses(candidate.initializer)
          return (
            ts.isPropertyAccessExpression(original) &&
            !ts.isPropertyAccessChain(original) &&
            ts.isIdentifier(original.expression) &&
            original.expression.text !== seedReceiver
          )
        }) ?? null
      )
    })()
    const nullableArrayAfterLoopCursor = (() => {
      if (
        !ts.isBlock(block) ||
        block.statements[0] !== statement ||
        !ts.isIfStatement(block.parent) ||
        block.parent.thenStatement !== block ||
        !ts.isBlock(block.parent.parent) ||
        !next ||
        !ts.isExpressionStatement(next)
      )
        return null
      const source = unwrapParentheses(store.right)
      if (!ts.isIdentifier(source) || isName(source)) return null
      const outer = block.parent.parent
      const prior = outer.statements[outer.statements.indexOf(block.parent) - 1]
      if (!prior || !ts.isForStatement(prior)) return null
      const guarded = unwrapParentheses(next.expression)
      if (!ts.isBinaryExpression(guarded) || guarded.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return null
      const test = unwrapParentheses(guarded.left)
      const assign = unwrapParentheses(guarded.right)
      if (
        !ts.isBinaryExpression(test) ||
        test.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken ||
        !(
          (isName(test.left) && test.right.kind === ts.SyntaxKind.NullKeyword) ||
          (isName(test.right) && test.left.kind === ts.SyntaxKind.NullKeyword)
        ) ||
        !ts.isBinaryExpression(assign) ||
        assign.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        !isName(assign.left)
      )
        return null
      const shares = unwrapParentheses(assign.right)
      if (
        !ts.isBinaryExpression(shares) ||
        shares.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        !ts.isIdentifier(shares.left) ||
        shares.left.text !== source.text ||
        !ts.isArrayLiteralExpression(unwrapParentheses(shares.right))
      )
        return null
      return loopCursorDeclarationOf(prior)
    })()
    const rejected = previous && ts.isIfStatement(previous) ? unwrapParentheses(previous.expression) : null
    const nullableCallHandoff =
      !caseArm &&
      previous &&
      ts.isIfStatement(previous) &&
      !previous.elseStatement &&
      ts.isReturnStatement(previous.thenStatement) &&
      rejected &&
      ts.isBinaryExpression(rejected) &&
      rejected.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
      ((isName(rejected.left) && rejected.right.kind === ts.SyntaxKind.NullKeyword) ||
        (isName(rejected.right) && rejected.left.kind === ts.SyntaxKind.NullKeyword)) &&
      ts.isCallExpression(store.right) &&
      !ts.isCallChain(store.right) &&
      !store.right.arguments.some(ts.isSpreadElement) &&
      store.right.arguments.some(isName)
    // The following statement consumes the new value. The old cell can be
    // kept for its later writes only when they dominate every outside read.
    const consumesAsArrayElement = (node: ts.Node): boolean =>
      (ts.isArrayLiteralExpression(node) && node.elements.some(isName)) || ts.forEachChild(node, consumesAsArrayElement) === true
    const localArrayWriter =
      !caseArm &&
      next &&
      ts.isCallExpression(store.right) &&
      !store.right.arguments.some(ts.isSpreadElement) &&
      store.right.arguments.some(isName) &&
      consumesAsArrayElement(next)
    const isUndefined = (value: ts.Expression): boolean => ts.isVoidExpression(value) && ts.isNumericLiteral(value.expression)
    const guardedProperty =
      ts.isPropertyAccessExpression(store.right) &&
      condition &&
      ts.isBinaryExpression(condition) &&
      (condition.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        condition.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken) &&
      ((isName(condition.left) && isUndefined(condition.right)) || (isName(condition.right) && isUndefined(condition.left)))
    const nextStore = next && ts.isExpressionStatement(next) ? unwrapParentheses(next.expression) : null
    const snapshotThenClear =
      ts.isBlock(block) &&
      ts.isTryStatement(block.parent) &&
      block.parent.tryBlock === block &&
      ts.isIdentifier(store.right) &&
      !isName(store.right) &&
      nextStore &&
      ts.isBinaryExpression(nextStore) &&
      nextStore.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(nextStore.left) &&
      nextStore.left.text === store.right.text &&
      nextStore.right.kind === ts.SyntaxKind.NullKeyword &&
      block.statements.slice(block.statements.indexOf(statement) + 2).some((child) => {
        if (!ts.isExpressionStatement(child)) return false
        const call = unwrapParentheses(child.expression)
        return ts.isCallExpression(call) && call.arguments.some(isName)
      })
    const snapshotRestoration = (() => {
      const slot = unwrapParentheses(store.right)
      if (
        !ts.isBlock(block) ||
        !ts.isIfStatement(block.parent) ||
        block.parent.thenStatement !== block ||
        block.statements[0] !== statement ||
        !ts.isPropertyAccessExpression(slot) ||
        ts.isPropertyAccessChain(slot) ||
        !ts.isIdentifier(slot.expression)
      )
        return null
      const receiverName = slot.expression.text
      const writesSlot = (expression: ts.Expression): expression is ts.BinaryExpression =>
        ts.isBinaryExpression(expression) &&
        expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(expression.left) &&
        !ts.isPropertyAccessChain(expression.left) &&
        expression.left.name.text === slot.name.text &&
        ts.isIdentifier(expression.left.expression) &&
        expression.left.expression.text === receiverName
      for (let index = 1; index < block.statements.length; index++) {
        const child = block.statements[index]!
        if (!ts.isExpressionStatement(child)) return null
        const write = unwrapParentheses(child.expression)
        if (!ts.isBinaryExpression(write) || write.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return null
        if (!writesSlot(write)) continue
        if (write.right.kind !== ts.SyntaxKind.NullKeyword) return null
        let next = index + 1
        while (block.statements[next] && ts.isExpressionStatement(block.statements[next]!)) next++
        const guarded = block.statements[next]
        if (!guarded || !ts.isTryStatement(guarded) || guarded.catchClause) return null
        const first = guarded.finallyBlock?.statements[0]
        if (!first || !ts.isExpressionStatement(first)) return null
        const restoration = (expression: ts.Expression): ts.Identifier | null => {
          const value = unwrapParentheses(expression)
          if (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.CommaToken)
            return restoration(value.left) ?? restoration(value.right)
          return writesSlot(value) && ts.isIdentifier(value.right) && isName(value.right) ? value.right : null
        }
        return restoration(first.expression)
      }
      return null
    })()
    const comparesString = (expression: ts.Expression): boolean => {
      const test = unwrapParentheses(expression)
      if (!ts.isBinaryExpression(test)) return false
      if (test.operatorToken.kind === ts.SyntaxKind.BarBarToken) return comparesString(test.left) && comparesString(test.right)
      return (
        test.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
        ((isName(test.left) && ts.isStringLiteralLike(test.right)) || (isName(test.right) && ts.isStringLiteralLike(test.left)))
      )
    }
    const stringMarker =
      ts.isPropertyAccessExpression(store.right) &&
      nextStore &&
      ts.isBinaryExpression(nextStore) &&
      nextStore.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isConditionalExpression(nextStore.right) &&
      comparesString(nextStore.right.condition)
    const testsString = (node: ts.Node): boolean =>
      (ts.isBinaryExpression(node) && comparesString(node)) || ts.forEachChild(node, testsString) === true
    const normalizedString =
      ts.isBinaryExpression(store.right) &&
      store.right.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
      ts.isCallExpression(store.right.right) &&
      next &&
      ts.isIfStatement(next) &&
      testsString(next.expression)
    const storesMember =
      (ts.isCallExpression(store.right) || ts.isObjectLiteralExpression(store.right)) &&
      nextStore &&
      ts.isBinaryExpression(nextStore) &&
      nextStore.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(nextStore.left) &&
      isName(nextStore.left.expression)
    const memberReadOf = (node: ts.Node): boolean =>
      (ts.isPropertyAccessExpression(node) && isName(node.expression)) || ts.forEachChild(node, memberReadOf) === true
    const readsMember =
      next &&
      (((ts.isIdentifier(store.right) || ts.isPropertyAccessExpression(store.right)) &&
        (ts.isExpressionStatement(next) || ts.isVariableStatement(next))) ||
        (ts.isConditionalExpression(store.right) &&
          ts.isCallExpression(store.right.whenTrue) &&
          ts.isIdentifier(store.right.whenFalse) &&
          ts.isSwitchStatement(next))) &&
      memberReadOf(next)
    const array = ts.isArrayLiteralExpression(store.right) && next && ts.isForStatement(next) && memberReadOf(next)
    const constructsFromName = (node: ts.Node): boolean =>
      (ts.isNewExpression(node) && isName(node.expression)) || ts.forEachChild(node, constructsFromName) === true
    const constructorReset =
      ts.isIdentifier(store.right) && block.statements.slice(block.statements.indexOf(statement) + 1).some(constructsFromName)
    const owner = ts.findAncestor(statement.parent, ts.isFunctionLike)
    const labeledReceiverChoice = (() => {
      if (
        !owner ||
        !('body' in owner) ||
        !owner.body ||
        !ts.isBlock(owner.body) ||
        !ts.isBlock(block) ||
        !ts.isLabeledStatement(block.parent) ||
        block.statements[0] !== statement ||
        !next ||
        (!ts.isVariableStatement(next) && !ts.isExpressionStatement(next)) ||
        !memberReadOf(next) ||
        !(ts.isExternalModule(file) || hasStrictDirective(file.statements, file) || hasStrictDirective(owner.body.statements, file)) ||
        ts.findAncestor(block, (scope) => (scope === owner ? 'quit' : ts.isTryStatement(scope)))
      )
        return false
      const choice = unwrapParentheses(store.right)
      if (!ts.isConditionalExpression(choice)) return false
      const test = unwrapParentheses(choice.condition)
      const call = unwrapParentheses(choice.whenTrue)
      const fallback = unwrapParentheses(choice.whenFalse)
      const argument = ts.isCallExpression(call) && call.arguments.length === 1 ? unwrapParentheses(call.arguments[0]!) : null
      return (
        ts.isIdentifier(test) &&
        !isName(test) &&
        ts.isIdentifier(fallback) &&
        !isName(fallback) &&
        ts.isCallExpression(call) &&
        !ts.isCallChain(call) &&
        ts.isIdentifier(call.expression) &&
        !isName(call.expression) &&
        argument !== null &&
        ts.isIdentifier(argument) &&
        argument.text === test.text
      )
    })()
    const resetAfterReceiverCall =
      !!owner &&
      block.parent === owner &&
      isUndefined(store.right) &&
      !!previous &&
      (() => {
        const readsReceiver = (node: ts.Node): boolean => {
          if (ts.isFunctionLike(node)) return false
          if (
            ts.isCallExpression(node) &&
            !ts.isCallChain(node) &&
            ts.isPropertyAccessExpression(node.expression) &&
            !ts.isPropertyAccessChain(node.expression) &&
            isName(node.expression.expression)
          )
            return true
          return ts.forEachChild(node, readsReceiver) === true
        }
        return readsReceiver(previous)
      })()
    if (owner && snapshotRestoration) {
      const parameter = owner.parameters.find((candidate) => ts.isIdentifier(candidate.name) && isName(candidate.name))
      if (parameter) {
        if (parameter.type || parameter.initializer || parameter.dotDotDotToken || ts.getJSDocParameterTags(parameter).length > 0) return
        const observes = (node: ts.Node): boolean => {
          if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
          if (ts.isIdentifier(node) && isName(node) && node !== parameter.name && node !== store.left && node !== snapshotRestoration) {
            const parent = node.parent
            if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
            if (
              ts.findAncestor(parent, ts.isFunctionLike) !== owner ||
              ('name' in parent && parent.name === node) ||
              (node.getStart(file) >= store.end && (!plainStoreTo(node) || isInside(node, block)))
            )
              return true
          }
          return ts.forEachChild(node, observes) === true
        }
        const changed = [store.left, snapshotRestoration]
        if (!observes(owner) && !changed.some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) {
          const fresh = freshName(name)
          edits.push({ start: store.left.getStart(file), end: store.left.end, text: `const ${fresh}` })
          edits.push({ start: snapshotRestoration.getStart(file), end: snapshotRestoration.end, text: fresh })
        }
        return
      }
    }
    // A terminal member snapshot may have earlier readers in the same loop.
    // They must observe their own overwrite on every iteration that reads it.
    const tailMemberLoop =
      !caseArm &&
      ts.isPropertyAccessExpression(store.right) &&
      next &&
      next === block.statements.at(-1) &&
      ts.isExpressionStatement(next) &&
      ts.isConditionalExpression(unwrapParentheses(next.expression)) &&
      memberReadOf(next)
        ? ts.findAncestor(statement.parent, (parent): parent is ts.IterationStatement => ts.isIterationStatement(parent, false))
        : undefined
    const tailMemberRange = owner && tailMemberLoop && isInside(tailMemberLoop, owner) ? tailMemberLoop : null
    const overwrittenOnIteration = owner && tailMemberRange && independentStoreBefore(name, owner, tailMemberRange.statement.getStart(file))
    const overwrittenAfterTail = owner && tailMemberRange && next && independentStoreBefore(name, owner, next.end)
    const numericLoopReset = numeric && block.statements[0] === statement ? ts.findAncestor(statement.parent, ts.isForStatement) : undefined
    const numericLoopBlock =
      numericLoopReset && owner && isInside(numericLoopReset, owner) && ts.isBlock(numericLoopReset.statement)
        ? numericLoopReset.statement
        : null
    // An overwrite on an exit path cannot reach reads on the next iteration.
    // Require the labeled block to lead straight to the enclosing loop's break.
    const usesNumericSelector =
      ts.isIdentifier(store.right) &&
      next &&
      ts.isSwitchStatement(next) &&
      isName(unwrapParentheses(next.expression)) &&
      next.caseBlock.clauses.every((clause) => ts.isDefaultClause(clause) || ts.isNumericLiteral(clause.expression))
    const exitsLoop = (() => {
      if (!ts.isBlock(block) || !ts.isLabeledStatement(block.parent) || (!usesNumericSelector && block.statements[0] !== statement))
        return false
      let child: ts.Statement = block.parent
      while (true) {
        const parent: ts.Node = child.parent
        if (ts.isIfStatement(parent)) child = parent
        else if (ts.isBlock(parent)) {
          const next = parent.statements[parent.statements.indexOf(child) + 1]
          if (ts.isDoStatement(parent.parent) && next && ts.isBreakStatement(next) && !next.label)
            return !ts.findAncestor(parent.parent.parent, (node) => (node === owner ? 'quit' : ts.isIterationStatement(node, false)))
          if (next || ts.isIterationStatement(parent.parent, false)) return false
          child = parent
        } else return false
      }
    })()
    const hasContinue = (node: ts.Node): boolean => ts.isContinueStatement(node) || ts.forEachChild(node, hasContinue) === true
    const terminalSnapshot =
      exitsLoop && ts.isIdentifier(store.right) && (usesNumericSelector || memberReadOf(block)) && !hasContinue(block)
    const terminalArrayHandoff =
      ts.isBlock(block) &&
      ts.isIfStatement(block.parent) &&
      block.parent.thenStatement === block &&
      ts.isBlock(block.parent.parent) &&
      block.parent.parent.statements.some(
        (earlier) =>
          earlier.end <= block.parent.getStart(file) &&
          ts.isVariableStatement(earlier) &&
          earlier.declarationList.declarations.some(
            ({ name, initializer }) =>
              ts.isIdentifier(name) && isName(name) && initializer !== undefined && ts.isArrayLiteralExpression(initializer)
          )
      ) &&
      block.statements[0] === statement &&
      ts.isReturnStatement(block.statements.at(-1)!) &&
      ts.isIdentifier(store.right) &&
      memberReadOf(block) &&
      !ts.findAncestor(block.parent, (ancestor) => (ancestor === owner ? 'quit' : ts.isTryStatement(ancestor)))
    const terminalPropertySelection = (() => {
      if (!ts.isBlock(block) || block.statements[0] !== statement || !ts.isReturnStatement(block.statements.at(-1)!)) return false
      if (
        !block.statements
          .slice(1, -1)
          .every(
            (child) =>
              ts.isExpressionStatement(child) ||
              (ts.isIfStatement(child) && !child.elseStatement && ts.isReturnStatement(child.thenStatement))
          )
      )
        return false
      const value = store.right
      if (!ts.isConditionalExpression(value) || value.whenFalse.kind !== ts.SyntaxKind.NullKeyword) return false
      const test = unwrapParentheses(value.condition)
      const property = unwrapParentheses(value.whenTrue)
      return (
        ts.isBinaryExpression(test) &&
        test.operatorToken.kind === ts.SyntaxKind.InKeyword &&
        ts.isStringLiteralLike(test.left) &&
        ts.isIdentifier(test.right) &&
        ts.isPropertyAccessExpression(property) &&
        ts.isIdentifier(property.expression) &&
        test.left.text === property.name.text &&
        test.right.text === property.expression.text &&
        !ts.findAncestor(block.parent, (ancestor) => (ancestor === owner ? 'quit' : ts.isTryStatement(ancestor)))
      )
    })()
    const isolatedSwitchRecord =
      caseArm !== null &&
      readsMember &&
      block.statements[0] === statement &&
      ts.isBreakStatement(block.statements[block.statements.length - 1]!)
    const isolatedSwitchGuard =
      caseArm !== null &&
      ts.isPropertyAccessExpression(store.right) &&
      next &&
      ts.isIfStatement(next) &&
      memberReadOf(next.expression) &&
      ts.isBreakStatement(block.statements[block.statements.length - 1]!)
    const repeatsEarlierUse = (use: ts.Identifier): boolean => {
      for (let parent: ts.Node | undefined = block; parent && parent !== owner; parent = parent.parent)
        if (ts.isIterationStatement(parent, false) && isInside(use, parent)) return true
      return false
    }
    if (
      !numeric &&
      !guardedProperty &&
      !stringMarker &&
      !normalizedString &&
      !storesMember &&
      !readsMember &&
      !labeledReceiverChoice &&
      !array &&
      !constructorReset &&
      !terminalSnapshot &&
      !terminalArrayHandoff &&
      !terminalPropertySelection &&
      !guardedMemberReset &&
      !isolatedSwitchGuard &&
      !localArrayWriter &&
      !nullableArrayAccumulator &&
      !nullableCallHandoff &&
      !comparedCallSnapshot &&
      !terminalCallPropertyStore &&
      !terminalBoundResult &&
      !guardedLoopCursor &&
      !memberSeedAfterNullGuard &&
      !nullableArrayAfterLoopCursor &&
      !snapshotThenClear &&
      !snapshotRestoration &&
      !resetAfterReceiverCall &&
      !tailMemberRange
    )
      return
    if (
      !owner ||
      (terminalBoundResult && ts.findAncestor(block, (scope) => (scope === owner ? 'quit' : ts.isTryStatement(scope)))) ||
      ts.findAncestor(statement.parent, (parent) =>
        parent === owner
          ? 'quit'
          : (!terminalSnapshot &&
              !isolatedSwitchRecord &&
              !isolatedSwitchGuard &&
              parent !== tailMemberRange &&
              parent !== numericLoopReset &&
              ts.isIterationStatement(parent, false)) ||
            (ts.isSwitchStatement(parent) && parent.caseBlock !== caseArm?.parent)
      )
    )
      return
    let declaration: ts.VariableDeclaration | undefined
    let observed = false
    let closed = true
    const uses: ts.Identifier[] = []
    const earlier: ts.Identifier[] = []
    const useRange = (localArrayWriter || tailMemberRange) && next ? next : block
    const assignsName = (expression: ts.Expression, boundary: number): boolean => {
      const assignment = unwrapParentheses(expression)
      return (
        ts.isBinaryExpression(assignment) &&
        assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        isName(assignment.left) &&
        assignment.getStart(file) >= boundary
      )
    }
    const assignsNameInSequence = (expression: ts.Expression, boundary: number): boolean => {
      const sequence = unwrapParentheses(expression)
      return (
        assignsName(sequence, boundary) ||
        (ts.isBinaryExpression(sequence) &&
          sequence.operatorToken.kind === ts.SyntaxKind.CommaToken &&
          (assignsNameInSequence(sequence.left, boundary) || assignsNameInSequence(sequence.right, boundary)))
      )
    }
    const overwrittenOutside = (use: ts.Identifier, boundary = localArrayWriter ? next.end : block.end + 1): boolean => {
      if (plainStoreTo(use)) return true
      for (let child: ts.Node = use; child !== owner; child = child.parent) {
        const parent = child.parent
        if (!parent) return false
        if (
          ts.isBinaryExpression(parent) &&
          parent.right === child &&
          parent.operatorToken.kind === ts.SyntaxKind.CommaToken &&
          assignsNameInSequence(parent.left, boundary)
        )
          return true
        if (
          ts.isStatement(child) &&
          (ts.isBlock(parent) || (localArrayWriter && (ts.isCaseClause(parent) || ts.isDefaultClause(parent))))
        ) {
          for (const previous of parent.statements) {
            if (previous === child) break
            if (ts.isExpressionStatement(previous) && assignsNameInSequence(previous.expression, boundary)) return true
          }
        }
      }
      return false
    }
    const collect = (node: ts.Node): void => {
      if (!closed) return
      if (
        ts.isWithStatement(node) ||
        (ts.isIdentifier(node) && (node.text === 'eval' || (labeledReceiverChoice && node.text === 'arguments')))
      ) {
        closed = false
        return
      }
      if (ts.isIdentifier(node) && node.text === name && node !== store.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) {
          closed = false
          return
        }
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (declaration) closed = false
          declaration = parent
        } else if (
          ('name' in parent && parent.name === node) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          closed = false
        else if (
          node.getStart(file) < store.getStart(file) ||
          ((localArrayWriter || nullableCallHandoff || guardedMemberReset || terminalCallPropertyStore || terminalBoundResult) &&
            isInside(node, store.right))
        ) {
          observed = true
          if (caseArm || numericLoopBlock) earlier.push(node)
          if (tailMemberRange && isInside(node, tailMemberRange) && !overwrittenOnIteration?.(node)) closed = false
        } else if (node.getStart(file) >= store.end && isInside(node, useRange)) uses.push(node)
        else if (tailMemberRange && overwrittenAfterTail?.(node)) return
        else if (localArrayWriter && node.getStart(file) >= next.end && overwrittenOutside(node)) return
        else if (snapshotRestoration && node.getStart(file) >= block.end && overwrittenOutside(node)) return
        // The modified arm returns before a read in another arm or after the
        // if statement. Its bound result never reaches those original uses.
        else if (terminalBoundResult && !isInside(node, block)) return
        else if (
          !terminalPropertySelection &&
          !terminalArrayHandoff &&
          ((!array && !stringMarker) || node.getStart(file) < block.end || !overwrittenOutside(node))
        )
          closed = false
      }
      ts.forEachChild(node, collect)
    }
    ts.forEachChild(owner, collect)
    if (memberSeedAfterNullGuard !== null) {
      if (declaration !== memberSeedAfterNullGuard || !next || !ts.isIfStatement(next)) return
      const steps = uses.flatMap((use) => {
        const assignment = plainStoreTo(use)
        return assignment ? [assignment] : []
      })
      const step = steps.length === 1 ? steps[0] : undefined
      const loop = step && ts.findAncestor(step, (node): node is ts.IterationStatement => ts.isIterationStatement(node, false))
      if (!step || !loop || !next.elseStatement || !isInside(loop, next.elseStatement)) return
      const update = unwrapParentheses(step.right)
      const call = ts.isConditionalExpression(update) ? unwrapParentheses(update.whenFalse) : update
      if (
        !ts.isCallExpression(call) ||
        ts.isCallChain(call) ||
        !ts.isIdentifier(call.expression) ||
        !call.arguments[0] ||
        !isName(unwrapParentheses(call.arguments[0]))
      )
        return
      if (ts.isConditionalExpression(update)) {
        const selector = unwrapParentheses(update.condition)
        const stored = unwrapParentheses(update.whenTrue)
        if (
          !ts.isPropertyAccessExpression(selector) ||
          !ts.isPropertyAccessExpression(stored) ||
          ts.isPropertyAccessChain(selector) ||
          ts.isPropertyAccessChain(stored) ||
          !ts.isIdentifier(selector.expression) ||
          !ts.isIdentifier(stored.expression) ||
          selector.expression.text !== stored.expression.text
        )
          return
      }
      const ordinaryRead = (use: ts.Identifier): boolean => {
        let read: ts.Expression = use
        while (ts.isParenthesizedExpression(read.parent)) read = read.parent
        const consumer = read.parent
        return (
          use === step.left ||
          (ts.isBinaryExpression(consumer) && consumer.right === read) ||
          (ts.isCallExpression(consumer) && consumer.arguments.includes(read)) ||
          (ts.isReturnStatement(consumer) && consumer.expression === read)
        )
      }
      if (!uses.every(ordinaryRead)) return
    }
    const initializer = declaration?.initializer
    const initialValue = initializer && unwrapParentheses(initializer)
    // The later array allocation starts a separate range. For a member
    // fallback, retain the original lookup and its selected value before
    // that range, in the branch where they already execute.
    const arrayFollowsMemberChoice =
      array &&
      initialValue &&
      ts.isBinaryExpression(initialValue) &&
      (initialValue.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        initialValue.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) &&
      ts.isPropertyAccessExpression(unwrapParentheses(initialValue.left)) &&
      ts.isIdentifier(unwrapParentheses(initialValue.right))
    if (
      !closed ||
      !observed ||
      uses.length === 0 ||
      (snapshotThenClear && uses.some((use) => !ts.isCallExpression(use.parent) || !use.parent.arguments.includes(use))) ||
      (snapshotRestoration && (uses.length !== 1 || uses[0] !== snapshotRestoration)) ||
      (terminalCallPropertyStore && (uses.length !== 1 || uses[0] !== terminalCallPropertyStore)) ||
      (terminalBoundResult &&
        (!uses.every((use) => ts.isCallExpression(use.parent) && use.parent.arguments.includes(use)) ||
          !initialValue ||
          !ts.isPropertyAccessExpression(initialValue))) ||
      (comparedCallSnapshot && (uses.length !== 2 || !uses.every((use) => comparedCallSnapshot.includes(use)))) ||
      (labeledReceiverChoice &&
        (!uses.some((use) => ts.isCallExpression(use.parent) && use.parent.arguments.includes(use)) ||
          uses.some((use) => {
            const parent = use.parent
            return (
              !(ts.isPropertyAccessExpression(parent) && parent.expression === use) &&
              !(ts.isCallExpression(parent) && parent.arguments.includes(use))
            )
          }))) ||
      !declaration ||
      !initializer ||
      (terminalArrayHandoff && !ts.isArrayLiteralExpression(initializer)) ||
      (isolatedSwitchGuard && earlier.some(repeatsEarlierUse)) ||
      (!terminalSnapshot &&
        !terminalArrayHandoff &&
        !isolatedSwitchGuard &&
        !labeledReceiverChoice &&
        !tailMemberRange &&
        !nullableArrayAccumulator &&
        !snapshotRestoration &&
        !resetAfterReceiverCall &&
        declaration !== guardedLoopCursor &&
        declaration !== memberSeedAfterNullGuard &&
        declaration !== nullableArrayAfterLoopCursor &&
        !(
          (comparedCallSnapshot || terminalCallPropertyStore || terminalBoundResult) &&
          initialValue &&
          ts.isPropertyAccessExpression(initialValue)
        ) &&
        !(
          guardedMemberReset &&
          initialValue &&
          ts.isBinaryExpression(initialValue) &&
          initialValue.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
          ts.isCallExpression(unwrapParentheses(initialValue.right))
        ) &&
        !((localArrayWriter || nullableCallHandoff || snapshotThenClear) && ts.isCallExpression(initializer)) &&
        (numeric || array
          ? !isBooleanInitializer(initializer) &&
            !arrayFollowsMemberChoice &&
            !(numericLoopBlock && ts.isPropertyAccessExpression(initializer))
          : guardedProperty
            ? !ts.isPropertyAccessExpression(initializer)
            : !ts.isStringLiteralLike(initializer) &&
              !ts.isNumericLiteral(initializer) &&
              !isBooleanInitializer(initializer) &&
              !(
                (readsMember || stringMarker || normalizedString) &&
                ts.isIdentifier(initializer) &&
                (!ts.isIdentifier(store.right) || initializer.text !== store.right.text)
              ))) ||
      declaration.getStart(file) >= store.getStart(file) ||
      declaration.type ||
      ts.getJSDocType(declaration) ||
      // The terminal bind range can follow an earlier split of the same
      // binding. The changed occurrences below must still be disjoint.
      (claimed.has(declaration) && !terminalBoundResult) ||
      (lastArrayRegionEnd.get(declaration) ?? 0) > store.getStart(file) ||
      !ts.isVariableDeclarationList(declaration.parent) ||
      (declaration.parent.flags & ts.NodeFlags.Const) !== 0
    )
      return
    if (
      numericLoopBlock &&
      (declaration.parent.parent !== numericLoopBlock.statements[0] ||
        earlier.some((use) => !isInside(use, numericLoopBlock) || use.getStart(file) < declaration!.end))
    )
      return
    if (caseArm && !isolatedSwitchGuard) {
      const original = enclosingSwitchClause(declaration, caseArm.parent)
      const initialization = declaration.parent.parent
      const declarationEnd = declaration.end
      const numericLoop =
        isolatedSwitchRecord &&
        ts.isForStatement(initialization) &&
        initialization.initializer === declaration.parent &&
        ts.isNumericLiteral(initializer) &&
        earlier.every((use) => isInside(use, initialization) && use.getStart(file) >= declarationEnd)
      if (!numericLoop) {
        if (
          !readsMember ||
          !original ||
          original === caseArm ||
          !ts.isVariableStatement(initialization) ||
          initialization.parent !== original ||
          earlier.some((use) => !isInside(use, original) || use.getStart(file) < declarationEnd)
        )
          return
        if (ts.findAncestor(statement.parent, (node) => (node === owner ? 'quit' : ts.isIterationStatement(node, false)))) return
      }
    }
    if ((declaration.parent.flags & ts.NodeFlags.Let) !== 0) {
      const binding = declaration.parent.parent
      if (!ts.isVariableStatement(binding) || !ts.isBlock(binding.parent) || !isInside(statement, binding.parent)) return
    }
    if (
      (tailMemberRange ||
        guardedMemberReset ||
        resetAfterReceiverCall ||
        terminalCallPropertyStore ||
        terminalBoundResult ||
        labeledReceiverChoice) &&
      [store.left, ...uses].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))
    )
      return
    const switchRange =
      readsMember && next && ts.isSwitchStatement(next) && ts.isConditionalExpression(store.right)
        ? uses.filter((use) => isInside(use, next))
        : []
    // Later stores that dominate every later use start a separate range.
    // Preserve the original lexical cell for those stores and their readers.
    const renamedUses =
      next && switchRange.length > 0 && uses.every((use) => isInside(use, next) || overwrittenOutside(use, next.end)) ? switchRange : uses
    if (array) lastArrayRegionEnd.set(declaration, block.end)
    else claimed.add(declaration)
    const fresh = freshName(name)
    edits.push({
      start: store.left.getStart(file),
      end: store.left.end,
      text: `${snapshotThenClear || snapshotRestoration || comparedCallSnapshot || terminalCallPropertyStore || terminalBoundResult || labeledReceiverChoice ? 'const' : 'let'} ${fresh}`
    })
    const instanceNames = new Map<ts.Identifier, string>()
    if (constructorReset) {
      const instance = uses
        .map(plainStoreTo)
        .find((assignment) => assignment && ts.isNewExpression(assignment.right) && isName(assignment.right.expression))
      const written = instance && ts.findAncestor(instance, ts.isExpressionStatement)
      const tested = written && unwrapParentheses(written.expression)
      if (
        instance &&
        written?.parent === block &&
        tested &&
        ts.isBinaryExpression(tested) &&
        tested.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
      ) {
        let first = unwrapParentheses(tested.right)
        while (ts.isBinaryExpression(first) && first.operatorToken.kind === ts.SyntaxKind.CommaToken) first = unwrapParentheses(first.left)
        const after = uses.find((use) => use.getStart(file) >= written.end)
        const suffix = plainStoreTo(after)
        if (
          first === instance &&
          (!after ||
            (suffix &&
              ts.isExpressionStatement(suffix.parent) &&
              suffix.parent.parent === block &&
              !uses.some((use) => use !== suffix.left && use.getStart(file) >= suffix.getStart(file) && use.getStart(file) < suffix.end)))
        ) {
          // This instance exists only on the right arm. The next observed
          // value is either inside that comma sequence or a new direct store.
          const instanceName = freshName(name)
          const position = written.getStart(file)
          edits.push({ start: position, end: position, text: `let ${instanceName}; ` })
          for (const use of uses)
            if (use === instance.left || (use.getStart(file) >= instance.end && use.getStart(file) < written.end))
              instanceNames.set(use, instanceName)
          if (suffix) {
            const suffixName = freshName(name)
            for (const use of uses) {
              if (use === suffix.left) instanceNames.set(use, `let ${suffixName}`)
              else if (use.getStart(file) >= suffix.end) instanceNames.set(use, suffixName)
            }
          }
        }
      }
    }
    for (const use of renamedUses) edits.push({ start: use.getStart(file), end: use.end, text: instanceNames.get(use) ?? fresh })
  }
  const splitSwitchDefault = (clause: ts.DefaultClause): void => {
    const statement = clause.statements[0]
    if (!statement || !ts.isExpressionStatement(statement)) return
    let sequence = statement.expression
    while (ts.isBinaryExpression(sequence) && sequence.operatorToken.kind === ts.SyntaxKind.CommaToken) {
      const left = sequence.left
      if (!ts.isBinaryExpression(left) || left.operatorToken.kind !== ts.SyntaxKind.CommaToken) break
      sequence = left
    }
    if (!ts.isBinaryExpression(sequence) || sequence.operatorToken.kind !== ts.SyntaxKind.CommaToken) return
    const store = unwrapParentheses(sequence.left)
    if (
      !ts.isBinaryExpression(store) ||
      !ts.isIdentifier(store.left) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.right)
    )
      return
    const owner = ts.findAncestor(clause, ts.isFunctionLike)
    if (!owner) return
    const name = store.left.text
    let declaration: ts.VariableDeclaration | undefined
    let closed = true
    const reads: ts.Identifier[] = []
    const collect = (node: ts.Node): void => {
      if (!closed) return
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) {
        closed = false
        return
      }
      if (ts.isIdentifier(node) && node.text === name && node !== store.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return
        const arm = enclosingSwitchClause(node, clause.parent)
        if (!arm || ts.findAncestor(parent, ts.isFunctionLike) !== owner) {
          closed = false
          return
        }
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (
            declaration ||
            arm === clause ||
            !ts.isVariableDeclarationList(parent.parent) ||
            (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
            !ts.isVariableStatement(parent.parent.parent) ||
            parent.parent.parent.parent !== arm
          ) {
            closed = false
            return
          }
          declaration = parent
        } else if (
          ('name' in parent && parent.name === node) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          closed = false
        else if (arm === clause && node.getStart(file) >= store.end) reads.push(node)
        else if (!declaration || enclosingSwitchClause(declaration, clause.parent) !== arm || node.getStart(file) < declaration.end)
          closed = false
      }
      ts.forEachChild(node, collect)
    }
    ts.forEachChild(owner, collect)
    if (
      !closed ||
      !declaration ||
      declaration.type ||
      ts.getJSDocType(declaration) ||
      !declaration.initializer ||
      !ts.isIdentifier(declaration.initializer) ||
      declaration.initializer.text !== store.right.text ||
      !reads.length ||
      claimed.has(declaration)
    )
      return
    // The leftmost assignment in a discarded comma sequence runs before
    // every use of the new value, even when control falls into default.
    claimed.add(declaration)
    const fresh = freshName(name)
    edits.push({
      start: statement.getStart(file),
      end: sequence.right.getStart(file),
      text: `let ${fresh} = ${store.right.getText(file)}; (`
    })
    edits.push({ start: statement.expression.end, end: statement.expression.end, text: ')' })
    for (const read of reads) edits.push({ start: read.getStart(file), end: read.end, text: fresh })
  }
  const independentStoreBefore = (name: string, owner: ts.SignatureDeclaration, earliest: number, withinCase = false) => {
    const stores = (input: ts.Expression): boolean => {
      const value = unwrapParentheses(input)
      if (!ts.isBinaryExpression(value)) return false
      if (value.operatorToken.kind === ts.SyntaxKind.EqualsToken)
        return value.getStart(file) >= earliest && ts.isIdentifier(value.left) && value.left.text === name
      if (value.operatorToken.kind === ts.SyntaxKind.CommaToken) return stores(value.left) || stores(value.right)
      if (value.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || value.operatorToken.kind === ts.SyntaxKind.BarBarToken)
        return stores(value.left)
      return false
    }
    const storesWhenTruthy = (input: ts.Expression): boolean => {
      const value = unwrapParentheses(input)
      return (
        stores(value) ||
        (ts.isBinaryExpression(value) &&
          value.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
          (storesWhenTruthy(value.left) || storesWhenTruthy(value.right)))
      )
    }
    const statementStores = (node: ts.Statement): boolean => {
      if (ts.isExpressionStatement(node)) return stores(node.expression)
      if (ts.isBlock(node)) return node.statements.length > 0 && statementStores(node.statements[0]!)
      return (
        ts.isIfStatement(node) &&
        (stores(node.expression) || (!!node.elseStatement && statementStores(node.thenStatement) && statementStores(node.elseStatement)))
      )
    }
    return (use: ts.Identifier): boolean => {
      if (plainStoreTo(use)) return true
      for (let child: ts.Node = use; child !== owner; child = child.parent) {
        const parent = child.parent
        if (
          ts.isBinaryExpression(parent) &&
          child === parent.right &&
          (parent.operatorToken.kind === ts.SyntaxKind.CommaToken ||
            parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
            parent.operatorToken.kind === ts.SyntaxKind.BarBarToken) &&
          stores(parent.left)
        )
          return true
        if (
          ts.isIfStatement(parent) &&
          child !== parent.expression &&
          (stores(parent.expression) || (child === parent.thenStatement && storesWhenTruthy(parent.expression)))
        )
          return true
        if (ts.isConditionalExpression(parent) && child !== parent.condition && stores(parent.condition)) return true
        if (ts.isStatement(child) && (ts.isBlock(parent) || (withinCase && (ts.isCaseClause(parent) || ts.isDefaultClause(parent))))) {
          for (const previous of parent.statements) {
            if (previous === child) break
            if (statementStores(previous)) return true
          }
        }
      }
      return false
    }
  }
  const normalOverwriteAfter = (
    statement: ts.ExpressionStatement,
    owner: ts.SignatureDeclaration,
    name: string
  ): ts.BinaryExpression | null => {
    // Every normal exit that executed the store must reach a plain overwrite.
    // An intervening throw may bypass it only if no handler in this frame sees it.
    if (
      ts.findAncestor(statement.parent, (node) =>
        node === owner ? 'quit' : ts.isTryStatement(node) || ts.isIterationStatement(node, false)
      )
    )
      return null
    let child: ts.Statement = statement
    while (child.parent !== owner) {
      const parent: ts.Node = child.parent
      if (ts.isIfStatement(parent) && (child === parent.thenStatement || child === parent.elseStatement)) {
        child = parent
        continue
      }
      if (!ts.isBlock(parent) && !ts.isCaseClause(parent) && !ts.isDefaultClause(parent)) return null
      for (const later of parent.statements.slice(parent.statements.indexOf(child) + 1)) {
        if (!ts.isExpressionStatement(later)) return null
        const expression = unwrapParentheses(later.expression)
        if (
          ts.isBinaryExpression(expression) &&
          expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          ts.isIdentifier(expression.left) &&
          expression.left.text === name
        )
          return expression
      }
      if (!ts.isBlock(parent)) return null
      child = parent
    }
    return null
  }
  const splitOverwrittenLogicalRange = (statement: ts.ExpressionStatement, store: ts.BinaryExpression): void => {
    if (!ts.isIdentifier(store.left) || !ts.isBlock(statement.parent)) return
    const name = store.left.text
    const fallback = unwrapParentheses(store.right)
    if (!ts.isBinaryExpression(fallback) || fallback.operatorToken.kind !== ts.SyntaxKind.BarBarToken) return
    const logical = unwrapParentheses(fallback.left)
    if (!ts.isBinaryExpression(logical) || logical.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return
    const saved = unwrapParentheses(logical.left)
    if (
      !ts.isBinaryExpression(saved) ||
      saved.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(saved.left) ||
      saved.left.text !== name ||
      !ts.isPropertyAccessExpression(saved.right) ||
      !ts.isIdentifier(saved.right.expression)
    )
      return
    const member = unwrapParentheses(logical.right)
    if (!ts.isPropertyAccessExpression(member) || !ts.isIdentifier(member.expression) || member.expression.text !== name) return
    const owner = ts.findAncestor(statement, ts.isFunctionLike)
    if (!owner || ts.findAncestor(statement.parent, (node) => (node === owner ? 'quit' : ts.isTryStatement(node)))) return

    const block = statement.parent
    const suffix = block.statements.slice(block.statements.indexOf(statement) + 1)
    const join = suffix.find((next) => !ts.isVariableStatement(next))
    if (!join || !ts.isIfStatement(join) || !join.elseStatement) return
    const overwrite = (arm: ts.Statement): ts.BinaryExpression | null => {
      const first = ts.isBlock(arm) ? arm.statements[0] : arm
      if (!first || !ts.isExpressionStatement(first)) return null
      const assignment = unwrapParentheses(first.expression)
      return ts.isBinaryExpression(assignment) &&
        ts.isIdentifier(assignment.left) &&
        assignment.left.text === name &&
        assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken
        ? assignment
        : null
    }
    const onTrue = overwrite(join.thenStatement)
    const onFalse = overwrite(join.elseStatement)
    if (!onTrue || !onFalse) return

    let declaration: ts.VariableDeclaration | null = null
    const reads: ts.Identifier[] = []
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== store.left && node !== saved.left && node !== member.expression) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, (candidate) => ts.isFunctionLike(candidate) || ts.isClassLike(candidate)) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (declaration || !ts.isVariableDeclarationList(parent.parent) || (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0)
            return true
          declaration = parent
        } else if ('name' in parent && parent.name === node) return true
        else if (isInside(node, fallback.right) || isInside(node, onTrue.right) || isInside(node, onFalse.right)) return true
        else if (node.getStart(file) >= store.end && node.getStart(file) < join.thenStatement.getStart(file)) {
          if (!ts.isPropertyAccessExpression(parent) || parent.expression !== node) return true
          reads.push(node)
        }
      }
      return ts.forEachChild(node, observes) === true
    }
    if (observes(owner) || declaration === null || reads.length === 0) return
    const local: ts.VariableDeclaration = declaration
    if (local.type || ts.getJSDocType(local) || local.getStart(file) >= statement.getStart(file)) return
    const position = statement.getStart(file)
    if (edits.some((edit) => edit.start === position && edit.end === position)) return
    const changed = [store.left, saved, member.expression, ...reads]
    const sourceReceiver = saved.right.expression
    const priorReceiverEdit = edits.find((edit) => edit.start === sourceReceiver.getStart(file) && edit.end === sourceReceiver.end)
    if (changed.some((node) => edits.some((edit) => edit !== priorReceiverEdit && edit.start < node.end && edit.end > node.getStart(file))))
      return

    // Both branches replace the original binding before they can read it.
    // With no same-frame handler or escaping observer, neither intermediate
    // value requires storage in that binding, even if a Get throws.
    const first = freshName(name)
    const result = freshName(name)
    const source = priorReceiverEdit ? priorReceiverEdit.text + text.slice(sourceReceiver.end, saved.right.end) : saved.right.getText(file)
    if (priorReceiverEdit) edits.splice(edits.indexOf(priorReceiverEdit), 1)
    edits.push({ start: saved.getStart(file), end: saved.end, text: first })
    edits.push({ start: member.expression.getStart(file), end: member.expression.end, text: first })
    edits.push({ start: store.left.getStart(file), end: store.left.end, text: `const ${result}` })
    edits.push({ start: position, end: position, text: `const ${first} = ${source}; ` })
    for (const read of reads) edits.push({ start: read.getStart(file), end: read.end, text: result })
  }
  const splitConditionalRecordRanges = (statement: ts.ExpressionStatement | ts.IfStatement | ts.ReturnStatement): void => {
    const returning = ts.isReturnStatement(statement)
    const wrapInBlock = !ts.isBlock(statement.parent)
    const alternateSequence =
      ts.isExpressionStatement(statement) && ts.isIfStatement(statement.parent) && statement.parent.elseStatement === statement
    const consequentSequence =
      ts.isExpressionStatement(statement) && ts.isIfStatement(statement.parent) && statement.parent.thenStatement === statement
    if (
      wrapInBlock &&
      (!ts.isIfStatement(statement.parent) || (!ts.isIfStatement(statement) && !returning && !alternateSequence && !consequentSequence))
    )
      return
    const expression = statement.expression
    if (!expression) return
    const expressionText = expression.getText(file)
    if (!alternateSequence && !consequentSequence && !expressionText.includes('&&') && !(returning && expressionText.includes('?'))) return
    const owner = ts.findAncestor(statement.parent, ts.isFunctionLike)
    if (!owner) return
    const enclosingLoop = ts.findAncestor(statement.parent, (node): node is ts.IterationStatement => ts.isIterationStatement(node, false))
    const repeats = enclosingLoop !== undefined && isInside(enclosingLoop, owner)
    if (alternateSequence && (!enclosingLoop || !ts.isDoStatement(enclosingLoop) || !repeats)) return
    const iterationBlock =
      !returning && repeats && enclosingLoop && ts.isDoStatement(enclosingLoop) && ts.isBlock(enclosingLoop.statement)
        ? enclosingLoop.statement
        : null
    const groups = new Map<string, { store: ts.BinaryExpression; region: ts.Expression; followup?: ts.BinaryExpression }[]>()
    const plainRecord = (value: ts.Expression): boolean =>
      ts.isObjectLiteralExpression(value) &&
      value.properties.length > 0 &&
      value.properties.every((field) => ts.isPropertyAssignment(field) && ts.isIdentifier(field.name) && field.name.text !== '__proto__')
    const inspectRegion = (expression: ts.Expression, numericIndex = false): void => {
      const region = unwrapParentheses(expression)
      if (ts.isBinaryExpression(region) && region.operatorToken.kind === ts.SyntaxKind.CommaToken) {
        const stores = new Map<string, ts.BinaryExpression>()
        const followups = new Map<string, ts.BinaryExpression>()
        const visitOperand = (operand: ts.Expression): void => {
          const value = unwrapParentheses(operand)
          if (!ts.isBinaryExpression(value)) return
          if (value.operatorToken.kind === ts.SyntaxKind.CommaToken) {
            visitOperand(value.left)
            visitOperand(value.right)
          } else if (
            value.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            ts.isIdentifier(value.left) &&
            (ts.isCallExpression(value.right) ||
              ts.isElementAccessExpression(value.right) ||
              ts.isPropertyAccessExpression(value.right) ||
              ts.isNewExpression(value.right) ||
              (alternateSequence && (ts.isIdentifier(value.right) || plainRecord(value.right))) ||
              (numericIndex &&
                ts.isBinaryExpression(value.right) &&
                value.right.operatorToken.kind === ts.SyntaxKind.MinusToken &&
                ts.isNumericLiteral(value.right.left))) &&
            !stores.has(value.left.text)
          )
            stores.set(value.left.text, value)
          else if (
            value.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            ts.isIdentifier(value.left) &&
            stores.has(value.left.text) &&
            !followups.has(value.left.text) &&
            ts.isPropertyAccessExpression(value.right) &&
            !ts.isPropertyAccessChain(value.right) &&
            ts.isConditionalExpression(unwrapParentheses(value.right.expression))
          )
            followups.set(value.left.text, value)
        }
        visitOperand(region)
        for (const [name, store] of stores) {
          const ranges = groups.get(name) ?? []
          const followup = followups.get(name)
          ranges.push({ store, region, ...(followup ? { followup } : {}) })
          groups.set(name, ranges)
        }
      }
    }
    const inspect = (node: ts.Node): void => {
      if (ts.isFunctionLike(node)) return
      if (returning && ts.isConditionalExpression(node)) {
        inspectRegion(node.whenTrue)
        inspectRegion(node.whenFalse)
      } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
        if (!returning) inspectRegion(node.right)
        else if (ts.isBinaryExpression(unwrapParentheses(node.right))) inspectRegion(node.right, true)
      }
      ts.forEachChild(node, inspect)
    }
    if (alternateSequence || consequentSequence) inspectRegion(expression)
    else inspect(expression)
    for (const [name, ranges] of groups) {
      const ordered = ranges.sort((a, b) => a.store.getStart(file) - b.store.getStart(file))
      if (ordered.some((range, i) => i > 0 && ordered[i - 1]!.region.end > range.region.getStart(file))) continue
      const readsOwnPropertyBeforeOverwrite = ({ store }: { store: ts.BinaryExpression }): boolean =>
        ts.isIdentifier(store.left) &&
        ts.isPropertyAccessExpression(store.right) &&
        ts.isIdentifier(store.right.expression) &&
        store.right.expression.text === store.left.text
      const selfPropertyReset = ordered.length === 1 && ordered.every(readsOwnPropertyBeforeOverwrite)
      const firstValue = ordered[0]!.store.right
      const recordReset = alternateSequence && ordered.length === 1 && plainRecord(firstValue)
      const selfCallReset =
        !repeats &&
        !returning &&
        ordered.length === 1 &&
        ts.isCallExpression(firstValue) &&
        !firstValue.arguments.some(ts.isSpreadElement) &&
        firstValue.arguments.some((argument) => ts.isIdentifier(argument) && argument.text === name)
      const comparesNumber = (node: ts.Node): boolean => {
        if (ts.isFunctionLike(node)) return false
        if (
          ts.isBinaryExpression(node) &&
          (node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
            node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken)
        ) {
          const compares = (left: ts.Expression, right: ts.Expression): boolean =>
            ts.isIdentifier(left) && left.text === name && ts.isNumericLiteral(right)
          if (compares(node.left, node.right) || compares(node.right, node.left)) return true
        }
        return ts.forEachChild(node, comparesNumber) === true
      }
      const numericComparison =
        !repeats &&
        ts.isIfStatement(statement) &&
        ordered.length === 1 &&
        ts.isPropertyAccessExpression(ordered[0]!.store.right) &&
        comparesNumber(ordered[0]!.region)
      const constructed = !repeats && ordered.length === 1 && ts.isNewExpression(ordered[0]!.store.right)
      const overwritten =
        consequentSequence && ordered.length === 1 && ts.isCallExpression(ordered[0]!.store.right)
          ? normalOverwriteAfter(statement, owner, name)
          : null
      if (consequentSequence && !overwritten) continue
      const separateRange = numericComparison || constructed || overwritten !== null || recordReset
      const laterStore = separateRange ? independentStoreBefore(name, owner, ordered[0]!.region.end) : null
      const uses = new Map<ts.Node, ts.Identifier[]>()
      let declaration: ts.VariableDeclaration | undefined
      const earlier: ts.Identifier[] = []
      let closed = true
      const overwrittenInAlternate = (use: ts.Identifier): boolean => {
        if (!iterationBlock || (alternateSequence && !recordReset) || returning) return false
        const next = ts.findAncestor(use.parent, ts.isExpressionStatement)
        if (!next || !isInside(next, iterationBlock) || !ts.isIfStatement(next.parent) || next.parent.elseStatement !== next) return false
        let value = unwrapParentheses(next.expression)
        if (!ts.isBinaryExpression(value) || value.operatorToken.kind !== ts.SyntaxKind.CommaToken) return false
        while (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.CommaToken) value = unwrapParentheses(value.left)
        return (
          ts.isBinaryExpression(value) &&
          value.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          ts.isIdentifier(value.left) &&
          value.left.text === name &&
          (use === value.left || use.getStart(file) >= value.end)
        )
      }
      const collect = (node: ts.Node): void => {
        if (!closed) return
        if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) {
          closed = false
          return
        }
        if (ts.isIdentifier(node) && node.text === name) {
          const parent = node.parent
          if (ts.isPropertyAccessExpression(parent) && parent.name === node) return
          if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) {
            closed = false
            return
          }
          if (ts.isVariableDeclaration(parent) && parent.name === node) {
            if (declaration) closed = false
            declaration = parent
          } else if (
            ('name' in parent && parent.name === node) ||
            ts.isLabeledStatement(parent) ||
            ts.isBreakStatement(parent) ||
            ts.isContinueStatement(parent)
          )
            closed = false
          else if ((selfPropertyReset || selfCallReset || constructed || overwritten) && isInside(node, firstValue)) earlier.push(node)
          else if (node.getStart(file) >= ordered[0]!.store.getStart(file)) {
            const range = ordered.find(
              ({ store, region }) => node === store.left || (node.getStart(file) >= store.end && isInside(node, region))
            )
            if (!range) {
              const startsAfterOverwrite = overwritten && (node === overwritten.left || node.getStart(file) >= overwritten.end)
              if (overwritten ? !startsAfterOverwrite : !overwrittenInAlternate(node) && !laterStore?.(node)) closed = false
              return
            }
            const reads = uses.get(range.store) ?? []
            reads.push(node)
            uses.set(range.store, reads)
          } else earlier.push(node)
        }
        ts.forEachChild(node, collect)
      }
      ts.forEachChild(owner, collect)
      if (
        !closed ||
        !declaration?.initializer ||
        (overwritten && (declaration.parent.flags & ts.NodeFlags.BlockScoped) !== 0) ||
        (!isBooleanInitializer(declaration.initializer) &&
          !overwritten &&
          !(selfPropertyReset && ts.isElementAccessExpression(declaration.initializer)) &&
          !(selfCallReset && ts.isCallExpression(declaration.initializer)) &&
          !(constructed && ts.isStringLiteralLike(declaration.initializer))) ||
        declaration.getStart(file) >= statement.getStart(file) ||
        declaration.type ||
        ts.getJSDocType(declaration) ||
        (!separateRange && (claimed.has(declaration) || lastArrayRegionEnd.has(declaration))) ||
        (separateRange && (lastArrayRegionEnd.get(declaration) ?? 0) > ordered[0]!.store.getStart(file)) ||
        ordered.some(
          ({ store }) =>
            !uses
              .get(store)
              ?.some(
                (use) =>
                  (selfPropertyReset && ts.isBinaryExpression(use.parent) && use.parent.operatorToken.kind !== ts.SyntaxKind.EqualsToken) ||
                  (selfCallReset && ts.isCallExpression(use.parent) && use.parent.arguments.some((argument) => argument === use)) ||
                  (recordReset &&
                    ts.isBinaryExpression(use.parent) &&
                    use.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                    use.parent.right === use) ||
                  (ts.isPropertyAccessExpression(use.parent) && use.parent.expression === use) ||
                  (numericComparison && comparesNumber(use.parent)) ||
                  (returning && ts.isElementAccessExpression(use.parent) && use.parent.argumentExpression === use)
              )
        )
      )
        continue
      if (repeats) {
        const declarations = declaration.parent
        const loop = declarations.parent
        const declarationEnd = declaration.end
        const resetBlock =
          iterationBlock ?? (selfPropertyReset && enclosingLoop && ts.isBlock(enclosingLoop.statement) ? enclosingLoop.statement : null)
        if (resetBlock) {
          if (
            !ts.isVariableDeclarationList(declarations) ||
            (declarations.flags & ts.NodeFlags.Const) !== 0 ||
            loop !== resetBlock.statements[0] ||
            earlier.some((use) => use.getStart(file) < declarationEnd || !isInside(use, resetBlock))
          )
            continue
        } else if (
          !ts.isVariableDeclarationList(declarations) ||
          !ts.isForStatement(loop) ||
          loop.initializer !== declarations ||
          loop.parent !== statement.parent ||
          earlier.some((use) => use.getStart(file) < declarationEnd || !isInside(use, statement.parent))
        )
          continue
      }
      const bindings: string[] = []
      if (
        separateRange &&
        [...uses.values()].flat().some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))
      )
        continue
      for (const range of ordered) {
        const binding = freshName(name)
        bindings.push(binding)
        const followup = !repeats && ts.isIfStatement(statement) ? range.followup : undefined
        const reads = uses.get(range.store) ?? []
        const nextBinding =
          followup && reads.some((read) => read === followup.left) && reads.some((read) => read.getStart(file) >= followup.end)
            ? freshName(name)
            : null
        if (nextBinding) bindings.push(nextBinding)
        // The second store is another unconditional operand of this comma
        // arm. Its initializer still evaluates against the first lifetime.
        for (const read of reads) {
          const afterFollowup = followup && (read === followup.left || read.getStart(file) >= followup.end)
          edits.push({ start: read.getStart(file), end: read.end, text: afterFollowup && nextBinding ? nextBinding : binding })
        }
      }
      if (!separateRange && (!iterationBlock || alternateSequence)) claimed.add(declaration)
      const position = statement.getStart(file)
      edits.push({ start: position, end: position, text: `${wrapInBlock ? '{ ' : ''}let ${bindings.join(', ')}; ` })
      if (wrapInBlock) edits.push({ start: statement.end, end: statement.end, text: ' }' })
    }
  }
  const splitConditionalParameterHandoff = (statement: ts.ExpressionStatement | ts.ReturnStatement): void => {
    const block = statement.parent
    if (!ts.isBlock(block) || !ts.isFunctionLike(block.parent) || !statement.expression) return
    const owner = block.parent
    if (!ts.isExternalModule(file) && !hasStrictDirective(file.statements, file) && !hasStrictDirective(block.statements, file)) return
    const choice = unwrapParentheses(statement.expression)
    if (!ts.isConditionalExpression(choice)) return
    const firstStore = (arm: ts.Expression) => {
      let first = unwrapParentheses(arm)
      while (ts.isBinaryExpression(first) && first.operatorToken.kind === ts.SyntaxKind.CommaToken) first = unwrapParentheses(first.left)
      return ts.isBinaryExpression(first) && first.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(first.left)
        ? { store: first, target: first.left, arm }
        : null
    }
    const onTrue = firstStore(choice.whenTrue)
    const onFalse = firstStore(choice.whenFalse)
    const returning = ts.isReturnStatement(statement)
    const handoff = [onTrue, onFalse]
      .filter((arm) => {
        if (!arm) return false
        const source = unwrapParentheses(arm.store.right)
        if (!returning)
          return (
            ts.isIdentifier(source) ||
            (ts.isPropertyAccessExpression(source) &&
              !ts.isPropertyAccessChain(source) &&
              ts.isIdentifier(source.expression) &&
              source.expression.text === arm.target.text)
          )
        if (!ts.isCallExpression(source) || ts.isCallChain(source) || !ts.isIdentifier(source.expression) || source.arguments.length !== 1)
          return false
        const actual = unwrapParentheses(source.arguments[0]!)
        return ts.isIdentifier(actual) && actual.text === arm.target.text
      })
      .filter((arm) => arm !== null)
    const first = handoff[0]
    if (!first || (returning ? handoff.length !== 1 : handoff.length !== 2)) return
    const name = first.target.text
    if (handoff.some((arm) => arm.target.text !== name)) return
    if (!returning) {
      const test = unwrapParentheses(choice.condition)
      if (!ts.isBinaryExpression(test) || test.operatorToken.kind !== ts.SyntaxKind.InKeyword) return
      const receiver = unwrapParentheses(test.right)
      if (!ts.isIdentifier(receiver) || receiver.text !== name) return
    }
    const parameter = owner.parameters.find((candidate) => ts.isIdentifier(candidate.name) && candidate.name.text === name)
    if (!parameter || parameter.type || ts.getJSDocType(parameter) || parameter.dotDotDotToken || parameter.initializer) return
    const targets = handoff.map((arm) => arm.target)
    const successors: ts.Identifier[] = []
    const exposed = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== parameter.name && !targets.includes(node)) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (
          ts.findAncestor(parent, ts.isFunctionLike) !== owner ||
          ('name' in parent && parent.name === node) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          return true
        if (
          (!returning && node.getStart(file) >= statement.end) ||
          handoff.some((arm) => isInside(node, arm.arm) && node.getStart(file) >= arm.store.end)
        )
          successors.push(node)
      }
      return ts.forEachChild(node, exposed) === true
    }
    if (exposed(owner) || !successors.length) return
    const changed = [...targets, ...successors]
    const position = statement.getStart(file)
    if (
      edits.some(
        (edit) =>
          (edit.start <= position && edit.end > position) || changed.some((use) => edit.start < use.end && edit.end > use.getStart(file))
      )
    )
      return
    // Both branches initialize the replacement before a shared successor.
    // A returning arm has no shared successor, so only rename within its
    // comma sequence. Keep every replacement RHS on the original binding.
    const fresh = freshName(name)
    edits.push({ start: position, end: position, text: `let ${fresh}; ` })
    for (const use of changed) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const sequenceTermsOf = (expression: ts.Expression): readonly ts.Expression[] => {
    const operands: ts.Expression[] = []
    const flatten = (input: ts.Expression): void => {
      const value = unwrapParentheses(input)
      if (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.CommaToken) {
        flatten(value.left)
        flatten(value.right)
      } else operands.push(value)
    }
    flatten(expression)
    return operands
  }
  const splitReturningParameterSequence = (statement: ts.ReturnStatement): void => {
    if (!statement.expression || !ts.isParenthesizedExpression(statement.expression)) return
    const owner = ts.findAncestor(statement.parent, ts.isFunctionLike)
    if (
      !owner ||
      !('body' in owner) ||
      !owner.body ||
      !ts.isBlock(owner.body) ||
      ts.findAncestor(statement.parent, (scope) => (scope === owner ? 'quit' : ts.isTryStatement(scope)))
    )
      return
    if (!ts.isExternalModule(file) && !hasStrictDirective(file.statements, file) && !hasStrictDirective(owner.body.statements, file)) return
    const bindings: string[] = []
    const position = statement.getStart(file)
    const visit = (expression: ts.Expression, continueWith: readonly ts.Expression[]): void => {
      const terms = sequenceTermsOf(expression)
      const numeric = new Set<string>()
      for (let index = 0; index < terms.length; index++) {
        const term = terms[index]!
        const tail = terms.slice(index + 1)
        if (ts.isConditionalExpression(term)) {
          const shared = [...tail, ...continueWith]
          visit(term.whenTrue, shared)
          visit(term.whenFalse, shared)
        }
        if (!ts.isBinaryExpression(term) || !ts.isIdentifier(term.left)) continue
        const target = term.left
        const name = target.text
        const operator = term.operatorToken.kind
        const numericSource = unwrapParentheses(term.right)
        if (
          operator === ts.SyntaxKind.AmpersandEqualsToken ||
          operator === ts.SyntaxKind.BarEqualsToken ||
          operator === ts.SyntaxKind.CaretEqualsToken ||
          (operator === ts.SyntaxKind.EqualsToken &&
            ts.isBinaryExpression(numericSource) &&
            (numericSource.operatorToken.kind === ts.SyntaxKind.AmpersandToken ||
              numericSource.operatorToken.kind === ts.SyntaxKind.BarToken ||
              numericSource.operatorToken.kind === ts.SyntaxKind.CaretToken))
        )
          numeric.add(name)
        if (
          operator !== ts.SyntaxKind.EqualsToken ||
          !numeric.has(name) ||
          !tail.length ||
          !ts.isCallExpression(unwrapParentheses(term.right))
        )
          continue
        const parameter = owner.parameters.find((candidate) => ts.isIdentifier(candidate.name) && candidate.name.text === name)
        if (
          !parameter ||
          parameter.type ||
          parameter.initializer ||
          parameter.dotDotDotToken ||
          ts.getJSDocType(parameter) ||
          ts.getJSDocParameterTags(parameter).length
        )
          continue
        const reads: ts.Identifier[] = []
        const observes = (node: ts.Node): boolean => {
          if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
          if (ts.isIdentifier(node) && node.text === name && node !== parameter.name && node !== target) {
            const parent = node.parent
            if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
            if (ts.findAncestor(parent, ts.isFunctionLike) !== owner || ('name' in parent && parent.name === node)) return true
            if (continueWith.some((shared) => isInside(node, shared))) return true
            if (tail.some((next) => isInside(node, next))) reads.push(node)
          }
          return ts.forEachChild(node, observes) === true
        }
        if (observes(owner) || !reads.length) continue
        const changed = [target, ...reads]
        if (changed.some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) continue
        const fresh = freshName(name)
        bindings.push(fresh)
        for (const use of changed) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
      }
    }
    // Each rewritten suffix is dominated by its own store. A successor
    // shared by a different branch cannot observe the overwritten parameter.
    visit(statement.expression, [])
    if (!bindings.length) return
    edits.push({ start: position, end: position, text: `{ let ${bindings.join(', ')}; ` })
    edits.push({ start: statement.end, end: statement.end, text: ' }' })
  }
  const splitReturnedRecordParameter = (statement: ts.ReturnStatement): void => {
    const tail = statement.expression && unwrapParentheses(statement.expression)
    if (tail && ts.isIdentifier(tail) && ts.isBlock(statement.parent)) {
      const block = statement.parent
      const owner = block.parent
      if (
        ts.isFunctionLike(owner) &&
        'body' in owner &&
        owner.body === block &&
        block.statements.at(-1) === statement &&
        (ts.isExternalModule(file) || hasStrictDirective(file.statements, file) || hasStrictDirective(block.statements, file))
      ) {
        const parameters = owner.parameters.filter((parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === tail.text)
        const parameter = parameters[0]
        if (
          parameters.length === 1 &&
          parameter &&
          !parameter.type &&
          !parameter.initializer &&
          !parameter.dotDotDotToken &&
          !ts.getJSDocType(parameter) &&
          !ts.getJSDocParameterTags(parameter).length
        ) {
          for (const step of block.statements) {
            if (!ts.isExpressionStatement(step)) continue
            const store = step.expression
            if (
              !ts.isBinaryExpression(store) ||
              store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
              !ts.isIdentifier(store.left) ||
              store.left.text !== tail.text ||
              !ts.isObjectLiteralExpression(unwrapParentheses(store.right))
            )
              continue
            const reads: ts.Identifier[] = []
            const unsafe = (node: ts.Node): boolean => {
              if (ts.isWithStatement(node)) return true
              if (ts.isIdentifier(node)) {
                if (node.text === 'eval' || node.text === 'arguments') return true
                if (node.text === tail.text && node !== parameter.name && node !== store.left) {
                  const parent = node.parent
                  if (
                    (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
                    (ts.isPropertyAssignment(parent) && parent.name === node)
                  )
                    return false
                  if (
                    ('name' in parent && parent.name === node) ||
                    ts.findAncestor(parent, (current) => ts.isFunctionLike(current) || ts.isClassLike(current)) !== owner
                  )
                    return true
                  if (node.getStart(file) >= step.end) {
                    if (
                      node !== tail &&
                      !((ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === node) &&
                      !(ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.right === node)
                    )
                      return true
                    reads.push(node)
                  }
                }
              }
              return ts.forEachChild(node, unsafe) === true
            }
            if (unsafe(owner) || !reads.includes(tail)) continue
            const names = [store.left, ...reads]
            if (names.some((name) => edits.some((edit) => edit.start < name.end && edit.end >= name.getStart(file)))) continue
            // The assignment dominates these reads. Keep the original
            // parameter in the initializer and keep all intervening effects.
            const fresh = freshName(tail.text)
            edits.push({ start: store.left.getStart(file), end: store.left.end, text: `const ${fresh}` })
            for (const read of reads) edits.push({ start: read.getStart(file), end: read.end, text: fresh })
            return
          }
        }
      }
    }
    if (!statement.expression || !ts.isParenthesizedExpression(statement.expression)) return
    const terms = sequenceTermsOf(statement.expression)
    const store = terms[0]
    const returned = terms.at(-1)
    if (
      !store ||
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      !returned ||
      !ts.isIdentifier(returned) ||
      returned.text !== store.left.text ||
      !ts.isObjectLiteralExpression(unwrapParentheses(store.right))
    )
      return
    const owner = ts.findAncestor(statement.parent, ts.isFunctionLike)
    if (
      !owner ||
      !('body' in owner) ||
      !owner.body ||
      !ts.isBlock(owner.body) ||
      ts.findAncestor(statement.parent, (scope) => (scope === owner ? 'quit' : ts.isTryStatement(scope))) ||
      (!ts.isExternalModule(file) && !hasStrictDirective(file.statements, file) && !hasStrictDirective(owner.body.statements, file))
    )
      return
    const parameters = owner.parameters.filter((parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === returned.text)
    const parameter = parameters[0]
    if (
      parameters.length !== 1 ||
      !parameter ||
      parameter.type ||
      parameter.initializer ||
      parameter.dotDotDotToken ||
      ts.getJSDocType(parameter) ||
      ts.getJSDocParameterTags(parameter).length
    )
      return
    const intervening = terms.slice(1, -1)
    const unsafe = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node)) return true
      if (ts.isIdentifier(node)) {
        if (node.text === 'eval' || node.text === 'arguments') return true
        if (node.text === returned.text && node !== parameter.name && node !== store.left && node !== returned) {
          const parent = node.parent
          if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
          if (
            ('name' in parent && parent.name === node) ||
            ts.findAncestor(parent, ts.isFunctionLike) !== owner ||
            intervening.some((effect) => isInside(node, effect))
          )
            return true
        }
      }
      return ts.forEachChild(node, unsafe) === true
    }
    if (unsafe(owner)) return
    const start = statement.getStart(file)
    if (edits.some((edit) => edit.start < statement.end && edit.end >= start)) return
    // The branch ends with this fresh record. No intermediate effect can
    // observe the parameter reset, including during an abrupt exit.
    const fresh = freshName(returned.text)
    const effects = intervening.map((effect) => `(${effect.getText(file)});`).join(' ')
    edits.push({ start, end: statement.end, text: `{ const ${fresh} = ${store.right.getText(file)}; ${effects} return ${fresh}; }` })
  }
  const splitReturningSequence = (statement: ts.ReturnStatement): void => {
    if (!statement.expression) return
    const owner = ts.findAncestor(statement.parent, ts.isFunctionLike)
    if (!owner || ts.findAncestor(statement.parent, (node) => (node === owner ? 'quit' : ts.isTryStatement(node)))) return
    const operands = sequenceTermsOf(statement.expression)
    for (const operand of operands.slice(0, -1)) {
      if (
        !ts.isBinaryExpression(operand) ||
        !ts.isIdentifier(operand.left) ||
        operand.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        (!ts.isPropertyAccessExpression(operand.right) && !ts.isConditionalExpression(operand.right) && !ts.isCallExpression(operand.right))
      )
        continue
      const name = operand.left.text
      let declaration: ts.VariableDeclaration | undefined
      let closed = true
      const reads: ts.Identifier[] = []
      const scan = (node: ts.Node): void => {
        if (!closed) return
        if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) {
          closed = false
          return
        }
        if (ts.isIdentifier(node) && node.text === name && node !== operand.left) {
          const parent = node.parent
          if (ts.isPropertyAccessExpression(parent) && parent.name === node) return
          if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) {
            closed = false
            return
          }
          if (ts.isVariableDeclaration(parent) && parent.name === node) {
            if (declaration) closed = false
            declaration = parent
          } else if (
            ('name' in parent && parent.name === node) ||
            ts.isLabeledStatement(parent) ||
            ts.isContinueStatement(parent) ||
            ts.isBreakStatement(parent)
          )
            closed = false
          else if (node.getStart(file) >= operand.end && isInside(node, statement)) reads.push(node)
        }
        ts.forEachChild(node, scan)
      }
      ts.forEachChild(owner, scan)
      if (
        !closed ||
        !declaration?.initializer ||
        declaration.type ||
        ts.getJSDocType(declaration) ||
        !isBooleanInitializer(declaration.initializer) ||
        declaration.end >= statement.getStart(file) ||
        !ts.isVariableDeclarationList(declaration.parent) ||
        (declaration.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
        !reads.some(
          (read) => (ts.isPropertyAccessExpression(read.parent) || ts.isCallExpression(read.parent)) && read.parent.expression === read
        )
      )
        continue
      // The unconditional comma operand initializes this binding before any
      // renamed read. Returning leaves no later observation of the old cell.
      const uses = [operand.left, ...reads]
      if (uses.some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) continue
      const fresh = freshName(name)
      const position = statement.getStart(file)
      edits.push({ start: position, end: position, text: `{ let ${fresh}; ` })
      edits.push({ start: statement.end, end: statement.end, text: ' }' })
      for (const use of uses) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
      return
    }
  }
  const splitForInSource = (loop: ts.ForInStatement): void => {
    const source = unwrapParentheses(loop.expression)
    if (!ts.isBinaryExpression(source) || source.operatorToken.kind !== ts.SyntaxKind.CommaToken) return
    const store = unwrapParentheses(source.left)
    const read = unwrapParentheses(source.right)
    if (
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      !ts.isIdentifier(read) ||
      store.left.text !== read.text ||
      !ts.isPropertyAccessExpression(store.right)
    )
      return
    const owner = ts.findAncestor(loop.parent, ts.isFunctionLike)
    if (!owner || ts.findAncestor(loop.parent, (node) => (node === owner ? 'quit' : ts.isIterationStatement(node, false)))) return
    const name = read.text
    let declaration: ts.VariableDeclaration | undefined
    let closed = true
    const reads: ts.Identifier[] = []
    const scan = (node: ts.Node): void => {
      if (!closed) return
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) {
        closed = false
        return
      }
      if (ts.isIdentifier(node) && node.text === name && node !== store.left && node !== read) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) {
          closed = false
          return
        }
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (declaration) closed = false
          declaration = parent
        } else if (
          ('name' in parent && parent.name === node) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          closed = false
        else if (isInside(node, loop.statement)) reads.push(node)
        else if (node.getStart(file) >= loop.getStart(file) && !isInside(node, store.right)) closed = false
      }
      ts.forEachChild(node, scan)
    }
    ts.forEachChild(owner, scan)
    const initializer = declaration?.initializer
    if (
      !closed ||
      !declaration ||
      !initializer ||
      declaration.type ||
      ts.getJSDocType(declaration) ||
      !ts.isVariableDeclarationList(declaration.parent) ||
      (declaration.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
      declaration.end >= loop.getStart(file) ||
      !reads.some((use) => ts.isElementAccessExpression(use.parent) && use.parent.expression === use) ||
      ts.isLabeledStatement(loop.parent)
    )
      return
    if ([loop.expression, store.right, ...reads].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file))))
      return
    const fresh = freshName(name)
    const start = loop.getStart(file)
    // This expression is evaluated once, before key assignment and iteration.
    edits.push({ start, end: start, text: `{ let ${fresh} = ${store.right.getText(file)}; ` })
    edits.push({ start: loop.expression.getStart(file), end: loop.expression.end, text: fresh })
    edits.push({ start: loop.end, end: loop.end, text: ' }' })
    for (const use of reads) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitTerminalComputedSnapshot = (statement: ts.ExpressionStatement, store: ts.BinaryExpression): void => {
    const block = statement.parent
    if (
      !ts.isBlock(block) ||
      !ts.isIdentifier(store.left) ||
      !ts.isElementAccessExpression(store.right) ||
      ts.isElementAccessChain(store.right) ||
      !ts.isIdentifier(store.right.expression) ||
      !ts.isIdentifier(store.right.argumentExpression)
    )
      return
    const owner = ts.findAncestor(block, ts.isFunctionLike)
    if (!owner || !('body' in owner) || owner.body !== block || owner.asteriskToken) return
    const name = store.left.text
    const follow = block.statements[block.statements.indexOf(statement) + 1]
    const tail = block.statements.at(-1)
    if (
      !follow ||
      !ts.isLabeledStatement(follow) ||
      !ts.isSwitchStatement(follow.statement) ||
      !tail ||
      !ts.isReturnStatement(tail) ||
      !tail.expression ||
      !ts.isIdentifier(tail.expression) ||
      tail.expression.text !== name
    )
      return
    let declaration: ts.VariableDeclaration | undefined
    const reads: ts.Identifier[] = []
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== store.left) {
        const use = node.parent
        if (ts.isPropertyAccessExpression(use) && use.name === node) return false
        if (ts.findAncestor(use, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner) return true
        if (ts.isVariableDeclaration(use) && use.name === node) {
          if (
            declaration ||
            use.type ||
            ts.getJSDocType(use) ||
            !ts.isVariableDeclarationList(use.parent) ||
            (use.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
            !use.initializer ||
            !ts.isPropertyAccessExpression(use.initializer)
          )
            return true
          declaration = use
        } else if (node.getStart(file) >= statement.end) {
          // The terminal range only tests and returns the fetched value.
          if (!ts.isTypeOfExpression(use) && !ts.isReturnStatement(use) && !ts.isBinaryExpression(use)) return true
          if (
            ts.isBinaryExpression(use) &&
            use.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken &&
            use.operatorToken.kind !== ts.SyntaxKind.BarBarToken &&
            use.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
            use.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken
          )
            return true
          reads.push(node)
        } else if ('name' in use && use.name === node) return true
      }
      return ts.forEachChild(node, observes) === true
    }
    if (
      observes(owner) ||
      !declaration ||
      declaration.end > statement.getStart(file) ||
      [store.left, ...reads].some((node) => edits.some((edit) => edit.start < node.end && edit.end > node.getStart(file)))
    )
      return
    const fresh = freshName(name)
    edits.push({ start: store.left.getStart(file), end: store.left.end, text: `const ${fresh}` })
    for (const read of reads) edits.push({ start: read.getStart(file), end: read.end, text: fresh })
  }
  const splitLoopRowMemberLifetime = (statement: ts.ExpressionStatement, store: ts.BinaryExpression): void => {
    const block = statement.parent
    if (
      !ts.isBlock(block) ||
      !ts.isForStatement(block.parent) ||
      block.statements[1] !== statement ||
      !ts.isIdentifier(store.left) ||
      !ts.isPropertyAccessExpression(store.right) ||
      ts.isPropertyAccessChain(store.right) ||
      !ts.isIdentifier(store.right.expression) ||
      store.right.expression.text !== store.left.text
    )
      return
    const first = block.statements[0]!
    if (!ts.isVariableStatement(first) || (first.declarationList.flags & ts.NodeFlags.BlockScoped) !== 0) return
    const [row, alias, ...other] = first.declarationList.declarations
    const name = store.left.text
    if (
      !row ||
      !ts.isIdentifier(row.name) ||
      row.name.text !== name ||
      row.type ||
      ts.getJSDocType(row) ||
      !row.initializer ||
      !ts.isElementAccessExpression(row.initializer) ||
      ts.isElementAccessChain(row.initializer) ||
      !alias ||
      other.length ||
      !ts.isIdentifier(alias.name) ||
      !alias.initializer ||
      !ts.isPropertyAccessExpression(alias.initializer) ||
      ts.isPropertyAccessChain(alias.initializer) ||
      !ts.isIdentifier(alias.initializer.expression) ||
      alias.initializer.expression.text !== name ||
      alias.initializer.name.text === store.right.name.text
    )
      return
    const owner = ts.findAncestor(block, ts.isFunctionLike)
    if (!owner || ts.findAncestor(block.parent, (scope) => (scope === owner ? 'quit' : ts.isTryStatement(scope)))) return
    const aliasReceiver = alias.initializer.expression
    const fieldReceiver = store.right.expression
    const reads: ts.Identifier[] = []
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (
        ts.isIdentifier(node) &&
        node.text === name &&
        node !== row.name &&
        node !== aliasReceiver &&
        node !== store.left &&
        node !== fieldReceiver
      ) {
        const use = node.parent
        if (ts.isPropertyAccessExpression(use) && use.name === node) return false
        if (
          !isInside(node, block) ||
          node.getStart(file) < statement.end ||
          ts.findAncestor(use, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner ||
          (!ts.isPropertyAccessExpression(use) && !ts.isElementAccessExpression(use)) ||
          use.expression !== node
        )
          return true
        reads.push(node)
      }
      return ts.forEachChild(node, observes) === true
    }
    if (
      observes(owner) ||
      !reads.length ||
      [store.left, ...reads].some((node) => edits.some((edit) => edit.start < node.end && edit.end > node.getStart(file)))
    )
      return
    // Both Gets still run immediately after the indexed row lookup. Neither
    // the suffix nor the next iteration exposes the discarded row binding.
    const fresh = freshName(name)
    edits.push({ start: store.left.getStart(file), end: store.left.end, text: `const ${fresh}` })
    for (const read of reads) edits.push({ start: read.getStart(file), end: read.end, text: fresh })
  }
  const splitProtectedCallLifetime = (statement: ts.ExpressionStatement, store: ts.BinaryExpression): void => {
    const block = statement.parent
    if (
      !ts.isBlock(block) ||
      !ts.isForStatement(block.parent) ||
      !ts.isIdentifier(store.left) ||
      !ts.isIdentifier(store.right) ||
      store.left.text === store.right.text
    )
      return
    const owner = ts.findAncestor(block, ts.isFunctionLike)
    if (!owner || ts.findAncestor(block.parent, (scope) => (scope === owner ? 'quit' : ts.isTryStatement(scope)))) return
    const name = store.left.text
    const position = block.statements.indexOf(statement)
    const [setReceiver, protectedCall, clearReceiver, reset] = block.statements.slice(position + 1)
    const assignment = (candidate: ts.Statement | undefined): ts.BinaryExpression | null => {
      if (!candidate || !ts.isExpressionStatement(candidate)) return null
      const value = unwrapParentheses(candidate.expression)
      return ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.EqualsToken ? value : null
    }
    const set = assignment(setReceiver)
    const clear = assignment(clearReceiver)
    const overwrite = assignment(reset)
    if (
      !set ||
      !clear ||
      !ts.isPropertyAccessExpression(set.left) ||
      !ts.isPropertyAccessExpression(clear.left) ||
      !ts.isIdentifier(set.left.expression) ||
      !ts.isIdentifier(clear.left.expression) ||
      set.left.expression.text !== clear.left.expression.text ||
      set.left.name.text !== clear.left.name.text ||
      clear.right.kind !== ts.SyntaxKind.NullKeyword ||
      !overwrite ||
      !ts.isIdentifier(overwrite.left) ||
      overwrite.left.text !== name ||
      !ts.isIdentifier(overwrite.right) ||
      overwrite.right.text === name ||
      !protectedCall ||
      !ts.isTryStatement(protectedCall) ||
      !protectedCall.catchClause ||
      protectedCall.finallyBlock ||
      !protectedCall.catchClause.block.statements.every(ts.isExpressionStatement) ||
      protectedCall.tryBlock.statements.length !== 1
    )
      return
    const invocation = protectedCall.tryBlock.statements[0]!
    if (!ts.isExpressionStatement(invocation)) return
    const call = unwrapParentheses(invocation.expression)
    if (!ts.isCallExpression(call) || ts.isCallChain(call) || !ts.isIdentifier(call.expression) || call.expression.text !== name) return
    const callee = call.expression
    let declaration: ts.VariableDeclaration | undefined
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== store.left && node !== callee && node !== overwrite.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (
            declaration ||
            !ts.isVariableDeclarationList(parent.parent) ||
            (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
            parent.type ||
            ts.getJSDocType(parent)
          )
            return true
          declaration = parent
        } else if (
          ('name' in parent && parent.name === node) ||
          (node.getStart(file) >= statement.getStart(file) && node.end <= overwrite.end)
        )
          return true
      }
      return ts.forEachChild(node, observes) === true
    }
    if (observes(owner) || !declaration || declaration.end > statement.getStart(file)) return
    if ([store.left, callee].some((node) => edits.some((edit) => edit.start < node.end && edit.end > node.getStart(file)))) return
    // Both assignments to the observable event state stay in place. The
    // earlier binding is unused until the mandatory overwrite after the call.
    const fresh = freshName(name)
    edits.push({ start: store.left.getStart(file), end: store.left.end, text: `const ${fresh}` })
    edits.push({ start: callee.getStart(file), end: callee.end, text: fresh })

    const snapshot = assignment(block.statements[position - 2])
    const guard = block.statements[position - 1]
    const row = store.right.text
    if (
      !snapshot ||
      !ts.isIdentifier(snapshot.left) ||
      snapshot.left.text !== row ||
      !ts.isPropertyAccessExpression(snapshot.right) ||
      ts.isPropertyAccessChain(snapshot.right) ||
      !ts.isIdentifier(snapshot.right.expression) ||
      snapshot.right.expression.text !== row ||
      !guard ||
      !ts.isIfStatement(guard)
    )
      return
    const loop = block.parent
    const branch = loop.parent
    const other = ts.isIfStatement(branch) ? (branch.thenStatement === loop ? branch.elseStatement : branch.thenStatement) : undefined
    const entryOf = (candidate: ts.ForStatement): ts.Identifier | null => {
      if (!ts.isBlock(candidate.statement)) return null
      const first = candidate.statement.statements[0]
      if (!first) return null
      if (ts.isVariableStatement(first) && (first.declarationList.flags & ts.NodeFlags.BlockScoped) === 0) {
        const declaration = first.declarationList.declarations[0]
        if (
          declaration &&
          ts.isIdentifier(declaration.name) &&
          declaration.name.text === row &&
          declaration.initializer &&
          ts.isElementAccessExpression(declaration.initializer) &&
          !ts.isElementAccessChain(declaration.initializer)
        )
          return declaration.name
      }
      const init = assignment(first)
      return init &&
        ts.isIdentifier(init.left) &&
        init.left.text === row &&
        ts.isElementAccessExpression(init.right) &&
        !ts.isElementAccessChain(init.right)
        ? init.left
        : null
    }
    const entry = entryOf(loop)
    if (!entry) return
    const sibling = other && ts.isForStatement(other) ? other : null
    const siblingEntry = sibling && entryOf(sibling)
    const readsEntryInDeclaration = (use: ts.Node, node: ts.Identifier, initialized: ts.Identifier): boolean =>
      ts.isVariableDeclaration(initialized.parent) &&
      ts.isPropertyAccessExpression(use) &&
      use.expression === node &&
      ts.isVariableDeclaration(use.parent) &&
      use.parent.initializer === use &&
      use.parent !== initialized.parent
    const rowEscapes = (node: ts.Node): boolean => {
      if (
        ts.isIdentifier(node) &&
        node.text === row &&
        node !== entry &&
        node !== siblingEntry &&
        node !== snapshot.left &&
        node !== store.right
      ) {
        const use = node.parent
        if (ts.isPropertyAccessExpression(use) && use.name === node) return false
        if (
          ts.findAncestor(use, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner ||
          ('name' in use && use.name === node)
        )
          return true
        if (isInside(node, block))
          return node.getStart(file) < block.statements[0]!.end
            ? !readsEntryInDeclaration(use, node, entry)
            : node.getStart(file) >= snapshot.end
        return (
          !sibling ||
          !siblingEntry ||
          !ts.isBlock(sibling.statement) ||
          !isInside(node, sibling.statement) ||
          (node.getStart(file) < sibling.statement.statements[0]!.end && !readsEntryInDeclaration(use, node, siblingEntry))
        )
      }
      return ts.forEachChild(node, rowEscapes) === true
    }
    if (
      rowEscapes(owner) ||
      [snapshot.left, store.right].some((node) => edits.some((edit) => edit.start < node.end && edit.end > node.getStart(file)))
    )
      return
    // The row is reinitialized before every other use. Preserve the member
    // Get before the propagation guard and give its result a separate cell.
    const member = freshName(row)
    edits.push({ start: snapshot.left.getStart(file), end: snapshot.left.end, text: `const ${member}` })
    edits.push({ start: store.right.getStart(file), end: store.right.end, text: member })
  }
  const splitForInGuardedValueSnapshot = (loop: ts.ForInStatement): void => {
    const body = loop.statement
    const object = unwrapParentheses(loop.expression)
    const head = loop.initializer
    const key = ts.isIdentifier(head)
      ? head
      : ts.isVariableDeclarationList(head) && head.declarations.length === 1 && !head.declarations[0]!.initializer
        ? head.declarations[0]!.name
        : null
    if (!ts.isExpressionStatement(body) || !ts.isIdentifier(object) || !key || !ts.isIdentifier(key)) return
    const guarded = unwrapParentheses(body.expression)
    if (!ts.isBinaryExpression(guarded) || guarded.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return
    const test = unwrapParentheses(guarded.left)
    const sequence = unwrapParentheses(guarded.right)
    if (
      !ts.isCallExpression(test) ||
      ts.isCallChain(test) ||
      !ts.isPropertyAccessExpression(test.expression) ||
      ts.isPropertyAccessChain(test.expression) ||
      test.expression.name.text !== 'hasOwnProperty' ||
      !ts.isIdentifier(test.expression.expression) ||
      test.expression.expression.text !== object.text ||
      test.arguments.length !== 1 ||
      !ts.isIdentifier(test.arguments[0]!) ||
      test.arguments[0]!.text !== key.text ||
      !ts.isBinaryExpression(sequence) ||
      sequence.operatorToken.kind !== ts.SyntaxKind.CommaToken
    )
      return
    const store = unwrapParentheses(sequence.left)
    if (
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      !ts.isElementAccessExpression(store.right) ||
      ts.isElementAccessChain(store.right) ||
      !ts.isIdentifier(store.right.expression) ||
      store.right.expression.text !== object.text ||
      !ts.isIdentifier(store.right.argumentExpression) ||
      store.right.argumentExpression.text !== key.text
    )
      return
    const name = store.left.text
    if (name === object.text || name === key.text) return
    const owner = ts.findAncestor(loop, ts.isFunctionLike)
    if (
      !owner ||
      ts.findAncestor(loop.parent, (scope) =>
        scope === owner ? 'quit' : ts.isIterationStatement(scope, false) || ts.isTryStatement(scope)
      )
    )
      return
    const formal = owner.parameters.find((parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === name)
    if (!formal && !ts.isIdentifier(head)) return
    if (
      formal &&
      (formal.type ||
        ts.getJSDocType(formal) ||
        formal.initializer ||
        formal.dotDotDotToken ||
        !(
          ts.isExternalModule(file) ||
          hasStrictDirective(file.statements, file) ||
          ('body' in owner && owner.body && ts.isBlock(owner.body) && hasStrictDirective(owner.body.statements, file))
        ))
    )
      return
    const tailExpression = unwrapParentheses(sequence.right)
    const choice =
      ts.isBinaryExpression(tailExpression) && tailExpression.operatorToken.kind === ts.SyntaxKind.EqualsToken
        ? unwrapParentheses(tailExpression.right)
        : tailExpression
    const callableChoice = ts.isConditionalExpression(choice) ? unwrapParentheses(choice.whenTrue) : null
    const guardedCallee =
      callableChoice && ts.isCallExpression(callableChoice) && !ts.isCallChain(callableChoice) ? callableChoice.expression : null
    if (formal && guardedCallee === null) return
    let variable: ts.VariableDeclaration | undefined
    const reads: ts.Identifier[] = []
    const isName = (node: ts.Node): node is ts.Identifier => ts.isIdentifier(node) && node.text === name
    const opens = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || (formal && node.text === 'arguments'))))
        return true
      if (isName(node) && node !== store.left && node !== formal?.name) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (
            variable ||
            !ts.isVariableDeclarationList(parent.parent) ||
            (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
            parent.type ||
            ts.getJSDocType(parent)
          )
            return true
          variable = parent
        } else {
          if (
            ('name' in parent && parent.name === node) ||
            ts.isLabeledStatement(parent) ||
            ts.isBreakStatement(parent) ||
            ts.isContinueStatement(parent)
          )
            return true
          if (isInside(node, sequence.right)) {
            const read = formal
              ? ts.isConditionalExpression(choice) && (unwrapParentheses(choice.condition) === node || guardedCallee === node)
              : (ts.isCallExpression(parent) && parent.arguments.includes(node)) ||
                (ts.isBinaryExpression(parent) &&
                  (parent.left === node || parent.right === node) &&
                  parent.operatorToken.kind >= ts.SyntaxKind.EqualsEqualsToken &&
                  parent.operatorToken.kind <= ts.SyntaxKind.ExclamationEqualsEqualsToken)
            if (!read) return true
            reads.push(node)
          } else if (node.getStart(file) >= loop.getStart(file)) return true
        }
      }
      return ts.forEachChild(node, opens) === true
    }
    if (opens(owner)) return
    if (formal) {
      if (variable || reads.length !== 2) return
    } else if (
      !variable?.initializer ||
      !isBooleanInitializer(variable.initializer) ||
      !reads.length ||
      variable.end >= loop.getStart(file)
    )
      return
    const start = body.getStart(file)
    if (edits.some((edit) => edit.start < body.end && edit.end > start)) return
    const fresh = freshName(name)
    let tail = sequence.right.getText(file)
    const tailStart = sequence.right.getStart(file)
    for (const read of reads.reverse()) tail = tail.slice(0, read.getStart(file) - tailStart) + fresh + tail.slice(read.end - tailStart)
    // The own-key check, getter and remaining expression still run in that
    // order, and neither a failed check nor a throwing Get writes the snapshot.
    edits.push({
      start,
      end: body.end,
      text: `{ if (${guarded.left.getText(file)}) { const ${fresh} = ${store.right.getText(file)}; ${tail}; } }`
    })
  }
  const forInValuePrefix = (loop: ts.ForInStatement) => {
    const body = loop.statement
    const head = loop.initializer
    const key = ts.isIdentifier(head) ? head : ts.isVariableDeclarationList(head) ? head.declarations[0]?.name : undefined
    if (!ts.isExpressionStatement(body) || !key || !ts.isIdentifier(key)) return null
    const expressions: ts.Expression[] = []
    const flatten = (expression: ts.Expression): void => {
      const current = unwrapParentheses(expression)
      if (ts.isBinaryExpression(current) && current.operatorToken.kind === ts.SyntaxKind.CommaToken) {
        flatten(current.left)
        flatten(current.right)
      } else expressions.push(current)
    }
    flatten(body.expression)
    if (expressions.length < 2) return null
    const stores = new Map<string, { left: ts.Identifier; right: ts.ElementAccessExpression }>()
    for (const expression of expressions.slice(0, -1)) {
      if (
        !ts.isBinaryExpression(expression) ||
        expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        !ts.isIdentifier(expression.left) ||
        !ts.isElementAccessExpression(expression.right) ||
        ts.isElementAccessChain(expression.right) ||
        !ts.isIdentifier(expression.right.expression) ||
        !ts.isIdentifier(expression.right.argumentExpression) ||
        expression.right.argumentExpression.text !== key.text ||
        expression.left.text === key.text ||
        stores.has(expression.left.text)
      )
        return null
      stores.set(expression.left.text, { left: expression.left, right: expression.right })
    }
    const tail = expressions.at(-1)!
    return { stores, tail }
  }
  const splitForInValuePrefix = (loop: ts.ForInStatement): void => {
    const prefix = forInValuePrefix(loop)
    const owner = ts.findAncestor(loop, ts.isFunctionLike)
    if (
      !prefix ||
      !owner ||
      ts.findAncestor(loop.parent, (scope) =>
        scope === owner ? 'quit' : ts.isIterationStatement(scope, false) || ts.isTryStatement(scope)
      )
    )
      return
    const { stores, tail } = prefix
    const reads: ts.Identifier[] = []
    const declarations = new Set<string>()
    const opens = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (ts.isIdentifier(node) && stores.has(node.text)) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (
            declarations.has(node.text) ||
            !ts.isVariableDeclarationList(parent.parent) ||
            (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
            parent.type ||
            ts.getJSDocType(parent)
          )
            return true
          declarations.add(node.text)
        } else if (node !== stores.get(node.text)?.left) {
          if (
            ('name' in parent && parent.name === node) ||
            ts.isLabeledStatement(parent) ||
            ts.isBreakStatement(parent) ||
            ts.isContinueStatement(parent)
          )
            return true
          if (node.getStart(file) >= loop.getStart(file)) {
            const readOnly =
              (ts.isCallExpression(parent) && parent.arguments.includes(node)) ||
              (ts.isBinaryExpression(parent) &&
                (parent.left === node || parent.right === node) &&
                parent.operatorToken.kind >= ts.SyntaxKind.EqualsEqualsToken &&
                parent.operatorToken.kind <= ts.SyntaxKind.ExclamationEqualsEqualsToken)
            if (isInside(node, tail) && readOnly) reads.push(node)
            else {
              const later = ts.findAncestor(node, ts.isForInStatement)
              const overwrite = later && later !== loop && forInValuePrefix(later)
              if (
                !overwrite ||
                (overwrite.stores.get(node.text)?.left !== node &&
                  !(overwrite.stores.has(node.text) && readOnly && isInside(node, overwrite.tail)))
              )
                return true
            }
          }
        }
      }
      return ts.forEachChild(node, opens) === true
    }
    if (opens(owner) || declarations.size !== stores.size || reads.length === 0) return
    const body = loop.statement
    const start = body.getStart(file)
    if (edits.some((edit) => edit.start < body.end && edit.end > start)) return
    const names = new Map([...stores.keys()].map((name) => [name, freshName(name)]))
    const bindings = [...stores].map(([name, store]) => `const ${names.get(name)} = ${store.right.getText(file)};`)
    const tailStart = tail.getStart(file)
    let result = tail.getText(file)
    for (const read of reads.reverse())
      result = result.slice(0, read.getStart(file) - tailStart) + names.get(read.text) + result.slice(read.end - tailStart)
    // Every later observation is reached from its own per-iteration store.
    // Keep the Get order and the original test/call order within each iteration.
    edits.push({ start, end: body.end, text: `{ ${bindings.join(' ')} (${result}); }` })
  }
  const splitForInKeyBeforeDeclaration = (loop: ts.ForInStatement): void => {
    const key = loop.initializer
    if (!ts.isIdentifier(key) || ts.isLabeledStatement(loop.parent)) return
    const owner = ts.findAncestor(loop.parent, ts.isFunctionLike)
    if (!owner || !('body' in owner) || !owner.body || !ts.isBlock(owner.body)) return
    const declaration = owner.body.statements
      .filter(ts.isVariableStatement)
      .flatMap(({ declarationList }) => ((declarationList.flags & ts.NodeFlags.BlockScoped) === 0 ? [...declarationList.declarations] : []))
      .find(({ name }) => ts.isIdentifier(name) && name.text === key.text)
    const initializer = declaration?.initializer
    if (
      !declaration ||
      !initializer ||
      declaration.getStart(file) <= loop.end ||
      declaration.type ||
      ts.getJSDocType(declaration) ||
      !(
        ts.isNumericLiteral(initializer) ||
        (ts.isBinaryExpression(initializer) &&
          initializer.operatorToken.kind === ts.SyntaxKind.MinusToken &&
          ts.isNumericLiteral(initializer.right))
      ) ||
      ts.findAncestor(loop.parent, (node) => (node === owner ? 'quit' : ts.isIterationStatement(node, false)))
    )
      return
    const reads = [key]
    const scan = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (ts.isIdentifier(node) && node.text === key.text && node !== key && node !== declaration.name) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (
          ts.findAncestor(parent, ts.isFunctionLike) !== owner ||
          (ts.isVariableDeclaration(parent) && parent.name === node) ||
          (ts.isParameter(parent) && parent.name === node)
        )
          return true
        if (node.getStart(file) < declaration.end) {
          if (
            !isInside(node, loop.statement) ||
            ('name' in parent && parent.name === node) ||
            ts.isLabeledStatement(parent) ||
            ts.isBreakStatement(parent) ||
            ts.isContinueStatement(parent)
          )
            return true
          reads.push(node)
        }
      }
      return ts.forEachChild(node, scan) === true
    }
    if (
      scan(owner) ||
      reads.length === 1 ||
      reads.some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))
    )
      return
    const fresh = freshName(key.text)
    edits.push({ start: key.getStart(file), end: key.end, text: `let ${fresh}` })
    for (const use of reads.slice(1)) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitCallableLoopGuard = (guard: ts.IfStatement): void => {
    const loop = guard.thenStatement
    const outer = guard.parent
    if (!ts.isForStatement(loop) || !ts.isIfStatement(outer) || outer.elseStatement !== guard || !ts.isForStatement(outer.thenStatement))
      return
    const sequence = unwrapParentheses(guard.expression)
    if (!ts.isBinaryExpression(sequence) || sequence.operatorToken.kind !== ts.SyntaxKind.CommaToken) return
    const store = unwrapParentheses(sequence.left)
    const test = unwrapParentheses(sequence.right)
    if (
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      !ts.isCallExpression(store.right) ||
      !ts.isBinaryExpression(test) ||
      test.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken
    )
      return
    const left = unwrapParentheses(test.left)
    const right = unwrapParentheses(test.right)
    const comparison = ts.isTypeOfExpression(left) ? right : left
    const query = ts.isTypeOfExpression(left) ? left : right
    if (
      !ts.isStringLiteral(comparison) ||
      comparison.text !== 'function' ||
      !ts.isTypeOfExpression(query) ||
      !ts.isIdentifier(query.expression) ||
      query.expression.text !== store.left.text
    )
      return
    if (!loop.initializer || ts.isVariableDeclarationList(loop.initializer)) return
    const initializer = unwrapParentheses(loop.initializer)
    if (!ts.isBinaryExpression(initializer) || initializer.operatorToken.kind !== ts.SyntaxKind.CommaToken) return
    const setup = unwrapParentheses(initializer.left)
    const reset = unwrapParentheses(initializer.right)
    if (
      !ts.isBinaryExpression(setup) ||
      setup.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(setup.left) ||
      !ts.isCallExpression(setup.right) ||
      !ts.isPropertyAccessExpression(setup.right.expression) ||
      setup.right.expression.name.text !== 'call' ||
      !ts.isIdentifier(setup.right.expression.expression) ||
      setup.right.expression.expression.text !== store.left.text ||
      !ts.isBinaryExpression(reset) ||
      reset.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(reset.left) ||
      reset.left.text !== store.left.text ||
      !ts.isNumericLiteral(reset.right)
    )
      return
    const declarationList = outer.thenStatement.initializer
    if (!declarationList || !ts.isVariableDeclarationList(declarationList) || (declarationList.flags & ts.NodeFlags.BlockScoped) !== 0)
      return
    const name = store.left.text
    const declaration = declarationList.declarations.find(({ name: binding }) => ts.isIdentifier(binding) && binding.text === name)
    if (!declaration?.initializer || !ts.isNumericLiteral(declaration.initializer) || declaration.type || ts.getJSDocType(declaration))
      return
    const owner = ts.findAncestor(outer.parent, ts.isFunctionLike)
    if (!owner || ts.findAncestor(outer.parent, (node) => (node === owner ? 'quit' : ts.isIterationStatement(node, false)))) return
    const callReceiver = setup.right.expression.expression
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (
        ts.isIdentifier(node) &&
        node.text === name &&
        node !== declaration.name &&
        node !== store.left &&
        node !== query.expression &&
        node !== callReceiver
      ) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (
          ts.findAncestor(parent, ts.isFunctionLike) !== owner ||
          ('name' in parent && parent.name === node) ||
          ts.isBreakStatement(parent) ||
          ts.isLabeledStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          return true
        if (!isInside(node, outer.thenStatement) && !(isInside(node, loop) && node.getStart(file) >= reset.getStart(file))) return true
      }
      return ts.forEachChild(node, observes) === true
    }
    if (
      observes(owner) ||
      [guard.expression, callReceiver].some((node) => edits.some((edit) => edit.start < node.end && edit.end > node.getStart(file)))
    )
      return
    const fresh = freshName(name)
    const position = guard.getStart(file)
    edits.push({ start: position, end: position, text: `{ const ${fresh} = ${store.right.getText(file)}; ` })
    edits.push({
      start: guard.expression.getStart(file),
      end: guard.expression.end,
      text: `typeof ${fresh} === "function"`
    })
    edits.push({ start: callReceiver.getStart(file), end: callReceiver.end, text: fresh })
    edits.push({ start: guard.end, end: guard.end, text: ' }' })
  }
  const splitNumericCaseCounter = (loop: ts.ForStatement, clause: ts.CaseOrDefaultClause): void => {
    if (!loop.initializer || ts.isVariableDeclarationList(loop.initializer)) return
    const [target, ...other] = numericResetTargets(loop.initializer)
    if (!target || other.length) return
    const directCaseLoop = loop.parent === clause
    if (directCaseLoop) {
      const following = clause.statements[clause.statements.indexOf(loop) + 1]
      if (!following || !ts.isBreakStatement(following) || following.label) return
    } else {
      const update = loop.incrementor && unwrapParentheses(loop.incrementor)
      if (
        !ts.isBlock(loop.parent) ||
        !update ||
        (!ts.isPostfixUnaryExpression(update) && !ts.isPrefixUnaryExpression(update)) ||
        (update.operator !== ts.SyntaxKind.PlusPlusToken && update.operator !== ts.SyntaxKind.MinusMinusToken) ||
        !ts.isIdentifier(update.operand) ||
        update.operand.text !== target.text ||
        ts.findAncestor(loop.parent, (node) => (node === clause ? 'quit' : ts.isIterationStatement(node, false)))
      )
        return
    }
    const owner = ts.findAncestor(clause, ts.isFunctionLike)
    if (!owner || ts.findAncestor(clause.parent, (node) => (node === owner ? 'quit' : ts.isIterationStatement(node, false)))) return
    let declaration: ts.VariableDeclaration | undefined
    const uses: ts.Identifier[] = [target]
    const writes = (input: ts.Expression, onTrue: boolean): boolean => {
      const expression = unwrapParentheses(input)
      if (!ts.isBinaryExpression(expression)) return false
      if (expression.operatorToken.kind === ts.SyntaxKind.EqualsToken)
        return ts.isIdentifier(expression.left) && expression.left.text === target.text
      if (expression.operatorToken.kind === ts.SyntaxKind.CommaToken)
        return writes(expression.left, false) || writes(expression.right, onTrue)
      if (expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
        return writes(expression.left, onTrue) || (onTrue && writes(expression.right, true))
      return false
    }
    const independentlyWritten = (use: ts.Identifier): boolean => {
      if (plainStoreTo(use)) return true
      for (let child: ts.Node = use; child !== owner; child = child.parent) {
        const parent = child.parent
        if (ts.isBinaryExpression(parent) && child === parent.right) {
          if (parent.operatorToken.kind === ts.SyntaxKind.CommaToken && writes(parent.left, false)) return true
          if (parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && writes(parent.left, true)) return true
        }
        if (ts.isIfStatement(parent) && child === parent.thenStatement && writes(parent.expression, true)) return true
        // A later loop's own unconditional reset dominates its condition,
        // body, and update. Reads in the initializer still observe the old cell.
        if (
          !directCaseLoop &&
          ts.isForStatement(parent) &&
          parent.initializer &&
          child !== parent.initializer &&
          !ts.isVariableDeclarationList(parent.initializer) &&
          writes(parent.initializer, false)
        )
          return true
      }
      return false
    }
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (ts.isIdentifier(node) && node !== target && node.text === target.text) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (declaration) return true
          declaration = parent
        } else if (
          ('name' in parent && parent.name === node) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          return true
        else if (isInside(node, loop)) uses.push(node)
        else if (node.getStart(file) >= loop.end && !independentlyWritten(node)) return true
      }
      return ts.forEachChild(node, observes) === true
    }
    if (
      observes(owner) ||
      !declaration?.initializer ||
      (directCaseLoop && !isBooleanInitializer(declaration.initializer)) ||
      declaration.type ||
      ts.getJSDocType(declaration) ||
      declaration.getStart(file) >= loop.getStart(file) ||
      !ts.isVariableDeclarationList(declaration.parent) ||
      (declaration.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
      uses.length === 1 ||
      uses.some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))
    )
      return
    const fresh = freshName(target.text)
    edits.push({ start: target.getStart(file), end: target.end, text: `let ${fresh}` })
    for (const use of uses.slice(1)) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitLabelFlag = (label: ts.LabeledStatement): void => {
    if (!ts.isBlock(label.statement)) return
    const block = label.statement
    const start = block.statements[0]
    const last = block.statements[block.statements.length - 1]
    if (
      !start ||
      !ts.isExpressionStatement(start) ||
      !last ||
      !ts.isIfStatement(last) ||
      !ts.isBlock(last.thenStatement) ||
      last.elseStatement
    )
      return
    const initial = unwrapParentheses(start.expression)
    if (
      !ts.isBinaryExpression(initial) ||
      initial.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(initial.left) ||
      !ts.isBinaryExpression(initial.right) ||
      initial.right.operatorToken.kind !== ts.SyntaxKind.BarBarToken ||
      !isBooleanInitializer(initial.right.left) ||
      !isBooleanInitializer(initial.right.right)
    )
      return
    const owner = ts.findAncestor(label.parent, ts.isFunctionLike)
    if (!owner || ts.findAncestor(label.parent, (node) => (node === owner ? 'quit' : ts.isIterationStatement(node, false)))) return
    const name = initial.left.text
    const precededByStore = independentStoreBefore(name, owner, last.thenStatement.getStart(file))
    let declaration: ts.VariableDeclaration | undefined
    const prefix: ts.Identifier[] = []
    const overwritten: ts.Identifier[] = []
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (ts.isIdentifier(node) && node.text === name && node !== initial.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (declaration) return true
          declaration = parent
        } else if (
          ('name' in parent && parent.name === node) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          return true
        else if (node.getStart(file) >= initial.end && node.getStart(file) < last.thenStatement.getStart(file)) {
          if (plainStoreTo(node)) return true
          prefix.push(node)
        } else if (node.getStart(file) >= last.thenStatement.getStart(file)) {
          if (!precededByStore(node)) return true
          if (isInside(node, last.thenStatement)) overwritten.push(node)
        }
      }
      return ts.forEachChild(node, observes) === true
    }
    if (
      observes(owner) ||
      prefix.length === 0 ||
      !declaration?.initializer ||
      !ts.isIdentifier(declaration.initializer) ||
      declaration.type ||
      ts.getJSDocType(declaration) ||
      !ts.isVariableDeclarationList(declaration.parent) ||
      (declaration.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
      [initial.left, ...prefix, ...overwritten].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))
    )
      return
    const fresh = freshName(name)
    edits.push({ start: initial.left.getStart(file), end: initial.left.end, text: `let ${fresh}` })
    for (const use of prefix) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
    if (overwritten.length > 0) {
      const replacement = freshName(name)
      const position = last.thenStatement.getStart(file) + 1
      edits.push({ start: position, end: position, text: ` let ${replacement}; ` })
      for (const use of overwritten) edits.push({ start: use.getStart(file), end: use.end, text: replacement })
    }
  }
  const separateBitwiseReadsAfterStore = (statement: ts.ExpressionStatement, store: ts.BinaryExpression): void => {
    const block = statement.parent
    if (!ts.isBlock(block) || block.statements[0] !== statement || !ts.isIfStatement(block.parent)) return
    if (!ts.isIdentifier(store.left) || !ts.isIdentifier(store.right)) return
    const owner = ts.findAncestor(statement, ts.isFunctionLike)
    if (!owner) return
    const name = store.left.text
    const reads: ts.Identifier[] = []
    let declaration: ts.VariableDeclaration | undefined
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (ts.isIdentifier(node) && node !== store.left && node.text === name) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (declaration) return true
          declaration = parent
        } else if ('name' in parent && parent.name === node) return true
        else if (isInside(node, block) && node.getStart(file) >= store.end) reads.push(node)
      }
      return ts.forEachChild(node, observes) === true
    }
    if (observes(owner) || !declaration?.initializer || !ts.isVariableDeclarationList(declaration.parent)) return
    if (
      (declaration.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
      (!isBooleanInitializer(declaration.initializer) && !ts.isIdentifier(declaration.initializer))
    )
      return
    const bitwiseReads: ts.Identifier[] = []
    for (const read of reads) {
      const parent = read.parent
      if (
        !ts.isBinaryExpression(parent) ||
        parent.right !== read ||
        ![ts.SyntaxKind.AmpersandToken, ts.SyntaxKind.BarToken, ts.SyntaxKind.AmpersandEqualsToken, ts.SyntaxKind.BarEqualsToken].includes(
          parent.operatorToken.kind
        ) ||
        ts.findAncestor(read, (node) => (node === block ? 'quit' : ts.isIterationStatement(node, false)))
      )
        break
      bitwiseReads.push(read)
    }
    if (
      bitwiseReads.length < 2 ||
      [store.right, ...bitwiseReads].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))
    )
      return
    const fresh = freshName(name)
    const position = statement.getStart(file)
    edits.push({ start: position, end: position, text: `const ${fresh} = ${store.right.text}; ` })
    for (const use of [store.right, ...bitwiseReads]) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitOverwrittenLabelValue = (label: ts.LabeledStatement): void => {
    if (!ts.isBlock(label.statement)) return
    const block = label.statement
    const assignmentOf = (statement: ts.Statement | undefined) => {
      if (!statement || !ts.isExpressionStatement(statement)) return null
      const assignment = unwrapParentheses(statement.expression)
      return ts.isBinaryExpression(assignment) &&
        assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(assignment.left)
        ? { assignment, binding: assignment.left }
        : null
    }
    const finalStore = assignmentOf(block.statements.at(-1))
    if (!finalStore) return
    const name = finalStore.binding.text
    const first = block.statements.map(assignmentOf).find((store) => store?.binding.text === name)
    if (!first || first === finalStore || first.assignment === finalStore.assignment || !ts.isIdentifier(first.assignment.right)) return
    const owner = ts.findAncestor(label, ts.isFunctionLike)
    if (!owner || ts.findAncestor(label, (node) => (node === owner ? 'quit' : ts.isTryStatement(node)))) return
    const exitStores = new Set<ts.Identifier>([finalStore.binding])
    const openExit = (node: ts.Node): boolean => {
      if (ts.isFunctionLike(node)) return false
      if (ts.isBreakStatement(node)) {
        if (node.label?.text !== label.label.text || !ts.isBlock(node.parent)) return true
        const statements = node.parent.statements
        const store = assignmentOf(statements[statements.indexOf(node) - 1])
        if (!store || store.binding.text !== name || store.assignment.pos < first.assignment.end) return true
        exitStores.add(store.binding)
        return false
      }
      return (
        ts.isContinueStatement(node) || ts.isTryStatement(node) || ts.isLabeledStatement(node) || ts.forEachChild(node, openExit) === true
      )
    }
    if (ts.forEachChild(block, openExit)) return
    let declaration: ts.VariableDeclaration | undefined
    const reads: ts.Identifier[] = []
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (ts.isIdentifier(node) && node.text === name && node !== first.binding && !exitStores.has(node)) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (declaration) return true
          declaration = parent
        } else if ('name' in parent && parent.name === node) return true
        else if (isInside(node, block) && node.getStart(file) >= first.assignment.end) {
          if (isInside(node, finalStore.assignment) || [...exitStores].some((binding) => isInside(node, binding.parent))) return true
          if (plainStoreTo(node)) return true
          reads.push(node)
        }
      }
      return ts.forEachChild(node, observes) === true
    }
    if (
      observes(owner) ||
      !declaration?.initializer ||
      declaration.type ||
      ts.getJSDocType(declaration) ||
      declaration.getStart(file) > first.assignment.getStart(file) ||
      reads.length === 0
    )
      return
    if (!ts.isVariableDeclarationList(declaration.parent) || (declaration.parent.flags & ts.NodeFlags.Const) !== 0) return
    if ((declaration.parent.flags & ts.NodeFlags.Let) !== 0) {
      const statement = declaration.parent.parent
      if (!ts.isVariableStatement(statement) || !ts.isBlock(statement.parent) || !isInside(label, statement.parent)) return
    }
    const changed = [first.binding, ...reads]
    if (changed.some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    const fresh = freshName(name)
    edits.push({ start: first.binding.getStart(file), end: first.binding.end, text: `let ${fresh}` })
    for (const read of reads) edits.push({ start: read.getStart(file), end: read.end, text: fresh })
  }
  const splitConditionalInitializerLifetime = (statement: ts.VariableStatement): void => {
    const list = statement.declarationList
    const [declaration] = list.declarations
    if (
      list.declarations.length !== 1 ||
      !declaration?.initializer ||
      !ts.isIdentifier(declaration.name) ||
      declaration.type ||
      ts.getJSDocType(declaration) ||
      (list.flags & ts.NodeFlags.BlockScoped) !== 0 ||
      !ts.isBlock(statement.parent) ||
      !ts.isFunctionLike(statement.parent.parent)
    )
      return
    const choice = unwrapParentheses(declaration.initializer)
    if (!ts.isConditionalExpression(choice)) return
    const test = unwrapParentheses(choice.condition)
    if (
      !ts.isBinaryExpression(test) ||
      (test.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
        test.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken)
    )
      return
    const left = unwrapParentheses(test.left)
    const right = unwrapParentheses(test.right)
    const member = ts.isPropertyAccessExpression(left) ? left : right
    const receiver = member === left ? right : left
    if (
      !ts.isPropertyAccessExpression(member) ||
      ts.isPropertyAccessChain(member) ||
      !ts.isIdentifier(member.expression) ||
      !ts.isIdentifier(receiver) ||
      member.expression.text !== receiver.text
    )
      return
    const block = statement.parent
    const owner = block.parent
    const successor = block.statements[block.statements.indexOf(statement) + 1]
    if (!successor || !ts.isExpressionStatement(successor)) return

    const name = declaration.name.text
    const reads: ts.Identifier[] = []
    const writes: ts.BinaryExpression[] = []
    const observesOutsideSuccessor = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== declaration.name) {
        const parent = node.parent
        if ((ts.isPropertyAccessExpression(parent) || ts.isPropertyAssignment(parent)) && parent.name === node) return false
        if (
          !isInside(node, successor) ||
          ts.findAncestor(parent, ts.isFunctionLike) !== owner ||
          ('name' in parent && parent.name === node)
        )
          return true
        const write = plainStoreTo(node)
        if (write) writes.push(write)
        else reads.push(node)
      }
      return ts.forEachChild(node, observesOutsideSuccessor) === true
    }
    if (observesOutsideSuccessor(owner) || !writes.length || !reads.length) return
    const firstWrite = writes[0]!.getStart(file)
    const initialReads = reads.filter((read) => read.getStart(file) < firstWrite)
    if (!initialReads.length || initialReads.length === reads.length) return
    const completesStore = (expression: ts.Expression): boolean => {
      const current = unwrapParentheses(expression)
      return (
        ts.isBinaryExpression(current) &&
        (current.operatorToken.kind === ts.SyntaxKind.CommaToken
          ? completesStore(current.left) || completesStore(current.right)
          : writes.includes(current))
      )
    }
    const laterReadFollowsStore = (read: ts.Identifier): boolean => {
      for (let child: ts.Node = read; child !== successor; child = child.parent) {
        const parent = child.parent
        if (
          ts.isBinaryExpression(parent) &&
          parent.operatorToken.kind === ts.SyntaxKind.CommaToken &&
          parent.right === child &&
          completesStore(parent.left)
        )
          return true
      }
      return false
    }
    if (reads.some((read) => read.getStart(file) >= firstWrite && !laterReadFollowsStore(read))) return
    const start = list.getStart(file)
    if (
      edits.some((edit) => edit.start < statement.end && edit.end >= start) ||
      initialReads.some((read) => edits.some((edit) => edit.start < read.end && edit.end > read.getStart(file)))
    )
      return
    const fresh = freshName(name)
    // The original initializer runs at the same point. Every later use of the
    // old var is preceded by its own store in the same comma sequence.
    edits.push({ start, end: start + 'var'.length, text: `var ${name}; const` })
    edits.push({ start: declaration.name.getStart(file), end: declaration.name.end, text: fresh })
    for (const read of initialReads) edits.push({ start: read.getStart(file), end: read.end, text: fresh })
    claimed.add(declaration)
  }
  const splitGuardedInitializerRelay = (statement: ts.VariableStatement): void => {
    const list = statement.declarationList
    const [declaration] = list.declarations
    if (
      list.declarations.length !== 1 ||
      !declaration?.initializer ||
      !ts.isIdentifier(declaration.name) ||
      declaration.type ||
      ts.getJSDocType(declaration) ||
      (list.flags & ts.NodeFlags.BlockScoped) !== 0 ||
      !ts.isBlock(statement.parent)
    )
      return
    const owner = ts.findAncestor(statement, ts.isFunctionLike)
    if (!owner || ts.findAncestor(statement.parent, (node) => (node === owner ? 'quit' : ts.isTryStatement(node)))) return
    const choice = unwrapParentheses(declaration.initializer)
    if (!ts.isConditionalExpression(choice) || unwrapParentheses(choice.whenFalse).kind !== ts.SyntaxKind.NullKeyword) return
    const store = unwrapParentheses(choice.condition)
    const call = unwrapParentheses(choice.whenTrue)
    const name = declaration.name.text
    if (
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      store.left.text !== name ||
      !ts.isPropertyAccessExpression(store.right) ||
      ts.isPropertyAccessChain(store.right) ||
      !ts.isIdentifier(store.right.expression) ||
      store.right.expression.text === name ||
      !ts.isCallExpression(call) ||
      ts.isCallChain(call) ||
      !ts.isIdentifier(call.expression) ||
      call.expression.text === name ||
      call.arguments.length !== 1
    )
      return
    const actual = unwrapParentheses(call.arguments[0]!)
    if (!ts.isIdentifier(actual) || actual.text !== name) return
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== declaration.name && node !== store.left && node !== actual) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner || ('name' in parent && parent.name === node)) return true
      }
      return ts.forEachChild(node, observes) === true
    }
    if (observes(owner)) return
    const position = statement.getStart(file)
    if (edits.some((edit) => edit.end >= position && edit.start < statement.end)) return
    // The old var cannot be observed between the source read and the outer
    // store. Evaluate the original Get once, before the original conditional.
    const fresh = freshName(name)
    edits.push({ start: position, end: position, text: `const ${fresh} = ${store.right.getText(file)}; ` })
    edits.push({ start: store.getStart(file), end: store.end, text: fresh })
    edits.push({ start: actual.getStart(file), end: actual.end, text: fresh })
  }
  const splitGuardedParameterReset = (guard: ts.BinaryExpression | ts.ConditionalExpression, freshChoice = false): void => {
    const localFallback = ts.isBinaryExpression(guard) && guard.operatorToken.kind === ts.SyntaxKind.BarBarToken
    if (ts.isBinaryExpression(guard) && !localFallback && guard.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return
    const direct = ts.isBinaryExpression(guard) && !localFallback ? unwrapParentheses(guard.left) : null
    const firstBranch = ts.isBinaryExpression(guard) ? guard.right : guard.whenTrue
    const hasComma = (branch: ts.Expression): boolean => {
      const expression = unwrapParentheses(branch)
      return ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.CommaToken
    }
    if (!direct && !hasComma(firstBranch) && (!ts.isConditionalExpression(guard) || !hasComma(guard.whenFalse))) return
    const owner = ts.findAncestor(guard, ts.isFunctionLike)
    if (!owner || ts.findAncestor(guard, (node) => node === owner || ts.isIterationStatement(node, false)) !== owner) return
    const clause = ts.findAncestor(guard, (node) => ts.isCaseClause(node) || ts.isDefaultClause(node))
    const arm = clause && isInside(clause, owner) && (ts.isCaseClause(clause) || ts.isDefaultClause(clause)) ? clause : null
    const exit = arm?.statements.at(-1)
    const caseScope = exit && (ts.isReturnStatement(exit) || (ts.isBreakStatement(exit) && !exit.label)) ? arm : null
    const body = 'body' in owner && owner.body && ts.isBlock(owner.body) ? owner.body : null
    const last = body?.statements.at(-1)
    const constructorReset = (store: ts.BinaryExpression): boolean => {
      const source = unwrapParentheses(store.right)
      if (!ts.isBinaryExpression(guard) || !ts.isIdentifier(store.left) || !ts.isNewExpression(source)) return false
      const name = store.left.text
      return source.arguments?.some((actual) => ts.isIdentifier(actual) && actual.text === name) === true
    }
    const terminalConstructorGuard =
      ts.isBinaryExpression(guard) &&
      !localFallback &&
      last &&
      ts.isExpressionStatement(last) &&
      unwrapParentheses(last.expression) === guard
    let guardExpression: ts.Expression = guard
    while (ts.isParenthesizedExpression(guardExpression.parent)) guardExpression = guardExpression.parent
    const guardStatement = guardExpression.parent
    const guardBlock = ts.isExpressionStatement(guardStatement) && ts.isBlock(guardStatement.parent) ? guardStatement.parent : null
    const returnExit = guardBlock?.statements.at(-1)
    const returnBlock =
      returnExit &&
      ts.isReturnStatement(returnExit) &&
      !returnExit.expression &&
      ts.isExpressionStatement(guardStatement) &&
      guardBlock?.statements.slice(guardBlock.statements.indexOf(guardStatement) + 1, -1).every(ts.isExpressionStatement)
        ? guardBlock
        : null
    const terminalCallGuard =
      ts.isBinaryExpression(guard) &&
      !localFallback &&
      ts.isExpressionStatement(guardStatement) &&
      (terminalConstructorGuard || returnBlock !== null) &&
      guardStatement
    const callReset = (store: ts.BinaryExpression): boolean => {
      if (!terminalCallGuard || !ts.isIdentifier(store.left)) return false
      const source = unwrapParentheses(store.right)
      const name = store.left.text
      return (
        ts.isCallExpression(source) &&
        !ts.isCallChain(source) &&
        source.arguments.some((actual) => ts.isIdentifier(actual) && actual.text === name)
      )
    }
    const terminalScope =
      (ts.isConditionalExpression(guard) || terminalConstructorGuard || terminalCallGuard) &&
      !clause &&
      body &&
      last &&
      (isInside(guard, last) || terminalCallGuard) &&
      (ts.isExternalModule(file) || hasStrictDirective(file.statements, file) || hasStrictDirective(body.statements, file)) &&
      !ts.findAncestor(guard, (node) => (node === owner ? 'quit' : ts.isTryStatement(node)))
        ? terminalCallGuard || last
        : null
    const replacesFalseChoice = (store: ts.BinaryExpression): boolean => {
      if (!ts.isConditionalExpression(guard) || !ts.isIdentifier(store.left) || !isInside(store, guard.whenFalse)) return false
      const condition = unwrapParentheses(guard.condition)
      return ts.isIdentifier(condition) && condition.text === store.left.text && ts.isConditionalExpression(unwrapParentheses(store.right))
    }
    const commaMemberStore = (branch: ts.Expression) => {
      const tail = unwrapParentheses(branch)
      if (terminalScope) {
        if (!ts.isBinaryExpression(tail) || tail.operatorToken.kind !== ts.SyntaxKind.CommaToken) return null
        // Candidate stores must execute in the comma sequence itself. A
        // store nested in an operand's guard need not reach its suffix.
        const findStore = (expression: ts.Expression): ts.BinaryExpression | null => {
          const item = unwrapParentheses(expression)
          if (!ts.isBinaryExpression(item)) return null
          if (item.operatorToken.kind === ts.SyntaxKind.CommaToken) return findStore(item.left) ?? findStore(item.right)
          if (item.operatorToken.kind !== ts.SyntaxKind.EqualsToken || !ts.isIdentifier(item.left)) return null
          const name = item.left.text
          const source = unwrapParentheses(item.right)
          const chained =
            ts.isPropertyAccessExpression(source) &&
            !ts.isPropertyAccessChain(source) &&
            ts.isIdentifier(source.expression) &&
            source.expression.text === name
          return (freshChoice
            ? replacesFalseChoice(item)
            : constructorReset(item) || callReset(item) || (!ts.isBinaryExpression(guard) && chained)) &&
            owner.parameters.some((parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === name)
            ? item
            : null
        }
        return findStore(tail)
      }
      let first = tail
      while (ts.isBinaryExpression(first) && first.operatorToken.kind === ts.SyntaxKind.CommaToken) first = unwrapParentheses(first.left)
      if (
        first === tail ||
        !ts.isBinaryExpression(first) ||
        first.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        !ts.isIdentifier(first.left)
      )
        return null
      if (!localFallback) return ts.isPropertyAccessExpression(first.right) && !ts.isPropertyAccessChain(first.right) ? first : null
      const source = unwrapParentheses(first.right)
      if (!ts.isBinaryExpression(source) || source.operatorToken.kind !== ts.SyntaxKind.BarBarToken) return null
      const member = unwrapParentheses(source.left)
      const otherwise = unwrapParentheses(source.right)
      return ts.isPropertyAccessExpression(member) &&
        !ts.isPropertyAccessChain(member) &&
        ts.isIdentifier(member.expression) &&
        member.expression.text === first.left.text &&
        ts.isIdentifier(otherwise) &&
        otherwise.text === first.left.text
        ? first
        : null
    }
    const lookup =
      direct &&
      ts.isBinaryExpression(direct) &&
      direct.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(direct.left) &&
      ts.isCallExpression(direct.right) &&
      ts.isPropertyAccessExpression(direct.right.expression) &&
      direct.right.expression.name.text === 'get'
        ? direct
        : null
    const firstStore = commaMemberStore(firstBranch)
    const active = !firstStore && ts.isConditionalExpression(guard) ? guard.whenFalse : firstBranch
    const memberReset = active === firstBranch ? firstStore : commaMemberStore(active)
    const store = lookup ?? memberReset
    if (!store || !ts.isIdentifier(store.left)) return
    const name = store.left.text
    const parameter = owner.parameters.find((item) => ts.isIdentifier(item.name) && item.name.text === name)
    if (
      localFallback
        ? parameter
        : !parameter || parameter.dotDotDotToken || (store === memberReset && (parameter.type || ts.getJSDocType(parameter)))
    )
      return
    if (ts.isConditionalExpression(guard) && !caseScope && !terminalScope) return
    if (
      localFallback &&
      (!caseScope ||
        !exit ||
        !ts.isReturnStatement(exit) ||
        ts.findAncestor(guard, (node) => (node === owner ? 'quit' : ts.isTryStatement(node))))
    )
      return
    if (
      !caseScope &&
      memberReset &&
      !replacesFalseChoice(memberReset) &&
      !constructorReset(memberReset) &&
      !callReset(memberReset) &&
      (!ts.isPropertyAccessExpression(memberReset.right) ||
        !ts.isIdentifier(memberReset.right.expression) ||
        memberReset.right.expression.text !== name)
    )
      return
    let statement: ts.Node = guard
    while (!ts.isBlock(statement.parent) && statement.parent !== caseScope && statement.parent !== owner) statement = statement.parent
    if ((!ts.isBlock(statement.parent) && statement.parent !== caseScope) || !ts.isStatement(statement)) return
    const reads: ts.Identifier[] = []
    let local: ts.VariableDeclaration | undefined
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== parameter?.name && node !== store.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (terminalConstructorGuard && ts.isPropertyAssignment(parent) && parent.name === node) return false
        if (localFallback && ts.isVariableDeclaration(parent) && parent.name === node) {
          if (
            local ||
            ts.findAncestor(parent, ts.isFunctionLike) !== owner ||
            !parent.initializer ||
            parent.type ||
            ts.getJSDocType(parent) ||
            (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
            parent.getStart(file) >= store.getStart(file)
          )
            return true
          local = parent
          return false
        }
        if (
          ts.findAncestor(parent, ts.isFunctionLike) !== owner ||
          ('name' in parent && parent.name === node) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          return true
        if (node.getStart(file) >= store.end) {
          if (returnBlock && callReset(store) && !isInside(node, returnBlock)) return false
          if (terminalScope && isInside(node, terminalScope) && inSeparateBranch(store, node, terminalScope)) return false
          // A terminal arm cannot carry the stored value into a sibling.
          // Reads after the whole switch still observe the original cell.
          if (
            caseScope &&
            ((!isInside(node, caseScope) && node.getStart(file) < caseScope.parent.parent.end) ||
              (isInside(node, caseScope) &&
                (inSeparateBranch(store, node, caseScope) || (!isInside(node, active) && startsIndependentCommaRange(node, caseScope)))))
          )
            return false
          if (!isInside(node, active)) return true
          reads.push(node)
        }
      }
      return ts.forEachChild(node, observes) === true
    }
    if (observes(owner) || reads.length === 0 || (localFallback && !local)) return
    const position = statement.getStart(file)
    const changed = [store.left, ...reads]
    if (
      edits.some(
        (edit) =>
          edit.end > position &&
          (freshChoice || terminalConstructorGuard || terminalCallGuard
            ? (edit.start <= position && position < edit.end) ||
              changed.some((use) => edit.start < use.end && edit.end > use.getStart(file))
            : caseScope
              ? (localFallback ? edit.start <= position && position < edit.end : edit.start <= position) ||
                changed.some((use) => edit.start < use.end && edit.end > use.getStart(file))
              : edit.start < statement.end)
      )
    )
      return
    const fresh = freshName(name)
    edits.push({ start: position, end: position, text: `let ${fresh}; ` })
    for (const use of changed) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitDisjointBranchValue = (branch: ts.IfStatement): void => {
    if (!ts.isBlock(branch.thenStatement) || !branch.elseStatement || !ts.isBlock(branch.elseStatement)) return
    const statement = branch.elseStatement.statements.at(-1)
    if (!statement || !ts.isExpressionStatement(statement)) return
    const expression = unwrapParentheses(statement.expression)
    let first = expression
    while (ts.isBinaryExpression(first) && first.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
      first = unwrapParentheses(first.left)
    if (first === expression || !ts.isBinaryExpression(first) || first.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return
    if (!ts.isIdentifier(first.left) || !ts.isCallExpression(first.right)) return
    const owner = ts.findAncestor(branch, ts.isFunctionLike)
    if (!owner) return
    const name = first.left.text
    const reads: ts.Identifier[] = []
    let declaration: ts.VariableDeclaration | undefined
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (ts.isIdentifier(node) && node.text === name && node !== first.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (
            declaration ||
            !isInside(parent, branch.thenStatement) ||
            (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
            parent.type ||
            ts.getJSDocType(parent) ||
            !parent.initializer ||
            !ts.isFunctionExpression(parent.initializer)
          )
            return true
          declaration = parent
        } else if (isInside(node, branch.thenStatement)) {
          if ('name' in parent && parent.name === node) return true
        } else if (
          isInside(node, statement) &&
          !isInside(node, first) &&
          ts.isPropertyAccessExpression(parent) &&
          parent.expression === node
        ) {
          reads.push(node)
        } else return true
      }
      return ts.forEachChild(node, observes) === true
    }
    if (observes(owner) || !declaration || reads.length === 0) return
    const position = statement.getStart(file)
    if (edits.some((edit) => edit.start < statement.end && edit.end > position)) return
    const fresh = freshName(name)
    edits.push({ start: position, end: position, text: `const ${fresh} = ${first.right.getText(file)}; ` })
    edits.push({ start: first.getStart(file), end: first.end, text: fresh })
    for (const read of reads) edits.push({ start: read.getStart(file), end: read.end, text: fresh })
  }
  const returns: ts.ReturnStatement[] = []
  const splitMemberTraversal = (loop: ts.ForStatement): void => {
    const store = loop.initializer
    if (!store || !ts.isBinaryExpression(store) || store.operatorToken.kind !== ts.SyntaxKind.EqualsToken || !ts.isIdentifier(store.left))
      return
    const name = store.left.text
    const labeled = ts.isLabeledStatement(loop.parent) ? loop.parent : null
    const tail = labeled && ts.isIfStatement(labeled.parent) && labeled.parent.elseStatement === labeled ? labeled.parent : null
    const outerBody = tail && ts.isBlock(tail.parent) && tail.parent.statements.at(-1) === tail ? tail.parent : null
    const outer = outerBody && ts.isForStatement(outerBody.parent) && outerBody.parent.statement === outerBody ? outerBody.parent : null
    const nestedTail = outer && ts.isIdentifier(store.right) && store.right.text !== name && ts.isBlock(loop.statement)
    if (!nestedTail && (!ts.isPropertyAccessExpression(store.right) || !ts.isBlock(loop.statement))) {
      // A bare incoming cursor and expression body are enough when every
      // loop test advances the same binding through its own named member.
      const condition = loop.condition && unwrapParentheses(loop.condition)
      if (
        !ts.isIdentifier(store.right) ||
        store.right.text === name ||
        !ts.isExpressionStatement(loop.statement) ||
        loop.incrementor ||
        !condition ||
        !ts.isBinaryExpression(condition) ||
        condition.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        !ts.isIdentifier(condition.left) ||
        condition.left.text !== name ||
        !ts.isPropertyAccessExpression(condition.right) ||
        ts.isPropertyAccessChain(condition.right) ||
        !ts.isIdentifier(condition.right.expression) ||
        condition.right.expression.text !== name
      )
        return
    }
    const owner = ts.findAncestor(loop.parent, ts.isFunctionLike)
    if (
      !owner ||
      (!nestedTail && ts.findAncestor(loop.parent, (parent) => (parent === owner ? 'quit' : ts.isIterationStatement(parent, false))))
    )
      return
    let declaration: ts.VariableDeclaration | undefined
    const uses: ts.Identifier[] = []
    let hasMemberRead = false
    const open = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (ts.isIdentifier(node) && node.text === name && node !== store.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (declaration || (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0 || !parent.initializer) return true
          declaration = parent
        } else {
          if (('name' in parent && parent.name === node) || ts.isBreakStatement(parent) || ts.isContinueStatement(parent)) return true
          if (isInside(node, store.right) || node.getStart(file) >= loop.end) return true
          if (isInside(node, loop)) {
            uses.push(node)
            if (ts.isPropertyAccessExpression(parent) && parent.expression === node) hasMemberRead = true
          }
        }
      }
      return ts.forEachChild(node, open) === true
    }
    if (open(owner) || !declaration || declaration.end > store.pos || claimed.has(declaration)) return
    if (nestedTail) {
      // On both exit and reentry, the original value has no observer. The
      // enclosing traversal creates it again before any use on reentry.
      if (!outerBody || declaration.parent.parent !== outerBody.statements[0] || !uses.length) return
    } else if (!hasMemberRead) return
    // Another lifetime may already have renamed an independent binding
    // in the loop. The traversal only replaces these identifier tokens.
    if ([store.left, ...uses].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    claimed.add(declaration)
    const fresh = freshName(name)
    edits.push({ start: store.left.getStart(file), end: store.left.end, text: `let ${fresh}` })
    for (const use of uses) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const enumerations: ts.ForInStatement[] = []
  const loopGuards: ts.IfStatement[] = []
  const splitGuardedCollectionResult = (guard: ts.IfStatement): void => {
    const branch = guard.thenStatement
    if (!ts.isExpressionStatement(branch)) return
    const wrapped = ts.isParenthesizedExpression(branch.expression)
    const tuple = wrapped ? branch.expression.expression : branch.expression
    if (!ts.isBinaryExpression(tuple) || tuple.operatorToken.kind !== ts.SyntaxKind.CommaToken) return
    const first = unwrapParentheses(tuple.left)
    const rest = unwrapParentheses(tuple.right)
    if (
      !ts.isBinaryExpression(first) ||
      first.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(first.left) ||
      !ts.isCallExpression(first.right) ||
      !ts.isBinaryExpression(rest) ||
      rest.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken
    )
      return
    const condition = unwrapParentheses(rest.left)
    if (
      !ts.isBinaryExpression(condition) ||
      (condition.operatorToken.kind !== ts.SyntaxKind.LessThanToken && condition.operatorToken.kind !== ts.SyntaxKind.GreaterThanToken)
    )
      return
    const firstIsZero = ts.isNumericLiteral(condition.left) && condition.left.text === '0'
    const secondIsZero = ts.isNumericLiteral(condition.right) && condition.right.text === '0'
    const length = unwrapParentheses(firstIsZero ? condition.right : condition.left)
    const name = first.left.text
    if (
      (!firstIsZero && !secondIsZero) ||
      !ts.isPropertyAccessExpression(length) ||
      length.name.text !== 'length' ||
      !ts.isIdentifier(length.expression) ||
      length.expression.text !== name
    )
      return

    const owner = ts.findAncestor(guard.parent, ts.isFunctionLike)
    if (
      !owner ||
      ts.findAncestor(guard.parent, (parent) =>
        parent === owner ? 'quit' : ts.isTryStatement(parent) || ts.isIterationStatement(parent, false)
      )
    )
      return
    const substitutions: ts.Identifier[] = []
    let local: ts.VariableDeclaration | undefined
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (ts.isIdentifier(node) && node.text === name && node !== first.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (
            local ||
            !ts.isVariableDeclarationList(parent.parent) ||
            (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
            parent.type ||
            ts.getJSDocType(parent) ||
            parent.getStart(file) >= guard.getStart(file)
          )
            return true
          local = parent
        } else if (('name' in parent && parent.name === node) || ts.isBreakStatement(parent) || ts.isContinueStatement(parent)) {
          return true
        } else if (node.getStart(file) >= first.end) {
          if (!isInside(node, rest) || (node !== length.expression && !(ts.isPropertyAssignment(parent) && parent.initializer === node)))
            return true
          substitutions.push(node)
        }
      }
      return ts.forEachChild(node, observes) === true
    }
    const start = branch.getStart(file)
    const end = tuple.operatorToken.end
    if (
      observes(owner) ||
      !local ||
      substitutions.length < 2 ||
      edits.some(
        (edit) =>
          (edit.start < end && edit.end > start) || substitutions.some((use) => edit.start < use.end && edit.end > use.getStart(file))
      )
    )
      return
    const fresh = freshName(name)
    edits.push({ start, end, text: `{ const ${fresh} = ${first.right.getText(file)}; (` })
    for (const use of substitutions) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
    if (!wrapped && branch.expression.end < branch.end) edits.push({ start: branch.expression.end, end: branch.expression.end, text: ')' })
    edits.push({ start: branch.end, end: branch.end, text: !wrapped && branch.expression.end === branch.end ? ') }' : ' }' })
  }
  const splitTerminalGuardedPayload = (guard: ts.IfStatement): void => {
    const branch = guard.thenStatement
    const block = guard.parent
    if (!ts.isExpressionStatement(branch) || !ts.isBlock(block) || block.statements.at(-1) !== guard || !ts.isFunctionLike(block.parent))
      return
    const owner = block.parent
    if (!ts.isExternalModule(file) && !hasStrictDirective(file.statements, file) && !hasStrictDirective(block.statements, file)) return
    const expression = branch.expression
    if (!ts.isBinaryExpression(expression) || expression.operatorToken.kind !== ts.SyntaxKind.CommaToken) return
    let comma = expression
    let first = comma.left
    while (ts.isBinaryExpression(first) && first.operatorToken.kind === ts.SyntaxKind.CommaToken) {
      comma = first
      first = first.left
    }
    const store = unwrapParentheses(first)
    if (
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      !ts.isPropertyAccessExpression(store.right) ||
      ts.isPropertyAccessChain(store.right) ||
      !ts.isIdentifier(store.right.expression)
    )
      return
    const name = store.left.text
    const payload = store.right
    const source = payload.expression.getText(file)
    const select = (value: ts.Expression): boolean => {
      const test = unwrapParentheses(value)
      if (!ts.isBinaryExpression(test)) return false
      if (test.operatorToken.kind === ts.SyntaxKind.BarBarToken) return select(test.left) && select(test.right)
      if (test.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken) return false
      const matches = (left: ts.Expression, right: ts.Expression) =>
        ts.isIdentifier(left) && left.text === name && ts.isNumericLiteral(right)
      return matches(test.left, test.right) || matches(test.right, test.left)
    }
    if (!select(guard.expression)) return
    const declarationStatement = block.statements
      .filter(ts.isVariableStatement)
      .flatMap((statement) => [...statement.declarationList.declarations])
      .find((declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === name)
    const discriminator = declarationStatement?.initializer
    if (
      !declarationStatement ||
      (declarationStatement.parent.flags & ts.NodeFlags.Const) !== 0 ||
      declarationStatement.type ||
      ts.getJSDocType(declarationStatement) ||
      !discriminator ||
      !ts.isPropertyAccessExpression(discriminator) ||
      ts.isPropertyAccessChain(discriminator) ||
      !ts.isIdentifier(discriminator.expression) ||
      discriminator.expression.text !== source ||
      discriminator.name.text === payload.name.text
    )
      return
    const reads: ts.Identifier[] = []
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== declarationStatement.name && node !== store.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner || ('name' in parent && parent.name === node)) return true
        if (isInside(node, branch)) {
          if (node.getStart(file) < store.end || !ts.isCallExpression(parent) || !parent.arguments.includes(node)) return true
          reads.push(node)
        }
      }
      return ts.forEachChild(node, observes) === true
    }
    if (observes(owner) || reads.length === 0) return
    const start = branch.getStart(file)
    const end = comma.operatorToken.end
    if (
      edits.some(
        (edit) => (edit.start < end && edit.end > start) || reads.some((read) => edit.start < read.end && edit.end > read.getStart(file))
      )
    )
      return
    const fresh = freshName(name)
    edits.push({ start, end, text: `{ const ${fresh} = ${payload.getText(file)}; ` })
    for (const read of reads) edits.push({ start: read.getStart(file), end: read.end, text: fresh })
    edits.push({ start: branch.end, end: branch.end, text: ' }' })
  }
  const splitLeadingGuardCursor = (guard: ts.IfStatement): void => {
    if (guard.elseStatement) return
    const owner = ts.findAncestor(guard, ts.isFunctionLike)
    if (!owner || ts.findAncestor(guard.parent, (parent) => (parent === owner ? 'quit' : ts.isIterationStatement(parent, false)))) return
    const condition = unwrapParentheses(guard.expression)
    const isAssignment = (expression: ts.Expression): expression is ts.BinaryExpression & { left: ts.Identifier } =>
      ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(expression.left)
    if (!isAssignment(condition)) return
    const nested = unwrapParentheses(condition.right)
    const store = isAssignment(nested) ? nested : condition
    if (!ts.isIdentifier(store.right) && !ts.isPropertyAccessExpression(store.right) && !ts.isCallExpression(store.right)) return
    const name = store.left.text
    if (store !== condition && condition.left.text === name) return
    const body = guard.thenStatement
    const overwritten = independentStoreBefore(name, owner, guard.end, true)
    const uses: ts.Identifier[] = []
    let declaration: ts.VariableDeclaration | undefined
    let callActual = false
    let laterWrite = false
    let localResult = store === condition
    const open = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (
        store !== condition &&
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === condition.left.text &&
        ts.findAncestor(node, ts.isFunctionLike) === owner &&
        ((node.parent.flags & ts.NodeFlags.BlockScoped) === 0 ||
          (ts.isVariableStatement(node.parent.parent) && isInside(guard, node.parent.parent.parent)))
      )
        localResult = true
      if (ts.isIdentifier(node) && node.text === name && node !== store.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (declaration || parent.type || ts.getJSDocType(parent) || (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0) return true
          declaration = parent
        } else {
          if (('name' in parent && parent.name === node) || ts.isBreakStatement(parent) || ts.isContinueStatement(parent)) return true
          if (isInside(node, body)) {
            uses.push(node)
            callActual ||= ts.isCallExpression(parent) && parent.arguments.some((argument) => argument === node)
          } else if (node.getStart(file) >= guard.end) {
            if (!overwritten(node)) return true
            laterWrite ||= plainStoreTo(node) !== null
          }
        }
      }
      return ts.forEachChild(node, open) === true
    }
    if (open(owner) || !declaration || declaration.end > guard.getStart(file) || !callActual || !laterWrite || !localResult) return
    const start = guard.getStart(file)
    const rhsStart = store.right.getStart(file)
    const bodyStart = body.getStart(file)
    const rewritten = [
      { start, end: rhsStart },
      { start: store.right.end, end: bodyStart },
      ...uses.map((node) => ({ start: node.getStart(file), end: node.end }))
    ]
    if (rewritten.some((part) => edits.some((edit) => edit.start < part.end && edit.end > part.start))) return
    const fresh = freshName(name)
    const test = store === condition ? fresh : `${condition.left.getText(file)} = ${fresh}`
    // Keep RHS evaluation inside the original control-flow region, before
    // the outer assignment and before the truthiness check.
    edits.push(
      { start, end: rhsStart, text: `{ let ${fresh} = (` },
      { start: store.right.end, end: bodyStart, text: `); if (${test}) ` },
      { start: guard.end, end: guard.end, text: ' }' }
    )
    for (const use of uses) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitGuardedComputedParameterChoice = (guard: ts.IfStatement): void => {
    const body = guard.parent
    if (guard.elseStatement || !ts.isBlock(body) || !ts.isFunctionLike(body.parent)) return
    const owner = body.parent
    if (!ts.isExternalModule(file) && !hasStrictDirective(file.statements, file) && !hasStrictDirective(body.statements, file)) return
    const store = unwrapParentheses(guard.expression)
    if (!ts.isBinaryExpression(store) || store.operatorToken.kind !== ts.SyntaxKind.EqualsToken || !ts.isIdentifier(store.left)) return
    const name = store.left.text
    const parameter = owner.parameters.find((candidate) => ts.isIdentifier(candidate.name) && candidate.name.text === name)
    if (!parameter || parameter.type || parameter.initializer || parameter.dotDotDotToken || ts.getJSDocType(parameter)) return
    const choice = unwrapParentheses(store.right)
    if (!ts.isBinaryExpression(choice) || choice.operatorToken.kind !== ts.SyntaxKind.BarBarToken) return
    const readsIncoming = (expression: ts.Expression): boolean => {
      const read = unwrapParentheses(expression)
      return (
        ts.isElementAccessExpression(read) &&
        !ts.isElementAccessChain(read) &&
        ts.isIdentifier(read.expression) &&
        read.expression.text === name
      )
    }
    if (!readsIncoming(choice.left) || !readsIncoming(choice.right)) return
    const uses: ts.Identifier[] = []
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== parameter.name && node !== store.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner || ('name' in parent && parent.name === node)) return true
        if (isInside(node, guard.thenStatement)) {
          if (!ts.isReturnStatement(parent) && !(ts.isPropertyAccessExpression(parent) && parent.expression === node)) return true
          uses.push(node)
        } else if (node.getStart(file) >= store.end) return true
      }
      return ts.forEachChild(node, observes) === true
    }
    if (observes(owner) || uses.length === 0) return
    const start = guard.getStart(file)
    const condition = guard.expression
    const editsNeeded = [condition, ...uses]
    if (edits.some((edit) => edit.end > start && editsNeeded.some((part) => edit.start < part.end && edit.end > part.getStart(file))))
      return
    const fresh = freshName(name)
    edits.push({ start, end: start, text: `const ${fresh} = ${store.right.getText(file)}; ` })
    edits.push({ start: condition.getStart(file), end: condition.end, text: fresh })
    for (const use of uses) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitGuardedIterationReceiver = (guard: ts.IfStatement): void => {
    const body = guard.thenStatement
    const store = unwrapParentheses(guard.expression)
    if (
      guard.elseStatement ||
      !ts.isForStatement(body) ||
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      !ts.isCallExpression(unwrapParentheses(store.right))
    )
      return
    const owner = ts.findAncestor(guard, (node) => ts.isFunctionLike(node) || ts.isClassLike(node))
    if (!owner || !ts.isFunctionLike(owner)) return
    if (ts.findAncestor(guard, (node) => (node === owner ? 'quit' : ts.isIterationStatement(node, false) || ts.isTryStatement(node))))
      return
    const target = store.left
    const name = target.text
    const overwritten = independentStoreBefore(name, owner, guard.end, true)
    const endedCases: ts.CaseOrDefaultClause[] = []
    for (let ancestor = guard.parent; ancestor !== owner; ancestor = ancestor.parent) {
      if (!ts.isCaseClause(ancestor) && !ts.isDefaultClause(ancestor)) continue
      const last = ancestor.statements.at(-1)
      if (last && (ts.isReturnStatement(last) || ts.isThrowStatement(last) || ts.isBreakStatement(last))) endedCases.push(ancestor)
    }
    let declaration: ts.VariableDeclaration | undefined
    const uses: ts.Identifier[] = []
    const opens = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== target) {
        const use = node.parent
        if (ts.isPropertyAccessExpression(use) && use.name === node) return false
        if (ts.findAncestor(use, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner) return true
        if (ts.isVariableDeclaration(use) && use.name === node) {
          if (
            declaration ||
            use.type ||
            ts.getJSDocType(use) ||
            (use.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
            !ts.isVariableDeclarationList(use.parent)
          )
            return true
          declaration = use
        } else if ('name' in use && use.name === node) return true
        else if (isInside(node, body)) {
          if ((!ts.isPropertyAccessExpression(use) && !ts.isElementAccessExpression(use)) || use.expression !== node) return true
          uses.push(node)
        } else if (
          node.getStart(file) >= guard.end &&
          !inSeparateBranch(guard, node, owner) &&
          !endedCases.some((arm) => isInside(node, arm.parent) && !isInside(node, arm)) &&
          !overwritten(node)
        )
          return true
      }
      return ts.forEachChild(node, opens) === true
    }
    const start = guard.getStart(file)
    const valueStart = store.right.getStart(file)
    const afterValue = store.right.end
    const loopStart = body.getStart(file)
    if (opens(owner) || !declaration || !uses.some((use) => ts.isElementAccessExpression(use.parent))) return
    const replaced = [
      { start, end: valueStart },
      { start: afterValue, end: loopStart },
      ...uses.map((node) => ({ start: node.getStart(file), end: node.end }))
    ]
    if (replaced.some((part) => edits.some((edit) => edit.start < part.end && edit.end > part.start))) return
    // The test observes the saved call result before any loop initialization.
    // Keep the entire loop and its exits in their original control context.
    const fresh = freshName(name)
    edits.push(
      { start, end: valueStart, text: `{ const ${fresh} = ` },
      { start: afterValue, end: loopStart, text: `; if (${fresh}) ` },
      { start: guard.end, end: guard.end, text: ' }' }
    )
    for (const use of uses) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitGuardedLoopSnapshot = (guard: ts.IfStatement): void => {
    const body = guard.thenStatement
    const guardedCall = ts.isTryStatement(body)
    if (guard.elseStatement || (!ts.isForStatement(body) && !guardedCall)) return
    const condition = unwrapParentheses(guard.expression)
    if (!ts.isBinaryExpression(condition) || condition.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return
    const sequence = unwrapParentheses(condition.right)
    if (!ts.isBinaryExpression(sequence) || sequence.operatorToken.kind !== ts.SyntaxKind.CommaToken) return
    const store = unwrapParentheses(sequence.left)
    const test = unwrapParentheses(sequence.right)
    if (
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      !ts.isPropertyAccessExpression(store.right) ||
      !ts.isBinaryExpression(test) ||
      test.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken
    )
      return
    const name = store.left.text
    const operand =
      test.left.kind === ts.SyntaxKind.NullKeyword ? test.right : test.right.kind === ts.SyntaxKind.NullKeyword ? test.left : null
    if (!operand || !ts.isIdentifier(operand) || operand.text !== name) return
    const owner = ts.findAncestor(guard, ts.isFunctionLike)
    if (!owner) return
    let outer: ts.IterationStatement | undefined
    for (let ancestor = guard.parent; ancestor !== owner; ancestor = ancestor.parent) {
      if (ts.isIterationStatement(ancestor, false)) outer = ancestor
    }
    const overwritten = independentStoreBefore(name, owner, guard.end)
    const uses: ts.Identifier[] = []
    let declaration: ts.VariableDeclaration | undefined
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (ts.isIdentifier(node) && node.text === name && node !== store.left && node !== operand) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (declaration || (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0 || !parent.initializer) return true
          declaration = parent
        } else {
          if (('name' in parent && parent.name === node) || ts.isBreakStatement(parent) || ts.isContinueStatement(parent)) return true
          if (isInside(node, body)) {
            const usesSnapshot = guardedCall
              ? isInside(node, body.tryBlock) && ts.isCallExpression(parent) && parent.expression === node
              : (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === node
            if (!usesSnapshot) return true
            uses.push(node)
          } else if (node.getStart(file) >= guard.end) {
            if (!overwritten(node)) return true
          } else if (outer && isInside(node, outer) && !plainStoreTo(node)) {
            // A subsequent iteration could otherwise read the old cell
            // before control returns to this guarded store.
            return true
          }
        }
      }
      return ts.forEachChild(node, observes) === true
    }
    if (
      observes(owner) ||
      !declaration ||
      declaration.type ||
      ts.getJSDocType(declaration) ||
      declaration.end > guard.getStart(file) ||
      uses.length === 0
    )
      return
    // Keep both original operands in place so their own binding edits still
    // apply. Only the guard syntax and the dominated snapshot uses are replaced.
    const guardStart = guard.getStart(file)
    const conditionStart = condition.left.getStart(file)
    const valueStart = store.right.getStart(file)
    const bodyStart = body.getStart(file)
    const replaced = [
      { start: guardStart, end: conditionStart },
      { start: condition.left.end, end: valueStart },
      { start: store.right.end, end: bodyStart },
      ...uses.map((use) => ({ start: use.getStart(file), end: use.end }))
    ]
    if (replaced.some((part) => edits.some((edit) => edit.start < part.end && edit.end > part.start))) return
    const fresh = freshName(name)
    edits.push(
      { start: guardStart, end: conditionStart, text: 'if (' },
      { start: condition.left.end, end: valueStart, text: `) { const ${fresh} = ` },
      { start: store.right.end, end: bodyStart, text: `; if (${fresh} !== null) ` }
    )
    for (const use of uses) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
    edits.push({ start: guard.end, end: guard.end, text: ' }' })
  }
  const splitTerminalParameterValue = (exit: ts.ThrowStatement | ts.ReturnStatement): void => {
    const block = exit.parent
    if (!ts.isBlock(block) || block.statements.at(-1) !== exit) return
    const result = ts.isReturnStatement(exit) && exit.expression ? unwrapParentheses(exit.expression) : null
    const returned = result && ts.isIdentifier(result) ? result : null
    if (ts.isReturnStatement(exit) && returned === null) return
    const store = (() => {
      for (let index = block.statements.length - 2; index >= 0; index--) {
        const previous = block.statements[index]!
        if (!ts.isExpressionStatement(previous)) return null
        const expression = unwrapParentheses(previous.expression)
        if (returned && ts.isCallExpression(expression)) continue
        if (
          !ts.isBinaryExpression(expression) ||
          expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
          !ts.isIdentifier(expression.left)
        )
          return null
        const payload = unwrapParentheses(expression.right)
        const supported = returned
          ? returned.text === expression.left.text && ts.isCallExpression(payload)
          : ts.isBinaryExpression(payload) && payload.operatorToken.kind === ts.SyntaxKind.BarBarToken
        return supported ? { target: expression.left, end: expression.end } : null
      }
      return null
    })()
    if (!store) return
    const name = store.target.text
    const owner = ts.findAncestor(block, ts.isFunctionLike)
    if (!owner || !('body' in owner) || !owner.body || !ts.isBlock(owner.body) || owner.body === block) return
    if (!ts.isExternalModule(file) && !hasStrictDirective(file.statements, file) && !hasStrictDirective(owner.body.statements, file)) return
    if (ts.findAncestor(block, (scope) => (scope === owner ? 'quit' : ts.isTryStatement(scope)))) return
    const parameter = owner.parameters.find((candidate) => ts.isIdentifier(candidate.name) && candidate.name.text === name)
    if (
      !parameter ||
      parameter.type ||
      parameter.dotDotDotToken ||
      ts.getJSDocType(parameter) ||
      ts.getJSDocParameterTags(parameter).length
    )
      return
    const payloadReads: ts.Identifier[] = []
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== parameter.name && node !== store.target) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner || ('name' in parent && parent.name === node)) return true
        if (isInside(node, exit)) {
          if (node !== returned && (!ts.isCallExpression(parent) || !parent.arguments.includes(node))) return true
          payloadReads.push(node)
        } else if (node.getStart(file) >= store.end && isInside(node, block)) return true
      }
      return ts.forEachChild(node, observes) === true
    }
    if (observes(owner) || !payloadReads.length) return
    if ([store.target, ...payloadReads].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    // Keep the new value and intervening effects in source order. The
    // closed input binding is unread across the rest of this terminal path.
    const fresh = freshName(name)
    edits.push({ start: store.target.getStart(file), end: store.target.end, text: `const ${fresh}` })
    for (const use of payloadReads) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitTerminatingLoopArm = (guard: ts.IfStatement): void => {
    const arm = guard.thenStatement
    const body = guard.parent
    if (!ts.isBlock(arm) || !ts.isBlock(body)) return
    const loop = body.parent
    if (!ts.isForStatement(loop) || loop.statement !== body) return
    const first = arm.statements[0]
    const last = arm.statements.at(-1)
    if (
      !first ||
      !last ||
      !ts.isExpressionStatement(first) ||
      !ts.isBinaryExpression(first.expression) ||
      (!ts.isReturnStatement(last) && !ts.isThrowStatement(last))
    )
      return
    const store = first.expression
    if (
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      !ts.isPropertyAccessExpression(store.right)
    )
      return
    const name = store.left.text
    const declarations = loop.initializer
    if (!declarations || !ts.isVariableDeclarationList(declarations) || (declarations.flags & ts.NodeFlags.BlockScoped) !== 0) return
    const declaration = declarations.declarations.find((one) => ts.isIdentifier(one.name) && one.name.text === name)
    if (
      !declaration?.initializer ||
      !ts.isPropertyAccessExpression(declaration.initializer) ||
      declaration.type ||
      ts.getJSDocType(declaration) ||
      !arm.statements.every(cannotBypassExit)
    )
      return
    const owner = ts.findAncestor(guard, ts.isFunctionLike)
    if (!owner || ts.findAncestor(arm, (node) => (node === owner ? 'quit' : ts.isTryStatement(node)))) return
    const uses: ts.Identifier[] = []
    let readsMember = false
    const scopeIsOpen = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (ts.isIdentifier(node) && node.text === name && node !== declaration.name && node !== store.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner || ('name' in parent && parent.name === node)) return true
        if (isInside(node, arm) && !isInside(node, store.right)) {
          uses.push(node)
          readsMember ||= (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === node
        }
      }
      return ts.forEachChild(node, scopeIsOpen) === true
    }
    if (scopeIsOpen(owner) || !readsMember) return
    if ([store.left, ...uses].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    const fresh = freshName(name)
    edits.push({ start: store.left.getStart(file), end: store.left.end, text: `let ${fresh}` })
    for (const use of uses) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitLoopBodyArmSnapshot = (guard: ts.IfStatement): void => {
    const body = guard.parent
    const arm = guard.thenStatement
    if (!ts.isBlock(body) || !ts.isForStatement(body.parent) || body.parent.statement !== body || !ts.isBlock(arm) || !guard.elseStatement)
      return
    const prior = body.statements[body.statements.indexOf(guard) - 1]
    const first = arm.statements[0]
    if (!prior || !ts.isVariableStatement(prior) || !first || !ts.isExpressionStatement(first)) return
    const list = prior.declarationList
    const [declaration] = list.declarations
    const store = unwrapParentheses(first.expression)
    if (
      list.declarations.length !== 1 ||
      (list.flags & ts.NodeFlags.BlockScoped) !== 0 ||
      !declaration ||
      !ts.isIdentifier(declaration.name) ||
      !declaration.initializer ||
      !ts.isCallExpression(unwrapParentheses(declaration.initializer)) ||
      declaration.type ||
      ts.getJSDocType(declaration) ||
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      store.left.text !== declaration.name.text ||
      !ts.isPropertyAccessExpression(store.right)
    )
      return
    const name = declaration.name.text
    const condition = unwrapParentheses(guard.expression)
    if (!ts.isBinaryExpression(condition) || condition.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken) return
    const compared =
      condition.left.kind === ts.SyntaxKind.NullKeyword
        ? condition.right
        : condition.right.kind === ts.SyntaxKind.NullKeyword
          ? condition.left
          : null
    if (!compared || !ts.isIdentifier(compared) || compared.text !== name) return
    const owner = ts.findAncestor(guard, ts.isFunctionLike)
    if (!owner) return
    const uses: ts.Identifier[] = []
    let readsMember = false
    const open = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== declaration.name && node !== store.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner || ('name' in parent && parent.name === node)) return true
        // The opposite arm still reads the original call result. No read
        // after the join may observe the value this branch used to store.
        if (node === compared || isInside(node, guard.elseStatement!)) return false
        if (!isInside(node, arm) || node.getStart(file) < first.end) return true
        const readsReceiver = (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === node
        const readsArgument =
          (ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.arguments?.some((argument) => argument === node)
        if (!readsReceiver && !readsArgument) return true
        readsMember ||= readsReceiver
        uses.push(node)
      }
      return ts.forEachChild(node, open) === true
    }
    if (open(owner) || !readsMember) return
    if ([store.left, ...uses].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    const fresh = freshName(name)
    edits.push({ start: store.left.getStart(file), end: store.left.end, text: `const ${fresh}` })
    for (const use of uses) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitTerminatingTraversalCursor = (loop: ts.ForStatement): void => {
    const store = loop.initializer
    if (
      !store ||
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      !ts.isCallExpression(store.right)
    )
      return
    const name = store.left.text
    if (!store.right.arguments.some((argument) => ts.isIdentifier(argument) && argument.text === name)) return
    const owner = ts.findAncestor(loop, ts.isFunctionLike)
    if (!owner || !('body' in owner) || !owner.body || !ts.isBlock(owner.body)) return
    if (!ts.isExternalModule(file) && !hasStrictDirective(file.statements, file) && !hasStrictDirective(owner.body.statements, file)) return
    const parameter = owner.parameters.find((candidate) => ts.isIdentifier(candidate.name) && candidate.name.text === name)
    if (!parameter || parameter.type || ts.getJSDocType(parameter) || parameter.dotDotDotToken) return
    const arm = ts.findAncestor(
      loop.parent,
      (scope): scope is ts.Block =>
        ts.isBlock(scope) &&
        ts.isIfStatement(scope.parent) &&
        scope.parent.thenStatement === scope &&
        ts.isBlock(scope.parent.parent) &&
        ts.isForStatement(scope.parent.parent.parent)
    )
    if (!arm || !isInside(arm, owner) || ts.findAncestor(loop, (node) => (node === owner ? 'quit' : ts.isTryStatement(node)))) return
    const exit = arm.statements.at(-1)
    if (!exit || (!ts.isReturnStatement(exit) && !ts.isThrowStatement(exit)) || !arm.statements.every(cannotBypassExit)) return
    // Keep this nomination to a second traversal inside the terminating
    // arm of a member traversal. The latter's two tail stores identify the
    // original lifetime that must keep its native carrier.
    const outer = arm.parent.parent
    if (!ts.isBlock(outer)) return
    const [advance, step] = outer.statements.slice(-2)
    const assignment = (statement: ts.Statement | undefined) =>
      statement &&
      ts.isExpressionStatement(statement) &&
      ts.isBinaryExpression(statement.expression) &&
      statement.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken
        ? statement.expression
        : null
    const cursor = assignment(advance)
    const next = assignment(step)
    if (
      !cursor ||
      !next ||
      !ts.isIdentifier(cursor.left) ||
      cursor.left.text !== name ||
      !ts.isIdentifier(cursor.right) ||
      !ts.isIdentifier(next.left) ||
      next.left.text !== cursor.right.text ||
      !ts.isPropertyAccessExpression(next.right) ||
      !ts.isIdentifier(next.right.expression) ||
      next.right.expression.text !== name
    )
      return
    const uses: ts.Identifier[] = []
    const open = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== parameter.name && node !== store.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner || ('name' in parent && parent.name === node)) return true
        if (isInside(node, loop) && !isInside(node, store.right)) uses.push(node)
        else if (isInside(node, arm) && node.getStart(file) >= loop.end) return true
      }
      return ts.forEachChild(node, open) === true
    }
    if (open(owner) || !uses.length) return
    if ([store.left, ...uses].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    const fresh = freshName(name)
    edits.push({ start: store.left.getStart(file), end: store.left.end, text: `let ${fresh}` })
    for (const use of uses) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const switches: ts.SwitchStatement[] = []
  const memberLoops: ts.ForStatement[] = []
  const splitConditionalParameterSnapshot = (statement: ts.ExpressionStatement): void => {
    const branch = statement.parent
    const expression = unwrapParentheses(statement.expression)
    if (
      !ts.isIfStatement(branch) ||
      (branch.thenStatement !== statement && branch.elseStatement !== statement) ||
      !ts.isBinaryExpression(expression) ||
      expression.operatorToken.kind !== ts.SyntaxKind.CommaToken
    )
      return
    const store = unwrapParentheses(expression.left)
    if (
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      !ts.isPropertyAccessExpression(store.right) ||
      ts.isPropertyAccessChain(store.right) ||
      !ts.isIdentifier(store.right.expression) ||
      store.right.expression.text === store.left.text
    )
      return
    const name = store.left.text
    const owner = ts.findAncestor(branch, ts.isFunctionLike)
    if (
      !owner ||
      !('body' in owner) ||
      !owner.body ||
      !ts.isBlock(owner.body) ||
      (!ts.isExternalModule(file) && !hasStrictDirective(file.statements, file) && !hasStrictDirective(owner.body.statements, file)) ||
      !owner.parameters.some(
        (parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === name && !parameter.type && !parameter.dotDotDotToken
      ) ||
      ts.findAncestor(branch.parent, (scope) => (scope === owner ? 'quit' : ts.isIterationStatement(scope, false)))
    )
      return
    const uses: ts.Identifier[] = []
    let hasOwnerRead = false
    const isOpen = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== store.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (
          ts.findAncestor(node, ts.isFunctionLike) !== owner ||
          ('name' in parent && parent.name === node) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          return true
        if (isInside(node, expression.right)) {
          if (
            ts.isBinaryExpression(parent) &&
            parent.left === node &&
            parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
            parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment
          )
            return true
          if (ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) return true
          uses.push(node)
          hasOwnerRead ||= ts.isPropertyAccessExpression(parent) && parent.expression === node
        } else if (node.getStart(file) >= statement.end) return true
      }
      return ts.forEachChild(node, isOpen) === true
    }
    if (isOpen(owner.body) || !hasOwnerRead || edits.some(({ start, end }) => start < statement.end && end > statement.getStart(file)))
      return
    const snapshot = freshName(name)
    const start = expression.right.getStart(file)
    let suffix = expression.right.getText(file)
    for (const use of uses.sort((a, b) => b.getStart(file) - a.getStart(file))) {
      suffix = suffix.slice(0, use.getStart(file) - start) + snapshot + suffix.slice(use.end - start)
    }
    // The branch still evaluates one Get at the original point. Later
    // member reads use its result without widening the incoming parameter.
    edits.push({
      start: statement.getStart(file),
      end: statement.end,
      text: `{ const ${snapshot} = ${store.right.getText(file)}; ${suffix}; }`
    })
  }
  const splitLoopCallResult = (loop: ts.ForStatement): void => {
    const reset = loop.initializer
    const block = loop.parent
    if (
      !reset ||
      !ts.isBinaryExpression(reset) ||
      reset.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(reset.left) ||
      !ts.isBlock(block) ||
      !ts.isFunctionLike(block.parent)
    )
      return
    const call = unwrapParentheses(reset.right)
    const name = reset.left.text
    if (
      !ts.isCallExpression(call) ||
      ts.isCallChain(call) ||
      !ts.isIdentifier(call.expression) ||
      call.arguments.length !== 1 ||
      !ts.isIdentifier(call.arguments[0]!) ||
      call.arguments[0]!.text !== name
    )
      return
    const owner = block.parent
    let declaration: ts.VariableDeclaration | undefined
    let observedBefore = false
    const uses: ts.Identifier[] = []
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== reset.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (
            declaration ||
            parent.type ||
            ts.getJSDocType(parent) ||
            !parent.initializer ||
            (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
            node.getStart(file) >= loop.getStart(file)
          )
            return true
          declaration = parent
        } else if ('name' in parent && parent.name === node) return true
        else if (node.getStart(file) >= reset.end) {
          const member = (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === node
          const argument = ts.isCallExpression(parent) && parent.arguments.some((operand) => operand === node)
          if (!member && !argument) return true
          uses.push(node)
        } else if (!isInside(node, reset) && ts.isPropertyAccessExpression(parent) && parent.expression === node) observedBefore = true
      }
      return ts.forEachChild(node, observes) === true
    }
    if (observes(owner) || !declaration || !observedBefore || !uses.some((use) => ts.isPropertyAccessExpression(use.parent))) return
    const position = loop.getStart(file)
    if (
      edits.some((edit) => edit.start <= position && edit.end >= position) ||
      [reset, ...uses].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))
    )
      return
    const fresh = freshName(name)
    // The initializer sees the old cursor. The loop condition, iterations
    // and following statements see the result of that one evaluation.
    edits.push({ start: position, end: position, text: `const ${fresh} = ${reset.right.getText(file)}; ` })
    edits.push({ start: reset.getStart(file), end: reset.end, text: '' })
    for (const use of uses) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitNumericLoopParameter = (loop: ts.ForStatement): void => {
    const reset = loop.initializer
    const increment = loop.incrementor
    if (
      !reset ||
      !ts.isBinaryExpression(reset) ||
      reset.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(reset.left) ||
      !ts.isNumericLiteral(reset.right) ||
      !increment ||
      (!ts.isPrefixUnaryExpression(increment) && !ts.isPostfixUnaryExpression(increment)) ||
      increment.operator !== ts.SyntaxKind.PlusPlusToken ||
      !ts.isIdentifier(increment.operand) ||
      increment.operand.text !== reset.left.text
    )
      return
    const name = reset.left.text
    const owner = ts.findAncestor(loop, ts.isFunctionLike)
    if (
      !owner ||
      !('body' in owner) ||
      !owner.body ||
      !ts.isBlock(owner.body) ||
      (!ts.isExternalModule(file) && !hasStrictDirective(file.statements, file) && !hasStrictDirective(owner.body.statements, file)) ||
      !owner.parameters.some(
        (parameter) =>
          ts.isIdentifier(parameter.name) &&
          parameter.name.text === name &&
          !parameter.type &&
          !parameter.initializer &&
          !parameter.dotDotDotToken
      ) ||
      ts.findAncestor(loop.parent, (scope) => (scope === owner ? 'quit' : ts.isIterationStatement(scope, false)))
    )
      return
    let hasPriorOwnerRead = false
    const uses: ts.Identifier[] = []
    const isOpen = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (
          ts.findAncestor(node, ts.isFunctionLike) !== owner ||
          ('name' in parent && parent.name === node) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          return true
        if (isInside(node, loop)) uses.push(node)
        else if (node.getStart(file) >= loop.end) return true
        else hasPriorOwnerRead ||= ts.isPropertyAccessExpression(parent) && parent.expression === node
      }
      return ts.forEachChild(node, isOpen) === true
    }
    if (
      isOpen(owner.body) ||
      !hasPriorOwnerRead ||
      uses.some((use) => edits.some(({ start, end }) => start < use.end && end > use.getStart(file)))
    )
      return
    const counter = freshName(name)
    for (const use of uses) {
      edits.push({ start: use.getStart(file), end: use.end, text: use === reset.left ? `let ${counter}` : counter })
    }
  }
  const forwardLoopTailCopy = (loop: ts.ForStatement): void => {
    if (!loop.initializer || !ts.isVariableDeclarationList(loop.initializer) || !ts.isBlock(loop.statement) || !loop.condition) return
    const [declaration] = loop.initializer.declarations
    if (
      loop.initializer.declarations.length !== 1 ||
      !declaration ||
      !ts.isIdentifier(declaration.name) ||
      !declaration.initializer ||
      !ts.isPropertyAccessExpression(declaration.initializer) ||
      ts.isPropertyAccessChain(declaration.initializer) ||
      !ts.isIdentifier(declaration.initializer.expression) ||
      !ts.isIdentifier(loop.condition) ||
      loop.condition.text !== declaration.name.text
    )
      return
    const cursor = declaration.name.text
    const initial = declaration.initializer.expression.text
    const owner = ts.findAncestor(loop, ts.isFunctionLike)
    if (
      cursor === initial ||
      !owner ||
      !owner.parameters.some((parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === initial) ||
      ts.findAncestor(loop.parent, (scope) => (scope === owner ? 'quit' : ts.isWithStatement(scope)))
    )
      return
    const tail = loop.statement.statements.slice(-2)
    const assignment = (statement: ts.Statement | undefined): ts.BinaryExpression | null => {
      const value = statement && ts.isExpressionStatement(statement) ? unwrapParentheses(statement.expression) : null
      return value && ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.EqualsToken ? value : null
    }
    const copy = assignment(tail[0])
    const advance = assignment(tail[1])
    if (
      !copy ||
      !ts.isIdentifier(copy.left) ||
      copy.left.text !== initial ||
      !ts.isIdentifier(copy.right) ||
      copy.right.text !== cursor ||
      !advance ||
      !ts.isIdentifier(advance.left) ||
      advance.left.text !== cursor ||
      !ts.isPropertyAccessExpression(advance.right) ||
      ts.isPropertyAccessChain(advance.right) ||
      advance.right.name.text !== declaration.initializer.name.text ||
      !ts.isIdentifier(advance.right.expression) ||
      advance.right.expression.text !== initial
    )
      return
    const read = advance.right.expression
    if (edits.some(({ start, end }) => start < read.end && end > read.getStart(file))) return
    // Both names already hold exactly the same value after the adjacent
    // copy. Use the cursor's original carrier without changing the store or
    // evaluating its property ahead of the assignment.
    edits.push({ start: read.getStart(file), end: read.end, text: cursor })
  }
  const splitReturningCaseFieldSnapshot = (statement: ts.VariableStatement): void => {
    const block = statement.parent
    if (!ts.isBlock(block) || (statement.declarationList.flags & ts.NodeFlags.BlockScoped) !== 0) return
    const declaration = statement.declarationList.declarations[0]
    if (
      statement.declarationList.declarations.length !== 1 ||
      !declaration ||
      !ts.isIdentifier(declaration.name) ||
      declaration.type ||
      ts.getJSDocType(declaration) ||
      !declaration.initializer ||
      !ts.isPropertyAccessExpression(declaration.initializer)
    )
      return
    const region = ts.isLabeledStatement(block.parent) ? block.parent : block
    const arm = region.parent
    if (!ts.isCaseClause(arm) || !ts.isReturnStatement(arm.statements.at(-1)!)) return
    const name = declaration.name.text
    const owner = ts.findAncestor(arm, ts.isFunctionLike)
    if (!owner || owner.parameters.some((parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === name)) return
    const reads: ts.Identifier[] = []
    let independentWrite = false
    let firstCaseOverwrite = Number.POSITIVE_INFINITY
    const siblingReset = (use: ts.Identifier, clause: ts.CaseOrDefaultClause): boolean => {
      for (const statement of clause.statements) {
        if (!ts.isExpressionStatement(statement)) continue
        const store = unwrapParentheses(statement.expression)
        if (
          !ts.isBinaryExpression(store) ||
          store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
          !ts.isIdentifier(store.left) ||
          store.left.text !== name
        )
          continue
        independentWrite = true
        return use === store.left || use.getStart(file) >= statement.end
      }
      return false
    }
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== declaration.name) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (
          ts.findAncestor(parent, ts.isFunctionLike) !== owner ||
          ('name' in parent && parent.name === node) ||
          ts.isShorthandPropertyAssignment(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          return true
        const clause = enclosingSwitchClause(node, arm.parent)
        if (!clause) return true
        if (startsIndependentCommaRange(node, clause)) {
          const overwrite = plainStoreTo(node)
          if (overwrite) {
            if (clause === arm) {
              if (
                !isInside(node, block) ||
                ts.findAncestor(node, (scope) => (scope === block ? 'quit' : ts.isIterationStatement(scope, false)))
              )
                return true
              firstCaseOverwrite = Math.min(firstCaseOverwrite, overwrite.getStart(file))
            }
            independentWrite = true
          }
          return false
        }
        if (clause !== arm) return !siblingReset(node, clause)
        if (
          !isInside(node, block) ||
          node.getStart(file) < statement.end ||
          !ts.isPropertyAccessExpression(parent) ||
          parent.expression !== node
        )
          return true
        reads.push(node)
      }
      return ts.forEachChild(node, observes) === true
    }
    if (observes(owner) || reads.length === 0 || !independentWrite || reads.some((read) => read.getStart(file) >= firstCaseOverwrite))
      return
    if ([declaration.name, ...reads].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    const fresh = freshName(name)
    // Keep the hoisted cell for ranges that overwrite it before reading it.
    // Other reads in this returning case use the original evaluated snapshot.
    edits.push({ start: declaration.name.getStart(file), end: declaration.name.end, text: `${name}; const ${fresh}` })
    for (const use of reads) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitMemberSnapshotBeforeBranch = (statement: ts.ExpressionStatement): void => {
    const block = statement.parent
    const store = unwrapParentheses(statement.expression)
    if (
      !ts.isBlock(block) ||
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left)
    )
      return
    const previous = store.left
    const member = unwrapParentheses(store.right)
    if (
      !ts.isPropertyAccessExpression(member) ||
      ts.isPropertyAccessChain(member) ||
      !ts.isIdentifier(member.expression) ||
      member.expression.text !== previous.text
    )
      return
    const next = block.statements[block.statements.indexOf(statement) + 1]
    if (!next || !ts.isIfStatement(next)) return
    const owner = ts.findAncestor(block, ts.isFunctionLike)
    if (
      !owner ||
      owner.parameters.some(({ name }) => ts.isIdentifier(name) && name.text === previous.text) ||
      ts.findAncestor(block, (scope) => (scope === owner ? 'quit' : ts.isIterationStatement(scope, false)))
    )
      return
    const overwritten = independentStoreBefore(previous.text, owner, next.end)
    const reads: ts.Identifier[] = []
    let declaration: ts.VariableDeclaration | undefined
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === previous.text && node !== previous) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (
            declaration ||
            !parent.initializer ||
            parent.type ||
            ts.getJSDocType(parent) ||
            (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
            !isInside(parent, block) ||
            parent.end >= statement.getStart(file)
          )
            return true
          declaration = parent
        } else if (node.getStart(file) >= statement.end) {
          if (!isInside(node, next)) return !overwritten(node)
          if (
            (ts.isPropertyAccessExpression(parent) && parent.expression === node) ||
            (ts.isCallExpression(parent) && parent.arguments.includes(node))
          )
            reads.push(node)
          else return true
        }
      }
      return ts.forEachChild(node, observes) === true
    }
    if (
      observes(owner) ||
      !declaration ||
      !reads.length ||
      [previous, ...reads].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))
    )
      return
    // The branch can observe the loaded member. Every later use belongs to
    // a separately initialized lifetime of the original private binding.
    const saved = freshName(previous.text)
    edits.push({ start: previous.getStart(file), end: previous.end, text: `const ${saved}` })
    for (const use of reads) edits.push({ start: use.getStart(file), end: use.end, text: saved })
  }
  const splitSequentialBindingSnapshot = (statement: ts.ExpressionStatement): void => {
    const block = statement.parent
    const store = statement.expression
    if (
      !ts.isBlock(block) ||
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      !ts.isIdentifier(store.right) ||
      store.right.text === store.left.text
    )
      return
    const target = store.left
    const owner = ts.findAncestor(block, ts.isFunctionLike)
    if (
      !owner ||
      ts.findAncestor(block, (scope) => (scope === owner ? 'quit' : ts.isIterationStatement(scope, false))) ||
      owner.parameters.some(({ name }) => ts.isIdentifier(name) && name.text === target.text)
    )
      return
    const suffix = block.statements.slice(block.statements.indexOf(statement) + 1)
    const last = suffix.at(-1)
    const guarded = last && ts.isExpressionStatement(last) ? unwrapParentheses(last.expression) : null
    const call =
      guarded && ts.isBinaryExpression(guarded) && guarded.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
        ? unwrapParentheses(guarded.right)
        : null
    const terminalCall =
      call &&
      ts.isCallExpression(call) &&
      !ts.isCallChain(call) &&
      !call.arguments.some(ts.isSpreadElement) &&
      call.arguments.some((argument) => ts.isIdentifier(argument) && argument.text === target.text) &&
      suffix.every(ts.isExpressionStatement)
        ? call
        : null
    const isRead = (use: ts.Identifier): boolean => {
      const parent = use.parent
      if (terminalCall && parent === terminalCall && terminalCall.arguments.includes(use)) return true
      if (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) return parent.expression === use
      if (!ts.isBinaryExpression(parent)) return false
      const operator = parent.operatorToken.kind
      if (operator !== ts.SyntaxKind.EqualsEqualsEqualsToken && operator !== ts.SyntaxKind.ExclamationEqualsEqualsToken) return false
      const other = parent.left === use ? parent.right : parent.left
      return other.kind === ts.SyntaxKind.NullKeyword
    }
    let declaration: ts.VariableDeclaration | undefined
    let earlierRead = false
    const reads: ts.Identifier[] = []
    const obstructs = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === target.text && node !== target) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) return true
        if (terminalCall && ts.findAncestor(node, (scope) => (scope === owner ? 'quit' : ts.isClassLike(scope)))) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (
            declaration ||
            !parent.initializer ||
            parent.type ||
            ts.getJSDocType(parent) ||
            (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
            !ts.isVariableStatement(parent.parent.parent) ||
            (!terminalCall && parent.parent.parent.parent !== block) ||
            parent.end >= statement.getStart(file)
          )
            return true
          declaration = parent
        } else {
          if (node.getStart(file) >= statement.end) {
            if (!isRead(node) || !isInside(node, block)) return true
            reads.push(node)
          } else {
            if (terminalCall ? 'name' in parent && parent.name === node : !isRead(node) || !isInside(node, block)) return true
            earlierRead = true
          }
        }
      }
      return ts.forEachChild(node, obstructs) === true
    }
    if (
      obstructs(owner) ||
      !declaration ||
      !earlierRead ||
      !reads.some((read) => (terminalCall ? read.parent === terminalCall : ts.isElementAccessExpression(read.parent))) ||
      !reads.some((read) => ts.isBinaryExpression(read.parent)) ||
      [target, ...reads].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))
    )
      return
    // Every suffix read follows the assignment in this block and no other
    // activation can observe the old cell. Keep the RHS at the same statement.
    const snapshot = freshName(target.text)
    edits.push({ start: target.getStart(file), end: target.end, text: `const ${snapshot}` })
    for (const use of reads) edits.push({ start: use.getStart(file), end: use.end, text: snapshot })
  }
  const splitTerminalBooleanChoice = (statement: ts.ExpressionStatement): void => {
    const block = statement.parent
    const choice = unwrapParentheses(statement.expression)
    if (!ts.isBlock(block) || !ts.isFunctionLike(block.parent) || !ts.isConditionalExpression(choice)) return
    const owner = block.parent
    const finalStore = (input: ts.Expression) => {
      let value = unwrapParentheses(input)
      while (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.CommaToken) value = unwrapParentheses(value.right)
      return ts.isBinaryExpression(value) &&
        value.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(value.left) &&
        isBooleanInitializer(value.right)
        ? { target: value.left, right: value.right }
        : null
    }
    const then = finalStore(choice.whenTrue)
    const otherwise = finalStore(choice.whenFalse)
    if (!then || !otherwise || then.target.text !== otherwise.target.text) return
    const name = then.target.text
    const next = block.statements[block.statements.indexOf(statement) + 1]
    if (!next || !ts.isExpressionStatement(next)) return
    const guard = unwrapParentheses(next.expression)
    if (!ts.isBinaryExpression(guard) || guard.operatorToken.kind !== ts.SyntaxKind.BarBarToken) return
    const read = unwrapParentheses(guard.left)
    if (!ts.isIdentifier(read) || read.text !== name) return
    let declaration: ts.VariableDeclaration | undefined
    const obstructs = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== read && node !== then.target && node !== otherwise.target) {
        const use = node.parent
        if (ts.isPropertyAccessExpression(use) && use.name === node) return false
        if (ts.findAncestor(use, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner) return true
        if (ts.isVariableDeclaration(use) && use.name === node) {
          if (
            declaration ||
            !use.initializer ||
            use.type ||
            ts.getJSDocType(use) ||
            !ts.isVariableDeclarationList(use.parent) ||
            (use.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
            !ts.isVariableStatement(use.parent.parent) ||
            use.parent.parent.parent !== block ||
            use.end >= statement.getStart(file)
          )
            return true
          declaration = use
        } else if (node.getStart(file) >= statement.end || ('name' in use && use.name === node)) return true
      }
      return ts.forEachChild(node, obstructs) === true
    }
    const start = statement.getStart(file)
    if (obstructs(owner) || !declaration || edits.some((edit) => edit.start < next.end && edit.end >= start)) return
    // Both arms produce their new Boolean after all preceding reads and
    // effects. An abrupt arm still bypasses the following guard.
    const snapshot = freshName(name)
    edits.push(
      { start, end: start, text: `const ${snapshot} = ` },
      { start: then.target.getStart(file), end: then.right.getStart(file), text: '' },
      { start: otherwise.target.getStart(file), end: otherwise.right.getStart(file), text: '' },
      { start: read.getStart(file), end: read.end, text: snapshot }
    )
  }
  const splitStraightFieldReadLifetime = (statement: ts.ExpressionStatement | ts.VariableStatement): void => {
    const block = statement.parent
    if (!ts.isBlock(block)) return
    const storedField = (origin: ts.Statement) => {
      if (!ts.isExpressionStatement(origin)) return null
      const store = unwrapParentheses(origin.expression)
      if (
        !ts.isBinaryExpression(store) ||
        store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        !ts.isIdentifier(store.left) ||
        !ts.isPropertyAccessExpression(store.right) ||
        ts.isPropertyAccessChain(store.right) ||
        !ts.isIdentifier(store.right.expression)
      )
        return null
      return { write: store.left, receiver: store.right.expression.text, key: store.right.name.text }
    }
    const snapshotRead = (read: ts.Identifier, allowCallee = false): boolean => {
      const use = read.parent
      return (
        (ts.isCallExpression(use) && (use.arguments.includes(read) || (allowCallee && use.expression === read))) ||
        (ts.isBinaryExpression(use) &&
          (use.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
            use.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken))
      )
    }
    if (ts.isVariableStatement(statement)) {
      const owner = block.parent
      const list = statement.declarationList
      const declaration = list.declarations[0]!
      if (
        !ts.isFunctionLike(owner) ||
        list.declarations.length !== 1 ||
        (list.flags & ts.NodeFlags.BlockScoped) !== 0 ||
        !ts.isIdentifier(declaration.name) ||
        declaration.type ||
        ts.getJSDocType(declaration) ||
        claimed.has(declaration) ||
        !declaration.initializer ||
        !ts.isPropertyAccessExpression(declaration.initializer) ||
        ts.isPropertyAccessChain(declaration.initializer) ||
        !ts.isIdentifier(declaration.initializer.expression)
      )
        return
      const name = declaration.name.text
      const field = declaration.initializer
      if (field.expression.getText(file) === name) return
      const suffix = block.statements.slice(block.statements.indexOf(statement) + 1)
      const reset = suffix.find((item) => storedField(item)?.write.text === name)
      const second = reset && storedField(reset)
      if (
        !reset ||
        !second ||
        second.key === field.name.text ||
        second.receiver !== field.expression.getText(file) ||
        !suffix.slice(0, suffix.indexOf(reset)).every(ts.isExpressionStatement)
      )
        return
      const continuation = suffix.slice(suffix.indexOf(reset) + 1)
      const straightReset = (statement: ts.Statement): ts.Identifier | undefined => {
        if (!ts.isExpressionStatement(statement)) return undefined
        let value = unwrapParentheses(statement.expression)
        while (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(value.left)) {
          if (value.left.text === name) return value.left
          value = unwrapParentheses(value.right)
        }
        return undefined
      }
      const final = continuation.find((item) => straightReset(item) !== undefined)
      if (!final || !continuation.slice(0, continuation.indexOf(final)).every(ts.isExpressionStatement)) return
      const finalWrite = straightReset(final)
      const initialReads: ts.Identifier[] = []
      const callbackReads: ts.Identifier[] = []
      const observes = (node: ts.Node): boolean => {
        if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
        if (ts.isIdentifier(node) && node.text === name && node !== declaration.name && node !== second.write && node !== finalWrite) {
          const use = node.parent
          if (ts.isPropertyAccessExpression(use) && use.name === node) return false
          if (ts.findAncestor(node, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner) return true
          if ('name' in use && use.name === node) return true
          if (node.getStart(file) >= statement.end && node.end <= reset.getStart(file) && snapshotRead(node)) initialReads.push(node)
          else if (node.getStart(file) >= reset.end && node.end <= final.getStart(file) && snapshotRead(node, true))
            callbackReads.push(node)
          else if (node.getStart(file) < final.end || !isInside(node, block)) return true
        }
        return ts.forEachChild(node, observes) === true
      }
      if (
        observes(owner) ||
        !initialReads.some((read) => ts.isCallExpression(read.parent) && read.parent.arguments.includes(read)) ||
        !callbackReads.some((read) => ts.isCallExpression(read.parent) && read.parent.expression === read) ||
        [declaration.name, second.write, ...initialReads, ...callbackReads].some((use) =>
          edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file))
        )
      )
        return
      // Keep the original var for the final phase, including its hoisting.
      // The first two Gets and the final chained assignment stay in place.
      const first = freshName(name)
      const middle = freshName(name)
      claimed.add(declaration)
      edits.push(
        { start: declaration.name.getStart(file), end: declaration.name.end, text: `${name}, ${first}` },
        { start: second.write.getStart(file), end: second.write.end, text: `const ${middle}` }
      )
      for (const use of initialReads) edits.push({ start: use.getStart(file), end: use.end, text: first })
      for (const use of callbackReads) edits.push({ start: use.getStart(file), end: use.end, text: middle })
      return
    }
    if (!ts.isLabeledStatement(block.parent)) return
    const arm = block.parent.parent
    if (!ts.isCaseClause(arm) || !ts.isReturnStatement(arm.statements.at(-1)!)) return
    const first = storedField(statement)
    if (!first) return
    const name = first.write.text
    if (first.receiver === name) return
    const sequence = block.statements.slice(block.statements.indexOf(statement) + 1)
    const reset = sequence.find((item) => storedField(item)?.write.text === name)
    if (!reset || !sequence.slice(0, sequence.indexOf(reset)).every(ts.isExpressionStatement)) return
    const second = storedField(reset)!
    if (second.receiver !== first.receiver || second.key === first.key) return
    const owner = ts.findAncestor(arm, ts.isFunctionLike)
    if (
      !owner ||
      owner.parameters.some((parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === name) ||
      ts.findAncestor(arm, (scope) => (scope === owner ? 'quit' : ts.isTryStatement(scope)))
    )
      return
    let declaration: ts.VariableDeclaration | undefined
    const reads: ts.Identifier[] = []
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== first.write) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (declaration || parent.type || ts.getJSDocType(parent) || (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0) return true
          declaration = parent
        } else if (node.getStart(file) >= statement.end && node.getStart(file) < reset.getStart(file)) {
          if (!isInside(node, block) || !snapshotRead(node)) return true
          reads.push(node)
        }
      }
      return ts.forEachChild(node, observes) === true
    }
    if (observes(owner) || !declaration || !reads.some((read) => ts.isCallExpression(read.parent) && read.parent.arguments.includes(read)))
      return
    if ([first.write, ...reads].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    // Both Gets remain at their original evaluation points. Only the uses
    // before the unconditional replacement name the separate snapshot.
    const fresh = freshName(name)
    edits.push({ start: first.write.getStart(file), end: first.write.end, text: `const ${fresh}` })
    for (const use of reads) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitGuardedCallableResult = (guard: ts.IfStatement | ts.ExpressionStatement): void => {
    const resultBody = ts.isIfStatement(guard) && !guard.elseStatement && ts.isBlock(guard.thenStatement) ? guard.thenStatement : null
    const discardsResult = ts.isExpressionStatement(guard)
    if ((!discardsResult && !resultBody) || !ts.isBlock(guard.parent) || !ts.isLabeledStatement(guard.parent.parent)) return
    const block = guard.parent
    const owner = ts.findAncestor(guard, ts.isFunctionLike)
    if (!owner || !('body' in owner) || !owner.body || !ts.isBlock(owner.body)) return
    if (!ts.isExternalModule(file) && !hasStrictDirective(file.statements, file) && !hasStrictDirective(owner.body.statements, file)) return
    if (ts.findAncestor(block, (scope) => (scope === owner ? 'quit' : ts.isIterationStatement(scope, false)))) return
    const condition = unwrapParentheses(guard.expression)
    if (
      !ts.isBinaryExpression(condition) ||
      condition.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken ||
      !ts.isIdentifier(condition.left)
    )
      return
    const name = condition.left.text
    const sameName = (node: ts.Node): node is ts.Identifier => ts.isIdentifier(node) && node.text === name
    const right = unwrapParentheses(condition.right)
    const store =
      !discardsResult && ts.isBinaryExpression(right) && right.operatorToken.kind === ts.SyntaxKind.EqualsToken && sameName(right.left)
        ? right
        : null
    if (!discardsResult && !store) return
    const call = store ? store.right : right
    if (!ts.isCallExpression(call) || ts.isCallChain(call) || !sameName(call.expression)) return
    const callee = call.expression
    const laterWrites = discardsResult ? independentStoreBefore(name, owner, block.end) : null
    const reads: ts.Identifier[] = []
    let declaration: ts.VariableDeclaration | undefined
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (sameName(node) && node !== condition.left && node !== store?.left && node !== callee) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(node, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (
            declaration ||
            !parent.initializer ||
            !ts.isIdentifier(parent.initializer) ||
            parent.type ||
            ts.getJSDocType(parent) ||
            (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
            !ts.isVariableDeclarationList(parent.parent) ||
            parent.parent.declarations.length !== 1 ||
            !ts.isVariableStatement(parent.parent.parent) ||
            !isInside(node, block) ||
            node.getStart(file) >= guard.getStart(file)
          )
            return true
          declaration = parent
          return false
        }
        if (!isInside(node, block)) return node.getStart(file) < block.end || laterWrites?.(node) !== true
        if (resultBody && isInside(node, resultBody)) {
          if (!ts.isCallExpression(parent) || !parent.arguments.includes(node)) return true
          reads.push(node)
        } else if (discardsResult || node.getStart(file) >= guard.getStart(file) || !plainStoreTo(node)) return true
      }
      return ts.forEachChild(node, observes) === true
    }
    if (observes(owner) || !declaration || (!discardsResult && !reads.length)) return
    const declarationList = declaration.parent
    if (discardsResult) {
      const rewritten = [
        { start: declarationList.getStart(file), end: declaration.name.end },
        { start: condition.left.getStart(file), end: condition.left.end },
        { start: callee.getStart(file), end: callee.end }
      ]
      if (rewritten.some((part) => edits.some((edit) => edit.start < part.end && edit.end > part.start))) return
      const callback = freshName(name)
      edits.push({ start: block.getStart(file) + 1, end: block.getStart(file) + 1, text: ` var ${name}; let ${callback} = void 0; ` })
      for (const part of rewritten) edits.push({ ...part, text: callback })
      return
    }
    if (!resultBody) return
    const prefix = { start: declarationList.getStart(file), end: declaration.name.getStart(file) }
    const header = { start: guard.getStart(file), end: call.getStart(file) }
    const body = { start: call.end, end: resultBody.getStart(file) }
    if (
      [prefix, header, body, ...reads.map((node) => ({ start: node.getStart(file), end: node.end }))].some((part) =>
        edits.some((edit) => edit.start < part.end && edit.end > part.start)
      )
    )
      return
    const value = freshName(name)
    edits.push(
      { start: block.getStart(file) + 1, end: block.getStart(file) + 1, text: ` let ${name} = void 0; ` },
      { ...prefix, text: '' },
      { ...header, text: `if (${name}) { const ${value} = ` },
      { ...body, text: `; if (${value}) ` },
      { start: guard.end, end: guard.end, text: ' }' }
    )
    for (const read of reads) edits.push({ start: read.getStart(file), end: read.end, text: value })
  }
  const splitTerminalScalarMethodSnapshot = (statement: ts.ExpressionStatement): void => {
    const branch = statement.parent
    const owner = ts.findAncestor(statement, ts.isFunctionLike)
    if (
      !ts.isIfStatement(branch) ||
      branch.elseStatement !== statement ||
      !owner ||
      !('body' in owner) ||
      !owner.body ||
      !ts.isBlock(owner.body)
    )
      return
    if (!ts.isExternalModule(file) && !hasStrictDirective(file.statements, file) && !hasStrictDirective(owner.body.statements, file)) return
    if (ts.findAncestor(statement, (scope) => (scope === owner ? 'quit' : ts.isIterationStatement(scope, false)))) return
    const sequence = unwrapParentheses(statement.expression)
    if (!ts.isBinaryExpression(sequence) || sequence.operatorToken.kind !== ts.SyntaxKind.CommaToken) return
    const store = unwrapParentheses(sequence.left)
    if (
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      !ts.isPropertyAccessExpression(store.right) ||
      ts.isPropertyAccessChain(store.right)
    )
      return
    const name = store.left.text
    const sameName = (node: ts.Node): node is ts.Identifier => ts.isIdentifier(node) && node.text === name
    const reads: ts.Identifier[] = []
    let declaration: ts.VariableDeclaration | undefined
    let guards = false
    let calls = false
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (sameName(node) && node !== store.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(node, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (declaration || parent.type || ts.getJSDocType(parent) || (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0) return true
          declaration = parent
          return false
        }
        if (('name' in parent && parent.name === node) || node.getStart(file) >= statement.end) return true
        if (isInside(node, sequence.right)) {
          const truth = ts.isPrefixUnaryExpression(parent) && parent.operator === ts.SyntaxKind.ExclamationToken
          const call =
            ts.isPropertyAccessExpression(parent) &&
            parent.expression === node &&
            ts.isCallExpression(parent.parent) &&
            parent.parent.expression === parent
          if (!truth && !call) return true
          guards ||= truth
          calls ||= call
          reads.push(node)
        }
      }
      return ts.forEachChild(node, observes) === true
    }
    if (observes(owner) || !declaration || !guards || !calls) return
    const start = statement.getStart(file)
    const rhs = store.right.getStart(file)
    const suffix = sequence.operatorToken.end
    const rewritten = [
      { start, end: rhs },
      { start: store.right.end, end: suffix },
      ...reads.map((node) => ({ start: node.getStart(file), end: node.end }))
    ]
    const renamed = [store.left, ...reads]
    const superseded = new Set(
      edits.filter(
        (edit) => renamed.some((node) => edit.start === node.getStart(file) && edit.end === node.end) && /^__gea_loop_\w+$/.test(edit.text)
      )
    )
    if (rewritten.some((part) => edits.some((edit) => !superseded.has(edit) && edit.start < part.end && edit.end > part.start))) return
    for (let index = edits.length - 1; index >= 0; index--) {
      if (superseded.has(edits[index]!)) edits.splice(index, 1)
    }
    const fresh = freshName(name)
    edits.push({ start, end: rhs, text: `{ const ${fresh} = ` }, { start: store.right.end, end: suffix, text: '; ' })
    for (const read of reads) edits.push({ start: read.getStart(file), end: read.end, text: fresh })
    edits.push({ start: statement.end, end: statement.end, text: ' }' })
  }
  const splitFieldSnapshotBeforeReset = (statement: ts.ExpressionStatement): void => {
    const store = statement.expression
    const block = statement.parent
    if (
      !ts.isBlock(block) ||
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      !ts.isPropertyAccessExpression(store.right) ||
      ts.isPropertyAccessChain(store.right)
    )
      return
    const name = store.left.text
    const sameName = (node: ts.Node): node is ts.Identifier => ts.isIdentifier(node) && node.text === name
    const suffix = block.statements.slice(block.statements.indexOf(statement) + 1)
    const reset = suffix.at(-1)
    if (
      !reset ||
      !ts.isExpressionStatement(reset) ||
      !ts.isBinaryExpression(reset.expression) ||
      reset.expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !sameName(reset.expression.left)
    )
      return
    const replacement = reset.expression
    const owner = ts.findAncestor(block, ts.isFunctionLike)
    if (
      !owner ||
      owner.parameters.some((parameter) => sameName(parameter.name)) ||
      ts.findAncestor(block, (scope) => (scope === owner ? 'quit' : ts.isTryStatement(scope)))
    )
      return

    const between = (node: ts.Node): boolean => isInside(node, block) && node.pos >= statement.end && node.end <= reset.pos
    const exitTarget = (node: ts.BreakOrContinueStatement): ts.Node | undefined => {
      const label = node.label?.text
      return ts.findAncestor(node, (scope) => {
        if (scope === owner) return 'quit'
        if (label !== undefined) return ts.isLabeledStatement(scope) && scope.label.text === label
        return ts.isIterationStatement(scope, false) || (ts.isBreakStatement(node) && ts.isSwitchStatement(scope))
      })
    }
    // An escaping catch may leave the range only after it has set the final
    // value itself. Ordinary loop exits land before the common replacement.
    const resetsOnExit = (node: ts.BreakOrContinueStatement): boolean => {
      const catchBlock = node.parent
      if (
        !ts.isBreakStatement(node) ||
        !ts.isBlock(catchBlock) ||
        !ts.isCatchClause(catchBlock.parent) ||
        catchBlock.statements.length !== 2 ||
        catchBlock.statements[1] !== node
      )
        return false
      const first = catchBlock.statements[0]!
      return (
        ts.isExpressionStatement(first) &&
        ts.isBinaryExpression(first.expression) &&
        first.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        sameName(first.expression.left) &&
        first.expression.right.kind === ts.SyntaxKind.NullKeyword
      )
    }
    let declaration: ts.VariableDeclaration | undefined
    let comparesInLoop = false
    const reads: ts.Identifier[] = []
    const opens = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isTryStatement(node) && node.finallyBlock && between(node)) return true
      if ((ts.isBreakStatement(node) || ts.isContinueStatement(node)) && between(node)) {
        const target = exitTarget(node)
        if (!target || (!between(target) && !resetsOnExit(node))) return true
      }
      if (sameName(node) && node !== store.left && node !== replacement.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (declaration || parent.type || ts.getJSDocType(parent) || (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0) return true
          declaration = parent
          return false
        }
        if (('name' in parent && parent.name === node) || isInside(node, store.right) || isInside(node, replacement.right)) return true
        if (between(node)) {
          const directStore = plainStoreTo(node)
          const following = directStore?.parent.parent
          if (
            following &&
            ts.isBlock(following) &&
            following.statements[1] &&
            ts.isBreakStatement(following.statements[1]) &&
            resetsOnExit(following.statements[1])
          )
            return false
          const member = ts.isPropertyAccessExpression(parent) && parent.expression === node
          const comparison =
            ts.isBinaryExpression(parent) &&
            (parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
              parent.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken)
          if (!member && !comparison) return true
          comparesInLoop ||=
            comparison && Boolean(ts.findAncestor(node, (scope) => between(scope) && ts.isIterationStatement(scope, false)))
          reads.push(node)
        }
      }
      return ts.forEachChild(node, opens) === true
    }
    if (opens(owner) || !declaration || !comparesInLoop) return
    if ([store.left, ...reads].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    const snapshot = freshName(name)
    edits.push({ start: store.left.getStart(file), end: store.left.end, text: `const ${snapshot}` })
    for (const read of reads) edits.push({ start: read.getStart(file), end: read.end, text: snapshot })
  }
  const splitSwitchSnapshotScratch = (selection: ts.SwitchStatement): void => {
    const owner = ts.findAncestor(selection, ts.isFunctionLike)
    if (!owner) return
    for (const arm of selection.caseBlock.clauses) {
      for (const statement of arm.statements) {
        if (!ts.isVariableStatement(statement) || (statement.declarationList.flags & ts.NodeFlags.BlockScoped) !== 0) continue
        for (const declaration of statement.declarationList.declarations) {
          if (
            !ts.isIdentifier(declaration.name) ||
            !declaration.initializer ||
            !ts.isIdentifier(declaration.initializer) ||
            declaration.type ||
            ts.getJSDocType(declaration) ||
            claimed.has(declaration)
          )
            continue
          const local = declaration.name.text
          const snapshot = declaration.initializer.text
          if (local === snapshot) continue
          const restores = (use: ts.Identifier): boolean => {
            const parent = use.parent
            return (
              ts.isBinaryExpression(parent) &&
              parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
              parent.right === use &&
              ts.isIdentifier(parent.left) &&
              parent.left.text === snapshot
            )
          }
          const hasRestore = (node: ts.Node): boolean =>
            (ts.isIdentifier(node) && node.text === local && restores(node)) || ts.forEachChild(node, hasRestore) === true
          if (!hasRestore(arm)) continue
          const references = new Map<ts.CaseOrDefaultClause, ts.Identifier[]>()
          const open = (node: ts.Node): boolean => {
            if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
            if (ts.isIdentifier(node) && node.text === local && node !== declaration.name) {
              const parent = node.parent
              if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
              const clause = enclosingSwitchClause(node, selection.caseBlock)
              if (
                !clause ||
                ts.findAncestor(node, ts.isFunctionLike) !== owner ||
                ('name' in parent && parent.name === node) ||
                ts.isBreakStatement(parent) ||
                ts.isContinueStatement(parent) ||
                (ts.isCaseClause(clause) && isInside(node, clause.expression))
              )
                return true
              const held = references.get(clause) ?? []
              held.push(node)
              references.set(clause, held)
            }
            return ts.forEachChild(node, open) === true
          }
          if (open(owner)) continue
          const storesOnCompletion = (expression: ts.Expression): boolean => {
            const value = unwrapParentheses(expression)
            if (!ts.isBinaryExpression(value)) return false
            switch (value.operatorToken.kind) {
              case ts.SyntaxKind.EqualsToken:
                return ts.isIdentifier(value.left) && (value.left.text === local || storesOnCompletion(value.right))
              case ts.SyntaxKind.CommaToken:
                return storesOnCompletion(value.left) || storesOnCompletion(value.right)
              case ts.SyntaxKind.AmpersandAmpersandToken:
              case ts.SyntaxKind.BarBarToken:
              case ts.SyntaxKind.QuestionQuestionToken:
                return storesOnCompletion(value.left)
              default:
                return false
            }
          }
          const hasPriorStore = (use: ts.Identifier, clause: ts.CaseOrDefaultClause): boolean => {
            for (let child: ts.Node = use; child !== clause; child = child.parent) {
              const parent = child.parent
              if (
                ts.isBinaryExpression(parent) &&
                parent.right === child &&
                (parent.operatorToken.kind === ts.SyntaxKind.CommaToken ||
                  parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
                  parent.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
                  parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) &&
                storesOnCompletion(parent.left)
              )
                return true
              if (parent !== clause) continue
              for (const previous of clause.statements) {
                if (previous === child) break
                if (ts.isExpressionStatement(previous) && storesOnCompletion(previous.expression)) return true
              }
            }
            return false
          }
          const scratches: [ts.CaseOrDefaultClause, ts.Identifier[]][] = []
          const closed = [...references].every(([clause, uses]) => {
            const restoresSnapshot = uses.some(restores)
            if (!restoresSnapshot) scratches.push([clause, uses])
            return uses.every((use) => {
              const store = plainStoreTo(use)
              if (restoresSnapshot) {
                return store
                  ? ts.isIdentifier(store.right) && store.right.text === snapshot
                  : restores(use) && (clause === arm ? use.getStart(file) >= statement.end : hasPriorStore(use, clause))
              }
              return store ? ts.isIdentifier(store.right) || ts.isPropertyAccessExpression(store.right) : hasPriorStore(use, clause)
            })
          })
          if (
            !closed ||
            scratches.length === 0 ||
            [...references.values()].flat().some((use) => edits.some(({ start, end }) => start < use.end && end > use.getStart(file)))
          )
            continue
          // Each scratch read follows its own case-local write, including
          // fallthrough entries. Leave the original snapshot lifetime intact.
          claimed.add(declaration)
          for (const [clause, uses] of scratches) {
            const first = clause.statements[0]!.getStart(file)
            const name = freshName(local)
            edits.push({ start: first, end: first, text: `let ${name}; ` })
            for (const use of uses) edits.push({ start: use.getStart(file), end: use.end, text: name })
          }
        }
      }
    }
  }
  const splitParameterSwitchScratch = (selection: ts.SwitchStatement): void => {
    const region = selection.parent
    const block = region.parent
    if (!ts.isLabeledStatement(region) || !ts.isBlock(block)) return
    const owner = ts.findAncestor(block, ts.isFunctionLike)
    if (!owner || !('body' in owner) || owner.body !== block) return
    const after = block.statements[block.statements.indexOf(region) + 1]
    if (!after || !ts.isIfStatement(after) || !ts.isIdentifier(after.expression) || !ts.isReturnStatement(after.thenStatement)) return
    const lastRead = after.expression
    const name = lastRead.text
    const parameter = owner.parameters.find((parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === name)
    if (!parameter || parameter.type || parameter.dotDotDotToken || parameter.initializer || ts.getJSDocType(parameter)) return
    const strict = ts.isExternalModule(file) || hasStrictDirective(file.statements, file) || hasStrictDirective(block.statements, file)
    if (!strict) return
    const replacements = new Set<ts.Node>([lastRead])
    const retained = new Set<ts.Node>()
    const memberUses = new Set<ts.Node>()
    const adjacentFlags: { readonly expression: ts.Expression; readonly flag: ts.Expression }[] = []
    const assignment = (expression: ts.Expression): ts.BinaryExpression | null => {
      const store = unwrapParentheses(expression)
      return ts.isBinaryExpression(store) &&
        store.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(store.left) &&
        store.left.text === name
        ? store
        : null
    }
    const clauses = selection.caseBlock.clauses
    if (!clauses.some(ts.isDefaultClause)) return
    let memberScratchCount = 0
    const collect = (node: ts.Node): void => {
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.CommaToken) {
        const store = assignment(node.left)
        const member = store && unwrapParentheses(store.right)
        if (
          store &&
          member &&
          ts.isPropertyAccessExpression(member) &&
          !ts.isPropertyAccessChain(member) &&
          ts.isIdentifier(member.expression) &&
          member.expression.text === name
        ) {
          memberScratchCount++
          replacements.add(store.left)
          memberUses.add(store.left)
          retained.add(member.expression)
          const reads = (child: ts.Node): void => {
            if (
              ts.isIdentifier(child) &&
              child.text === name &&
              ts.isBinaryExpression(child.parent) &&
              child.parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
              ts.isStringLiteralLike(child.parent.left === child ? child.parent.right : child.parent.left)
            ) {
              replacements.add(child)
              memberUses.add(child)
            }
            if (!ts.isFunctionLike(child)) ts.forEachChild(child, reads)
          }
          reads(node.right)
          return
        }
      }
      if (!ts.isFunctionLike(node)) ts.forEachChild(node, collect)
    }
    for (const [index, clause] of clauses.entries()) {
      if (ts.isCaseClause(clause) && !ts.isStringLiteralLike(clause.expression)) return
      if (!clause.statements.length && ts.isCaseClause(clause)) {
        if (index === clauses.length - 1) return
        continue
      }
      const finish = clause.statements.at(-1)!
      const exits = ts.isBreakStatement(finish) && (!finish.label || finish.label.text === region.label.text)
      if (!exits && index !== clauses.length - 1) return
      const statements = exits ? clause.statements.slice(0, -1) : clause.statements
      const effects: ts.Expression[] = []
      for (const statement of statements) {
        if (!ts.isExpressionStatement(statement)) return
        effects.push(statement.expression)
      }
      if (!effects.length) return
      const flag = assignment(effects.at(-1)!)
      if (!flag || !isBooleanInitializer(flag.right)) return
      replacements.add(flag.left)
      if (effects.length === 2) adjacentFlags.push({ expression: effects[0]!, flag: flag.right })
      for (const effect of effects.slice(0, -1)) collect(effect)
    }
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== parameter.name) {
        const use = node.parent
        if (ts.isPropertyAccessExpression(use) && use.name === node) return false
        if (
          ts.findAncestor(use, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner ||
          ('name' in use && use.name === node) ||
          (node.getStart(file) >= region.getStart(file) && !replacements.has(node) && !retained.has(node))
        )
          return true
      }
      return ts.forEachChild(node, observes) === true
    }
    if (
      memberScratchCount !== 1 ||
      observes(owner) ||
      [...replacements].some((node) => edits.some((edit) => edit.start < node.end && edit.end > node.getStart(file)))
    )
      return
    const fresh = freshName(name)
    const member = freshName(name)
    const start = region.getStart(file)
    // The comma expression holds the member only through its comparisons.
    // The flag is assigned later, so its Boolean storage cannot type those
    // earlier reads of the extracted member.
    edits.push({ start, end: start, text: `let ${fresh}, ${member}; ` })
    for (const use of replacements) edits.push({ start: use.getStart(file), end: use.end, text: memberUses.has(use) ? member : fresh })

    const otherMarker = adjacentFlags.length === 1 ? adjacentFlags[0] : undefined
    const test = otherMarker && unwrapParentheses(otherMarker.expression)
    const result = otherMarker && unwrapParentheses(otherMarker.flag)
    if (
      !test ||
      !ts.isBinaryExpression(test) ||
      test.operatorToken.kind !== ts.SyntaxKind.BarBarToken ||
      !result ||
      !ts.isPrefixUnaryExpression(result) ||
      result.operator !== ts.SyntaxKind.ExclamationToken ||
      !ts.isIdentifier(result.operand)
    )
      return
    const other = result.operand.text
    const booleanStore = (expression: ts.Expression): ts.BinaryExpression | null => {
      const store = unwrapParentheses(expression)
      return ts.isBinaryExpression(store) &&
        store.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(store.left) &&
        store.left.text === other &&
        isBooleanInitializer(store.right)
        ? store
        : null
    }
    const first = booleanStore(test.left)
    const sequence = unwrapParentheses(test.right)
    const second =
      ts.isBinaryExpression(sequence) && sequence.operatorToken.kind === ts.SyntaxKind.CommaToken ? booleanStore(sequence.right) : null
    if (other === name || !first || !second) return
    const otherUses = [first.left, second.left, result.operand]
    let variable: ts.VariableDeclaration | undefined
    const observesOther = (node: ts.Node): boolean => {
      if (ts.isIdentifier(node) && node.text === other && !otherUses.includes(node)) {
        const use = node.parent
        if (ts.isPropertyAccessExpression(use) && use.name === node) return false
        if (ts.findAncestor(use, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner) return true
        if (ts.isVariableDeclaration(use) && use.name === node) {
          if (
            variable ||
            !use.initializer ||
            use.type ||
            ts.getJSDocType(use) ||
            !ts.isVariableDeclarationList(use.parent) ||
            (use.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
            use.end >= region.getStart(file)
          )
            return true
          variable = use
        } else if (('name' in use && use.name === node) || (node.getStart(file) >= region.getStart(file) && !isInside(node, first.right)))
          return true
      }
      return ts.forEachChild(node, observesOther) === true
    }
    if (
      observesOther(owner) ||
      !variable ||
      otherUses.some((node) => edits.some((edit) => edit.start < node.end && edit.end > node.getStart(file)))
    )
      return
    const flag = freshName(other)
    // Both OR outcomes leave a Boolean in this local; the first RHS still
    // reads the original object's flag before replacing the scratch value.
    edits.push({ start, end: start, text: `let ${flag}; ` })
    for (const use of otherUses) edits.push({ start: use.getStart(file), end: use.end, text: flag })
  }
  const splitExhaustiveSwitchOverwrite = (selection: ts.SwitchStatement): void => {
    const selector = unwrapParentheses(selection.expression)
    const block = selection.parent
    if (!ts.isIdentifier(selector) || !ts.isBlock(block)) return
    const after = block.statements[block.statements.indexOf(selection) + 1]
    if (!after || !ts.isExpressionStatement(after)) return
    const firstUse = unwrapParentheses(after.expression)
    if (
      !ts.isBinaryExpression(firstUse) ||
      firstUse.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isElementAccessExpression(firstUse.left) ||
      !ts.isIdentifier(firstUse.left.expression) ||
      firstUse.left.expression.text !== selector.text
    )
      return
    const owner = ts.findAncestor(selection, ts.isFunctionLike)
    if (!owner || ts.findAncestor(block, (scope) => (scope === owner ? 'quit' : ts.isIterationStatement(scope, false)))) return
    const outerCase = ts.findAncestor(block, ts.isCaseOrDefaultClause)
    const caseExit = outerCase?.statements.at(-1)
    const caseIsIsolated = !!(
      outerCase &&
      caseExit &&
      (ts.isReturnStatement(caseExit) || ts.isThrowStatement(caseExit)) &&
      !ts.findAncestor(outerCase.parent, (scope) => (scope === owner ? 'quit' : ts.isIterationStatement(scope, false)))
    )
    const name = selector.text
    const references = new Set<ts.Identifier>()
    let declaration: ts.VariableDeclaration | undefined
    const open = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (ts.isIdentifier(node) && node.text === name) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (declaration || parent.type || ts.getJSDocType(parent) || (parent.parent.flags & ts.NodeFlags.BlockScoped) !== 0) return true
          declaration = parent
        } else {
          if ('name' in parent && parent.name === node) return true
          if (node.getStart(file) >= block.end) {
            const sibling = ts.findAncestor(node, (ancestor) => ts.isCaseOrDefaultClause(ancestor) && ancestor.parent === outerCase?.parent)
            if (!caseIsIsolated || !sibling || sibling === outerCase) return true
          }
          references.add(node)
        }
      }
      return ts.forEachChild(node, open) === true
    }
    if (open(owner) || !declaration) return
    const uses = (scope: ts.Node): ts.Identifier[] => [...references].filter((reference) => isInside(reference, scope))
    const replacements = new Set<ts.Identifier>()
    const fromFactory = (expression: ts.Expression): boolean => {
      const value = unwrapParentheses(expression)
      return (
        ts.isCallExpression(value) ||
        ts.isNewExpression(value) ||
        (ts.isConditionalExpression(value) && fromFactory(value.whenTrue) && fromFactory(value.whenFalse))
      )
    }
    const initializes = (branch: ts.SwitchStatement): boolean => {
      const clauses = branch.caseBlock.clauses
      if (!clauses.some(ts.isDefaultClause)) return false
      if (
        (branch !== selection && uses(branch.expression).length) ||
        clauses.some((clause) => ts.isCaseClause(clause) && uses(clause.expression).length)
      )
        return false
      return clauses.every((clause, index) => {
        const statements = clause.statements
        const last = statements.at(-1)
        const breaks = last !== undefined && ts.isBreakStatement(last) && !last.label
        if (!breaks && index !== clauses.length - 1) return false
        let initialized = false
        for (const statement of breaks ? statements.slice(0, -1) : statements) {
          const reads = uses(statement)
          if (!initialized && ts.isSwitchStatement(statement)) {
            if (!initializes(statement)) return false
            initialized = true
            continue
          }
          if (!cannotBypassExit(statement)) return false
          if (!initialized && reads.length) {
            const written = ts.isExpressionStatement(statement) ? unwrapParentheses(statement.expression) : null
            if (
              !written ||
              !ts.isBinaryExpression(written) ||
              written.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
              written.left !== reads[0] ||
              reads.length !== 1 ||
              !fromFactory(written.right)
            )
              return false
            initialized = true
          }
          for (const read of reads) replacements.add(read)
        }
        return initialized
      })
    }
    if (!initializes(selection)) return
    for (const reference of references) {
      if (isInside(reference, block) && reference.getStart(file) >= selection.end) replacements.add(reference)
    }
    if ([...replacements].some((reference) => edits.some((edit) => edit.start < reference.end && edit.end > reference.getStart(file))))
      return
    const fresh = freshName(name)
    const position = selection.getStart(file)
    edits.push({ start: position, end: position, text: `let ${fresh}; ` })
    for (const reference of replacements) edits.push({ start: reference.getStart(file), end: reference.end, text: fresh })
  }
  const splitLabelPayloadBeforeReset = (statement: ts.ExpressionStatement): void => {
    const store = statement.expression
    const block = statement.parent
    if (
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      !ts.isIdentifier(store.right) ||
      store.left.text === store.right.text ||
      !ts.isBlock(block) ||
      !ts.isLabeledStatement(block.parent)
    )
      return
    const label = block.parent
    const arm = label.parent
    const branch = arm.parent
    const loopBody = branch.parent
    if (!ts.isBlock(arm) || !ts.isIfStatement(branch) || branch.thenStatement !== arm || !branch.elseStatement || !ts.isBlock(loopBody))
      return
    if (!ts.isDoStatement(loopBody.parent) || loopBody.parent.statement !== loopBody || loopBody.statements[1] !== branch) return
    const first = loopBody.statements[0]
    const reset = arm.statements[arm.statements.indexOf(label) + 1]
    const switchStatement = block.statements.at(-1)
    if (
      !first ||
      !ts.isVariableStatement(first) ||
      !reset ||
      !ts.isExpressionStatement(reset) ||
      !switchStatement ||
      !ts.isSwitchStatement(switchStatement)
    )
      return
    const name = store.left.text
    const isName = (node: ts.Node): boolean => ts.isIdentifier(node) && node.text === name
    const replacement = reset.expression
    if (
      !ts.isBinaryExpression(replacement) ||
      replacement.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !isName(replacement.left) ||
      !ts.isPropertyAccessExpression(replacement.right)
    )
      return
    const declaration = first.declarationList.declarations.find((entry) => isName(entry.name))
    const owner = ts.findAncestor(arm, ts.isFunctionLike)
    if (!declaration?.initializer || declaration.type || ts.getJSDocType(declaration) || !owner) return
    const reads: ts.Identifier[] = []
    let replacedInCase = false
    const opens = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (ts.isIdentifier(node) && isName(node) && node !== declaration.name && node !== store.left && node !== replacement.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (
          ts.findAncestor(node, ts.isFunctionLike) !== owner ||
          ('name' in parent && parent.name === node) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          return true
        if (isInside(node, block) && node.getStart(file) >= statement.end) {
          reads.push(node)
          replacedInCase ||= isInside(node, switchStatement) && plainStoreTo(node) !== null
        } else if (
          !(isInside(node, loopBody) && node.getStart(file) < statement.getStart(file)) &&
          !isInside(node, branch.elseStatement!) &&
          !(isInside(node, arm) && node.getStart(file) >= reset.end)
        )
          return true
      }
      return ts.forEachChild(node, opens) === true
    }
    if (opens(owner) || !replacedInCase || reads.length < 2) return
    if ([store.left, ...reads].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    const fresh = freshName(name)
    edits.push({ start: store.left.getStart(file), end: store.left.end, text: `let ${fresh}` })
    const redirected = new Map<ts.Identifier, string>()
    const exitsLabel = (node: ts.Node): boolean => ts.isBreakStatement(node) && node.label?.text === label.label.text
    const nullishRead = (expression: ts.Expression, absent: (node: ts.Expression) => boolean): ts.Identifier | null => {
      if (!ts.isBinaryExpression(expression) || expression.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken) return null
      return ts.isIdentifier(expression.left) && isName(expression.left) && absent(expression.right)
        ? expression.left
        : ts.isIdentifier(expression.right) && isName(expression.right) && absent(expression.left)
          ? expression.right
          : null
    }
    const isNull = (node: ts.Expression): boolean => node.kind === ts.SyntaxKind.NullKeyword
    const isUndefined = (node: ts.Expression): boolean =>
      (ts.isIdentifier(node) && node.text === 'undefined') || (ts.isVoidExpression(node) && ts.isNumericLiteral(node.expression))
    for (const clause of switchStatement.caseBlock.clauses) {
      const [overwrite, guard, consume, exit] = clause.statements.slice(-4)
      if (
        !overwrite ||
        !ts.isExpressionStatement(overwrite) ||
        !ts.isBinaryExpression(overwrite.expression) ||
        overwrite.expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        !ts.isIdentifier(overwrite.expression.left) ||
        !isName(overwrite.expression.left) ||
        !ts.isConditionalExpression(overwrite.expression.right) ||
        !guard ||
        !ts.isIfStatement(guard) ||
        guard.elseStatement ||
        !exitsLabel(guard.thenStatement) ||
        !ts.isBinaryExpression(guard.expression) ||
        guard.expression.operatorToken.kind !== ts.SyntaxKind.BarBarToken ||
        !consume ||
        !ts.isExpressionStatement(consume) ||
        !exit ||
        !exitsLabel(exit)
      )
        continue
      const { left, right } = guard.expression
      const nullRead = nullishRead(left, isNull) ?? nullishRead(right, isNull)
      const undefinedRead = nullishRead(left, isUndefined) ?? nullishRead(right, isUndefined)
      const consumed = unwrapParentheses(consume.expression)
      const invocation =
        ts.isBinaryExpression(consumed) && consumed.operatorToken.kind === ts.SyntaxKind.EqualsToken
          ? unwrapParentheses(consumed.right)
          : consumed
      const actual = ts.isCallExpression(invocation) ? invocation.arguments.filter(ts.isIdentifier).filter(isName) : []
      if (!nullRead || !undefinedRead || actual.length !== 1) continue
      const guardedReads = new Set([nullRead, undefinedRead, actual[0]!])
      if (reads.some((read) => isInside(read, clause) && read.getStart(file) >= overwrite.end && !guardedReads.has(read))) continue
      // The assignment's initializer still reads the previous binding. Only
      // the guarded call can read the replacement before both paths exit.
      const payload = freshName(name)
      redirected.set(overwrite.expression.left, `const ${payload}`)
      for (const read of guardedReads) redirected.set(read, payload)
    }
    for (const use of reads) edits.push({ start: use.getStart(file), end: use.end, text: redirected.get(use) ?? fresh })
  }
  const splitChainedNullCursor = (statement: ts.ExpressionStatement): void => {
    const store = statement.expression
    const block = statement.parent
    if (
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      !ts.isBlock(block) ||
      !ts.isIfStatement(block.parent) ||
      block.parent.thenStatement !== block ||
      block.parent.elseStatement
    )
      return
    const owner = ts.findAncestor(block, ts.isFunctionLike)
    if (
      !owner ||
      ts.findAncestor(block, (node) => (node === owner ? 'quit' : ts.isIterationStatement(node, false) || ts.isTryStatement(node)))
    )
      return
    const name = store.left.text
    if (owner.parameters.some((parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === name)) return
    let tail = store.right
    let chained = false
    while (ts.isBinaryExpression(tail) && tail.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(tail.left)) {
      if (tail.left.text === name) return
      chained = true
      tail = tail.right
    }
    if (!chained || tail.kind !== ts.SyntaxKind.NullKeyword) return
    const references: ts.Identifier[] = [store.left]
    let declaration: ts.VariableDeclaration | undefined
    let linked = false
    const opens = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (ts.isIdentifier(node) && node.text === name && node !== store.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(node, ts.isFunctionLike) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (
            declaration ||
            !parent.initializer ||
            parent.type ||
            ts.getJSDocType(parent) ||
            parent.parent.flags & ts.NodeFlags.BlockScoped
          )
            return true
          declaration = parent
          return false
        }
        if (
          ('name' in parent && parent.name === node) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          return true
        if (node.getStart(file) >= statement.end) {
          if (!isInside(node, block)) return true
          references.push(node)
          if (ts.isPropertyAccessExpression(parent) && parent.expression === node) {
            const write = parent.parent
            if (ts.isBinaryExpression(write) && write.left === parent && write.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
              let value: ts.Expression = write
              while (ts.isParenthesizedExpression(value.parent)) value = value.parent
              const forward = value.parent
              if (
                ts.isBinaryExpression(forward) &&
                forward.right === value &&
                forward.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                ts.isIdentifier(forward.left) &&
                forward.left.text === name
              )
                linked = true
            }
          }
        }
      }
      return ts.forEachChild(node, opens) === true
    }
    if (opens(owner) || !declaration || declaration.getStart(file) >= statement.getStart(file) || !linked) return
    if (references.some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    const fresh = freshName(name)
    edits.push({ start: store.left.getStart(file), end: store.left.end, text: `let ${fresh}` })
    for (const use of references.slice(1)) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitTerminalGuardedLoopSnapshot = (statement: ts.ExpressionStatement): void => {
    const store = statement.expression
    const arm = statement.parent
    if (
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      !ts.isPropertyAccessExpression(store.right) ||
      ts.isPropertyAccessChain(store.right) ||
      !ts.isBlock(arm)
    )
      return
    const branch = arm.parent
    const body = branch.parent
    if (!ts.isIfStatement(branch) || branch.thenStatement !== arm || !branch.elseStatement || !ts.isBlock(body)) return
    const loop = body.parent
    if (!ts.isDoStatement(loop) || loop.statement !== body || body.statements[1] !== branch || arm.statements.at(-2) !== statement) return
    const first = body.statements[0]
    const last = arm.statements.at(-1)
    if (!first || !ts.isVariableStatement(first) || !last || !ts.isExpressionStatement(last)) return
    const test = unwrapParentheses(last.expression)
    if (!ts.isBinaryExpression(test) || test.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return
    const guard = unwrapParentheses(test.left)
    if (!ts.isBinaryExpression(guard) || guard.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken) return
    const name = store.left.text
    const isName = (node: ts.Node): boolean => ts.isIdentifier(node) && node.text === name
    if (!(
      (isName(guard.left) && guard.right.kind === ts.SyntaxKind.NullKeyword) ||
      (isName(guard.right) && guard.left.kind === ts.SyntaxKind.NullKeyword)
    ))
      return
    const declaration = first.declarationList.declarations.find((entry) => isName(entry.name))
    const owner = ts.findAncestor(loop, ts.isFunctionLike)
    if (!owner || !declaration?.initializer || declaration.type || ts.getJSDocType(declaration)) return
    const uses: ts.Identifier[] = []
    const opens = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (ts.isIdentifier(node) && isName(node) && node !== declaration.name && node !== store.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (
          ts.findAncestor(node, ts.isFunctionLike) !== owner ||
          ('name' in parent && parent.name === node) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          return true
        if (isInside(node, last)) uses.push(node)
        else if (!(isInside(node, branch.elseStatement!) || (isInside(node, body) && node.getStart(file) < statement.getStart(file))))
          return true
      }
      return ts.forEachChild(node, opens) === true
    }
    if (opens(owner) || uses.length < 2) return
    if ([store.left, ...uses].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    const fresh = freshName(name)
    edits.push({ start: store.left.getStart(file), end: store.left.end, text: `let ${fresh}` })
    for (const use of uses) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitNestedLoopCursor = (loop: ts.ForStatement): void => {
    const body = loop.statement
    const label = loop.parent
    const branch = label.parent
    if (!ts.isBlock(body) || !ts.isLabeledStatement(label) || !ts.isIfStatement(branch) || branch.elseStatement !== label) return
    const outer = branch.parent
    if (!ts.isBlock(outer) || !ts.isForStatement(outer.parent) || outer.parent.statement !== outer || outer.statements.at(-1) !== branch)
      return
    const first = body.statements[0]
    if (!first || !ts.isExpressionStatement(first)) return
    const store = first.expression
    if (!ts.isBinaryExpression(store) || store.operatorToken.kind !== ts.SyntaxKind.EqualsToken || !ts.isIdentifier(store.left)) return
    const source = unwrapParentheses(store.right)
    const name = store.left.text
    if (!ts.isIdentifier(source) || source.text === name) return
    const owner = ts.findAncestor(outer, ts.isFunctionLike)
    if (!owner || owner.parameters.some((parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === name)) return
    let declaration: ts.VariableDeclaration | undefined
    const reads: ts.Identifier[] = []
    const previousReads: ts.Identifier[] = []
    const opens = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== store.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(node, ts.isFunctionLike) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (
            declaration ||
            !parent.initializer ||
            parent.type ||
            ts.getJSDocType(parent) ||
            parent.parent.flags & ts.NodeFlags.BlockScoped
          )
            return true
          declaration = parent
          return false
        }
        if (
          ('name' in parent && parent.name === node) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          return true
        if (isInside(node, body) && node.getStart(file) >= first.end) reads.push(node)
        else if (node.getStart(file) >= outer.parent.getStart(file)) {
          if (!isInside(node, outer) || isInside(node, loop)) return true
          previousReads.push(node)
        }
      }
      return ts.forEachChild(node, opens) === true
    }
    if (
      opens(owner) ||
      !declaration ||
      declaration.getStart(file) >= loop.getStart(file) ||
      !reads.some((read) => ts.isPropertyAccessExpression(read.parent) && read.parent.expression === read)
    )
      return
    const resets = (statement: ts.Statement): boolean => {
      if (ts.isVariableStatement(statement)) return statement.declarationList.declarations.some((entry) => entry === declaration)
      if (!ts.isExpressionStatement(statement)) return false
      const expression = unwrapParentheses(statement.expression)
      return (
        ts.isBinaryExpression(expression) &&
        expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(expression.left) &&
        expression.left.text === name
      )
    }
    const resetBefore = (read: ts.Identifier): boolean => {
      if (ts.isBinaryExpression(read.parent) && read.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && read.parent.left === read)
        return true
      // On an outer-loop backedge, every prior observer must see a fresh
      // store in its own or an enclosing block before seeing the old cell.
      for (let node: ts.Node = read; node !== outer; node = node.parent) {
        const block = node.parent
        if (!ts.isBlock(block) || !ts.isStatement(node)) continue
        const index = block.statements.indexOf(node)
        if (index >= 0 && block.statements.slice(0, index).some(resets)) return true
      }
      return false
    }
    if (!previousReads.every(resetBefore)) return
    if ([store.left, ...reads].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    const fresh = freshName(name)
    edits.push({ start: store.left.getStart(file), end: store.left.end, text: `let ${fresh}` })
    for (const use of reads) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitTerminalFinallyCursor = (region: ts.TryStatement): void => {
    const body = region.parent
    const owner = body.parent
    if (!ts.isBlock(body) || !ts.isFunctionLike(owner) || body.statements.at(-1) !== region) return
    const cleanup = region.finallyBlock
    let guard = cleanup?.statements.at(-1)
    while (guard && ts.isIfStatement(guard) && !guard.elseStatement && ts.isIfStatement(guard.thenStatement)) guard = guard.thenStatement
    if (!guard || !ts.isIfStatement(guard) || guard.elseStatement || !ts.isForStatement(guard.thenStatement)) return
    let active = unwrapParentheses(guard.expression)
    while (ts.isBinaryExpression(active) && active.operatorToken.kind === ts.SyntaxKind.CommaToken) active = unwrapParentheses(active.right)
    if (!ts.isBinaryExpression(active) || active.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return
    const suffix: ts.Expression[] = []
    const commaItems = (operand: ts.Expression): void => {
      const item = unwrapParentheses(operand)
      if (ts.isBinaryExpression(item) && item.operatorToken.kind === ts.SyntaxKind.CommaToken) {
        commaItems(item.left)
        commaItems(item.right)
      } else suffix.push(item)
    }
    commaItems(active.right)
    const last = suffix.at(-1)
    if (!last || !ts.isIdentifier(last)) return
    const parameter = owner.parameters.find((entry) => ts.isIdentifier(entry.name) && entry.name.text === last.text)
    if (!parameter || parameter.type || ts.getJSDocType(parameter) || parameter.dotDotDotToken) return
    const store = suffix.find(
      (item): item is ts.BinaryExpression =>
        ts.isBinaryExpression(item) &&
        item.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(item.left) &&
        item.left.text === last.text &&
        ts.isIdentifier(unwrapParentheses(item.right))
    )
    if (!store || !ts.isIdentifier(store.left)) return
    const source = unwrapParentheses(store.right)
    if (!ts.isIdentifier(source) || source.text === last.text) return
    const condition = guard.thenStatement.condition && unwrapParentheses(guard.thenStatement.condition)
    if (
      !condition ||
      !ts.isBinaryExpression(condition) ||
      condition.operatorToken.kind !== ts.SyntaxKind.LessThanToken ||
      !ts.isPropertyAccessExpression(condition.right) ||
      ts.isPropertyAccessChain(condition.right) ||
      condition.right.name.text !== 'length' ||
      !ts.isIdentifier(condition.right.expression) ||
      condition.right.expression.text !== last.text
    )
      return
    const replacements: ts.Identifier[] = [store.left]
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === last.text && node !== parameter.name && node !== store.left) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (
          ts.findAncestor(node, ts.isFunctionLike) !== owner ||
          ('name' in parent && parent.name === node) ||
          ts.isShorthandPropertyAssignment(parent) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          return true
        if (node.getStart(file) >= store.end) {
          if (!isInside(node, active.right) && !isInside(node, guard.thenStatement)) return true
          replacements.push(node)
        }
      }
      return ts.forEachChild(node, observes) === true
    }
    if (observes(owner)) return
    const position = guard.getStart(file)
    if (edits.some((edit) => edit.end > position && edit.start < guard.end)) return
    const fresh = freshName(last.text)
    edits.push({ start: position, end: position, text: `{ let ${fresh}; ` })
    edits.push({ start: guard.end, end: guard.end, text: ' }' })
    for (const use of replacements) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitArithmeticCallSnapshot = (statement: ts.IfStatement): void => {
    let enclosing = statement
    while (ts.isIfStatement(enclosing.parent) && enclosing.parent.thenStatement === enclosing) enclosing = enclosing.parent
    const block = enclosing.parent
    if (!ts.isBlock(block)) return
    const owner = ts.findAncestor(statement, ts.isFunctionLike)
    if (!owner || ts.findAncestor(statement.parent, (node) => (node === owner ? 'quit' : ts.isTryStatement(node)))) return
    const arithmetic = (input: ts.Expression): boolean => {
      const value = unwrapParentheses(input)
      if (ts.isConditionalExpression(value)) return arithmetic(value.whenTrue) && arithmetic(value.whenFalse)
      return ts.isNumericLiteral(value) || (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.MinusToken)
    }
    const split = (earlier: ts.Expression, later: ts.Expression): void => {
      if (
        !ts.isBinaryExpression(earlier) ||
        earlier.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        !ts.isIdentifier(earlier.left) ||
        !ts.isConditionalExpression(unwrapParentheses(earlier.right)) ||
        !arithmetic(earlier.right)
      )
        return
      if (
        !ts.isBinaryExpression(later) ||
        later.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        !ts.isIdentifier(later.left) ||
        later.left.text !== earlier.left.text
      )
        return
      const call = unwrapParentheses(later.right)
      if (
        !ts.isCallExpression(call) ||
        ts.isCallChain(call) ||
        !ts.isIdentifier(call.expression) ||
        call.arguments.some(ts.isSpreadElement)
      )
        return
      const name = earlier.left.text
      const uses = call.arguments.filter((argument): argument is ts.Identifier => ts.isIdentifier(argument) && argument.text === name)
      if (uses.length !== 1) return
      const argument = uses[0]!
      let declaration: ts.VariableDeclaration | undefined
      const opens = (node: ts.Node): boolean => {
        if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
        if (ts.isIdentifier(node) && node.text === name) {
          const parent = node.parent
          if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
          if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) return true
          if (ts.isVariableDeclaration(parent) && parent.name === node) {
            if (
              declaration ||
              !parent.initializer ||
              parent.type ||
              ts.getJSDocType(parent) ||
              !ts.isVariableDeclarationList(parent.parent) ||
              (parent.parent.flags & ts.NodeFlags.Const) !== 0 ||
              !ts.isVariableStatement(parent.parent.parent) ||
              parent.parent.parent.parent !== block ||
              parent.end >= statement.getStart(file)
            )
              return true
            declaration = parent
          } else if (node !== argument && isInside(node, call)) return true
          else if (
            ('name' in parent && parent.name === node) ||
            ts.isLabeledStatement(parent) ||
            ts.isBreakStatement(parent) ||
            ts.isContinueStatement(parent)
          )
            return true
        }
        return ts.forEachChild(node, opens) === true
      }
      if (opens(owner) || !declaration) return
      if ([earlier.left, argument].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
      const fresh = freshName(name)
      const start = statement.getStart(file)
      // These operands execute consecutively. Keep the arithmetic and its
      // single consumer in place while the call overwrites the original cell.
      const needsBlock = !ts.isBlock(statement.parent)
      edits.push({ start, end: start, text: `${needsBlock ? '{ ' : ''}let ${fresh}; ` })
      if (needsBlock) edits.push({ start: statement.end, end: statement.end, text: ' }' })
      for (const use of [earlier.left, argument]) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
    }
    const inspect = (input: ts.Expression): void => {
      const value = unwrapParentheses(input)
      if (!ts.isBinaryExpression(value)) return
      if (value.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || value.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
        inspect(value.left)
        inspect(value.right)
      } else if (value.operatorToken.kind === ts.SyntaxKind.CommaToken) {
        const operands: ts.Expression[] = []
        const append = (input: ts.Expression): void => {
          const item = unwrapParentheses(input)
          if (ts.isBinaryExpression(item) && item.operatorToken.kind === ts.SyntaxKind.CommaToken) {
            append(item.left)
            append(item.right)
          } else operands.push(item)
        }
        append(value)
        for (let index = 1; index < operands.length; index++) split(operands[index - 1]!, operands[index]!)
        for (const operand of operands) inspect(operand)
      }
    }
    inspect(statement.expression)
  }
  const splitReturningCaseCallSnapshot = (statement: ts.ExpressionStatement): void => {
    const arm = statement.parent
    if (!ts.isCaseClause(arm) && !ts.isDefaultClause(arm)) return
    const store = unwrapParentheses(statement.expression)
    if (!ts.isBinaryExpression(store) || store.operatorToken.kind !== ts.SyntaxKind.EqualsToken || !ts.isIdentifier(store.left)) return
    const call = unwrapParentheses(store.right)
    if (!ts.isCallExpression(call) || ts.isCallChain(call)) return
    const tail = arm.statements.slice(arm.statements.indexOf(statement) + 1)
    const exit = tail.at(-1)
    if (!exit || !ts.isReturnStatement(exit)) return
    if (!tail.slice(0, -1).every((item) => ts.isExpressionStatement(item) || ts.isVariableStatement(item))) return
    const owner = ts.findAncestor(arm, (node) => ts.isFunctionLike(node) || ts.isClassLike(node))
    if (!owner || !ts.isFunctionLike(owner)) return
    if (ts.findAncestor(arm, (node) => (node === owner ? 'quit' : ts.isIterationStatement(node, false) || ts.isTryStatement(node)))) return
    const target = store.left
    const uses: ts.Identifier[] = []
    let alias = false
    let declaration: ts.VariableDeclaration | undefined
    const opens = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === target.text && node !== target) {
        const use = node.parent
        if (ts.isPropertyAccessExpression(use) && use.name === node) return false
        if (ts.findAncestor(use, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner) return true
        if (ts.isVariableDeclaration(use) && use.name === node) {
          if (
            declaration ||
            use.type ||
            ts.getJSDocType(use) ||
            (use.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
            !ts.isVariableDeclarationList(use.parent) ||
            !ts.isVariableStatement(use.parent.parent)
          )
            return true
          declaration = use
        } else if (isInside(node, arm) && node.getStart(file) >= statement.end) {
          const initialized = ts.isVariableDeclaration(use) && use.initializer === node
          if (
            !initialized &&
            !(ts.isCallExpression(use) && use.arguments.includes(node)) &&
            !((ts.isPropertyAccessExpression(use) || ts.isElementAccessExpression(use)) && use.expression === node) &&
            !(ts.isBinaryExpression(use) && use.operatorToken.kind === ts.SyntaxKind.EqualsToken && use.right === node) &&
            !ts.isReturnStatement(use)
          )
            return true
          alias ||= initialized
          uses.push(node)
        } else if ('name' in use && use.name === node) return true
      }
      return ts.forEachChild(node, opens) === true
    }
    if (
      opens(owner) ||
      !declaration ||
      !alias ||
      [target, ...uses].some((node) => edits.some((edit) => edit.start < node.end && edit.end > node.getStart(file)))
    )
      return
    // The clause returns before another path can observe the overwritten
    // cell. The copied alias still holds the exact original call result.
    const fresh = freshName(target.text)
    edits.push({ start: target.getStart(file), end: target.end, text: `const ${fresh}` })
    for (const use of uses) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitCaseGuardedReceiverSnapshot = (statement: ts.ExpressionStatement): void => {
    const arm = statement.parent
    if (!ts.isCaseClause(arm) && !ts.isDefaultClause(arm)) return
    const owner = ts.findAncestor(arm, (node) => ts.isFunctionLike(node) || ts.isClassLike(node))
    if (!owner || !ts.isFunctionLike(owner)) return
    if (ts.findAncestor(arm, (node) => (node === owner ? 'quit' : ts.isIterationStatement(node, false)))) return
    const store = unwrapParentheses(statement.expression)
    if (
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.left) ||
      !ts.isPropertyAccessExpression(unwrapParentheses(store.right))
    )
      return
    const target = store.left
    const next = arm.statements[arm.statements.indexOf(statement) + 1]
    if (!next || !ts.isExpressionStatement(next)) return
    const guard = unwrapParentheses(next.expression)
    if (!ts.isBinaryExpression(guard) || guard.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return
    const comparison = unwrapParentheses(guard.left)
    if (!ts.isBinaryExpression(comparison) || comparison.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken) return
    const left = unwrapParentheses(comparison.left)
    const right = unwrapParentheses(comparison.right)
    const tested = left.kind === ts.SyntaxKind.NullKeyword ? right : right.kind === ts.SyntaxKind.NullKeyword ? left : null
    if (!tested || !ts.isIdentifier(tested) || tested.text !== target.text) return
    const uses = [target, tested]
    let declaration: ts.VariableDeclaration | undefined
    const opens = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === target.text && node !== target && node !== tested) {
        const use = node.parent
        if (ts.isPropertyAccessExpression(use) && use.name === node) return false
        if (ts.findAncestor(use, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner) return true
        if (ts.isVariableDeclaration(use) && use.name === node) {
          if (
            declaration ||
            use.type ||
            ts.getJSDocType(use) ||
            (use.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
            !ts.isVariableDeclarationList(use.parent) ||
            !ts.isVariableStatement(use.parent.parent)
          )
            return true
          declaration = use
        } else if (node.getStart(file) >= statement.end) {
          if (
            !isInside(node, guard.right) ||
            (!ts.isPropertyAccessExpression(use) && !ts.isElementAccessExpression(use)) ||
            use.expression !== node
          )
            return true
          uses.push(node)
        } else if ('name' in use && use.name === node) return true
      }
      return ts.forEachChild(node, opens) === true
    }
    if (
      opens(owner) ||
      !declaration ||
      uses.length < 3 ||
      edits.some((edit) => edit.start < next.end && edit.end >= statement.getStart(file))
    )
      return
    // Both the null check and guarded member uses follow this store in the
    // same clause. No later clause or captured activation can read the old cell.
    const fresh = freshName(target.text)
    edits.push({ start: target.getStart(file), end: target.end, text: `const ${fresh}` })
    for (const use of uses.slice(1)) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitTerminalCaseGuardSnapshot = (statement: ts.ExpressionStatement): void => {
    const arm = statement.parent
    if (!ts.isCaseClause(arm) || arm.statements.at(-2) !== statement) return
    const exit = arm.statements.at(-1)!
    if (!ts.isBreakStatement(exit) || exit.label) return
    const selection = arm.parent.parent
    if (!ts.isBlock(selection.parent) || selection.parent.statements.at(-1) !== selection) return
    const owner = selection.parent.parent
    if (!ts.isFunctionLike(owner)) return
    const guarded = unwrapParentheses(statement.expression)
    if (!ts.isBinaryExpression(guarded) || guarded.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return
    const mask = unwrapParentheses(guarded.left)
    if (!ts.isBinaryExpression(mask) || mask.operatorToken.kind !== ts.SyntaxKind.AmpersandToken) return
    if (!ts.isIdentifier(mask.left) || !ts.isNumericLiteral(mask.right)) return
    const name = mask.left.text
    const tail = unwrapParentheses(guarded.right)
    let first = tail
    while (ts.isBinaryExpression(first) && first.operatorToken.kind === ts.SyntaxKind.CommaToken) first = unwrapParentheses(first.left)
    if (
      first === tail ||
      !ts.isBinaryExpression(first) ||
      first.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(first.left) ||
      first.left.text !== name ||
      first.right.kind !== ts.SyntaxKind.NullKeyword
    )
      return
    const assignment = first.left
    const reads: ts.Identifier[] = []
    let declaration: ts.VariableDeclaration | undefined
    const opens = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (
            declaration ||
            !parent.initializer ||
            !ts.isPropertyAccessExpression(unwrapParentheses(parent.initializer)) ||
            parent.type ||
            ts.getJSDocType(parent) ||
            !ts.isVariableDeclarationList(parent.parent) ||
            !ts.isVariableStatement(parent.parent.parent) ||
            parent.parent.parent.parent !== selection.parent ||
            parent.end >= selection.getStart(file) ||
            (parent.parent.flags & ts.NodeFlags.Const) !== 0
          )
            return true
          declaration = parent
        } else if (node !== assignment) {
          if (
            ('name' in parent && parent.name === node) ||
            ts.isLabeledStatement(parent) ||
            ts.isBreakStatement(parent) ||
            ts.isContinueStatement(parent)
          )
            return true
          if (isInside(node, tail)) {
            if (node.getStart(file) < first.end) return true
            reads.push(node)
          }
        }
      }
      return ts.forEachChild(node, opens) === true
    }
    if (
      opens(owner) ||
      !declaration ||
      claimed.has(declaration) ||
      !reads.some((read) => {
        const store = plainStoreTo(read)
        return store && ts.isPropertyAccessExpression(unwrapParentheses(store.right))
      })
    )
      return
    if ([assignment, ...reads].some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    const fresh = freshName(name)
    const start = statement.getStart(file)
    edits.push({ start, end: start, text: `let ${fresh} = null; ` })
    for (const use of [assignment, ...reads]) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
  }
  const splitGuardedPeerInitializer = (branch: ts.IfStatement): void => {
    if (!ts.isBlock(branch.thenStatement) || !branch.elseStatement) return
    const [initial, replacement] = branch.thenStatement.statements
    if (
      !initial ||
      !ts.isVariableStatement(initial) ||
      initial.declarationList.declarations.length !== 1 ||
      (initial.declarationList.flags & ts.NodeFlags.BlockScoped) !== 0 ||
      !replacement ||
      !ts.isExpressionStatement(replacement)
    )
      return
    const declaration = initial.declarationList.declarations[0]!
    if (
      !ts.isIdentifier(declaration.name) ||
      !declaration.initializer ||
      declaration.type ||
      ts.getJSDocType(declaration) ||
      claimed.has(declaration)
    )
      return
    const picked = unwrapParentheses(declaration.initializer)
    if (!ts.isPropertyAccessExpression(picked) || ts.isPropertyAccessChain(picked)) return
    const name = declaration.name.text
    const isName = (node: ts.Node): node is ts.Identifier => ts.isIdentifier(node) && node.text === name
    const assignmentOf = (statement: ts.Statement | undefined): ts.BinaryExpression | null => {
      if (!statement || !ts.isExpressionStatement(statement)) return null
      const expression = unwrapParentheses(statement.expression)
      return ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.EqualsToken && isName(expression.left)
        ? expression
        : null
    }
    const store = assignmentOf(replacement)
    const alternate = assignmentOf(ts.isBlock(branch.elseStatement) ? branch.elseStatement.statements[0] : branch.elseStatement)
    const selected = store && unwrapParentheses(store.right)
    if (!alternate || !selected || !ts.isConditionalExpression(selected)) return
    const test = unwrapParentheses(selected.condition)
    if (
      !ts.isBinaryExpression(test) ||
      (test.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken &&
        test.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken)
    )
      return
    const left = unwrapParentheses(test.left)
    const right = unwrapParentheses(test.right)
    const compared =
      isName(left) && right.kind === ts.SyntaxKind.NullKeyword
        ? left
        : isName(right) && left.kind === ts.SyntaxKind.NullKeyword
          ? right
          : null
    const unequal = test.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken
    const member = unwrapParentheses(unequal ? selected.whenTrue : selected.whenFalse)
    const empty = unwrapParentheses(unequal ? selected.whenFalse : selected.whenTrue)
    if (
      !compared ||
      empty.kind !== ts.SyntaxKind.NullKeyword ||
      !ts.isPropertyAccessExpression(member) ||
      ts.isPropertyAccessChain(member) ||
      !isName(member.expression)
    )
      return

    const owner = ts.findAncestor(branch, ts.isFunctionLike)
    if (!owner || ts.findAncestor(branch.parent, (node) => (node === owner ? 'quit' : ts.isTryStatement(node)))) return
    const opens = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (isName(node) && node !== declaration.name && node !== compared && node !== member.expression) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (
          ts.findAncestor(parent, (candidate) => ts.isFunctionLike(candidate) || ts.isClassLike(candidate)) !== owner ||
          ('name' in parent && parent.name === node) ||
          isInside(node, initial) ||
          isInside(node, selected)
        )
          return true
      }
      return ts.forEachChild(node, opens) === true
    }
    if (opens(owner)) return
    const start = initial.declarationList.getStart(file)
    const changed = [declaration.name, compared, member.expression]
    if (
      edits.some(
        (edit) =>
          (edit.start < start + 3 && edit.end > start) || changed.some((use) => edit.start < use.end && edit.end > use.getStart(file))
      )
    )
      return
    const fresh = freshName(name)
    // Keep the original var's hoisting and both named Gets at their original
    // evaluation sites. Only the short-lived peer gets an independent cell.
    edits.push({ start, end: start + 3, text: `var ${name}; const` })
    for (const use of changed) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
    claimed.add(declaration)
  }
  const splitLoopMemberSnapshot = (loop: ts.ForStatement): void => {
    const list = loop.initializer
    const body = loop.statement
    if (!list || !ts.isVariableDeclarationList(list) || (list.flags & ts.NodeFlags.BlockScoped) !== 0 || !ts.isBlock(body)) return
    const owner = ts.findAncestor(loop, ts.isFunctionLike)
    if (!owner) return
    for (const declaration of list.declarations) {
      if (
        !ts.isIdentifier(declaration.name) ||
        declaration.initializer ||
        declaration.type ||
        ts.getJSDocType(declaration) ||
        claimed.has(declaration)
      )
        continue
      const name = declaration.name.text
      const isName = (node: ts.Node): node is ts.Identifier => ts.isIdentifier(node) && node.text === name
      const initialization = body.statements.find(
        (statement) =>
          ts.isExpressionStatement(statement) &&
          ts.isBinaryExpression(statement.expression) &&
          plainStoreTo(isName(statement.expression.left) ? statement.expression.left : undefined) === statement.expression
      )
      if (!initialization || !ts.isExpressionStatement(initialization) || !ts.isBinaryExpression(initialization.expression)) continue
      const { left, right } = initialization.expression
      if (
        !ts.isPropertyAccessExpression(right) ||
        ts.isPropertyAccessChain(right) ||
        !ts.isIdentifier(right.expression) ||
        isName(right.expression)
      )
        continue
      const reads: ts.Identifier[] = []
      const otherUses: ts.Identifier[] = []
      let call = false
      let nullCheck = false
      const opens = (node: ts.Node): boolean => {
        if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
        if (isName(node) && node !== declaration.name && node !== left) {
          const parent = node.parent
          if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
          if (
            ts.findAncestor(parent, (candidate) => ts.isFunctionLike(candidate) || ts.isClassLike(candidate)) !== owner ||
            ('name' in parent && parent.name === node) ||
            ts.isLabeledStatement(parent) ||
            ts.isBreakStatement(parent) ||
            ts.isContinueStatement(parent)
          )
            return true
          if (isInside(node, loop)) {
            if (!isInside(node, body) || node.getStart(file) < initialization.end) return true
            const argument = ts.isCallExpression(parent) && parent.arguments.includes(node)
            const comparison =
              ts.isBinaryExpression(parent) &&
              (parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
                parent.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken) &&
              (parent.left === node ? parent.right : parent.left).kind === ts.SyntaxKind.NullKeyword
            if (!argument && !comparison) return true
            call ||= argument
            nullCheck ||= comparison
            reads.push(node)
          } else otherUses.push(node)
        }
        return ts.forEachChild(node, opens) === true
      }
      if (opens(owner) || !call || !nullCheck) continue
      const reset = plainStoreTo(otherUses[0])
      if (
        !reset ||
        reset.getStart(file) < loop.end ||
        !ts.isExpressionStatement(reset.parent) ||
        !ts.isBlock(reset.parent.parent) ||
        !otherUses.slice(1).every((use) => use.getStart(file) >= reset.end && isInside(use, reset.parent.parent))
      )
        continue
      const changed = [left, ...reads]
      if (changed.some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) continue
      const snapshot = freshName(name)
      // Each entered iteration owns this Get and its normal uses. All other
      // observers still use the original hoisted var after a separate store.
      edits.push({ start: left.getStart(file), end: left.end, text: `const ${snapshot}` })
      for (const read of reads) edits.push({ start: read.getStart(file), end: read.end, text: snapshot })
      claimed.add(declaration)
    }
  }
  const splitInitializedMemberTraversal = (loop: ts.ForStatement): void => {
    const list = loop.initializer
    const body = loop.statement
    if (
      !list ||
      !ts.isVariableDeclarationList(list) ||
      (list.flags & ts.NodeFlags.BlockScoped) !== 0 ||
      !ts.isBlock(loop.parent) ||
      !ts.isBlock(body) ||
      loop.incrementor
    )
      return
    const [binding, ...siblings] = list.declarations
    if (
      !binding ||
      !ts.isIdentifier(binding.name) ||
      !binding.initializer ||
      !ts.isIdentifier(binding.initializer) ||
      binding.type ||
      ts.getJSDocType(binding) ||
      siblings.some((other) => !ts.isIdentifier(other.name) || other.initializer || other.type)
    )
      return
    const name = binding.name.text
    if (binding.initializer.text === name) return
    const named = (node: ts.Node | undefined): node is ts.Identifier => !!node && ts.isIdentifier(node) && node.text === name
    const test = loop.condition && unwrapParentheses(loop.condition)
    const tail = body.statements.at(-1)
    if (
      !test ||
      !ts.isBinaryExpression(test) ||
      test.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken ||
      !(
        (named(test.left) && test.right.kind === ts.SyntaxKind.NullKeyword) ||
        (named(test.right) && test.left.kind === ts.SyntaxKind.NullKeyword)
      ) ||
      !tail ||
      !ts.isExpressionStatement(tail) ||
      !ts.isBinaryExpression(tail.expression)
    )
      return
    const { left, right } = tail.expression
    if (
      !named(left) ||
      plainStoreTo(left) !== tail.expression ||
      !ts.isPropertyAccessExpression(right) ||
      ts.isPropertyAccessChain(right) ||
      !named(right.expression)
    )
      return
    const owner = ts.findAncestor(loop, ts.isFunctionLike)
    if (!owner || ts.findAncestor(loop, (scope) => (scope === owner ? 'quit' : ts.isTryStatement(scope)))) return
    const uses: ts.Identifier[] = []
    let laterRead = false
    const resetBefore = (read: ts.Identifier): boolean => {
      for (let child: ts.Node = read; child !== owner; child = child.parent) {
        if (!ts.isStatement(child) || !ts.isBlock(child.parent)) continue
        for (const prior of child.parent.statements) {
          if (prior === child) break
          if (prior.getStart(file) < loop.end || !ts.isExpressionStatement(prior) || !ts.isBinaryExpression(prior.expression)) continue
          const target = prior.expression.left
          if (named(target) && plainStoreTo(target) === prior.expression) return true
        }
      }
      return false
    }
    const opens = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (named(node) && node !== binding.name) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (
          ts.findAncestor(parent, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner ||
          ('name' in parent && parent.name === node) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          return true
        if (isInside(node, loop)) uses.push(node)
        else if (!plainStoreTo(node)) {
          laterRead = true
          if (!resetBefore(node)) return true
        }
      }
      return ts.forEachChild(node, opens) === true
    }
    if (opens(owner) || !laterRead || claimed.has(binding)) return
    const start = list.getStart(file)
    const names = [binding, ...siblings].map((declaration) => declaration.name.getText(file)).join(', ')
    const editsNeeded = [binding.name, ...uses]
    if (editsNeeded.some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    const fresh = freshName(name)
    edits.push({ start: loop.getStart(file), end: loop.getStart(file), text: `var ${names}; ` })
    edits.push({ start, end: start + 3, text: 'let' })
    if (siblings.length) edits.push({ start: binding.end, end: list.end, text: '' })
    for (const use of editsNeeded) edits.push({ start: use.getStart(file), end: use.end, text: fresh })
    claimed.add(binding)
  }
  const splitMemberAliasBeforeReset = (statement: ts.VariableStatement): void => {
    const list = statement.declarationList
    const block = statement.parent
    if (!ts.isBlock(block) || (list.flags & ts.NodeFlags.BlockScoped) !== 0) return
    const [alias, ...siblings] = list.declarations
    if (
      !alias ||
      !ts.isIdentifier(alias.name) ||
      !alias.initializer ||
      !ts.isIdentifier(alias.initializer) ||
      alias.name.text === alias.initializer.text ||
      alias.type ||
      ts.getJSDocType(alias) ||
      claimed.has(alias)
    )
      return
    const name = alias.name.text
    const isName = (node: ts.Node): node is ts.Identifier => ts.isIdentifier(node) && node.text === name
    const index = block.statements.indexOf(statement)
    const next = block.statements[index + 1]
    const sibling = siblings[0]
    const loaded = sibling
      ? sibling.initializer
      : next && ts.isVariableStatement(next) && next.declarationList.declarations.length === 1
        ? next.declarationList.declarations[0]!.initializer
        : next &&
            ts.isExpressionStatement(next) &&
            ts.isBinaryExpression(next.expression) &&
            next.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            ts.isIdentifier(next.expression.left)
          ? next.expression.right
          : undefined
    const following = sibling ? next : block.statements[index + 2]
    if (
      !loaded ||
      !ts.isPropertyAccessExpression(loaded) ||
      ts.isPropertyAccessChain(loaded) ||
      !isName(loaded.expression) ||
      !following ||
      !ts.isExpressionStatement(following) ||
      !ts.isBinaryExpression(following.expression)
    )
      return
    const savedFields = [loaded]
    for (const other of siblings.slice(1)) {
      const read = other.initializer
      if (!read || !ts.isPropertyAccessExpression(read) || ts.isPropertyAccessChain(read) || !isName(read.expression)) return
      savedFields.push(read)
    }
    const reset = following.expression
    if (
      !isName(reset.left) ||
      plainStoreTo(reset.left) !== reset ||
      !ts.isPropertyAccessExpression(reset.right) ||
      ts.isPropertyAccessChain(reset.right) ||
      !isName(reset.right.expression)
    )
      return
    const resetFieldName = reset.right.name.text
    if (savedFields.some((field) => field.name.text === resetFieldName)) return
    const owner = ts.findAncestor(block, ts.isFunctionLike)
    if (!owner || ts.findAncestor(block, (scope) => (scope === owner ? 'quit' : ts.isTryStatement(scope)))) return

    const overwrittenOutside = (read: ts.Identifier): boolean => {
      if (plainStoreTo(read)) return true
      for (let child: ts.Node = read; child !== owner; child = child.parent) {
        const parent = child.parent
        if (!parent) return false
        if (!ts.isStatement(child) || !ts.isBlock(parent)) continue
        for (const prior of parent.statements) {
          if (prior === child) break
          if (prior.getStart(file) < block.end || !ts.isExpressionStatement(prior) || !ts.isBinaryExpression(prior.expression)) continue
          const left = prior.expression.left
          if (isName(left) && plainStoreTo(left) === prior.expression) return true
        }
      }
      return false
    }
    const resetReceiver = reset.right.expression
    const opens = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (
        isName(node) &&
        node !== alias.name &&
        !savedFields.some((field) => field.expression === node) &&
        node !== reset.left &&
        node !== resetReceiver
      ) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (
          ts.findAncestor(parent, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner ||
          ('name' in parent && parent.name === node) ||
          ts.isLabeledStatement(parent) ||
          ts.isBreakStatement(parent) ||
          ts.isContinueStatement(parent)
        )
          return true
        if (isInside(node, block)) {
          if (node.getStart(file) < reset.end) return true
        } else if (node.getStart(file) < block.end || !overwrittenOutside(node)) return true
      }
      return ts.forEachChild(node, opens) === true
    }
    if (opens(owner)) return

    const separator =
      sibling &&
      list
        .getChildren(file)
        .flatMap((node) => node.getChildren(file))
        .find((node) => node.kind === ts.SyntaxKind.CommaToken && node.getStart(file) >= alias.end && node.end <= sibling.getStart(file))
    if (sibling && !separator) return
    const start = list.getStart(file)
    const savedReceivers = savedFields.map((field) => field.expression)
    const changed = [alias.name, ...savedReceivers, reset.right.expression, ...(separator ? [separator] : [])]
    if (
      edits.some(
        (edit) =>
          (edit.start < start + 3 && edit.end > start) || changed.some((use) => edit.start < use.end && edit.end > use.getStart(file))
      )
    )
      return
    const snapshot = freshName(name)
    // Keep both Gets and the overwrite at their original evaluation points.
    // The hoisted var is observed only after the later store.
    edits.push({ start, end: start + 3, text: `var ${name}; const` })
    for (const use of [alias.name, ...savedReceivers, reset.right.expression])
      edits.push({ start: use.getStart(file), end: use.end, text: snapshot })
    if (separator) edits.push({ start: separator.getStart(file), end: separator.end, text: '; var ' })
    claimed.add(alias)
  }
  const splitLinkedFieldSwapSeed = (statement: ts.VariableStatement): void => {
    const list = statement.declarationList
    const block = statement.parent
    if (
      !ts.isBlock(block) ||
      block.statements.length !== 3 ||
      block.statements[0] !== statement ||
      !ts.isIfStatement(block.parent) ||
      block.parent.thenStatement !== block ||
      (list.flags & ts.NodeFlags.BlockScoped) !== 0 ||
      list.declarations.length !== 1
    )
      return
    const alias = list.declarations[0]!
    if (!ts.isIdentifier(alias.name) || !alias.initializer || alias.type || ts.getJSDocType(alias) || claimed.has(alias)) return
    const field = (node: ts.Node) =>
      ts.isPropertyAccessExpression(node) && !ts.isPropertyAccessChain(node) && ts.isIdentifier(node.expression)
        ? { receiver: node.expression.text, key: node.name.text }
        : null
    const store = (node: ts.Statement): ts.BinaryExpression | null =>
      ts.isExpressionStatement(node) &&
      ts.isBinaryExpression(node.expression) &&
      node.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken
        ? node.expression
        : null
    const original = field(unwrapParentheses(alias.initializer))
    const first = store(block.statements[1]!)
    const second = store(block.statements[2]!)
    const left = first && field(first.left)
    const right = first && field(first.right)
    const replaced = second && field(second.left)
    const name = alias.name.text
    if (
      !original ||
      !left ||
      !right ||
      !replaced ||
      !second ||
      !ts.isIdentifier(second.right) ||
      second.right.text !== name ||
      original.receiver === name ||
      right.receiver === name ||
      original.receiver !== left.receiver ||
      original.key !== left.key ||
      right.receiver === left.receiver ||
      right.key !== left.key ||
      replaced.receiver !== right.receiver ||
      replaced.key !== right.key
    )
      return

    const owner = ts.findAncestor(block, ts.isFunctionLike)
    if (!owner || owner.parameters.some(({ name: parameter }) => ts.isIdentifier(parameter) && parameter.text === name)) return
    const uses: ts.Identifier[] = []
    const opens = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (ts.isIdentifier(node) && node.text === name && node !== alias.name && node !== second.right) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (
          ts.findAncestor(parent, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner ||
          ('name' in parent && parent.name === node) ||
          node.getStart(file) < block.end
        )
          return true
        uses.push(node)
      }
      return ts.forEachChild(node, opens) === true
    }
    if (opens(owner) || uses.length < 2) return
    const reset = plainStoreTo(uses[0])
    if (!reset || reset.right.kind !== ts.SyntaxKind.NullKeyword) return
    let initializer: ts.Expression = reset
    while (ts.isParenthesizedExpression(initializer.parent)) initializer = initializer.parent
    const holder = initializer.parent
    if (
      !ts.isVariableDeclaration(holder) ||
      holder.initializer !== initializer ||
      !ts.isVariableDeclarationList(holder.parent) ||
      !ts.isVariableStatement(holder.parent.parent)
    )
      return
    const resetStatement = holder.parent.parent
    const resetBlock = resetStatement.parent
    if (!ts.isBlock(resetBlock) || uses.slice(1).some((use) => !isInside(use, resetBlock) || use.getStart(file) < resetStatement.end))
      return

    const changed = [alias.name, second.right]
    if (changed.some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    const snapshot = freshName(name)
    // Keep the swap at its original evaluation points. The existing hoisted
    // cell is only observed after the later null seed has run.
    edits.push({ start: alias.name.getStart(file), end: alias.name.end, text: `${name}; const ${snapshot}` })
    edits.push({ start: second.right.getStart(file), end: second.right.end, text: snapshot })
    claimed.add(alias)
  }
  const splitGuardedReducerAction = (statement: ts.ExpressionStatement, store: ts.BinaryExpression): void => {
    const arm = statement.parent
    if (!ts.isBlock(arm) || !ts.isIfStatement(arm.parent) || arm.parent.thenStatement !== arm || !ts.isIdentifier(store.left)) return
    const branch = arm.parent
    const body = branch.parent
    if (!ts.isBlock(body) || !ts.isIterationStatement(body.parent, false) || body.parent.statement !== body) return
    const owner = ts.findAncestor(body, ts.isFunctionLike)
    const source = unwrapParentheses(store.right)
    if (!owner || !ts.isPropertyAccessExpression(source) || ts.isPropertyAccessChain(source) || !ts.isIdentifier(source.expression)) return
    const name = store.left.text
    const first = body.statements[0]
    if (!first || !ts.isVariableStatement(first)) return
    const seed = first.declarationList.declarations.find((one) => ts.isIdentifier(one.name) && one.name.text === name)
    const initializer = seed?.initializer
    if (
      !seed ||
      !initializer ||
      !ts.isBinaryExpression(initializer) ||
      initializer.operatorToken.kind !== ts.SyntaxKind.AmpersandToken ||
      !(
        ts.isNumericLiteral(initializer.right) ||
        (ts.isPrefixUnaryExpression(initializer.right) &&
          initializer.right.operator === ts.SyntaxKind.MinusToken &&
          ts.isNumericLiteral(initializer.right.operand))
      ) ||
      !ts.isPropertyAccessExpression(initializer.left) ||
      !ts.isIdentifier(initializer.left.expression) ||
      initializer.left.expression.text !== source.expression.text ||
      initializer.left.name.text === source.name.text ||
      seed.type ||
      ts.getJSDocType(seed)
    )
      return
    const index = arm.statements.indexOf(statement)
    const observe = arm.statements[index + 1]
    const update = arm.statements[index + 2]
    if (!observe || !update || update !== arm.statements.at(-1) || !ts.isExpressionStatement(observe) || !ts.isExpressionStatement(update))
      return
    const optional = unwrapParentheses(observe.expression)
    const assignment = unwrapParentheses(update.expression)
    if (
      !ts.isBinaryExpression(optional) ||
      optional.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken ||
      !ts.isBinaryExpression(assignment) ||
      assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(assignment.left)
    )
      return
    const choice = unwrapParentheses(assignment.right)
    if (!ts.isConditionalExpression(choice)) return
    const firstCall = unwrapParentheses(optional.right)
    const nextCall = unwrapParentheses(choice.whenFalse)
    const [diagnosticAction, action] = [firstCall, nextCall].map((call) => {
      if (!ts.isCallExpression(call) || ts.isCallChain(call) || !ts.isIdentifier(call.expression) || call.arguments.length !== 2)
        return null
      const [state, action] = call.arguments
      return state &&
        action &&
        ts.isIdentifier(state) &&
        ts.isIdentifier(action) &&
        state.text === assignment.left.getText(file) &&
        action.text === name
        ? action
        : null
    })
    if (
      !diagnosticAction ||
      !action ||
      !ts.isCallExpression(firstCall) ||
      !ts.isCallExpression(nextCall) ||
      firstCall.expression.getText(file) !== nextCall.expression.getText(file)
    )
      return

    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (
        ts.isIdentifier(node) &&
        node.text === name &&
        node !== seed.name &&
        node !== store.left &&
        node !== diagnosticAction &&
        node !== action
      ) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (
          ts.findAncestor(parent, (scope) => ts.isFunctionLike(scope) || ts.isClassLike(scope)) !== owner ||
          ('name' in parent && parent.name === node) ||
          !isInside(node, body) ||
          node.getStart(file) < first.end
        )
          return true
        if (node.getStart(file) >= statement.end && !inSeparateBranch(store, node, body)) return true
      }
      return ts.forEachChild(node, observes) === true
    }
    const changed = [store.left, diagnosticAction, action]
    if (observes(owner) || changed.some((use) => edits.some((edit) => edit.start < use.end && edit.end > use.getStart(file)))) return
    const snapshot = freshName(name)
    // The branch reads the action exactly once; the next iteration starts
    // again with the original numeric seed regardless of this branch.
    edits.push({ start: store.left.getStart(file), end: store.left.end, text: `const ${snapshot}` })
    for (const use of [diagnosticAction, action]) edits.push({ start: use.getStart(file), end: use.end, text: snapshot })
  }
  const splitGuardedMemberCallSnapshot = (statement: ts.ExpressionStatement): boolean => {
    const block = statement.parent
    const condition = unwrapParentheses(statement.expression)
    if (
      !ts.isBlock(block) ||
      !ts.isFunctionLike(block.parent) ||
      !ts.isBinaryExpression(condition) ||
      condition.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken
    )
      return false
    const owner = block.parent
    const test = unwrapParentheses(condition.left)
    if (!ts.isBinaryExpression(test) || test.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken) return false
    const left = unwrapParentheses(test.left)
    const right = unwrapParentheses(test.right)
    const selector = ts.isPropertyAccessExpression(left) ? left : right
    const tag = selector === left ? right : left
    if (
      !ts.isPropertyAccessExpression(selector) ||
      ts.isPropertyAccessChain(selector) ||
      !ts.isIdentifier(selector.expression) ||
      (!ts.isNumericLiteral(tag) && !ts.isStringLiteralLike(tag))
    )
      return false
    const [reset, continuation, ...rest] = sequenceTermsOf(condition.right)
    if (
      !reset ||
      !continuation ||
      rest.length ||
      !ts.isBinaryExpression(reset) ||
      reset.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(reset.left) ||
      !ts.isPropertyAccessExpression(reset.right) ||
      ts.isPropertyAccessChain(reset.right) ||
      !ts.isIdentifier(reset.right.expression) ||
      reset.right.expression.text !== selector.expression.text ||
      reset.right.name.text === selector.name.text ||
      !ts.isBinaryExpression(continuation) ||
      continuation.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken
    )
      return false
    const name = reset.left.text
    const present = unwrapParentheses(continuation.left)
    const member = reset.right
    const call = unwrapParentheses(continuation.right)
    if (
      !ts.isBinaryExpression(present) ||
      present.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken ||
      !ts.isCallExpression(call) ||
      ts.isCallChain(call) ||
      !ts.isIdentifier(call.expression) ||
      call.expression.text === name ||
      call.arguments.length !== 1
    )
      return false
    const operand =
      present.left.kind === ts.SyntaxKind.NullKeyword
        ? present.right
        : present.right.kind === ts.SyntaxKind.NullKeyword
          ? present.left
          : null
    const argument = unwrapParentheses(call.arguments[0]!)
    if (
      !operand ||
      !ts.isIdentifier(operand) ||
      operand.text !== name ||
      !ts.isIdentifier(argument) ||
      argument.text !== name ||
      owner.parameters.some(({ name: binding }) => ts.isIdentifier(binding) && binding.text === name)
    )
      return false
    let declaration: ts.VariableDeclaration | undefined
    const observes = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments'))) return true
      if (ts.isIdentifier(node) && node.text === name && node !== reset.left && node !== operand && node !== argument) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) return true
        if (ts.isVariableDeclaration(parent) && parent.name === node) {
          if (
            declaration ||
            parent.type ||
            ts.getJSDocType(parent) ||
            !parent.initializer ||
            parent.parent.flags & ts.NodeFlags.BlockScoped ||
            parent.parent.parent.parent !== block
          )
            return true
          const initializer = unwrapParentheses(parent.initializer)
          if (
            !ts.isPropertyAccessExpression(initializer) ||
            ts.isPropertyAccessChain(initializer) ||
            !ts.isIdentifier(initializer.expression) ||
            initializer.expression.text !== selector.expression.getText(file) ||
            initializer.name.text === member.name.text ||
            parent.end >= statement.getStart(file)
          )
            return true
          declaration = parent
        } else if (node.getStart(file) >= statement.end || ('name' in parent && parent.name === node)) return true
      }
      return ts.forEachChild(node, observes) === true
    }
    const start = statement.getStart(file)
    if (observes(block) || !declaration || edits.some((edit) => edit.end > start && edit.start < statement.end)) return false
    const saved = freshName(name)
    edits.push({
      start,
      end: statement.end,
      text:
        `if (${test.getText(file)}) { const ${saved} = ${member.getText(file)}; ` +
        `if (null !== ${saved}) ${call.expression.getText(file)}(${saved}); }`
    })
    return true
  }
  const queueSnapshotStatements = new WeakSet<ts.IfStatement>()
  const splitTerminalQueueSnapshots = (guard: ts.IfStatement): boolean => {
    if (guard.elseStatement || !ts.isForStatement(guard.thenStatement)) return false
    const owner = ts.findAncestor(guard, ts.isFunctionLike)
    if (
      !owner ||
      !('body' in owner) ||
      !owner.body ||
      !ts.isBlock(owner.body) ||
      !(ts.isExternalModule(file) || hasStrictDirective(file.statements, file) || hasStrictDirective(owner.body.statements, file))
    )
      return false
    const terminal =
      ts.isIfStatement(guard.parent) && guard.parent.thenStatement === guard && !guard.parent.elseStatement ? guard.parent : guard
    const finallyBlock = terminal.parent
    if (
      !ts.isBlock(finallyBlock) ||
      finallyBlock.statements.at(-1) !== terminal ||
      !ts.isTryStatement(finallyBlock.parent) ||
      finallyBlock.parent.finallyBlock !== finallyBlock ||
      finallyBlock.parent.parent !== owner.body ||
      owner.body.statements.at(-1) !== finallyBlock.parent
    )
      return false
    const [prefix, test, ...rest] = sequenceTermsOf(guard.expression)
    if (
      !prefix ||
      !test ||
      rest.length ||
      !ts.isBinaryExpression(test) ||
      test.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken ||
      !ts.isIdentifier(test.left)
    )
      return false
    const [first, second, clear, invoke, last, ...extra] = sequenceTermsOf(test.right)
    if (!first || !second || !clear || !invoke || !last || extra.length) return false
    const assignment = (value: ts.Expression | undefined) => {
      const store = value && unwrapParentheses(value)
      return store && ts.isBinaryExpression(store) && store.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(store.left)
        ? { target: store.left, value: unwrapParentheses(store.right) }
        : null
    }
    const snapshot = assignment(first)
    const queue = assignment(second)
    const outerClear = assignment(clear)
    const innerClear = outerClear && assignment(outerClear.value)
    if (
      !snapshot ||
      !queue ||
      !outerClear ||
      !innerClear ||
      !ts.isIdentifier(snapshot.value) ||
      snapshot.value.text !== test.left.text ||
      !ts.isIdentifier(queue.value) ||
      !ts.isIdentifier(last) ||
      last.text !== queue.target.text ||
      outerClear.target.text !== queue.value.text ||
      innerClear.target.text !== snapshot.value.text ||
      innerClear.value.kind !== ts.SyntaxKind.NullKeyword ||
      !ts.isCallExpression(invoke) ||
      ts.isCallChain(invoke) ||
      !ts.isIdentifier(invoke.expression) ||
      invoke.arguments.length !== 1 ||
      !ts.isIdentifier(invoke.arguments[0]!) ||
      invoke.arguments[0]!.text !== snapshot.target.text
    )
      return false
    const targetName = snapshot.target.text
    const queueName = queue.target.text
    if (
      invoke.expression.text === targetName ||
      invoke.expression.text === queueName ||
      new Set([targetName, queueName, snapshot.value.text, queue.value.text]).size !== 4 ||
      ![targetName, queueName].every((name) =>
        owner.parameters.some(
          (parameter) =>
            ts.isIdentifier(parameter.name) &&
            parameter.name.text === name &&
            !parameter.type &&
            !parameter.initializer &&
            !parameter.dotDotDotToken &&
            !ts.getJSDocType(parameter)
        )
      )
    )
      return false
    const loop = guard.thenStatement
    const seed = loop.initializer && !ts.isVariableDeclarationList(loop.initializer) && assignment(loop.initializer)
    const check = loop.condition
    const step = loop.incrementor
    const statement = loop.statement
    if (
      !seed ||
      seed.target.text !== targetName ||
      !ts.isNumericLiteral(seed.value) ||
      seed.value.text !== '0' ||
      !check ||
      !ts.isBinaryExpression(check) ||
      check.operatorToken.kind !== ts.SyntaxKind.LessThanToken ||
      !ts.isIdentifier(check.left) ||
      check.left.text !== targetName ||
      !ts.isPropertyAccessExpression(check.right) ||
      check.right.name.text !== 'length' ||
      !ts.isIdentifier(check.right.expression) ||
      check.right.expression.text !== queueName ||
      !step ||
      !ts.isPostfixUnaryExpression(step) ||
      step.operator !== ts.SyntaxKind.PlusPlusToken ||
      !ts.isIdentifier(step.operand) ||
      step.operand.text !== targetName ||
      !ts.isExpressionStatement(statement) ||
      !ts.isCallExpression(statement.expression) ||
      ts.isCallChain(statement.expression) ||
      !ts.isIdentifier(statement.expression.expression) ||
      statement.expression.expression.text !== invoke.expression.text ||
      statement.expression.arguments.length !== 1
    )
      return false
    const item = statement.expression.arguments[0]!
    if (
      !ts.isElementAccessExpression(item) ||
      ts.isElementAccessChain(item) ||
      !ts.isIdentifier(item.expression) ||
      item.expression.text !== queueName ||
      !ts.isIdentifier(item.argumentExpression) ||
      item.argumentExpression.text !== targetName
    )
      return false
    const observes = (candidate: ts.Node): boolean => {
      if (ts.isWithStatement(candidate) || (ts.isIdentifier(candidate) && (candidate.text === 'eval' || candidate.text === 'arguments')))
        return true
      if (
        ts.isIdentifier(candidate) &&
        (candidate.text === targetName || candidate.text === queueName) &&
        ts.findAncestor(candidate, ts.isFunctionLike) !== owner
      )
        return true
      return ts.forEachChild(candidate, observes) === true
    }
    const start = guard.getStart(file)
    if (observes(owner) || edits.some((edit) => edit.end > start && edit.start < guard.end)) return false
    const saved = freshName(targetName)
    const savedQueue = freshName(queueName)
    const index = freshName(targetName)
    const callee = invoke.expression.getText(file)
    edits.push({
      start,
      end: guard.end,
      text:
        `{ (${prefix.getText(file)}); if (${test.left.getText(file)}) { ` +
        `const ${saved} = ${snapshot.value.getText(file)}; const ${savedQueue} = ${queue.value.getText(file)}; ` +
        `${clear.getText(file)}; ${callee}(${saved}); ` +
        `if (${savedQueue}) for (let ${index} = 0; ${index} < ${savedQueue}.length; ${index}++) ${callee}(${savedQueue}[${index}]); } }`
    })
    queueSnapshotStatements.add(guard)
    return true
  }
  const visit = (node: ts.Node): void => {
    if (ts.isIfStatement(node) && queueSnapshotStatements.has(node)) return
    if (ts.isExpressionStatement(node) && splitGuardedMemberCallSnapshot(node)) return
    if (ts.isThrowStatement(node) || ts.isReturnStatement(node)) splitTerminalParameterValue(node)
    if (ts.isTryStatement(node)) {
      const last = node.finallyBlock?.statements.at(-1)
      const candidate = last && ts.isIfStatement(last) && ts.isIfStatement(last.thenStatement) ? last.thenStatement : last
      if (!candidate || !ts.isIfStatement(candidate) || !splitTerminalQueueSnapshots(candidate)) splitTerminalFinallyCursor(node)
    }
    if (ts.isBinaryExpression(node) || ts.isConditionalExpression(node)) splitGuardedParameterReset(node)
    if (ts.isConditionalExpression(node)) splitGuardedParameterReset(node, true)
    if (ts.isIfStatement(node)) {
      splitGuardedPeerInitializer(node)
      splitArithmeticCallSnapshot(node)
      splitLeadingGuardCursor(node)
      splitGuardedComputedParameterChoice(node)
      splitDisjointBranchValue(node)
      splitTerminatingLoopArm(node)
      splitLoopBodyArmSnapshot(node)
    }
    if (ts.isReturnStatement(node)) returns.push(node)
    if (ts.isSwitchStatement(node)) switches.push(node)
    if (ts.isLabeledStatement(node)) {
      splitLabelFlag(node)
      splitOverwrittenLabelValue(node)
    }
    if (ts.isForInStatement(node)) enumerations.push(node)
    if (ts.isForStatement(node)) {
      memberLoops.push(node)
      splitMemberTraversal(node)
      splitTerminatingTraversalCursor(node)
      splitNestedLoopCursor(node)
      splitLoopMemberSnapshot(node)
      splitInitializedMemberTraversal(node)
    }
    if (ts.isIfStatement(node)) {
      if (ts.isForStatement(node.thenStatement) || ts.isTryStatement(node.thenStatement)) loopGuards.push(node)
      splitGuardedCallableResult(node)
    }
    if (ts.isForStatement(node)) {
      const clause = ts.findAncestor(
        node.parent,
        (parent): parent is ts.CaseOrDefaultClause => ts.isCaseClause(parent) || ts.isDefaultClause(parent)
      )
      if (clause && ts.findAncestor(clause, ts.isFunctionLike) === ts.findAncestor(node, ts.isFunctionLike))
        splitNumericCaseCounter(node, clause)
    }
    if (ts.isVariableStatement(node)) {
      splitStraightFieldReadLifetime(node)
      splitReturningCaseFieldSnapshot(node)
      splitConditionalInitializerLifetime(node)
      splitGuardedInitializerRelay(node)
      splitMemberAliasBeforeReset(node)
      splitLinkedFieldSwapSeed(node)
    }
    if (ts.isExpressionStatement(node) || ts.isReturnStatement(node)) splitConditionalParameterHandoff(node)
    if (ts.isExpressionStatement(node)) {
      splitGuardedCallableResult(node)
      splitMemberSnapshotBeforeBranch(node)
      splitSequentialBindingSnapshot(node)
      splitTerminalBooleanChoice(node)
      splitStraightFieldReadLifetime(node)
      splitFieldSnapshotBeforeReset(node)
      splitTerminalScalarMethodSnapshot(node)
      splitTerminalCaseGuardSnapshot(node)
      splitCaseGuardedReceiverSnapshot(node)
      splitReturningCaseCallSnapshot(node)
      splitConditionalParameterSnapshot(node)
      splitTerminalGuardedLoopSnapshot(node)
      splitLabelPayloadBeforeReset(node)
      splitChainedNullCursor(node)
    }
    if (ts.isExpressionStatement(node) || ts.isIfStatement(node) || ts.isReturnStatement(node)) splitConditionalRecordRanges(node)
    if (ts.isDefaultClause(node)) splitSwitchDefault(node)
    if (
      ts.isExpressionStatement(node) &&
      ts.isBinaryExpression(node.expression) &&
      node.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken
    ) {
      splitParameterReset(node, node.expression)
      splitSwitchParameterReset(node, node.expression)
      splitTerminalComputedSnapshot(node, node.expression)
      splitLoopRowMemberLifetime(node, node.expression)
      splitProtectedCallLifetime(node, node.expression)
      splitGuardedSwitchLifetime(node, node.expression)
      splitStandaloneReset(node, node.expression)
      splitGuardedReducerAction(node, node.expression)
      splitOverwrittenLogicalRange(node, node.expression)
      separateBitwiseReadsAfterStore(node, node.expression)
    }
    if ((ts.isForStatement(node) || ts.isForInStatement(node)) && node.initializer && ts.isVariableDeclarationList(node.initializer))
      splitDeclaredLoopBinding(node, node.initializer)
    if (
      ts.isForStatement(node) &&
      node.initializer &&
      (ts.isBlock(node.parent) || (ts.isIfStatement(node.parent) && node.parent.thenStatement === node))
    ) {
      const resets = ts.isVariableDeclarationList(node.initializer)
        ? node.initializer.declarations.flatMap(({ initializer }) => (initializer ? numericResetTargets(initializer) : []))
        : numericResetTargets(node.initializer)
      const bareArm = ts.isIfStatement(node.parent)
      const simpleArmReset =
        bareArm && resets.length === 1 && ts.isBinaryExpression(node.initializer) && node.initializer.left === resets[0]
      const owner = ts.findAncestor(node.parent, ts.isFunctionLike)
      if (
        owner &&
        resets.length &&
        (!bareArm || simpleArmReset) &&
        !ts.findAncestor(node.parent, (parent) =>
          parent === owner ? 'quit' : ts.isIterationStatement(parent, false) || ts.isSwitchStatement(parent)
        )
      ) {
        const block = bareArm ? node : node.parent
        const start = node.initializer.getStart(file)
        const initializationEnd = node.initializer.end
        const locals: string[] = []
        for (const reset of resets) {
          const declarations: ts.VariableDeclaration[] = []
          const reads: ts.Identifier[] = []
          let closed = true
          let oldValueObserved = false
          const collect = (candidate: ts.Node): void => {
            if (!closed) return
            if (ts.isWithStatement(candidate) || (ts.isIdentifier(candidate) && candidate.text === 'eval')) {
              closed = false
              return
            }
            if (ts.isIdentifier(candidate) && candidate.text === reset.text) {
              const parent = candidate.parent
              if (ts.isPropertyAccessExpression(parent) && parent.name === candidate) return
              if (ts.findAncestor(parent, ts.isFunctionLike) !== owner) {
                closed = false
                return
              }
              if (ts.isVariableDeclaration(parent) && parent.name === candidate) declarations.push(parent)
              else if (
                ('name' in parent && parent.name === candidate) ||
                ts.isLabeledStatement(parent) ||
                ts.isBreakStatement(parent) ||
                ts.isContinueStatement(parent)
              ) {
                closed = false
                return
              } else if (candidate.getStart(file) >= start) {
                if (!isInside(candidate, block) || (candidate !== reset && candidate.getStart(file) < initializationEnd)) {
                  closed = false
                  return
                }
                reads.push(candidate)
              } else if (ts.isPropertyAccessExpression(parent) && parent.expression === candidate) oldValueObserved = true
            }
            ts.forEachChild(candidate, collect)
          }
          ts.forEachChild(owner, collect)
          const declaration = declarations.length === 1 ? declarations[0] : undefined
          const initializer = declaration?.initializer
          let produced = initializer && unwrapParentheses(initializer)
          if (produced && ts.isBinaryExpression(produced) && produced.operatorToken.kind === ts.SyntaxKind.EqualsToken)
            produced = unwrapParentheses(produced.right)
          if (
            !closed ||
            !oldValueObserved ||
            !declaration ||
            !produced ||
            (!ts.isObjectLiteralExpression(produced) &&
              !ts.isCallExpression(produced) &&
              !ts.isNewExpression(produced) &&
              !ts.isPropertyAccessExpression(produced) &&
              !(bareArm && ts.isElementAccessExpression(produced))) ||
            declaration.getStart(file) >= start ||
            claimed.has(declaration) ||
            declaration.type ||
            ts.getJSDocType(declaration) ||
            !ts.isVariableDeclarationList(declaration.parent) ||
            (declaration.parent.flags & ts.NodeFlags.Const) !== 0
          )
            continue
          if ((declaration.parent.flags & ts.NodeFlags.Let) !== 0) {
            const statement = declaration.parent.parent
            if (!ts.isVariableStatement(statement) || !ts.isBlock(statement.parent) || !isInside(node, statement.parent)) continue
          }
          claimed.add(declaration)
          const name = freshName(reset.text)
          // The fresh cell cannot be observed before the immediately
          // following reset. Seed it with a number so its native slot has no
          // phantom undefined arm from an uninitialized declaration.
          if (!bareArm) locals.push(`${name} = 0`)
          for (const read of reads)
            edits.push({ start: read.getStart(file), end: read.end, text: read === reset && bareArm ? `let ${name}` : name })
        }
        if (locals.length) {
          const position = node.getStart(file)
          edits.push({ start: position, end: position, text: `let ${locals.join(', ')}; ` })
        }
      }
    }
    ts.forEachChild(node, visit)
    if (ts.isIfStatement(node)) {
      splitTerminalGuardedPayload(node)
      splitGuardedCollectionResult(node)
    }
  }
  const enumerationOwners = new WeakMap<ts.SignatureDeclaration, Map<string, ts.Identifier[]> | null>()
  function splitTerminalEnumerationCells(selection: ts.SwitchStatement): void {
    const owner = ts.findAncestor(selection.parent, ts.isFunctionLike)
    if (!owner || ts.findAncestor(selection.parent, ts.isTryStatement)) return
    let bindings = enumerationOwners.get(owner)
    if (bindings === undefined) {
      const occurrencesByName = new Map<string, ts.Identifier[]>()
      let observersClosed = true
      const collect = (node: ts.Node): void => {
        if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) observersClosed = false
        if (ts.isIdentifier(node) && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)) {
          const occurrences = occurrencesByName.get(node.text) ?? []
          occurrences.push(node)
          occurrencesByName.set(node.text, occurrences)
        }
        ts.forEachChild(node, collect)
      }
      ts.forEachChild(owner, collect)
      bindings = observersClosed ? occurrencesByName : null
      enumerationOwners.set(owner, bindings)
    }
    if (!bindings) return

    const clauses = selection.caseBlock.clauses
    for (let index = 0; index < clauses.length; index++) {
      const clause = clauses[index]!
      const tail = clause.statements.at(-1)
      if (!tail || (!ts.isReturnStatement(tail) && !ts.isThrowStatement(tail))) continue
      const preceding = clauses
        .slice(0, index)
        .reverse()
        .find((candidate) => candidate.statements.length)
        ?.statements.at(-1)
      if (preceding && !ts.isBreakStatement(preceding) && !ts.isReturnStatement(preceding) && !ts.isThrowStatement(preceding)) continue
      let exitsIntoOwner = false
      const checkExit = (node: ts.Node): void => {
        if (exitsIntoOwner || ts.isFunctionLike(node)) return
        if (ts.isBreakStatement(node) || ts.isContinueStatement(node)) {
          const target = ts.findAncestor(
            node.parent,
            (parent) => ts.isIterationStatement(parent, false) || (ts.isBreakStatement(node) && ts.isSwitchStatement(parent))
          )
          exitsIntoOwner = !!node.label || !target || !isInside(target, clause)
        }
        ts.forEachChild(node, checkExit)
      }
      for (const statement of clause.statements) checkExit(statement)
      if (exitsIntoOwner) continue
      for (const [name, occurrences] of bindings) {
        const references = occurrences.filter(
          (use) => isInside(use, clause) && !isInside(use, ts.isCaseClause(clause) ? clause.expression : selection.expression)
        )
        if (!references.length || references.some((use) => ts.findAncestor(use.parent, ts.isTryStatement))) continue
        const local = occurrences.filter((use) => ts.isVariableDeclaration(use.parent) && use.parent.name === use)
        if (local.length !== 1) continue
        const declaration = local[0]!.parent as ts.VariableDeclaration
        if (
          !ts.isVariableDeclarationList(declaration.parent) ||
          (declaration.parent.flags & ts.NodeFlags.BlockScoped) !== 0 ||
          declaration.type ||
          ts.getJSDocType(declaration) ||
          isInside(declaration, clause)
        )
          continue
        if (
          occurrences.some((use) => {
            const parent = use.parent
            return (
              ts.findAncestor(parent, ts.isFunctionLike) !== owner ||
              (!ts.isVariableDeclaration(parent) && 'name' in parent && parent.name === use) ||
              ts.isExportSpecifier(parent) ||
              ts.isBindingElement(parent) ||
              ts.isShorthandPropertyAssignment(parent) ||
              ts.isLabeledStatement(parent) ||
              ts.isBreakStatement(parent) ||
              ts.isContinueStatement(parent)
            )
          })
        )
          continue
        const enumerations = occurrences.flatMap((use) => {
          const parent = use.parent
          const loop = ts.isVariableDeclaration(parent) ? parent.parent.parent : parent
          return ts.isForInStatement(loop) && (loop.initializer === use || loop.initializer === declaration.parent) ? [loop] : []
        })
        if (!enumerations.length || !occurrences.some((use) => !isInside(use, clause))) continue

        const first = references[0]!
        const loop = enumerations.find((candidate) => candidate.initializer === first)
        const isolatedLoop = loop && references.slice(1).every((use) => isInside(use, loop.statement))
        let resetStatement: ts.Statement | undefined
        if (!isolatedLoop) {
          resetStatement = clause.statements.find((statement) => isInside(first, statement))
          const initializers =
            resetStatement && ts.isExpressionStatement(resetStatement)
              ? [resetStatement.expression]
              : resetStatement && ts.isVariableStatement(resetStatement)
                ? [resetStatement.declarationList.declarations[0]?.initializer].filter((value): value is ts.Expression => !!value)
                : []
          const reset = plainStoreTo(first)
          let expression = initializers[0] && unwrapParentheses(initializers[0])
          let containsReset = false
          while (expression && ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
            if (!ts.isIdentifier(expression.left)) break
            if (expression === reset) containsReset = true
            expression = unwrapParentheses(expression.right)
          }
          if (!containsReset || expression?.kind !== ts.SyntaxKind.NullKeyword) continue
        }
        const start = resetStatement?.getStart(file) ?? first.getStart(file)
        if (
          edits.some(
            (edit) =>
              (edit.start < start && start < edit.end) ||
              references.some((use) => edit.start <= use.getStart(file) && use.getStart(file) < edit.end)
          )
        )
          continue
        const fresh = freshName(name)
        for (const use of references) {
          edits.push({ start: use.getStart(file), end: use.end, text: use === first && isolatedLoop ? `let ${fresh}` : fresh })
        }
        if (resetStatement) edits.push({ start, end: start, text: `let ${fresh} = null; ` })
      }
    }
  }

  visit(file)
  for (const statement of returns) {
    splitReturningParameterSequence(statement)
    splitReturningSequence(statement)
    splitReturnedRecordParameter(statement)
  }
  for (const selection of switches) {
    splitParameterSwitchScratch(selection)
    splitSwitchSnapshotScratch(selection)
    splitExhaustiveSwitchOverwrite(selection)
  }
  for (const loop of enumerations) {
    splitForInSource(loop)
    splitForInGuardedValueSnapshot(loop)
    splitForInValuePrefix(loop)
    splitForInKeyBeforeDeclaration(loop)
  }
  for (const guard of loopGuards) {
    if (ts.isForStatement(guard.thenStatement)) splitCallableLoopGuard(guard)
    splitGuardedIterationReceiver(guard)
    splitGuardedLoopSnapshot(guard)
  }
  for (const loop of memberLoops) {
    forwardLoopTailCopy(loop)
    splitLoopCallResult(loop)
    splitNumericLoopParameter(loop)
  }
  for (const selection of switches) splitTerminalEnumerationCells(selection)
  let rewritten = text
  for (const edit of edits.sort((left, right) => right.start - left.start || right.end - left.end))
    rewritten = rewritten.slice(0, edit.start) + edit.text + rewritten.slice(edit.end)
  rewritten = splitGuardedEnumerationSwitchValue(fileName, rewritten, freshName)
  return splitTupleSelection(fileName, rewritten, freshName) ?? (rewritten === text ? null : rewritten)
}
