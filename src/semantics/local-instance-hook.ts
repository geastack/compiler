import { resolve } from 'node:path'
import ts from '#typescript'

// A nonescaping class can keep its own mutable @@hasInstance method in a
// native static callable slot. Prove every reference to the constructor,
// the instances and the symbol before replacing the property. In particular
// no reflection, subclassing, alias of the constructor or object escape is
// permitted. The rewritten program is checked and lowered like any other
// class with a static function-valued field.
export function localInstanceHooks(program: ts.Program) {
  const prepared = new Map<string, string>()
  const checker = program.getTypeChecker()
  for (const file of program.getSourceFiles()) {
    if (file.isDeclarationFile || !file.text.includes('instanceof') || !file.text.includes('hasInstance')) continue
    const edits: { start: number; end: number; text: string }[] = []
    const walk = (n: ts.Node, visit: (node: ts.Node) => void) => {
      visit(n)
      ts.forEachChild(n, (c) => walk(c, visit))
    }
    const hook = (n: ts.Expression) => {
      if (!ts.isPropertyAccessExpression(n) || n.name.text !== 'hasInstance' || !ts.isIdentifier(n.expression)) return false
      const symbol = checker.getSymbolAtLocation(n.expression)?.valueDeclaration
      const member = checker.getSymbolAtLocation(n.name)?.valueDeclaration
      return (
        n.expression.text === 'Symbol' &&
        !!symbol &&
        !!member &&
        program.isSourceFileDefaultLibrary(symbol.getSourceFile()) &&
        program.isSourceFileDefaultLibrary(member.getSourceFile())
      )
    }
    walk(file, (owner) => {
      if (!ts.isClassDeclaration(owner) || !owner.name || !ts.isBlock(owner.parent) || owner.heritageClauses || owner.modifiers?.length)
        return
      const method = owner.members[0]
      if (
        owner.members.length !== 1 ||
        !method ||
        !ts.isMethodDeclaration(method) ||
        !method.body ||
        method.typeParameters ||
        method.asteriskToken ||
        method.modifiers?.length !== 1 ||
        method.modifiers[0]?.kind !== ts.SyntaxKind.StaticKeyword ||
        !ts.isComputedPropertyName(method.name) ||
        !hook(method.name.expression)
      )
        return
      if (method.parameters.some((p) => !ts.isIdentifier(p.name) || p.name.text === 'this' || p.initializer)) return
      const declaration = checker.getSymbolAtLocation(owner.name)
      if (!declaration) return
      const slot = '__geaInstanceHook' + owner.pos
      if (file.text.includes(slot)) return
      let valid = true
      const instances = new Set<ts.Symbol>()
      const uses: ts.BinaryExpression[] = []
      const updates: ts.ElementAccessExpression[] = []
      walk(method.body, (n) => {
        if (n.kind === ts.SyntaxKind.ThisKeyword || n.kind === ts.SyntaxKind.SuperKeyword || (ts.isIdentifier(n) && n.text === 'arguments'))
          valid = false
      })
      walk(owner.parent, (n) => {
        if (!ts.isIdentifier(n) || n === owner.name || checker.getSymbolAtLocation(n) !== declaration) return
        const p = n.parent
        if (
          ts.isNewExpression(p) &&
          p.expression === n &&
          ts.isVariableDeclaration(p.parent) &&
          p.parent.initializer === p &&
          ts.isIdentifier(p.parent.name)
        ) {
          const id = checker.getSymbolAtLocation(p.parent.name)
          if (id) instances.add(id)
          else valid = false
        } else if (
          ts.isBinaryExpression(p) &&
          p.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword &&
          p.right === n &&
          ts.isIdentifier(p.left)
        )
          uses.push(p)
        else if (
          ts.isElementAccessExpression(p) &&
          p.expression === n &&
          hook(p.argumentExpression) &&
          ts.isBinaryExpression(p.parent) &&
          p.parent.left === p &&
          p.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          ts.isArrowFunction(p.parent.right)
        )
          updates.push(p)
        else valid = false
      })
      if (!valid || !uses.length) return
      walk(owner.parent, (n) => {
        if (!ts.isIdentifier(n)) return
        const symbol = ts.isShorthandPropertyAssignment(n.parent)
          ? checker.getShorthandAssignmentValueSymbol(n.parent)
          : checker.getSymbolAtLocation(n)
        if (symbol === declaration && ts.isShorthandPropertyAssignment(n.parent)) valid = false
        if (!symbol || !instances.has(symbol) || symbol.valueDeclaration === n.parent) return
        if (!uses.some((u) => u.left === n)) valid = false
      })
      // Only a definitely initialized local can be read after the method
      // lookup without changing evaluation order or triggering a getter.
      if (
        !valid ||
        !uses.every((u) => {
          const symbol = checker.getSymbolAtLocation(u.left)
          return !!symbol && instances.has(symbol) && !!symbol.valueDeclaration && symbol.valueDeclaration.end < u.pos
        })
      )
        return
      const edit = (node: ts.Node, text: string) => edits.push({ start: node.getStart(file), end: node.end, text })
      edit(
        method,
        'static ' +
          slot +
          ' = (' +
          method.parameters.map((p) => p.getText(file)).join(',') +
          ')' +
          (method.type ? ': ' + method.type.getText(file) : '') +
          ' => ' +
          method.body.getText(file) +
          ';'
      )
      for (const u of updates) edit(u, u.expression.getText(file) + '.' + slot)
      for (const u of uses) edit(u, '(!!' + u.right.getText(file) + '.' + slot + '(' + u.left.getText(file) + '))')
    })
    if (!edits.length || program.getSemanticDiagnostics(file).some((d) => d.category === ts.DiagnosticCategory.Error)) continue
    let text = file.text
    for (const e of edits.sort((a, b) => b.start - a.start)) text = text.slice(0, e.start) + e.text + text.slice(e.end)
    prepared.set(resolve(file.fileName), text)
  }
  return prepared
}
