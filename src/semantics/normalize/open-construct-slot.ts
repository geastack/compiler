import ts from '#typescript'
import { isCalleeOf } from './derived-expression-type.js'
import { inProgramImportReferencesOf } from './flow/export-importers.js'
import type { ValueFlowIndex } from './flow/model.js'
import { isTypePositionReference } from './flow/targets.js'

/**
 * Whether a construct-signature type is TypeScript's "a constructor of N,
 * whatever it takes": every `new` it offers takes one rest list of `never`,
 * and it offers no call. No written argument is assignable to `never`, so a
 * construction through it can only pass a list cast at run time -- a TSL
 * node proxy's `new NodeClass( ...params as never[] )` -- and the class it
 * holds receives whatever that list holds.
 */
export const isOpenConstructSlotType = (checker: ts.TypeChecker, type: ts.Type): boolean => {
  const members = type.isUnion() ? type.types : [type]
  return members.every((member) => {
    if (member.getCallSignatures().length > 0) return false
    const constructs = member.getConstructSignatures()
    return (
      constructs.length > 0 &&
      constructs.every((signature) => {
        const [sole, ...others] = signature.getParameters()
        const declaration = sole?.valueDeclaration
        if (!sole || others.length > 0 || !declaration || !ts.isParameter(declaration) || declaration.dotDotDotToken === undefined)
          return false
        const list = checker.getTypeOfSymbolAtLocation(sole, declaration)
        const element = checker.isArrayType(list) ? checker.getTypeArguments(list as ts.TypeReference)[0] : undefined
        return element !== undefined && (element.flags & ts.TypeFlags.Never) !== 0
      })
    )
  })
}

/**
 * Whether every way a class's constructor can be reached that its census did
 * not count is a construction through an open construct slot
 * (`isOpenConstructSlotType`).
 *
 * Such a constructor's `arguments` frame has callers that are known in kind
 * but not in what they pass: the counted `new C( ... )` sites, each typed, and
 * the slot's constructions, each handing over a run-time list whose entries
 * are `unknown`. The frame is then a list of `unknown` that every one of them
 * fills (`implicit-arguments-tuple.ts`), rather than a frame no caller can be
 * proved to fill.
 *
 * A mention that does not hand the constructor on -- a type position, a
 * static property read or write (`C.MAX`), the right of an `instanceof`, an
 * `extends` clause whose subclass writes its own constructor and so reaches
 * this one only through a counted `super( ... )` -- is not a caller. Anything
 * else (a static method, whose `this` is the class; a store into a slot that
 * states a typed `new`; an export a module outside the stated set can import)
 * is an open caller, and the frame stays refused.
 */
export const constructsOnlyThroughOpenSlots = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  owner: ts.ConstructorDeclaration,
  calls: readonly (ts.CallExpression | ts.NewExpression)[]
): boolean => {
  const declaration = owner.parent
  if (!ts.isClassDeclaration(declaration) || !declaration.name) return false
  const counted = new Set<ts.Node>(calls.map((call) => call.expression))
  const isClosedMention = (reference: ts.Expression): boolean => {
    if (counted.has(reference) || reference === declaration.name || isTypePositionReference(reference)) return true
    const access = reference.parent
    if (!access) return false
    if ((ts.isCallExpression(access) || ts.isNewExpression(access)) && isCalleeOf(reference, access)) return counted.has(access.expression)
    if (ts.isPropertyAccessExpression(access) && access.expression === reference) {
      const member = checker.getSymbolAtLocation(access.name)
      return (
        member !== undefined &&
        access.name.text !== 'prototype' &&
        (member.flags & (ts.SymbolFlags.Method | ts.SymbolFlags.Accessor)) === 0 &&
        !(ts.isCallExpression(access.parent) && access.parent.expression === access)
      )
    }
    if (ts.isBinaryExpression(access) && access.right === reference && access.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword)
      return true
    if (ts.isExpressionWithTypeArguments(access) && ts.isHeritageClause(access.parent) && ts.isClassLike(access.parent.parent))
      return access.parent.parent.members.some((member) => ts.isConstructorDeclaration(member) && member.body !== undefined)
    if (ts.isExportAssignment(access) || ts.isExportSpecifier(access)) return true
    if (ts.isImportSpecifier(access) || ts.isImportClause(access) || ts.isNamespaceImport(access)) return true
    const slot = checker.getContextualType(reference)
    return slot !== undefined && isOpenConstructSlotType(checker, slot)
  }
  const local = flow.referencesToDeclaration(declaration)
  if (!local.every(isClosedMention)) return false
  // A mention in another module reaches the class through an import, which is
  // closed only when the stated module set names every importer.
  const exported = (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Export) !== 0
  const reexported = local.some(
    (reference) => reference.parent && (ts.isExportAssignment(reference.parent) || ts.isExportSpecifier(reference.parent))
  )
  if (!exported && !reexported) return true
  const imported = inProgramImportReferencesOf(checker, flow, declaration)
  return imported !== null && imported.every(isClosedMention)
}
