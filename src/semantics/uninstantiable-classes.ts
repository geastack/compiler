import ts from '#typescript'
import type { DeclarationId } from '../identity/ids.js'
import type { IdentityTable } from './normalize/identities.js'
import type { ValueFlowIndex } from './normalize/flow/model.js'
import { sourceCommonJsScopeIsClosed } from './normalize/flow/source-commonjs-exports.js'
import { outermostErasureOf, unwrapErasedExpression } from './normalize/producers/erasure.js'

/** Whether `body` can complete normally at all: no `return` anywhere, and a top-level statement that never completes. */
const bodyNeverCompletes = (checker: ts.TypeChecker, body: ts.Block): boolean => {
  let returns = false
  const visit = (node: ts.Node): void => {
    if (returns || ts.isFunctionLike(node) || ts.isClassLike(node)) return
    if (ts.isReturnStatement(node)) {
      returns = true
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(body)
  if (returns) return false
  return body.statements.some((statement) => {
    if (ts.isThrowStatement(statement)) return true
    if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression)) return false
    const signature = checker.getResolvedSignature(statement.expression)
    return signature !== undefined && (checker.getReturnTypeOfSignature(signature).flags & ts.TypeFlags.Never) !== 0
  })
}

/**
 * The classes no evaluation can produce an instance of: the constructor's own
 * body cannot complete normally -- it has no `return`, and one of its
 * top-level statements throws or calls a function whose declared result is
 * `never` -- or a class it extends is such a class, since every derived
 * construction runs its base's.
 *
 * A host target states capabilities it does not have this way: a host's
 * `Http2ServerRequest` extends the HTTP/1 `IncomingMessage` so the library's
 * `IncomingMessage | Http2ServerRequest` unions resolve, and its constructor
 * calls `nodeNotImplemented`, declared `never`. `x instanceof
 * Http2ServerRequest` is then false for every value the program can hold,
 * whatever carries it (`projection/instance-test.ts`).
 *
 * `never` is the checker's statement of a function's result, which the
 * program's own compiled body has to honour: a body that returns normally
 * where `never` was declared does not typecheck.
 */
export const uninstantiableClassesOf = (
  checker: ts.TypeChecker,
  identities: IdentityTable,
  files: readonly ts.SourceFile[]
): ReadonlySet<DeclarationId> => {
  const answers = new Map<ts.ClassLikeDeclaration, boolean>()
  const uninstantiable = (node: ts.ClassLikeDeclaration): boolean => {
    const known = answers.get(node)
    if (known !== undefined) return known
    answers.set(node, false)
    const constructor = node.members.find(
      (member): member is ts.ConstructorDeclaration => ts.isConstructorDeclaration(member) && !!member.body
    )
    let answer = constructor?.body !== undefined && bodyNeverCompletes(checker, constructor.body)
    const heritage = node.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]
    if (!answer && heritage) {
      const symbol = checker.getSymbolAtLocation(heritage.expression)
      const resolved = symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol
      const bases = (resolved?.declarations ?? []).filter((declaration) => ts.isClassLike(declaration))
      answer = bases.length === 1 && !bases[0]!.getSourceFile().isDeclarationFile && uninstantiable(bases[0]!)
    }
    answers.set(node, answer)
    return answer
  }
  const found = new Set<DeclarationId>()
  for (const file of files) {
    if (file.isDeclarationFile) continue
    const visit = (node: ts.Node): void => {
      if (ts.isClassLike(node) && uninstantiable(node)) found.add(identities.declarationIdOf(node))
      ts.forEachChild(node, visit)
    }
    visit(file)
  }
  return found
}

/** A private module class whose constructor object, prototype and instances are
 * unobserved. The caller supplies already sealed branch exclusions. Walk the
 * entire module for binding uses and dynamic lookup, including functions the
 * earlier reachability census did not open. */
export const unobservedClassesAfterControlOf = (
  checker: ts.TypeChecker,
  identities: IdentityTable,
  flow: ValueFlowIndex,
  files: readonly ts.SourceFile[],
  controlExcludes: (expression: ts.Expression) => boolean
): ReadonlySet<DeclarationId> => {
  const result = new Set<DeclarationId>()
  const excludedConstruction = (reference: ts.Identifier): boolean => {
    const callee = outermostErasureOf(reference)
    const parent = callee.parent
    return ts.isNewExpression(parent) && parent.expression === callee && controlExcludes(parent)
  }
  for (const file of files) {
    if (file.isDeclarationFile || (!ts.isExternalModule(file) && !sourceCommonJsScopeIsClosed(flow, file))) continue
    const candidates = new Map<string, { readonly declaration: ts.ClassDeclaration; readonly symbol: ts.Symbol }>()
    for (const node of file.statements) {
      if (
        !ts.isClassDeclaration(node) ||
        !node.name ||
        node.modifiers?.length ||
        node.heritageClauses?.length ||
        node.typeParameters?.length ||
        !node.members.every(
          (member) =>
            (ts.isConstructorDeclaration(member) ||
              (ts.isMethodDeclaration(member) && (ts.isIdentifier(member.name) || ts.isStringLiteral(member.name)))) &&
            !!member.body &&
            !member.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword || ts.isDecorator(modifier)) &&
            !member.parameters.some((parameter) => parameter.modifiers?.some(ts.isDecorator))
        )
      )
        continue
      const symbol = checker.getSymbolAtLocation(node.name)
      if (!symbol || symbol.declarations?.length !== 1) continue
      if (!flow.referencesToDeclaration(node).some((ref) => ts.isIdentifier(ref) && excludedConstruction(ref))) continue
      candidates.set(node.name.text, { declaration: node, symbol })
    }
    if (!candidates.size) continue
    const module = checker.getSymbolAtLocation(file)
    const exported = new Set(
      (module ? checker.getExportsOfModule(module) : []).map((symbol) =>
        (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol
      )
    )
    const seen = new Set<ts.ClassDeclaration>()
    let dynamicLookup = false
    const visit = (node: ts.Node): void => {
      if (dynamicLookup || !candidates.size) return
      if (ts.isWithStatement(node)) dynamicLookup = true
      if (ts.isCallExpression(node)) {
        const callee = unwrapErasedExpression(node.expression)
        if (ts.isIdentifier(callee) && callee.text === 'eval') dynamicLookup = true
      }
      if (ts.isIdentifier(node)) {
        const candidate = candidates.get(node.text)
        const referenceSymbol =
          candidate && ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node
            ? checker.getShorthandAssignmentValueSymbol(node.parent)
            : candidate && checker.getSymbolAtLocation(node)
        if (candidate && candidate.declaration.name !== node && referenceSymbol === candidate.symbol) {
          if (excludedConstruction(node)) seen.add(candidate.declaration)
          else candidates.delete(node.text)
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(file)
    if (dynamicLookup) continue
    for (const { declaration, symbol } of candidates.values())
      if (seen.has(declaration) && !exported.has(symbol)) result.add(identities.declarationIdOf(declaration))
  }
  return result
}
