import ts from '#typescript'

/**
 * The trailing slot that holds a function's `arguments` frame, keyed by its
 * owning signature.
 *
 * A JavaScript function that reads `arguments` gets it from the checker: a
 * synthesized rest symbol after the declared parameters. A TypeScript
 * function gets none -- its callers are held to the declared arity -- so the
 * slot is `synthetic` (`symbol === null`) at the same position, the ordinal
 * after its last declared parameter, and only for a body that reads its own
 * `arguments`: every other function keeps exactly its declared convention.
 * Either way the slot is laid out as the full actual-argument frame
 * (`structural-parts.ts`), whose length is the count the caller passed.
 */
export interface ImplicitArgumentsSlot {
  readonly ordinal: number
  readonly symbol: ts.Symbol | null
}

export const implicitArgumentsSlotOf = (signature: ts.Signature, checker: ts.TypeChecker): ImplicitArgumentsSlot | null => {
  const parameters = signature.getParameters()
  const symbol = parameters[parameters.length - 1]
  if (symbol && symbol.valueDeclaration === undefined && (symbol.declarations?.length ?? 0) === 0) {
    if (parameters.slice(0, -1).some((parameter) => !parameter.valueDeclaration && !parameter.declarations?.length)) return null
    return { ordinal: parameters.length - 1, symbol }
  }
  const declaration = signature.declaration
  if (!declaration || !isBodiedSignatureDeclaration(declaration) || !readsOwnArgumentsObject(declaration, checker)) return null
  return { ordinal: parameters.length, symbol: null }
}

const ownArgumentsReaders = new WeakMap<ts.TypeChecker, WeakMap<ts.FunctionLikeDeclaration, boolean>>()

/**
 * Whether a TypeScript body reads its own `arguments` and can take the
 * synthetic slot. A declared rest parameter already packs the tail the slot
 * would, and an overload set's call sites resolve to bodiless signatures that
 * could not carry it, so both keep the named refusal instead.
 */
const readsOwnArgumentsObject = (declaration: ts.FunctionLikeDeclaration, checker: ts.TypeChecker): boolean => {
  let byDeclaration = ownArgumentsReaders.get(checker)
  if (!byDeclaration) ownArgumentsReaders.set(checker, (byDeclaration = new WeakMap()))
  const known = byDeclaration.get(declaration)
  if (known !== undefined) return known
  const answer =
    declaration.body !== undefined &&
    (declaration.flags & ts.NodeFlags.JavaScriptFile) === 0 &&
    !ts.isArrowFunction(declaration) &&
    !declaration.parameters.some((parameter) => parameter.dotDotDotToken !== undefined) &&
    !isOverloaded(declaration, checker) &&
    containsOwnArgumentsRead(declaration.body, declaration, checker)
  byDeclaration.set(declaration, answer)
  return answer
}

const isOverloaded = (declaration: ts.FunctionLikeDeclaration, checker: ts.TypeChecker): boolean => {
  const owner = ts.isConstructorDeclaration(declaration) ? declaration.parent.name : declaration.name
  const symbol = owner ? checker.getSymbolAtLocation(owner) : undefined
  if (!symbol) return !ts.isFunctionExpression(declaration)
  const declarations = ts.isConstructorDeclaration(declaration)
    ? symbol.members?.get(ts.InternalSymbolName.Constructor)?.declarations
    : symbol.declarations
  return (declarations?.filter(isBodiedSignatureDeclaration).length ?? 0) > 1
}

const containsOwnArgumentsRead = (node: ts.Node, owner: ts.FunctionLikeDeclaration, checker: ts.TypeChecker): boolean => {
  if (isArgumentsObjectIdentifier(node, checker) && enclosingArgumentsFunction(node) === owner) return true
  return ts.forEachChild(node, (child) => containsOwnArgumentsRead(child, owner, checker)) ?? false
}

export const isArgumentsObjectIdentifier = (node: ts.Node, checker: ts.TypeChecker): node is ts.Identifier => {
  if (!ts.isIdentifier(node) || node.text !== 'arguments') return false
  const symbol = checker.getSymbolAtLocation(node)
  return !!symbol && symbol.valueDeclaration === undefined && (symbol.declarations?.length ?? 0) === 0
}

export const isBodiedSignatureDeclaration = (node: ts.Node): node is ts.FunctionLikeDeclaration =>
  ts.isFunctionDeclaration(node) ||
  ts.isFunctionExpression(node) ||
  ts.isArrowFunction(node) ||
  ts.isMethodDeclaration(node) ||
  ts.isConstructorDeclaration(node) ||
  ts.isGetAccessorDeclaration(node) ||
  ts.isSetAccessorDeclaration(node)

export const enclosingArgumentsFunction = (node: ts.Node): ts.FunctionLikeDeclaration | null => {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isArrowFunction(parent)) continue
    if (isBodiedSignatureDeclaration(parent)) return parent
  }
  return null
}

export const argumentsObjectPhantomOrdinalAt = (node: ts.Node, checker: ts.TypeChecker): number | null => {
  if (!isArgumentsObjectIdentifier(node, checker)) return null
  const owner = enclosingArgumentsFunction(node)
  const signature = owner ? checker.getSignatureFromDeclaration(owner) : undefined
  return signature ? (implicitArgumentsSlotOf(signature, checker)?.ordinal ?? null) : null
}
