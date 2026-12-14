import ts from '#typescript'

/** A closed local initializer keeps its literal allocation as the owner of a
 * later accessor descriptor. In JavaScript, the checker's var expando model
 * otherwise presents the descriptor name as a native data field. */
export const privateAccessorOwnerSourceTransform = ({ fileName, text }: { fileName: string; text: string }): string | null => {
  if (!/\.[cm]?js$/.test(fileName) || !text.includes('defineProperty')) return null
  const file = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const binder = ts as typeof ts & { bindSourceFile?: (file: ts.SourceFile, options: ts.CompilerOptions) => void }
  if (!binder.bindSourceFile) return null
  binder.bindSourceFile(file, { allowJs: true })
  const closedModule = ts.isExternalModule(file) || (file as ts.SourceFile & { commonJsModuleIndicator?: ts.Node }).commonJsModuleIndicator
  const edits: number[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isTryStatement(node)) {
      const block = node.tryBlock
      for (let index = 0; index + 1 < block.statements.length; index++) {
        const declaration = block.statements[index]!
        const next = block.statements[index + 1]!
        if (!ts.isVariableStatement(declaration) || declaration.modifiers?.length) continue
        const list = declaration.declarationList
        if ((list.flags & ts.NodeFlags.BlockScoped) !== 0 || list.declarations.length !== 1) continue
        const binding = list.declarations[0]!
        if (
          !ts.isIdentifier(binding.name) ||
          !binding.initializer ||
          !ts.isObjectLiteralExpression(binding.initializer) ||
          binding.initializer.properties.length !== 0 ||
          ts.getJSDocType(binding) ||
          !isAccessorDefinition(next, binding.name.text)
        )
          continue
        const owner = ts.findAncestor(block, ts.isFunctionLike)
        if ((owner || closedModule) && referencesStayAfterInitialization(owner ?? file, block, binding.name))
          edits.push(list.getStart(file))
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  if (edits.length === 0) return null
  for (const start of edits.sort((a, b) => b - a)) text = text.slice(0, start) + 'const' + text.slice(start + 3)
  return text
}

const isAccessorDefinition = (statement: ts.Statement, owner: string): boolean => {
  if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression)) return false
  const call = statement.expression
  const member = call.expression
  const [target, key, descriptor] = call.arguments
  return (
    !ts.isCallChain(call) &&
    ts.isPropertyAccessExpression(member) &&
    !ts.isPropertyAccessChain(member) &&
    ts.isIdentifier(member.expression) &&
    member.expression.text === 'Object' &&
    member.name.text === 'defineProperty' &&
    call.arguments.length === 3 &&
    target !== undefined &&
    ts.isIdentifier(target) &&
    target.text === owner &&
    key !== undefined &&
    ts.isStringLiteralLike(key) &&
    key.text !== '__proto__' &&
    descriptor !== undefined &&
    ts.isObjectLiteralExpression(descriptor) &&
    descriptor.properties.some(
      (field) =>
        ts.isPropertyAssignment(field) &&
        (ts.isIdentifier(field.name) || ts.isStringLiteralLike(field.name)) &&
        (field.name.text === 'get' || field.name.text === 'set') &&
        (ts.isFunctionExpression(field.initializer) || ts.isArrowFunction(field.initializer))
    )
  )
}

const referencesStayAfterInitialization = (scope: ts.Node, block: ts.Block, name: ts.Identifier): boolean => {
  const check = (node: ts.Node): boolean => {
    if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return false
    // A plain parameter hides the outer var throughout a different function.
    // Function expressions/declarations have no computed names.
    if (
      node !== scope &&
      (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node)) &&
      (!ts.isFunctionDeclaration(node) || node.name?.text !== name.text) &&
      !node.modifiers?.length &&
      node.parameters.every((parameter) => ts.isIdentifier(parameter.name) && !parameter.initializer) &&
      node.parameters.some((parameter) => (parameter.name as ts.Identifier).text === name.text)
    )
      return true
    if (ts.isIdentifier(node) && node !== name && node.text === name.text) {
      const parent = node.parent
      if (ts.isPropertyAccessExpression(parent) && parent.name === node) return true
      if (
        !ts.isCallExpression(parent) ||
        !parent.arguments.some((argument) => argument === node) ||
        ts.findAncestor(node, ts.isFunctionLike) !== (ts.isSourceFile(scope) ? undefined : scope) ||
        !ts.findAncestor(node, (ancestor) => ancestor === block) ||
        node.pos < name.end
      )
        return false
    }
    return ts.forEachChild(node, (child) => (check(child) ? undefined : true)) !== true
  }
  return check(scope)
}
