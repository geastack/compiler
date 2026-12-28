import ts from '#typescript'
import { canonicalIndexLiteral } from '../../representation/array-index.js'
import { literalMemberNameOf } from './derived-expression-type.js'
import type { ValueFlowIndex } from './flow/model.js'
import { outermostErasureOf } from './producers/erasure.js'
import type { SuppressedWriteArmCensus } from './suppressed-write-arms.js'

/**
 * An Array's numeric index signature promises T even when the program deletes
 * a slot. Keep T in the array itself: the independent presence bit is what
 * distinguishes a hole from stored undefined. Only the indexed Get and values
 * it supplies need the extra undefined arm. Follow whole-cell aliases both
 * ways, since a deletion through a parameter also affects the caller's array.
 * A shift or reverse can move a hole, so its original index is not a bound.
 */
export const withDeletedArrayElementArms = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  other: SuppressedWriteArmCensus
): SuppressedWriteArmCensus => {
  if (!flow.deletionWrites.length) return other
  const arrays = new Set<ts.Node>()
  const checked = new Set<ts.Node>()
  const followArray = (declaration: ts.Node | null | undefined): void => {
    if (
      !declaration ||
      checked.has(declaration) ||
      (!ts.isVariableDeclaration(declaration) &&
        !ts.isParameter(declaration) &&
        !ts.isPropertyDeclaration(declaration) &&
        !ts.isPropertyAssignment(declaration))
    )
      return
    checked.add(declaration)
    const type = checker.getNonNullableType(checker.getTypeAtLocation(declaration))
    if (checker.isArrayType(type) && !checker.isTupleType(type)) arrays.add(declaration)
  }
  for (const write of flow.deletionWrites) {
    if (write.slot !== 'element' && write.slot !== 'member') continue
    if (write.member !== null && canonicalIndexLiteral(write.member) === null) continue
    followArray(write.target.declaration)
  }
  if (!arrays.size) return other
  const nodes = new Set<ts.Node>()
  const members = new Set<ts.Node>()
  const values = new Set<ts.Expression>()
  for (const declaration of arrays) {
    for (const write of flow.writesToDeclaration(declaration)) {
      if (write.slot === 'whole' && write.value) followArray(flow.targetOf(write.value)?.declaration)
    }
    for (const write of flow.flowsFromDeclaration(declaration)) {
      if (write.slot === 'whole') followArray(write.target.declaration)
    }
    for (const reference of flow.referencesToDeclaration(declaration)) {
      const receiver = outermostErasureOf(reference)
      const access = receiver.parent
      if (!ts.isElementAccessExpression(access) || access.expression !== receiver) continue
      const key = literalMemberNameOf(access)
      if (key !== null && canonicalIndexLiteral(key) === null) continue
      const placed = outermostErasureOf(access)
      const parent = placed.parent
      if (
        ts.isDeleteExpression(parent) ||
        (ts.isBinaryExpression(parent) && parent.left === placed && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken)
      )
        continue
      values.add(access)
    }
  }
  // An inferred object field or local initialized from this read holds the
  // result of Get, not the array's element type. Index by declaration so
  // transient checker symbols for the same object literal agree.
  for (const value of values) {
    nodes.add(value)
    const placed = outermostErasureOf(value)
    nodes.add(placed)
    const parent = placed.parent
    if ((ts.isPropertyAssignment(parent) && parent.initializer === placed) || ts.isShorthandPropertyAssignment(parent)) {
      if (members.has(parent)) continue
      members.add(parent)
      for (const reference of flow.referencesToDeclaration(parent)) values.add(reference)
    } else if (ts.isVariableDeclaration(parent) && parent.initializer === placed && ts.isIdentifier(parent.name)) {
      if (nodes.has(parent)) continue
      nodes.add(parent)
      nodes.add(parent.name)
      for (const reference of flow.referencesToDeclaration(parent)) values.add(reference)
    }
  }
  if (!nodes.size) return other
  const absent = checker.getUndefinedType()
  const withAbsence = (arms: readonly ts.Type[] | null): readonly ts.Type[] => (arms?.includes(absent) ? arms : [...(arms ?? []), absent])
  return {
    armsAt: (node) => (nodes.has(node) ? withAbsence(other.armsAt(node)) : other.armsAt(node)),
    armsOfMember: (member) =>
      member.declarations?.some((declaration) => members.has(declaration))
        ? withAbsence(other.armsOfMember(member))
        : other.armsOfMember(member)
  }
}
