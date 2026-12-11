import ts from '#typescript'

/**
 * Every decorator that defining this declaration applies.
 *
 * That is the declaration's own and, on a method, accessor or constructor, its
 * parameters' (`experimentalDecorators`). On a class it is every member's as
 * well: class definition applies all of them, whether or not anything names
 * the member, constructs the class or instantiates a generic. Nothing inside a
 * body or an initializer is included, because it runs only when that code
 * does.
 */
export const forEachAppliedDecorator = (node: ts.Node, visit: (decorator: ts.Decorator) => void): void => {
  if (ts.canHaveDecorators(node)) ts.getDecorators(node)?.forEach(visit)
  if (ts.isClassLike(node)) {
    for (const member of node.members) forEachAppliedDecorator(member, visit)
  } else if (ts.isMethodDeclaration(node) || ts.isAccessor(node) || ts.isConstructorDeclaration(node)) {
    for (const parameter of node.parameters) forEachAppliedDecorator(parameter, visit)
  }
}

export const isDecorated = (node: ts.Node): boolean => {
  let found = false
  forEachAppliedDecorator(node, () => (found = true))
  return found
}
