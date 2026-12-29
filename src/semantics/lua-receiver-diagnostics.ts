import ts from '#typescript'
import { isStrictContext } from './normalize/producers/shared.js'
import { luaIterationAt } from './normalize/lua-operators.js'
import { isStandardInterfaceType } from './normalize/derived-expression-type.js'
import { isAmbientSymbol } from './ambient.js'
import { unwrapErasedExpression } from './normalize/producers/erasure.js'

export interface LuaReceiverDiagnostic {
  readonly kind: 'unsupportedSelfFunctionConversion' | 'unsupportedNoSelfFunctionConversion' | 'unsupportedOverloadAssignment'
  readonly fileName: string
  readonly start: number
  readonly length: number
  readonly name?: string
}

type Convention = 'implicit' | 'absent'
export type LuaReceiverFrame = Convention | 'realm'
const annotated = (node: ts.Node, annotation: string) => ts.getJSDocTags(node).some((tag) => tag.tagName.text.toLowerCase() === annotation)

function explicitThis(node: ts.SignatureDeclaration) {
  const parameter = node.parameters[0]
  return parameter && ts.isIdentifier(parameter.name) && ts.identifierToKeywordKind(parameter.name) === ts.SyntaxKind.ThisKeyword
    ? parameter
    : undefined
}

// The external calling convention belongs to a declaration. Merged class and
// namespace symbols can have distinct @noSelf settings on each declaration.
function convention(node: ts.SignatureDeclaration, defaults: ReadonlySet<ts.SourceFile>): Convention {
  const receiver = explicitThis(node)
  if (receiver) return receiver.type?.kind === ts.SyntaxKind.VoidKeyword ? 'absent' : 'implicit'
  if (annotated(node, 'noself')) return 'absent'
  const member =
    ts.isMethodDeclaration(node) ||
    ts.isMethodSignature(node) ||
    ts.isPropertyDeclaration(node.parent) ||
    ts.isPropertySignature(node.parent) ||
    ts.isIndexSignatureDeclaration(node.parent)
  if (member || ts.isCallSignatureDeclaration(node)) {
    const owner = ts.findAncestor(node, (n) => ts.isClassLike(n) || ts.isInterfaceDeclaration(n))
    if (owner && annotated(owner, 'noself')) return 'absent'
    if (member) return 'implicit'
  }
  if (ts.isTypeParameterDeclaration(node.parent)) return 'implicit'
  if (defaults.has(node.getSourceFile())) return 'absent'
  return ts.findAncestor(node, (n) => ts.isModuleDeclaration(n) && annotated(n, 'noself')) ? 'absent' : 'implicit'
}

// The checker can project Events[T] to a single composite signature with
// only one declaration. Inspect each callable constituent of its constraint
// so the other receiver conventions survive the projection.
function signatures(checker: ts.TypeChecker, type: ts.Type): readonly ts.Signature[] {
  const callable =
    type.flags & (ts.TypeFlags.TypeParameter | ts.TypeFlags.IndexedAccess) ? (checker.getBaseConstraintOfType(type) ?? type) : type
  const calls = checker.getSignaturesOfType(callable, ts.SignatureKind.Call)
  return calls.length && callable.isUnion() ? callable.types.flatMap((t) => signatures(checker, t)) : calls
}

// An expression without an explicit receiver adopts the contextual signature.
function contextualSignatures(checker: ts.TypeChecker, node: ts.SignatureDeclaration) {
  if (explicitThis(node)) return []
  let context: ts.Type | undefined
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) context = checker.getContextualType(node)
  if (ts.isMethodDeclaration(node) && ts.isObjectLiteralExpression(node.parent)) {
    const parent = checker.getContextualType(node.parent)
    const method = parent?.getProperty(checker.getSymbolAtLocation(node.name)?.name ?? '')
    if (method) context = checker.getTypeOfSymbolAtLocation(method, node)
  }
  if (!context) return []
  return (context.isUnion() ? context.types : [context]).flatMap((t) => signatures(checker, t))
}

function receiverlessFiles(files: readonly ts.SourceFile[], noImplicitSelf: boolean) {
  return new Set(
    files.filter((file) => {
      // File directives may precede the declaration's own documentation.
      // getJSDocCommentsAndTags returns only the nearest block in that case.
      const first = file.statements[0] as (ts.Statement & { jsDoc?: readonly ts.JSDoc[] }) | undefined
      return noImplicitSelf || first?.jsDoc?.some((doc) => doc.tags?.some((tag) => tag.tagName.text.toLowerCase() === 'noselfinfile'))
    })
  )
}

// A Lua host supplies declared, receiverless functions directly. A table of
// such functions also needs no wrapper. Mixed receiver conventions require
// a distinct host adapter, so do not import those tables through this path.
export type LuaAmbientConvention = Convention | 'array' | 'scalar' | 'require' | 'traceback'

export interface LuaAmbientBinding {
  readonly mode: LuaAmbientConvention
  /** Runtime key chosen by the ambient declaration, independent of debug output. */
  readonly linkage?: string
}

// An explicit variable can name a host key that is a Lua keyword. Keep
// functions and structural tables out of this scalar calling convention.
export function luaHostVariables(checker: ts.TypeChecker, files: readonly ts.SourceFile[]) {
  const globals = new Map<ts.Symbol, LuaAmbientConvention>()
  for (const file of files) {
    // A module-local declaration describes a possible global. It cannot
    // install it. Preserve ambient.ts's unresolved read and typeof rules.
    if (ts.isExternalModule(file)) continue
    for (const statement of file.statements) {
      if (!ts.isVariableStatement(statement) || !statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) continue
      for (const declaration of statement.declarationList.declarations) {
        const name = declaration.name
        if (!ts.isIdentifier(name)) continue
        const symbol = checker.getSymbolAtLocation(name)
        if (!symbol || symbol.valueDeclaration !== declaration || symbol.declarations?.length !== 1 || !isAmbientSymbol(symbol)) continue
        const flags = checker.getTypeAtLocation(name).flags
        if (flags & (ts.TypeFlags.Any | ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike))
          globals.set(symbol, 'scalar')
      }
    }
  }
  return globals
}

export function luaAmbientGlobals(
  checker: ts.TypeChecker,
  files: readonly ts.SourceFile[],
  noImplicitSelf = false,
  namespaceField?: (owner: ts.Symbol, field: ts.Symbol) => void
) {
  const defaults = receiverlessFiles(files, noImplicitSelf)
  const globals = new Map<ts.Symbol, LuaAmbientConvention>()
  function plain(type: ts.Type) {
    const calls = type.getCallSignatures()
    return (
      calls.length > 0 &&
      calls.every((sig) => {
        const decl = sig.getDeclaration()
        return !!decl && convention(decl, defaults) === 'absent'
      })
    )
  }
  function collect(name: ts.BindingName) {
    if (!ts.isIdentifier(name)) return
    const symbol = checker.getSymbolAtLocation(name)
    if (!symbol || !isAmbientSymbol(symbol)) return
    // A receiverless ambient class can describe a Lua table of static
    // functions. Check the constructor side, including indexed methods.
    if (ts.isClassDeclaration(name.parent)) {
      const type = checker.getTypeOfSymbolAtLocation(symbol, name)
      const fields = type.getProperties().filter((field) => field.name !== 'prototype')
      const indices = checker.getIndexInfosOfType(type)
      if (
        (fields.length || indices.length) &&
        fields.every((field) => plain(checker.getTypeOfSymbolAtLocation(field, name))) &&
        indices.every((index) => plain(index.type))
      )
        globals.set(symbol, 'absent')
      return
    }
    const type = checker.getTypeAtLocation(name)
    // The Lua ambient environment is itself available as a value, including
    // through shorthand properties. Local variables shadow it by symbol.
    if (name.text === '_G' && (type.flags & ts.TypeFlags.Any) !== 0) {
      globals.set(symbol, 'absent')
      return
    }
    if (type.flags & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike)) {
      globals.set(symbol, 'scalar')
      return
    }
    // A one-based Lua sequence may also carry primitive fields and
    // colon methods. Require a direct standard Array base, never a numeric
    // index signature alone (it could describe a zero-based dictionary).
    if (
      type.getNumberIndexType() &&
      type.symbol?.flags &&
      type.symbol.flags & ts.SymbolFlags.Interface &&
      !type.getStringIndexType() &&
      !type.getCallSignatures().length &&
      !type.getConstructSignatures().length
    ) {
      const bases = checker.getBaseTypes(((type as ts.TypeReference).target ?? type) as ts.InterfaceType)
      if (
        bases.length === 1 &&
        isStandardInterfaceType(checker, name, 'Array', bases[0]!) &&
        type
          .getProperties()
          .every((field) =>
            field.declarations?.every(
              (member) =>
                member.getSourceFile().hasNoDefaultLib ||
                (ts.isMethodSignature(member) &&
                  !member.questionToken &&
                  !explicitThis(member) &&
                  convention(member, defaults) === 'implicit') ||
                (ts.isPropertySignature(member) &&
                  !member.questionToken &&
                  !!(
                    checker.getTypeOfSymbolAtLocation(field, name).flags &
                    (ts.TypeFlags.NumberLike | ts.TypeFlags.StringLike | ts.TypeFlags.BooleanLike)
                  ))
            )
          )
      )
        globals.set(symbol, 'array')
      return
    }
    if (type.getConstructSignatures().length || type.getStringIndexType() || type.getNumberIndexType()) return
    if (type.getCallSignatures().length) {
      if (plain(type)) globals.set(symbol, 'absent')
      else {
        // A declared factory returning a callable Lua iterator is a host
        // provider too. Retain its implicit receiver for detached calls.
        const decl = symbol.valueDeclaration
        if (decl && ts.isFunctionDeclaration(decl) && decl.type && !explicitThis(decl) && symbol.declarations?.length === 1 && !decl.body) {
          const iteration = luaIterationAt(checker, decl.type)
          if (iteration === 'Iterable' || iteration === 'MultiIterable') globals.set(symbol, 'implicit')
        }
      }
      return
    }
    const fields = type.getProperties()
    if (fields.length && fields.every((field) => plain(checker.getTypeOfSymbolAtLocation(field, name)))) {
      globals.set(symbol, 'absent')
      if (namespaceField && ts.isModuleDeclaration(name.parent)) for (const field of fields) namespaceField(symbol, field)
    }
  }
  for (const file of files)
    if (!file.isDeclarationFile || !ts.isExternalModule(file))
      for (const statement of file.statements) {
        if (!ts.canHaveModifiers(statement) || !ts.getModifiers(statement)?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) continue
        if (ts.isVariableStatement(statement)) for (const d of statement.declarationList.declarations) collect(d.name)
        if (ts.isFunctionDeclaration(statement) && statement.name) collect(statement.name)
        if (ts.isClassDeclaration(statement) && statement.name && annotated(statement, 'noself')) collect(statement.name)
        if (ts.isModuleDeclaration(statement) && ts.isIdentifier(statement.name)) collect(statement.name)
      }
  return globals
}

// A type annotation alone does not turn a structural lookalike into the
// host namespace. Follow only direct reads and immutable lexical aliases.
export function luaNamespaceOwner(checker: ts.TypeChecker, expression: ts.Expression): ts.Symbol | undefined {
  const seen = new Set<ts.Symbol>()
  for (let ref = unwrapErasedExpression(expression); ts.isIdentifier(ref);) {
    const symbol = checker.getSymbolAtLocation(ref)
    if (!symbol || seen.has(symbol)) return
    if (symbol.flags & ts.SymbolFlags.ValueModule) return symbol
    seen.add(symbol)
    const decl = symbol.valueDeclaration
    if (!decl || !ts.isVariableDeclaration(decl) || !decl.initializer || !(decl.parent.flags & ts.NodeFlags.Const)) return
    ref = unwrapErasedExpression(decl.initializer)
  }
  return undefined
}

export function createLuaReceiverCheck(
  checker: ts.TypeChecker,
  files: readonly ts.SourceFile[],
  noImplicitSelf = false,
  publishFrame?: (node: ts.Node, frame: LuaReceiverFrame) => void,
  alwaysStrict = true
) {
  const defaults = receiverlessFiles(files, noImplicitSelf)
  const diagnostics: LuaReceiverDiagnostic[] = []
  const cache = new Map<ts.Type, ReadonlySet<Convention>>()
  function modes(type: ts.Type) {
    const known = cache.get(type)
    if (known) return known
    const result = new Set<Convention>()
    for (const signature of signatures(checker, type)) {
      const node = signature.getDeclaration()
      if (!node) continue
      const inferred = contextualSignatures(checker, node)
      if (!inferred.length) result.add(convention(node, defaults))
      for (const candidate of inferred) {
        const declaration = candidate.getDeclaration()
        if (declaration) result.add(convention(declaration, defaults))
      }
    }
    cache.set(type, result)
    return result
  }

  // Check a pair once, including nested members of mutually recursive types.
  const compared = new Map<ts.Type, Set<ts.Type>>()
  function compare(node: ts.Node, source: ts.Type, target: ts.Type, name?: string) {
    if (source === target || target.flags & ts.TypeFlags.Any) return
    const seen = compared.get(source) ?? new Set<ts.Type>()
    if (seen.has(target)) return
    seen.add(target)
    compared.set(source, seen)
    const from = modes(source),
      to = modes(target)
    const mixed = from.size > 1 || to.size > 1
    if (mixed || (from.size && to.size && from.has('implicit') !== to.has('implicit'))) {
      diagnostics.push({
        kind: mixed
          ? 'unsupportedOverloadAssignment'
          : to.has('implicit')
            ? 'unsupportedSelfFunctionConversion'
            : 'unsupportedNoSelfFunctionConversion',
        fileName: node.getSourceFile().fileName,
        start: node.getStart(),
        length: node.getWidth(),
        ...(name ? { name } : {})
      })
    }
    if ((checker.isTupleType(source) || checker.isArrayType(source)) && (checker.isTupleType(target) || checker.isArrayType(target))) {
      const elements = checker.getTypeArguments(target as ts.TypeReference)
      checker.getTypeArguments(source as ts.TypeReference).forEach((value, i) => {
        const element = elements[i]
        if (element) compare(node, value, element, name)
      })
      return
    }
    const sourceMembers = source.symbol?.members
    const targetMembers = target.symbol?.members
    if (!sourceMembers || !targetMembers) return
    for (const [key, member] of targetMembers) {
      const other = sourceMembers.get(key)
      if (!other) continue
      compare(
        node,
        checker.getTypeOfSymbolAtLocation(other, node),
        checker.getTypeOfSymbolAtLocation(member, node),
        name ? name + '.' + member.name : member.name
      )
    }
  }

  function visit(node: ts.Node) {
    // An any conversion can bypass assignment validation. Preserve the
    // declaration convention separately from the convention of a later call.
    // A concrete method owns the runtime convention. An overload may
    // deliberately choose a different convention at its call site.
    if (publishFrame && ts.isMethodDeclaration(node) && node.body && ts.isClassLike(node.parent) && convention(node, defaults) === 'absent')
      publishFrame(node, 'absent')
    if (publishFrame && (ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isFunctionDeclaration(node))) {
      const conventions = modes(checker.getTypeAtLocation(node))
      if (conventions.size === 1 && conventions.has('implicit')) publishFrame(node, 'implicit')
    }
    if (ts.isVariableDeclaration(node) && node.type && node.initializer)
      compare(node.initializer, checker.getTypeAtLocation(node.initializer), checker.getTypeFromTypeNode(node.type))
    else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken)
      compare(node.right, checker.getTypeAtLocation(node.right), checker.getTypeAtLocation(node.left))
    else if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node))
      compare(node, checker.getTypeAtLocation(node.expression), checker.getTypeFromTypeNode(node.type))
    else if (ts.isReturnStatement(node) && node.expression) {
      const expected = checker.getContextualType(node.expression)
      if (expected) compare(node, checker.getTypeAtLocation(node.expression), expected)
    } else if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const signature = checker.getResolvedSignature(node)
      const declaration = signature?.getDeclaration()
      if (publishFrame && ts.isCallExpression(node)) {
        const mode = declaration ? convention(declaration, defaults) : defaults.has(node.getSourceFile()) ? 'absent' : 'implicit'
        if (mode === 'absent') publishFrame(node, 'absent')
        else if (
          !ts.isCallChain(node) &&
          (ts.isIdentifier(node.expression) || ts.isCallExpression(node.expression)) &&
          !ts.isExternalModule(node.getSourceFile()) &&
          !isStrictContext(node, alwaysStrict)
        )
          publishFrame(node, 'realm')
      }
      const params = signature?.parameters
      if (params && node.arguments && params.length >= node.arguments.length) {
        node.arguments.forEach((arg, i) => {
          const param = params[i]
          if (param?.valueDeclaration)
            compare(arg, checker.getTypeAtLocation(arg), checker.getTypeAtLocation(param.valueDeclaration), param.name)
        })
      }
    }
  }
  // A receiverless overload passes its first argument in the implementation's
  // self slot. The JS checker calls a primitive test of a class receiver
  // unreachable. Recover the primitive only inside the test's matching arm
  // and only if a receiverless signature really supplies that slot.
  function guardedReceiverAt(node: ts.Node) {
    if (!(checker.getTypeAtLocation(node).flags & ts.TypeFlags.Never)) return
    let guarded: ts.Type | undefined
    for (let child = node; child.parent; child = child.parent) {
      const owner = child.parent
      if (ts.isFunctionLike(owner)) {
        if (!guarded || !ts.isMethodDeclaration(owner) || !ts.isClassLike(owner.parent) || convention(owner, defaults) !== 'implicit')
          return
        for (const candidate of checker.getTypeAtLocation(owner.name).getCallSignatures()) {
          const declaration = candidate.getDeclaration()
          const first = candidate.parameters[0]
          if (!declaration || !first || convention(declaration, defaults) !== 'absent') continue
          const slot = checker.getTypeOfSymbolAtLocation(first, declaration)
          if (checker.isTypeAssignableTo(slot, guarded)) return guarded
        }
        return
      }
      const branch = ts.isIfStatement(owner) ? owner.thenStatement : ts.isConditionalExpression(owner) ? owner.whenTrue : undefined
      if (!branch || guarded) continue
      const condition = ts.isIfStatement(owner) ? owner.expression : ts.isConditionalExpression(owner) ? owner.condition : undefined
      if (!condition || !ts.isBinaryExpression(condition)) continue
      const test = condition.operatorToken.kind
      if (test !== ts.SyntaxKind.EqualsEqualsEqualsToken && test !== ts.SyntaxKind.ExclamationEqualsEqualsToken) continue
      if (child === condition || (child === branch) !== (test === ts.SyntaxKind.EqualsEqualsEqualsToken)) continue
      const [expression, literal] = ts.isTypeOfExpression(condition.left)
        ? [condition.left, condition.right]
        : [condition.right, condition.left]
      if (!ts.isTypeOfExpression(expression) || expression.expression.kind !== ts.SyntaxKind.ThisKeyword || !ts.isStringLiteral(literal))
        continue
      if (literal.text === 'string') guarded = checker.getStringType()
      if (literal.text === 'number') guarded = checker.getNumberType()
      if (literal.text === 'boolean') guarded = checker.getBooleanType()
    }
    return
  }
  return { observe: visit, diagnostics, guardedReceiverAt }
}
