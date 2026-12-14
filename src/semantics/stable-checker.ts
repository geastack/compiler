import ts from '#typescript'
import { createCallInvalidatedNarrowing } from './call-invalidated-narrowing.js'

/** Each stable checker's memo of `getTypeAtLocation`, readable without asking. */
const typeMemos = new WeakMap<ts.TypeChecker, WeakMap<ts.Node, ts.Type>>()
const reopenedReturns = new WeakMap<ts.TypeChecker, WeakSet<ts.SignatureDeclaration>>()

/** A source call invalidated the checker narrowing behind this inferred return. */
export const inferredReturnWasInvalidated = (checker: ts.TypeChecker, declaration: ts.SignatureDeclaration): boolean =>
  reopenedReturns.get(checker)?.has(declaration) === true

/**
 * The type `checker.getTypeAtLocation(node)` already answered, without asking
 * it: `undefined` for a node it was never asked about, or a checker that is not
 * one `withStableTypeQueries` made. A memo whose answer is this one can say so
 * instead of holding it again, since the stable checker gives the same type for
 * the node every time it is asked.
 */
export const memoizedTypeAt = (checker: ts.TypeChecker, node: ts.Node): ts.Type | undefined => typeMemos.get(checker)?.get(node)

/**
 * The program and checker are immutable inputs to census inference. TypeScript
 * nevertheless allocates fresh object-literal types on repeated public
 * getTypeAtLocation calls (its internal expression cache is flow-dependent).
 * Memoize that query at the program boundary so every census shares its exact
 * answer, including nested property identities. Improved census facts remain
 * separate: a new receiver or a different narrowed read site is not this query.
 */
export const withStableTypeQueries = (checker: ts.TypeChecker, program?: ts.Program): ts.TypeChecker => {
  const types = new WeakMap<ts.Node, ts.Type>()
  // The one place a checker narrowing becomes every census's answer, so the
  // one place a narrowing the language does not guarantee is taken back --
  // see `call-invalidated-narrowing.ts`.
  const invalidatedNarrowing = program ? createCallInvalidatedNarrowing(program, checker) : null
  const absenceOnly = (type: ts.Type): boolean =>
    type.isUnion() ? type.types.every(absenceOnly) : (type.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0
  const invalidatedReturns = new WeakMap<ts.SignatureDeclaration, boolean>()
  const reopened = new WeakSet<ts.SignatureDeclaration>()
  const invalidatesReturn = (declaration: ts.SignatureDeclaration): boolean => {
    const cached = invalidatedReturns.get(declaration)
    if (cached !== undefined) return cached
    const body = 'body' in declaration ? declaration.body : undefined
    if (!body || declaration.type || ts.getJSDocReturnType(declaration) || ts.getJSDocType(declaration)) return false
    const invalidated = (expression: ts.Expression): boolean => {
      while (ts.isParenthesizedExpression(expression)) expression = expression.expression
      const corrected = invalidatedNarrowing?.(expression)
      return corrected !== null && corrected !== undefined && !absenceOnly(corrected)
    }
    const visit = (node: ts.Node): true | undefined => {
      if (ts.isReturnStatement(node)) return node.expression && invalidated(node.expression) ? true : undefined
      if (ts.isFunctionLike(node)) return undefined
      return ts.forEachChild(node, visit)
    }
    const answer = ts.isBlock(body) ? ts.forEachChild(body, visit) === true : invalidated(body)
    invalidatedReturns.set(declaration, answer)
    return answer
  }
  const getReturnTypeOfSignature = (signature: ts.Signature): ts.Type => {
    const returned = checker.getReturnTypeOfSignature(signature)
    const declaration = signature.declaration
    // TypeScript's inferred signature still cites its original narrowed read.
    // Reopen return inference when that read was invalidated by a source call.
    if (invalidatedNarrowing && absenceOnly(returned) && declaration && ts.isFunctionLike(declaration) && invalidatesReturn(declaration)) {
      reopened.add(declaration)
      return checker.getAnyType()
    }
    return returned
  }
  const getTypeAtLocation = (node: ts.Node): ts.Type => {
    const cached = types.get(node)
    if (cached) return cached
    let type = invalidatedNarrowing?.(node) ?? checker.getTypeAtLocation(node)
    if (invalidatedNarrowing && absenceOnly(type) && ts.isCallExpression(node)) {
      const signature = checker.getResolvedSignature(node)
      if (signature) type = getReturnTypeOfSignature(signature)
    }
    types.set(node, type)
    return type
  }
  // `getSymbolAtLocation` is memoized for a different reason than the query
  // above, and a stronger one. It is not flow-dependent -- it resolves the name
  // standing at a syntactic position, which a fixed program answers the same
  // way every time -- so caching it cannot hide a narrowing the way an
  // unmemoized type query could. It is simply the most expensive question this
  // compiler asks TypeScript, and several censuses ask it of the same node.
  //
  // MISSES are cached too, and they are the ones that matter: an identifier
  // that resolves to nothing sends the checker down its diagnostic path
  // (`getCannotFindNameDiagnosticForName`, and for JSDoc the link-parsing
  // beside it), which is far more work than a hit. A large JavaScript library compiled
  // from source is full of them. `undefined` cannot be told from absent in a WeakMap, so the
  // misses are remembered in a set of their own.
  const symbols = new WeakMap<ts.Node, ts.Symbol>()
  const symbolMisses = new WeakSet<ts.Node>()
  const getSymbolAtLocation = (node: ts.Node): ts.Symbol | undefined => {
    const cached = symbols.get(node)
    if (cached) return cached
    if (symbolMisses.has(node)) return undefined
    const symbol = checker.getSymbolAtLocation(node)
    if (symbol) symbols.set(node, symbol)
    else symbolMisses.add(node)
    return symbol
  }
  // The six queries below are memoized on a STRICTLY STRONGER argument than
  // either of the two above: they are functions of a type's identity and
  // nothing else. No node, no flow position, no narrowing site takes part, so
  // there is no narrowed reading for a cache to freeze -- narrowing is decided
  // at `getTypeAtLocation`, which is memoized separately and per node. Whatever
  // type reaches here has already been chosen; these answer fixed structural
  // questions about it, and a fixed program answers them the same way forever.
  //
  // They are memoized because the escape proof asks them in the innermost loop
  // of a coinductive walk that revisits the same family on every member of
  // every class, and because each is expensive in its own right: apparent-type
  // and property resolution force lazy member tables, and `getPropertiesOfType`
  // materializes the whole inherited member list of a deep class hierarchy on
  // every call.
  //
  // The array-returning three hand back the checker's own array, shared by
  // every caller of the same type -- sound only while no consumer mutates a
  // result. None does today (every call site spreads, iterates, `find`s or
  // `flatMap`s), and a consumer that wants to sort or push must copy first.
  const apparentTypes = new WeakMap<ts.Type, ts.Type>()
  const getApparentType = (type: ts.Type): ts.Type => {
    const cached = apparentTypes.get(type)
    if (cached) return cached
    const apparent = checker.getApparentType(type)
    apparentTypes.set(type, apparent)
    return apparent
  }
  const nonNullableTypes = new WeakMap<ts.Type, ts.Type>()
  const getNonNullableType = (type: ts.Type): ts.Type => {
    const cached = nonNullableTypes.get(type)
    if (cached) return cached
    const bare = checker.getNonNullableType(type)
    nonNullableTypes.set(type, bare)
    return bare
  }
  const propertyLists = new WeakMap<ts.Type, ts.Symbol[]>()
  const getPropertiesOfType = (type: ts.Type): ts.Symbol[] => {
    const cached = propertyLists.get(type)
    if (cached) return cached
    const properties = checker.getPropertiesOfType(type)
    propertyLists.set(type, properties)
    return properties
  }
  const baseTypeLists = new WeakMap<ts.InterfaceType, ts.BaseType[]>()
  const getBaseTypes = (type: ts.InterfaceType): ts.BaseType[] => {
    const cached = baseTypeLists.get(type)
    if (cached) return cached
    const bases = checker.getBaseTypes(type)
    baseTypeLists.set(type, bases)
    return bases
  }
  // A miss is as worth remembering as a hit here: an absent property sends the
  // checker through the full apparent-type/index-signature resolution before it
  // can say no, and the escape proof asks for names most types do not have. A
  // `Map` per type keeps absence distinguishable from "not asked yet".
  const propertiesByName = new WeakMap<ts.Type, Map<string, ts.Symbol | undefined>>()
  const getPropertyOfType = (type: ts.Type, name: string): ts.Symbol | undefined => {
    let byName = propertiesByName.get(type)
    if (!byName) propertiesByName.set(type, (byName = new Map()))
    if (byName.has(name)) return byName.get(name)
    const property = checker.getPropertyOfType(type, name)
    byName.set(name, property)
    return property
  }
  const signaturesByKind = new WeakMap<ts.Type, Map<ts.SignatureKind, readonly ts.Signature[]>>()
  const getSignaturesOfType = (type: ts.Type, kind: ts.SignatureKind): readonly ts.Signature[] => {
    let byKind = signaturesByKind.get(type)
    if (!byKind) signaturesByKind.set(type, (byKind = new Map()))
    const cached = byKind.get(kind)
    if (cached) return cached
    const signatures = checker.getSignaturesOfType(type, kind)
    byKind.set(kind, signatures)
    return signatures
  }
  // Preserve the checker's full surface, including capability-checked internal
  // members used by existing inference producers, by copying its own members:
  // TypeScript's checker is one object literal of functions. Not a `Proxy` --
  // every checker call the frontend makes goes through this object, and a
  // proxy's `get` trap was a measurable share of normalization. Not
  // `Object.create(checker)` either: that makes the checker a prototype, and V8
  // keeps maps its optimized code embedded alive, prototypes included, for a
  // GC or two after last use, so the checker, the program and every AST
  // (0.27 GB on a 48K-line app) outlived the frontend into the backend.
  //
  // One literal rather than `Object.assign` onto the copy: the same own members
  // in the same order, but a native build has no bulk assignment onto a
  // declared checker record.
  const stable: ts.TypeChecker = {
    ...checker,
    getTypeAtLocation,
    getReturnTypeOfSignature,
    getSymbolAtLocation,
    getApparentType,
    getNonNullableType,
    getPropertiesOfType,
    getBaseTypes,
    getPropertyOfType,
    getSignaturesOfType
  }
  typeMemos.set(stable, types)
  reopenedReturns.set(stable, reopened)
  return stable
}
