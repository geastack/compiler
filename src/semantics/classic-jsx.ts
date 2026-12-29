import ts from '#typescript'

// Use TypeScript's own classic JSX transform on the already parsed tree.
// It handles factory pragmas, escaped text, fragments and spread attributes.
// Keeping the rest of the TS syntax lets the final checker and ordinary call
// producer see the actual signature of each factory invocation.
export function prepareClassicJsx(program: ts.Program): Map<string, string> {
  const options = program.getCompilerOptions()
  const changed = new Map<string, string>()
  if (options.jsx !== ts.JsxEmit.React) return changed
  const transform = (
    ts as typeof ts & {
      transformJsx: ts.TransformerFactory<ts.SourceFile>
    }
  ).transformJsx
  const checker = program.getTypeChecker() as ts.TypeChecker & {
    getEmitResolver(file: ts.SourceFile): unknown
  }
  for (const file of program.getSourceFiles()) {
    if (file.isDeclarationFile || file.languageVariant !== ts.LanguageVariant.JSX || program.getSyntacticDiagnostics(file).length) continue
    const result = ts.transform(
      file,
      [
        (context) =>
          transform({
            ...context,
            getEmitResolver: () => checker.getEmitResolver(file)
          } as ts.TransformationContext)
      ],
      options
    )
    try {
      const rewritten = result.transformed[0]!
      if (rewritten !== file) {
        const prepared = acceptAbsentAttributes(checker, file, rewritten, options.jsxFactory)
        changed.set(file.fileName, ts.createPrinter().printFile(prepared))
      }
    } finally {
      result.dispose()
    }
  }
  return changed
}

// Classic JSX passes null for absent attributes even when a local factory
// declares an unused, non-nullable props parameter. Reflect that extra input
// in the factory ABI. Retain all checks if the implementation reads props.
function acceptAbsentAttributes(checker: ts.TypeChecker, file: ts.SourceFile, rewritten: ts.SourceFile, name: string | undefined) {
  if (!name || name.includes('.')) return rewritten
  const declarations = checker.resolveName(name, file, ts.SymbolFlags.Value, false)?.declarations
  const fn = declarations?.[0]
  if (declarations?.length !== 1 || !fn || !ts.isFunctionDeclaration(fn) || !fn.body || fn.getSourceFile() !== file) return rewritten
  const props = fn.parameters[1]
  if (!props || !ts.isIdentifier(props.name) || !props.type || props.initializer || props.dotDotDotToken) return rewritten
  const param = checker.getSymbolAtLocation(props.name)
  if (!param) return rewritten
  const referenced = (n: ts.Node): boolean => {
    if (
      ts.isIdentifier(n) &&
      n !== props.name &&
      (checker.getSymbolAtLocation(n) === param ||
        (ts.isShorthandPropertyAssignment(n.parent) && checker.getShorthandAssignmentValueSymbol(n.parent) === param))
    )
      return true
    return !!ts.forEachChild(n, referenced)
  }
  if (referenced(fn)) return rewritten
  const absent = (n: ts.Node): boolean =>
    (ts.isCallExpression(n) &&
      (n.flags & ts.NodeFlags.Synthesized) !== 0 &&
      ts.isIdentifier(n.expression) &&
      n.expression.text === name &&
      n.arguments[1]?.kind === ts.SyntaxKind.NullKeyword) ||
    !!ts.forEachChild(n, absent)
  if (!absent(rewritten)) return rewritten
  const f = ts.factory
  const widened = f.updateParameterDeclaration(
    props,
    props.modifiers,
    props.dotDotDotToken,
    props.name,
    props.questionToken,
    f.createUnionTypeNode([props.type, f.createLiteralTypeNode(f.createNull())]),
    props.initializer
  )
  return f.updateSourceFile(
    rewritten,
    rewritten.statements.map((statement) => {
      if (!ts.isFunctionDeclaration(statement) || ts.getOriginalNode(statement) !== fn) return statement
      return f.updateFunctionDeclaration(
        statement,
        statement.modifiers,
        statement.asteriskToken,
        statement.name,
        statement.typeParameters,
        statement.parameters.map((p, i) => (i === 1 ? widened : p)),
        statement.type,
        statement.body
      )
    })
  )
}
