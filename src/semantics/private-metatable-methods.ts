import { resolve } from 'node:path'
import ts from '#typescript'
import { isAmbientDeclaration } from './ambient.js'

// Lua permits a prototype to delegate missing keys to another table.
// When both tables are private, immutable, and observed only by calls,
// their methods can live directly on the base in both native layouts.
export function privateMetatableMethods(program: ts.Program, native: boolean) {
  const sources = new Map<string, string>()
  for (const file of program.getSourceFiles()) {
    if (file.isDeclarationFile || !ts.isExternalModule(file) || !file.text.includes('setmetatable')) continue
    const plain = native && privateEmptyMetatables(program, file)
    if (plain) {
      sources.set(resolve(file.fileName), plain)
      continue
    }
    if (!file.text.includes('__index')) continue
    for (const statement of file.statements) {
      if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression)) continue
      const call = statement.expression
      if (!ts.isIdentifier(call.expression) || call.expression.text !== 'setmetatable') continue
      const text = delegation(program.getTypeChecker(), file, statement, call)
      if (text && !program.getSemanticDiagnostics(file).some((d) => d.category === ts.DiagnosticCategory.Error))
        sources.set(resolve(file.fileName), text)
      break
    }
  }
  return sources
}

// A fresh empty metatable supplies no operations. For an ordinary local
// literal immediately followed by this host call, native field operations
// already implement the entire table contract. Keep the actual call for
// non-adjacent bindings, observable metatables, other factories and nonempty delegates.
function privateEmptyMetatables(program: ts.Program, file: ts.SourceFile) {
  if (file.text.includes('getmetatable') || file.text.includes('__index')) return
  const checker = program.getTypeChecker()
  const edits: ts.ExpressionStatement[] = []
  function inspect(node: ts.Node) {
    if (ts.isBlock(node)) {
      for (let i = 1; i < node.statements.length; i++) {
        const previous = node.statements[i - 1]!
        const current = node.statements[i]!
        if (
          !ts.isVariableStatement(previous) ||
          previous.declarationList.declarations.length !== 1 ||
          !(previous.declarationList.flags & ts.NodeFlags.Const) ||
          !ts.isExpressionStatement(current) ||
          !ts.isCallExpression(current.expression)
        )
          continue
        const local = previous.declarationList.declarations[0]!
        const call = current.expression
        const [target, meta] = call.arguments
        if (
          !ts.isIdentifier(local.name) ||
          !local.initializer ||
          !ts.isObjectLiteralExpression(local.initializer) ||
          !ts.isIdentifier(call.expression) ||
          call.expression.text !== 'setmetatable' ||
          call.questionDotToken ||
          call.arguments.length !== 2 ||
          !target ||
          !ts.isIdentifier(target) ||
          !meta ||
          !ts.isObjectLiteralExpression(meta) ||
          meta.properties.length ||
          checker.getSymbolAtLocation(target)?.valueDeclaration !== local
        )
          continue
        const host = checker.getSymbolAtLocation(call.expression)?.valueDeclaration
        if (!host || !ts.isFunctionDeclaration(host) || host.parent !== file || host.body || !isAmbientDeclaration(host)) continue
        edits.push(current)
      }
    }
    ts.forEachChild(node, inspect)
  }
  inspect(file)
  if (!edits.length || program.getSemanticDiagnostics(file).some((d) => d.category === ts.DiagnosticCategory.Error)) return
  let text = file.text
  for (const node of edits.sort((a, b) => b.pos - a.pos)) text = text.slice(0, node.getStart(file)) + ';' + text.slice(node.end)
  return text
}

function delegation(checker: ts.TypeChecker, file: ts.SourceFile, statement: ts.ExpressionStatement, call: ts.CallExpression) {
  const symbol = checker.getSymbolAtLocation(call.expression)
  const host = symbol?.valueDeclaration
  if (
    !host ||
    symbol?.declarations?.length !== 1 ||
    !ts.isFunctionDeclaration(host) ||
    host.parent !== file ||
    !isAmbientDeclaration(host) ||
    host.body ||
    host.typeParameters ||
    host.type?.kind !== ts.SyntaxKind.VoidKeyword ||
    host.parameters.length !== 3 ||
    !host.parameters.every(
      (p, i) =>
        ts.isIdentifier(p.name) &&
        !p.questionToken &&
        !p.dotDotDotToken &&
        !p.initializer &&
        (i === 0 ? p.name.text === 'this' && p.type?.kind === ts.SyntaxKind.VoidKeyword : p.type?.kind === ts.SyntaxKind.AnyKeyword)
    ) ||
    call.questionDotToken ||
    call.arguments.length !== 2
  )
    return
  const [prototype, mt] = call.arguments
  if (
    !prototype ||
    !ts.isPropertyAccessExpression(prototype) ||
    prototype.questionDotToken ||
    prototype.name.text !== 'prototype' ||
    !ts.isIdentifier(prototype.expression) ||
    !mt ||
    !ts.isObjectLiteralExpression(mt) ||
    mt.properties.length !== 1
  )
    return
  const index = mt.properties[0]
  if (
    !index ||
    !ts.isPropertyAssignment(index) ||
    !ts.isIdentifier(index.name) ||
    index.name.text !== '__index' ||
    !ts.isIdentifier(index.initializer)
  )
    return
  const base = checker.getSymbolAtLocation(prototype.expression)?.valueDeclaration
  const table = checker.getSymbolAtLocation(index.initializer)?.valueDeclaration
  if (
    !base ||
    !ts.isClassDeclaration(base) ||
    !base.name ||
    base.parent !== file ||
    base.modifiers ||
    base.heritageClauses ||
    base.typeParameters ||
    base.members.length ||
    !table ||
    !ts.isVariableDeclaration(table) ||
    !ts.isIdentifier(table.name) ||
    table.type ||
    !table.initializer ||
    !ts.isObjectLiteralExpression(table.initializer) ||
    !ts.isVariableDeclarationList(table.parent) ||
    !(table.parent.flags & ts.NodeFlags.Const) ||
    table.parent.declarations.length !== 1
  )
    return
  const declaration = table.parent.parent
  if (
    !ts.isVariableStatement(declaration) ||
    declaration.parent !== file ||
    declaration.modifiers ||
    declaration.end > statement.pos ||
    base.end > statement.pos
  )
    return
  // No observable initialization can run between declaration and installation.
  for (const s of file.statements) {
    if (s === statement) break
    if (s !== base && s !== declaration && s !== host && !ts.isTypeAliasDeclaration(s) && !ts.isInterfaceDeclaration(s)) return
  }
  const methods = new Set<string>()
  for (const method of table.initializer.properties) {
    if (!plainMethod(method) || methods.has(method.name.text)) return
    methods.add(method.name.text)
  }
  if (!methods.size) return
  // The host and the method table have exactly the uses above. Keep all
  // identifiers, including export aliases and shorthand properties, so
  // rejecting an escape needs no repeated symbol lookups or subtree walks.
  const uses = new Map<string, ts.Identifier[]>()
  let valid = true
  function visit(n: ts.Node) {
    if (ts.isIdentifier(n)) {
      const refs = uses.get(n.text)
      if (refs) refs.push(n)
      else uses.set(n.text, [n])
      if (n.text === 'eval') valid = false
    }
    if (n.kind === ts.SyntaxKind.ThisKeyword || n.kind === ts.SyntaxKind.SuperKeyword) {
      if (n.kind === ts.SyntaxKind.ThisKeyword || (n.pos >= declaration.pos && n.end <= declaration.end)) valid = false
      if (
        n.kind === ts.SyntaxKind.SuperKeyword &&
        (!ts.isPropertyAccessExpression(n.parent) || !methods.has(n.parent.name.text) || !directCall(n.parent))
      )
        valid = false
    }
    ts.forEachChild(n, visit)
  }
  visit(file)
  if (!valid || uses.get(table.name.text)?.length !== 2 || uses.get('setmetatable')?.length !== 2) return
  for (const id of uses.get(base.name.text) ?? []) {
    if (id === base.name || id === prototype.expression || (ts.isInterfaceDeclaration(id.parent) && id.parent.name === id)) continue
    const clause = id.parent.parent
    if (
      id.pos < statement.end ||
      !ts.isExpressionWithTypeArguments(id.parent) ||
      !ts.isHeritageClause(clause) ||
      clause.token !== ts.SyntaxKind.ExtendsKeyword ||
      !ts.isClassDeclaration(clause.parent)
    )
      return
    const child = clause.parent
    if (!child.name || child.modifiers) return
    const available = new Set(methods)
    for (const member of child.members) {
      if (!plainMethod(member)) return
      available.add(member.name.text)
    }
    for (const use of uses.get(child.name.text) ?? []) {
      if (use === child.name) continue
      const make = use.parent
      if (
        !ts.isNewExpression(make) ||
        make.expression !== use ||
        !ts.isPropertyAccessExpression(make.parent) ||
        make.parent.expression !== make ||
        !available.has(make.parent.name.text) ||
        !directCall(make.parent)
      )
        return
    }
  }
  const insert = table.initializer.properties.map((p) => p.getText(file)).join('\n')
  let text = file.text
  for (const [start, end, replacement] of (
    [
      [statement.getStart(file), statement.end, ';'],
      [declaration.getStart(file), declaration.end, ';'],
      [base.members.pos, base.members.pos, '\n' + insert + '\n']
    ] as const
  )
    .slice()
    .sort((a, b) => b[0] - a[0]))
    text = text.slice(0, start) + replacement + text.slice(end)
  return text
}

function plainMethod(member: ts.Node): member is ts.MethodDeclaration & { name: ts.Identifier } {
  return (
    ts.isMethodDeclaration(member) &&
    !!member.body &&
    !member.modifiers &&
    !member.asteriskToken &&
    ts.isIdentifier(member.name) &&
    member.name.text !== 'constructor' &&
    member.name.text !== '__proto__'
  )
}

function directCall(n: ts.PropertyAccessExpression) {
  return !n.questionDotToken && ts.isCallExpression(n.parent) && n.parent.expression === n && !n.parent.questionDotToken
}
