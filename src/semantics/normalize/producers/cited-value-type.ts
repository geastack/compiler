import ts from '#typescript'
import type { StructuralTypeId } from '../../../identity/ids.js'
import type { ProducerContext } from '../producer-context.js'
import { assertsPresence, assertsType, unwrapErased } from './erasure.js'
import { objectAssignResultOverride, objectCreateResultOverride } from './invocations.js'
import { logicalMergeTypeOf } from './logical-merge-type.js'
import { inferredPropertyLocalTypeAt, propertyExpressionValueTypeAt } from './properties.js'
import { declaredAbsenceTypeAt } from './references.js'
import { conditionalMergeTypeOf } from '../conditional-merge-type.js'
import { sourceForValue } from './shared.js'

/**
 * The type an operand citing `node`'s published value carries: the checker's
 * view of the node, except where a producer publishes that value under a type
 * of its own, which a second checker query at the same node cannot see.
 *
 * - A logical merge, whose result `computations.ts` publishes under
 *   `logicalMergeTypeOf`.
 * - An `Object.create(null)` call, which publishes the carrier
 *   `objectCreateResultOverride` mints rather than the ambient `any`.
 * - A property read, which `properties.ts` publishes under
 *   `propertyExpressionValueTypeAt`: an index-signature read a test observes
 *   (`dict[key] && x`) carries `T | undefined` where the checker reports `T`,
 *   and a merge citing the checker's `T` for it typed its kept branch as a
 *   present value and dereferenced the absence.
 * - A name's read of an explicitly optional local at a use that observes
 *   absence, which `references.ts` publishes under the declared carrier
 *   (`declaredAbsenceTypeAt`) where the checker's flow narrowing says `T`.
 *
 * A non-null assertion (`dict[key]!`) asserts that absence away, and a type
 * assertion naming a type (`dict[key] as T`) states the value's type outright:
 * the citation keeps the checker's type at the assertion, and the operand's
 * conversion proves it there, as it did before the read's own carrier was
 * consulted.
 *
 * A citation that re-asked the checker boxed the value at the citation: a
 * trie router's `Node` does `this.#children = children || Object.create(null)`;
 * the merge cited the call as `any` and the field write cited the merge as
 * `any`, so the optional parameter was boxed and unboxed into the field.
 */
export const citedValueTypeAt = (context: ProducerContext, node: ts.Expression): StructuralTypeId => {
  const unwrapped = unwrapErased(node)
  if (ts.isCallExpression(unwrapped)) {
    if (context.voidCallReturnsUndefinedAt?.(unwrapped)) return context.table.intern({ kind: 'primitive', primitive: 'undefined' })
    const created = objectCreateResultOverride(context, unwrapped, unwrapErased(unwrapped.expression))
    if (created !== null) return created
  }
  if (!assertsPresence(node) && !assertsType(node, context.checker)) {
    if (ts.isCallExpression(unwrapped)) {
      const assigned = objectAssignResultOverride(context, unwrapped)
      if (assigned !== null) return assigned
      const backing = context.untypedNativeFactoryBackingTypeOf?.(unwrapped)
      if (backing) return context.types.typeOf(backing)
    }
    if (ts.isConditionalExpression(unwrapped)) {
      const truth =
        sourceForValue(context, unwrapped.condition).kind === 'result' ? (context.conditionTruthAt?.(unwrapped.condition) ?? null) : null
      if (truth !== null) return citedValueTypeAt(context, truth ? unwrapped.whenTrue : unwrapped.whenFalse)
      const cell = absorbingCellTypeAt(context, unwrapped)
      if (cell !== null) return cell
      return conditionalMergeTypeOf(
        context.table,
        citedValueTypeAt(context, unwrapped.whenTrue),
        citedValueTypeAt(context, unwrapped.whenFalse)
      )
    }
    if (ts.isBinaryExpression(unwrapped) && unwrapped.operatorToken.kind === ts.SyntaxKind.EqualsToken)
      return plainAssignmentValueTypeAt(context, unwrapped.right)
    if (ts.isPropertyAccessExpression(unwrapped) || ts.isElementAccessExpression(unwrapped))
      return propertyExpressionValueTypeAt(context, unwrapped)
    if (ts.isIdentifier(unwrapped)) {
      const exact = context.exactBindingReadAt?.(unwrapped)
      if (exact) return context.table.intern({ kind: 'primitive', primitive: exact })
      const local = inferredPropertyLocalTypeAt(context, unwrapped)
      if (local !== null) return local
      const declared = declaredAbsenceTypeAt(context, unwrapped)
      if (declared !== null) return declared
    }
  }
  if (ts.isBinaryExpression(unwrapped)) {
    const operator = unwrapped.operatorToken.kind
    if (
      operator === ts.SyntaxKind.QuestionQuestionToken ||
      operator === ts.SyntaxKind.BarBarToken ||
      operator === ts.SyntaxKind.AmpersandAmpersandToken
    ) {
      const merged = logicalMergeTypeOf(
        context,
        ts.tokenToString(operator) ?? '',
        unwrapped,
        citedValueTypeAt(context, unwrapped.left),
        citedValueTypeAt(context, unwrapped.right)
      )
      if (merged !== null) return merged
    }
  }
  return context.types.typeAt(node)
}

/**
 * The cell type a conditional publishes when it initializes a variable whose
 * union the checker reduced by folding a callable arm into a callable
 * constituent of another type (`const encode = absent ? escapeAny :
 * options.encode`, where `escapeAny` takes `string | number | boolean` and the
 * cell keeps only `Encode`). The arms then convert into the cell each on its
 * own path, where an arm naming its function is adapted on the environment it
 * already has; a merge of the cited arm types joined them first and recast the
 * joined value through a heap adapter that no longer knew the function.
 */
export const absorbingCellTypeAt = (context: ProducerContext, conditional: ts.ConditionalExpression): StructuralTypeId | null => {
  let outer: ts.Expression = conditional
  while (ts.isParenthesizedExpression(outer.parent) && ts.getJSDocTypeTag(outer.parent) === undefined) outer = outer.parent
  const declaration = outer.parent
  if (!ts.isVariableDeclaration(declaration) || declaration.initializer !== outer) return null
  if (inferredPropertyLocalTypeAt(context, declaration) !== null) return null
  const checker = context.checker
  const cell = checker.getTypeAtLocation(declaration)
  const arms = [conditional.whenTrue, conditional.whenFalse].map((arm) => checker.getTypeAtLocation(arm))
  if (!arms.every((arm) => checker.isTypeAssignableTo(arm, cell))) return null
  const kept = cell.isUnion() ? cell.types : [cell]
  const folded = arms
    .flatMap((arm) => (arm.isUnion() ? arm.types : [arm]))
    .some((arm) => arm.getCallSignatures().length > 0 && !kept.includes(arm))
  return folded ? context.types.typeAt(declaration) : null
}

/** The normal value computed by a plain assignment and supplied to its PutValue. */
export const plainAssignmentValueTypeAt = (context: ProducerContext, right: ts.Expression): StructuralTypeId => {
  // Use the invocation's exact target layout, including extension storage
  // on a fresh literal. The checker's bare {} would drop those fields.
  const call = unwrapErased(right)
  return (ts.isCallExpression(call) ? objectAssignResultOverride(context, call) : null) ?? citedValueTypeAt(context, right)
}
