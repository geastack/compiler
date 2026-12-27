import ts from '#typescript'

/**
 * Every decorator that defining this declaration applies.
 *
 * That is the declaration's own and, on a method, accessor or constructor, its
 * parameters' (`experimentalDecorators`). On a class it is every member's as
 * well: class definition applies all of them, whether or not anything names
 * the member, constructs the class or instantiates a generic. It is also every
 * decorator inside the code class definition runs: an `extends` expression, a
 * computed key, a static initializer and a static block. Nothing inside a
 * method body or an instance initializer is included, because it runs only
 * when that code does. A function declared inside that code is included too,
 * whether or not anything calls it: the census asks reachability whether it
 * can be called (`functionIsUncalled`) before it records the decorator.
 */
export const forEachAppliedDecorator = (node: ts.Node, visit: (decorator: ts.Decorator) => void): void => {
  if (ts.canHaveDecorators(node)) ts.getDecorators(node)?.forEach(visit)
  if (ts.isClassLike(node)) {
    for (const clause of node.heritageClauses ?? []) forEachDecoratorWithin(clause, visit)
    for (const member of node.members) forEachAppliedDecorator(member, visit)
    return
  }
  if (ts.isClassElement(node) && node.name && ts.isComputedPropertyName(node.name)) forEachDecoratorWithin(node.name, visit)
  if (ts.isClassStaticBlockDeclaration(node)) forEachDecoratorWithin(node.body, visit)
  if (
    ts.isPropertyDeclaration(node) &&
    node.initializer &&
    ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword)
  )
    forEachDecoratorWithin(node.initializer, visit)
  if (ts.isMethodDeclaration(node) || ts.isAccessor(node) || ts.isConstructorDeclaration(node)) {
    for (const parameter of node.parameters) forEachAppliedDecorator(parameter, visit)
  }
}

/**
 * Every decorator inside the code that constructing this class runs: its
 * instance field initializers, its constructor body and its parameter
 * defaults ([[Construct]] runs InitializeInstanceElements and the body).
 * A method body runs only when called, so it is not included.
 */
export const forEachConstructionDecorator = (node: ts.ClassLikeDeclaration, visit: (decorator: ts.Decorator) => void): void => {
  for (const member of node.members) {
    if (
      ts.isPropertyDeclaration(member) &&
      member.initializer &&
      !ts.getModifiers(member)?.some((modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword)
    )
      forEachDecoratorWithin(member.initializer, visit)
    if (ts.isConstructorDeclaration(member)) {
      for (const parameter of member.parameters) if (parameter.initializer) forEachDecoratorWithin(parameter.initializer, visit)
      if (member.body) forEachDecoratorWithin(member.body, visit)
    }
  }
}

/**
 * Every decorator inside the code a call to this class's methods and accessors
 * runs: their bodies and parameter defaults. Static code or construction can
 * call any of them without naming the class, so on a class with no copy the
 * census records these rather than prove that nothing calls them.
 */
export const forEachMethodBodyDecorator = (node: ts.ClassLikeDeclaration, visit: (decorator: ts.Decorator) => void): void => {
  for (const member of node.members) {
    if (!ts.isMethodDeclaration(member) && !ts.isAccessor(member)) continue
    for (const parameter of member.parameters) if (parameter.initializer) forEachDecoratorWithin(parameter.initializer, visit)
    if (member.body) forEachDecoratorWithin(member.body, visit)
  }
}

// Every decorator in the subtree, a function body that may never be called
// included: this walk is syntactic, and reachability is what knows a call.
const forEachDecoratorWithin = (node: ts.Node, visit: (decorator: ts.Decorator) => void): void => {
  if (ts.isDecorator(node)) visit(node)
  ts.forEachChild(node, (child) => forEachDecoratorWithin(child, visit))
}

export const isDecorated = (node: ts.Node): boolean => {
  let found = false
  forEachAppliedDecorator(node, () => (found = true))
  return found
}
