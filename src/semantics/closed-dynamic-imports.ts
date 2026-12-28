import { resolve } from 'node:path'
import ts from '#typescript'

// TSTL's immediate Promise scheduler can evaluate import("...").then(...)
// through a static edge when linking the dependency earlier is unobservable.
// Restrict the dependency to function declarations with no top-level effects,
// imports, callable "then" or module cycle. Keep the actual live namespace
// reads inside the reaction and let both targets lower that same reaction.
export function closedDynamicImports(program: ts.Program): Map<string, string> {
  const prepared = new Map<string, string>()
  const possible = (ts.NodeFlags as unknown as { PossiblyContainsDynamicImport?: number }).PossiblyContainsDynamicImport
  for (const file of program.getSourceFiles()) {
    if (file.isDeclarationFile || (possible !== undefined && !(file.flags & possible)) || !ts.isExternalModule(file)) continue
    const checker = program.getTypeChecker()
    let text = file.text
    for (let i = file.statements.length - 1; i >= 0; --i) {
      const statement = file.statements[i]!
      if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression)) continue
      const call = statement.expression
      const then = call.expression
      const reaction = call.arguments[0]
      if (
        !ts.isPropertyAccessExpression(then) ||
        then.name.text !== 'then' ||
        then.questionDotToken ||
        call.questionDotToken ||
        !ts.isCallExpression(then.expression) ||
        then.expression.expression.kind !== ts.SyntaxKind.ImportKeyword ||
        then.expression.arguments.length !== 1 ||
        call.arguments.length !== 1 ||
        !reaction ||
        !ts.isArrowFunction(reaction) ||
        reaction.parameters.length !== 1 ||
        reaction.typeParameters
      )
        continue
      const parameter = reaction.parameters[0]!
      const specifier = then.expression.arguments[0]!
      if (
        !ts.isIdentifier(parameter.name) ||
        parameter.type ||
        parameter.initializer ||
        parameter.dotDotDotToken ||
        !ts.isStringLiteral(specifier) ||
        !specifier.text.startsWith('.')
      )
        continue
      const module = checker.getSymbolAtLocation(specifier)
      const target = module?.valueDeclaration
      if (
        !module ||
        !target ||
        !ts.isSourceFile(target) ||
        target.isDeclarationFile ||
        target === file ||
        !target.statements.every(
          (s) => ts.isFunctionDeclaration(s) && !!s.body && !s.modifiers?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)
        ) ||
        checker.getExportsOfModule(module).some((s) => s.name === 'then')
      )
        continue
      const promise = checker.resolveName('Promise', statement, ts.SymbolFlags.Value, false)
      if (!promise?.valueDeclaration || !program.isSourceFileDefaultLibrary(promise.valueDeclaration.getSourceFile())) continue
      const symbol = checker.getSymbolAtLocation(parameter.name)
      if (!symbol) continue
      const name = '__geaImported' + i
      if (text.includes(name) || checker.resolveName(name, statement, ts.SymbolFlags.Value, false)) continue
      const parameterName = parameter.name.text
      const reads: ts.Identifier[] = []
      const valid = (node: ts.Node): boolean => {
        if (ts.isIdentifier(node) && node.text === parameterName) {
          if (ts.isShorthandPropertyAssignment(node.parent)) return false
          if (checker.getSymbolAtLocation(node) === symbol) {
            if (!ts.isPropertyAccessExpression(node.parent) || node.parent.expression !== node) return false
            reads.push(node)
          }
        }
        return !ts.forEachChild(node, (child) => !valid(child) || undefined)
      }
      if (!valid(reaction.body) || !reads.length || program.getSemanticDiagnostics(file).length) continue
      for (const read of reads.reverse()) text = text.slice(0, read.getStart(file)) + name + text.slice(read.end)
      const prefix = 'import * as ' + name + ' from ' + specifier.getText(file) + ';\nPromise.resolve().then('
      const async = reaction.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) ? 'async ' : ''
      text = text.slice(0, statement.getStart(file)) + prefix + async + '()' + text.slice(reaction.equalsGreaterThanToken.getStart(file))
    }
    if (text !== file.text) prepared.set(resolve(file.fileName), text)
  }
  return prepared
}
