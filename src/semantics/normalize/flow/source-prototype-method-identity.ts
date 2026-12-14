import ts from '#typescript'
import type { ValueFlowIndex } from './model.js'
import { outermostErasureOf } from '../producers/erasure.js'
import { isStrictContext } from '../producers/shared.js'
import { isTypePositionReference, namespaceMemberDeclarationOf } from './targets.js'
import { prototypeFunctionInstallOf } from '../../constructor-function-class-source-transform.js'

export const isDeferredPrototypeMethod = (declaration: ts.Declaration): boolean =>
  ts.isMethodDeclaration(declaration) &&
  (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Static) === 0 &&
  ts.getJSDocTags(declaration).some((tag) => tag.tagName.text === 'geaDeferredPrototypeInstall')

export const deferredPrototypeWriteOf = (
  flow: ValueFlowIndex,
  reference: ts.Expression,
  owner: ts.ClassDeclaration | ts.ClassExpression
): { readonly method: ts.MethodDeclaration; readonly body: ts.FunctionExpression } | null => {
  if (!owner.name || owner.heritageClauses?.length || flow.targetOf(reference)?.declaration !== owner) return null
  const prototype = reference.parent
  if (!ts.isPropertyAccessExpression(prototype) || prototype.expression !== reference || prototype.name.text !== 'prototype') return null
  const member = prototype.parent
  if (!ts.isPropertyAccessExpression(member) || member.expression !== prototype) return null
  const assignment = member.parent
  if (!ts.isBinaryExpression(assignment) || assignment.left !== member || assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken)
    return null
  const statement = ts.findAncestor(assignment, ts.isExpressionStatement)
  if (!statement || statement.parent !== owner.parent) return null
  const scope = statement.parent
  const nested = ts.isBlock(scope) && ts.isFunctionLike(scope.parent) && isStrictContext(scope, flow.buildIsStrict)
  if (!ts.isSourceFile(scope) && !nested) return null
  const install = prototypeFunctionInstallOf(statement)
  if (
    !install ||
    (!nested && install.targets.length < 2) ||
    !install.targets.some(({ className, name }) => className === owner.name!.text && name === member.name.text)
  )
    return null
  const methods = owner.members.filter(
    (declaration) =>
      ts.isMethodDeclaration(declaration) &&
      isDeferredPrototypeMethod(declaration) &&
      ts.isIdentifier(declaration.name) &&
      declaration.name.text === member.name.text
  ) as ts.MethodDeclaration[]
  return methods.length === 1 ? { method: methods[0]!, body: install.value } : null
}

export const deferredPrototypeBodyOf = (flow: ValueFlowIndex, method: ts.MethodDeclaration): ts.FunctionExpression | null => {
  const owner = method.parent
  if (!ts.isClassDeclaration(owner) && !ts.isClassExpression(owner)) return null
  let installed: ts.FunctionExpression | null = null
  for (const reference of flow.referencesToDeclaration(owner)) {
    const write = deferredPrototypeWriteOf(flow, reference, owner)
    if (write?.method !== method) continue
    if (installed !== null) return null
    installed = write.body
  }
  return installed
}

/**
 * A declaration that puts a source method in a class's non-static prototype
 * slot -- the only member shape whose value is a body this compiler has walked
 * and whose slot the class itself, rather than a constructor assignment,
 * created.
 *
 * Exported because two proofs need the same admission and a second spelling of
 * it would be two authorities on what a method slot is: the identity
 * observation below, and `sourceClassCallableMemberPlanOf`'s question of which
 * bodies a key on this family resolves to.
 */
export const isSourceInstanceMethod = (declaration: ts.Declaration): boolean =>
  ts.isMethodDeclaration(declaration) &&
  declaration.body !== undefined &&
  !declaration.getSourceFile().isDeclarationFile &&
  (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Static) === 0

const keyOf = (access: ts.PropertyAccessExpression | ts.ElementAccessExpression): string | null =>
  ts.isPropertyAccessExpression(access)
    ? access.name.text
    : ts.isStringLiteralLike(access.argumentExpression)
      ? access.argumentExpression.text
      : null

/** A source prototype METHOD can be observed for strict identity without
 * handing out the prototype or executing a receiver-bearing callback. The
 * caller still validates every constructor/prototype reference, including
 * the declaring base classes: this helper alone does not prove descriptors
 * immutable. Aliases are accepted only when all their graph-visible uses are
 * identity observations. Module import/export references use the same closed
 * source graph inventory as their owning constructor.
 */
export const sourcePrototypeMethodIdentityUseOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  reference: ts.Expression,
  instance: ts.InterfaceType
): boolean => {
  const prototype = reference.parent
  if (
    (!ts.isPropertyAccessExpression(prototype) && !ts.isElementAccessExpression(prototype)) ||
    prototype.expression !== reference ||
    keyOf(prototype) !== 'prototype'
  )
    return false
  const selected = outermostErasureOf(prototype)
  const access = selected.parent
  if ((!ts.isPropertyAccessExpression(access) && !ts.isElementAccessExpression(access)) || access.expression !== selected) return false
  const key = keyOf(access)
  const method = key === null ? undefined : checker.getPropertyOfType(instance, key)
  if (!method?.declarations?.length || !method.declarations.every(isSourceInstanceMethod)) return false
  const seen = new Set<ts.Node>()
  const observed = (expression: ts.Expression): boolean => {
    if (seen.has(expression)) return true
    seen.add(expression)
    const current = outermostErasureOf(expression) as ts.Expression
    const parent = current.parent
    if (!parent) return false
    if (
      ts.isBinaryExpression(parent) &&
      (parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        parent.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken)
    )
      return true
    if (!ts.isVariableDeclaration(parent) || parent.initializer !== current || !ts.isIdentifier(parent.name)) return false
    if ((parent.parent.flags & ts.NodeFlags.Const) === 0) return false
    const writes = flow.writesToDeclaration(parent).filter((write) => write.slot === 'whole')
    if (writes.some((write) => write.edge !== 'declaration-initializer' || write.value !== parent.initializer)) return false
    return flow.referencesToDeclaration(parent).every((mention) => {
      if (mention === parent.name || isTypePositionReference(mention)) return true
      const use = mention.parent
      if (ts.isImportSpecifier(use) || ts.isExportSpecifier(use)) return true
      const selected =
        ((ts.isPropertyAccessExpression(use) && use.name === mention) ||
          (ts.isElementAccessExpression(use) && use.argumentExpression === mention)) &&
        namespaceMemberDeclarationOf(checker, use) === parent
          ? use
          : mention
      return observed(selected)
    })
  }
  return observed(access)
}
