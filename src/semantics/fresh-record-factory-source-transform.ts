import ts from '#typescript'
import { isStrictContext } from './normalize/producers/shared.js'

interface Edit {
  readonly start: number
  readonly end: number
  readonly text: string
}

/** Expose each local initialization of a trivial factory as its own
 * allocation site. Otherwise a shared literal in the factory conflates the
 * independent records, and a write to one becomes a possible write to all.
 *
 * A body consisting solely of `return { key: parameter }` evaluates the
 * argument once and copies its value into a new data property. The rewrite
 * retains that evaluation. Closed direct uses of the local function exclude
 * rebinding, shadowing, and exports. Open Script bindings and dynamic scope
 * are excluded.
 */
export const freshRecordFactorySourceTransform = ({
  fileName,
  text
}: {
  readonly fileName: string
  readonly text: string
}): string | null => {
  if (!/\.[cm]?js$/.test(fileName)) return null
  const file = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const binder = ts as typeof ts & { bindSourceFile?: (file: ts.SourceFile, options: ts.CompilerOptions) => void }
  if (!binder.bindSourceFile) return null
  binder.bindSourceFile(file, { allowJs: true })
  const moduleScope = ts.isExternalModule(file) || !!(file as ts.SourceFile & { commonJsModuleIndicator?: ts.Node }).commonJsModuleIndicator
  const edits: Edit[] = moduleScope ? [...factoryEdits(file, file)] : []
  const visit = (node: ts.Node): void => {
    if (ts.isBlock(node) && ts.isFunctionLike(node.parent) && 'body' in node.parent && node.parent.body === node)
      edits.push(...factoryEdits(node, file))
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  if (!edits.length) return null
  for (const edit of edits.sort((left, right) => right.start - left.start))
    text = text.slice(0, edit.start) + edit.text + text.slice(edit.end)
  return text
}

const factoryEdits = (scope: ts.SourceFile | ts.Block, file: ts.SourceFile): readonly Edit[] => {
  const factories = new Map<
    string,
    { name: ts.Identifier; key: string | null; array: { body: ts.Block; payload: ts.Identifier } | null; calls: ts.CallExpression[] }
  >()
  for (const statement of scope.statements) {
    if (!ts.isFunctionDeclaration(statement) || !statement.name || statement.modifiers?.length || statement.asteriskToken) continue
    const [parameter] = statement.parameters
    const [completion] = statement.body?.statements ?? []
    if (
      statement.parameters.length !== 1 ||
      !parameter ||
      !ts.isIdentifier(parameter.name) ||
      parameter.initializer ||
      parameter.dotDotDotToken
    )
      continue
    const array = isStrictContext(statement, false) ? filledArrayBody(statement.body, parameter.name) : null
    if (array) {
      factories.set(statement.name.text, { name: statement.name, key: null, array, calls: [] })
      continue
    }
    if (
      statement.body?.statements.length !== 1 ||
      !completion ||
      !ts.isReturnStatement(completion) ||
      !completion.expression ||
      !ts.isObjectLiteralExpression(completion.expression) ||
      completion.expression.properties.length !== 1
    )
      continue
    const property = completion.expression.properties[0]!
    if (
      !ts.isPropertyAssignment(property) ||
      (!ts.isIdentifier(property.name) && !ts.isStringLiteral(property.name)) ||
      property.name.text === '__proto__' ||
      !ts.isIdentifier(property.initializer) ||
      property.initializer.text !== parameter.name.text
    )
      continue
    factories.set(statement.name.text, { name: statement.name, key: property.name.getText(file), array: null, calls: [] })
  }
  if (!factories.size) return []

  let dynamicScope = false
  const checkUses = (node: ts.Node): void => {
    if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) dynamicScope = true
    if (ts.isIdentifier(node)) {
      const factory = factories.get(node.text)
      if (factory && node !== factory.name) {
        const call = node.parent
        if (!ts.isCallExpression(call) || call.expression !== node) {
          factories.delete(node.text)
        } else {
          const declaration = call.parent
          const argument = call.arguments[0]
          if (
            !call.questionDotToken &&
            call.arguments.length === 1 &&
            argument &&
            (ts.isStringLiteral(argument) ||
              ts.isNumericLiteral(argument) ||
              (factory.array !== null && signedNumericLiteral(argument)) ||
              argument.kind === ts.SyntaxKind.NullKeyword ||
              argument.kind === ts.SyntaxKind.TrueKeyword ||
              argument.kind === ts.SyntaxKind.FalseKeyword) &&
            (factory.array !== null ||
              (ts.isVariableDeclaration(declaration) &&
                declaration.initializer === call &&
                ts.isVariableStatement(declaration.parent.parent) &&
                declaration.parent.parent.parent === scope))
          )
            factory.calls.push(call)
          else if (factory.array !== null) factories.delete(node.text)
        }
      }
    }
    ts.forEachChild(node, checkUses)
  }
  checkUses(ts.isBlock(scope) ? scope.parent : scope)
  if (dynamicScope) return []

  return [...factories.values()].flatMap(({ key, array, calls }) =>
    calls.length < 2
      ? []
      : calls.map((call) => ({
          start: call.getStart(file),
          end: call.end,
          text: array
            ? `(function () ${textWithArrayPayload(file, array, call.arguments[0]!)})()`
            : `({ ${key}: ${call.arguments[0]!.getText(file)} })`
        }))
  )
}

const signedNumericLiteral = (node: ts.Expression): boolean =>
  ts.isNumericLiteral(node) ||
  (ts.isPrefixUnaryExpression(node) &&
    (node.operator === ts.SyntaxKind.MinusToken || node.operator === ts.SyntaxKind.PlusToken) &&
    ts.isNumericLiteral(node.operand))

// Keep the original push and loop semantics, including any observable
// Array.prototype.push override. The body has no lexical dependencies.
const filledArrayBody = (body: ts.Block | undefined, parameter: ts.Identifier): { body: ts.Block; payload: ts.Identifier } | null => {
  if (!body || body.statements.length !== 2) return null
  const [loop, completion] = body.statements
  if (!loop || !ts.isForStatement(loop) || !completion || !ts.isReturnStatement(completion)) return null
  const declarations = loop.initializer
  if (!declarations || !ts.isVariableDeclarationList(declarations) || (declarations.flags & ts.NodeFlags.BlockScoped) !== 0) return null
  const [array, index] = declarations.declarations
  if (
    declarations.declarations.length !== 2 ||
    !array ||
    !index ||
    !ts.isIdentifier(array.name) ||
    !ts.isIdentifier(index.name) ||
    new Set([parameter.text, array.name.text, index.name.text]).size !== 3 ||
    !array.initializer ||
    !ts.isArrayLiteralExpression(array.initializer) ||
    array.initializer.elements.length !== 0 ||
    !index.initializer ||
    !ts.isNumericLiteral(index.initializer) ||
    !sameName(completion.expression, array.name)
  )
    return null
  const condition = loop.condition
  const increment = loop.incrementor
  if (
    !condition ||
    !ts.isBinaryExpression(condition) ||
    !(
      (condition.operatorToken.kind === ts.SyntaxKind.LessThanToken &&
        sameName(condition.left, index.name) &&
        ts.isNumericLiteral(condition.right)) ||
      (condition.operatorToken.kind === ts.SyntaxKind.GreaterThanToken &&
        ts.isNumericLiteral(condition.left) &&
        sameName(condition.right, index.name))
    ) ||
    !increment ||
    (!ts.isPostfixUnaryExpression(increment) && !ts.isPrefixUnaryExpression(increment)) ||
    increment.operator !== ts.SyntaxKind.PlusPlusToken ||
    !sameName(increment.operand, index.name)
  )
    return null
  const statement = ts.isBlock(loop.statement) && loop.statement.statements.length === 1 ? loop.statement.statements[0] : loop.statement
  const call = statement && ts.isExpressionStatement(statement) ? statement.expression : null
  if (!call || !ts.isCallExpression(call) || ts.isCallChain(call) || call.arguments.length !== 1) return null
  const member = call.expression
  const payload = call.arguments[0]
  return ts.isPropertyAccessExpression(member) &&
    !ts.isPropertyAccessChain(member) &&
    member.name.text === 'push' &&
    sameName(member.expression, array.name) &&
    sameName(payload, parameter)
    ? { body, payload }
    : null
}

const sameName = (node: ts.Node | undefined, name: ts.Identifier): node is ts.Identifier =>
  !!node && ts.isIdentifier(node) && node.text === name.text

const textWithArrayPayload = (
  file: ts.SourceFile,
  { body, payload }: { body: ts.Block; payload: ts.Identifier },
  argument: ts.Expression
): string => file.text.slice(body.getStart(file), payload.getStart(file)) + argument.getText(file) + file.text.slice(payload.end, body.end)
