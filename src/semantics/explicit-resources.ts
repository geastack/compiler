import { resolve } from 'node:path'
import ts from '#typescript'

// Resource acquisition stays in source order. Each successful acquisition
// surrounds the remaining statements, including later initializers, with a
// cleanup region. The ordinary completion IR owns break, return and throw.
export function explicitResources(program: ts.Program) {
  const checker = program.getTypeChecker()
  const prepared = new Map<string, string>()
  const diagnostics: ts.Diagnostic[] = []
  for (const file of program.getSourceFiles()) {
    if (file.isDeclarationFile || !file.text.includes('using')) continue
    const edits: { start: number; end: number; text: string }[] = []
    const lowered = new Set<ts.VariableDeclarationList>()
    const edit = (start: number, end: number, text: string) => edits.push({ start, end, text })
    const satisfies = (type: ts.Type, name: string) => {
      const symbol = checker.resolveName(name, file, ts.SymbolFlags.Interface, false)
      return !!symbol && checker.isTypeAssignableTo(checker.getNonNullableType(type), checker.getDeclaredTypeOfSymbol(symbol))
    }
    function visit(node: ts.Node) {
      if (ts.isBlock(node) || ts.isSourceFile(node)) {
        let cleanup = ''
        for (const [index, s] of node.statements.entries()) {
          if (!ts.isVariableStatement(s) || !(s.declarationList.flags & ts.NodeFlags.Using)) continue
          const list = s.declarationList
          // Moving module declarations into a try block changes export and
          // hoisting semantics. Leave those scopes for a module-level plan.
          if (
            ts.isSourceFile(node) &&
            node.statements
              .slice(index + 1)
              .some(
                (st) => !ts.isExpressionStatement(st) && !(ts.isVariableStatement(st) && !!(st.declarationList.flags & ts.NodeFlags.Using))
              )
          )
            continue
          if (!list.declarations.every((d) => ts.isIdentifier(d.name) && d.initializer)) continue
          const async = (list.flags & ts.NodeFlags.AwaitUsing) === ts.NodeFlags.AwaitUsing
          let start = list.getStart(file)
          lowered.add(list)
          for (const d of list.declarations) {
            const name = d.name.getText(file)
            const type = checker.getTypeAtLocation(d.name)
            const useAsync = async && satisfies(type, 'AsyncDisposable')
            if (async && !useAsync && !satisfies(type, 'Disposable')) {
              lowered.delete(list)
              break
            }
            const call = useAsync ? 'await ' + name + '[Symbol.asyncDispose]()' : name + '[Symbol.dispose]()'
            const release = ';if(' + name + '!=null){' + call + ';' + (async && !useAsync ? 'await void 0;' : '') + '}'
            edit(start, d.getStart(file), 'const ')
            const last = s === node.statements.at(-1) && d === list.declarations.at(-1)
            edit(d.end, d.end, last ? release : ';try{')
            if (!last) cleanup = '}finally{' + release + '}' + cleanup
            start = d.end
          }
        }
        if (cleanup) {
          const end = ts.isSourceFile(node) ? node.statements.end : node.end - 1
          edit(end, end, cleanup)
        }
      }
      if (ts.isVariableDeclarationList(node) && node.flags & ts.NodeFlags.Using && !lowered.has(node))
        diagnostics.push({
          file,
          start: node.getStart(file),
          length: node.getWidth(file),
          code: 95003,
          category: ts.DiagnosticCategory.Error,
          messageText: 'unsupported resource binding'
        })
      ts.forEachChild(node, visit)
    }
    visit(file)
    if (
      !edits.length ||
      diagnostics.some((d) => d.file === file) ||
      program.getSemanticDiagnostics(file).some((d) => d.category === ts.DiagnosticCategory.Error)
    )
      continue
    let text = '',
      cursor = 0
    for (const e of edits.sort((a, b) => a.start - b.start || a.end - b.end)) {
      text += file.text.slice(cursor, e.start) + e.text
      cursor = e.end
    }
    prepared.set(resolve(file.fileName), text + file.text.slice(cursor))
  }
  return { prepared, diagnostics }
}
