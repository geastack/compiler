import ts from '#typescript'
import type { StructuralTypeId } from '../../../identity/ids.js'
import { classOfConstructorType } from '../derived-expression-type.js'
import { keptLeftPartTypeOf } from '../logical-result-type.js'
import { unwrapErasedExpression } from './erasure.js'
import type { ProducerContext } from '../producer-context.js'

type LogicalMergeContext = Pick<
  ProducerContext,
  'table' | 'types' | 'checker' | 'parameters' | 'logicalGuardTruthAt' | 'logicalLeftObjectTruthyAt' | 'undefinedPromiseInputAt'
>

const isNullish = (context: LogicalMergeContext, id: StructuralTypeId): boolean => {
  const shape = context.table.get(id).shape
  return shape.kind === 'primitive' && (shape.primitive === 'undefined' || shape.primitive === 'null')
}

const membersOf = (context: LogicalMergeContext, id: StructuralTypeId): readonly StructuralTypeId[] => {
  const shape = context.table.get(id).shape
  return shape.kind === 'union' ? shape.members : [id]
}

/** The union of `members` (each possibly a union itself), or the one member when they collapse to one. */
const unionOf = (context: LogicalMergeContext, members: readonly StructuralTypeId[]): StructuralTypeId => {
  const distinct = [...new Set(members.flatMap((member) => membersOf(context, member)))]
  return distinct.length === 1 ? distinct[0]! : context.table.intern({ kind: 'union', members: distinct })
}

/** `type` less its `undefined`/`null` members, or `null` when nothing else is left. */
const presentPartOf = (context: LogicalMergeContext, type: StructuralTypeId): StructuralTypeId | null => {
  const members = membersOf(context, type)
  const present = members.filter((member) => !isNullish(context, member))
  if (present.length === members.length) return type
  if (present.length === 0) return null
  return unionOf(context, present)
}

/** The `undefined`/`null` members of `type`, or `null` when it has none. */
const absentPartOf = (context: LogicalMergeContext, type: StructuralTypeId): StructuralTypeId | null => {
  const absent = membersOf(context, type).filter((member) => isNullish(context, member))
  return absent.length === 0 ? null : unionOf(context, absent)
}

export const isRecordOrNullish = (context: LogicalMergeContext, type: StructuralTypeId): boolean => {
  if (!context.table.reusable(type) || context.table.isOpen(type)) return false
  const shape = context.table.get(type).shape
  return shape.kind === 'union'
    ? shape.members.every((member) => isRecordOrNullish(context, member))
    : shape.kind === 'object' || shape.kind === 'object-anchor' || isNullish(context, type)
}

/** The members of `type` that can hold a falsy value: primitives and literals, never an object. */
const falsyCapableMembersOf = (context: LogicalMergeContext, type: StructuralTypeId): readonly StructuralTypeId[] =>
  membersOf(context, type).filter((member) => {
    const shape = context.table.get(member).shape
    if (shape.kind === 'literal') return true
    return shape.kind === 'primitive' && shape.primitive !== 'symbol' && shape.primitive !== 'never' && shape.primitive !== 'void'
  })

/**
 * The receiver an optional chain (`value?.member`) reads once the guard has
 * passed: the cell less its absence.
 *
 * Asked of the checker by default -- its non-nullable type is the present part
 * of every ordinary cell. A census that gave the cell MORE physical arms than
 * the checker's type has (`record-home-arms.ts`'s record arm beside a stated
 * record union) is not ordinary: the checker's present part names only the
 * declared arms, so the guarded read became a narrowing of the cell onto them
 * -- an unchecked selection that read the live record arm as a declared one.
 * There the present part is taken from the cell's own cited type, and only
 * there: every declared arm must survive in it, so this never swaps the
 * checker's answer for a different one, only for a wider one.
 */
export const guardedReceiverTypeOf = (context: LogicalMergeContext, receiver: ts.Expression): StructuralTypeId => {
  const raw = context.types.rawTypeAt(receiver)
  const checkerPresent = context.types.typeOf(context.checker.getNonNullableType(raw))
  const cited = context.types.typeAt(receiver)
  if (cited === context.types.typeOf(raw) || context.table.get(cited).shape.kind !== 'union') return checkerPresent
  const present = presentPartOf(context, cited)
  if (present === null || present === checkerPresent) return checkerPresent
  const held = membersOf(context, present)
  const declared = membersOf(context, checkerPresent)
  return held.length > declared.length && declared.every((member) => held.includes(member)) ? present : checkerPresent
}

/**
 * Determine presence from a value, never from a type assertion. A const
 * binding initialized directly with a literal preserves that value even
 * behind an assertion to any or a wider union. A void signature, however,
 * can hide a returned value and therefore supplies no absence proof.
 */
export const nullishPresenceOf = (context: LogicalMergeContext, left: ts.Expression, leftType: StructuralTypeId): boolean | null => {
  let value = unwrapErasedExpression(left)
  if (ts.isIdentifier(value)) {
    const declaration = context.checker.getSymbolAtLocation(value)?.valueDeclaration
    if (
      declaration &&
      ts.isVariableDeclaration(declaration) &&
      ts.isIdentifier(declaration.name) &&
      declaration.initializer &&
      (ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const) !== 0
    )
      value = unwrapErasedExpression(declaration.initializer)
  }
  if (value.kind === ts.SyntaxKind.NullKeyword || ts.isVoidExpression(value)) return false
  if (
    value.kind === ts.SyntaxKind.TrueKeyword ||
    value.kind === ts.SyntaxKind.FalseKeyword ||
    ts.isLiteralExpression(value) ||
    ts.isObjectLiteralExpression(value) ||
    ts.isArrayLiteralExpression(value)
  )
    return true
  const checked = context.types.substituteTypeParameter(context.checker.getTypeAtLocation(left))
  if (checked.flags & ts.TypeFlags.Void || keptLeftPartTypeOf(context.checker, '??', checked) !== null) return null
  const members = membersOf(context, leftType)
  if (members.every((id) => isNullish(context, id))) return false
  // A void | undefined completion needs evidence about the producer,
  // since void by itself says nothing about a callback's return value.
  if (
    members.some((id) => isNullish(context, id)) &&
    members.every((id) => {
      const shape = context.table.get(id).shape
      return isNullish(context, id) || (shape.kind === 'primitive' && shape.primitive === 'void')
    }) &&
    ts.isIdentifier(value) &&
    context.undefinedPromiseInputAt?.(value)
  )
    return false
  return null
}

/**
 * The value a logical merge (`a ?? b`, `a || b`, `a && b`, and the merge half
 * of their assignment forms, which pass the BASE operator) publishes, read off
 * its two cited operand types -- or `null` where the checker's own answer for
 * the whole expression stands.
 *
 * ONE authority, asked by both sides of the one value: `computations.ts`
 * publishes the merge's result under this type, and `boundary.ts`'s
 * `resolveExpressionOperand` types every CITATION of that result with it. They
 * had disagreed: the citation re-asked the checker at the whole expression, so
 * `for (const d of descriptions ?? [])` over `descriptions?:
 * Iterable<Description>` saw the subtype-reduced `Iterable<...>` while
 * the merge it cited published the census's array. The `for`-`of` then minted
 * a dynamic `[Symbol.iterator]` lookup over a value carried as an
 * `array-object`, which nothing lowers
 * (`protocol:iterator:get-method:array-object`).
 */
export const logicalMergeTypeOf = (
  context: LogicalMergeContext,
  operator: string,
  node: ts.BinaryExpression,
  leftType: StructuralTypeId,
  rightType: StructuralTypeId
): StructuralTypeId | null => {
  if (node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
    const present = nullishPresenceOf(context, node.left, leftType)
    if (present !== null) return present ? leftType : rightType
  }
  if (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || node.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
    const truth = context.logicalGuardTruthAt?.(node.left)
    if (truth !== undefined && truth !== null) return truth === (operator === '&&') ? rightType : leftType
  }
  if (operator === '||' || operator === '??') {
    const selected = context.parameters.preferredTypeAt?.(node)
    if (selected) return context.types.typeOf(selected)
    // `a ?? b` and `a || b` evaluate to the LEFT value when it is kept and the
    // RIGHT value otherwise, so the merge holds the union of the two cited
    // operand types -- the left one less the absences the operator discards,
    // which is `getNonNullableType`, the checker's own half of `a ?? b`'s
    // rule. Applied only where the right operand's cited type is not the
    // checker's own for that node: an operand this compiler re-typed
    // (`links.serialized ??= new Map()`, where the allocation is `Map<any,
    // any>` to the checker and `Map<string, number>` to `typeAt`) is exactly
    // the one the checker's expression type absorbed -- `Map<string, number> |
    // Map<any, any>` subtype-reduces to `Map<any, any>` -- so the expression
    // type describes a value nobody publishes. Elsewhere the checker's answer
    // stands: its `||` also drops falsy LITERALS from the left arm, a
    // narrowing this union would not reproduce, and no operand disagrees with
    // it there.
    //
    // The checker's answer also fails to stand where it ABSORBED an arm that
    // is not a member of it: `sd || { version }` (a fallback
    // literal for an optional class instance) is typed `Description` outright, because
    // the literal is contextually typed by the left operand and then reduced
    // away -- yet the literal is no `Description` (it has none of the
    // class's required members or methods), and it is what the merge holds
    // whenever `sd` is absent.
    const checkerRight = context.checker.getTypeAtLocation(node.right)
    const checkerWhole = context.checker.getTypeAtLocation(node)
    // A class constructor is a nominal choice: `responseType ?? DefaultResponse`
    // is typed by the checker as the structural constructor type the class
    // satisfies, which holds the right operand's values but not its class
    // identity, so the merge's family would lose the classes it selects among.
    const rightClass = classOfConstructorType(checkerRight)
    const absorbsClass =
      rightClass !== null &&
      !(checkerWhole.isUnion() ? checkerWhole.types : [checkerWhole]).some((arm) => classOfConstructorType(arm) === rightClass)
    const absorbsRight = absorbsClass || !context.checker.isTypeAssignableTo(checkerRight, checkerWhole)
    // The LEFT half is read from the left operand's own cited type when a
    // census re-typed it too. An options parser that fills `const
    // parsed = Object.create(null)`, which the checker types `any` at
    // every read while the bag census proves `proxyPort?: number` and
    // `proxyUsername?: string`: the checker's left half made
    // `parsed.proxyPort || parsed.proxyUsername` a `dynamic |
    // string` merge that the number the left operand really carries had no
    // conversion into. Only nullish members are dropped -- the falsy literals
    // `||` also discards stay, a wider but sound arm.
    const checkerLeft = context.checker.getTypeAtLocation(node.left)
    const leftRetyped = leftType !== context.types.typeOf(checkerLeft)
    // A contextual dictionary literal may cite an index signature instead
    // of its own named fields. If the unchanged left union already supplies
    // that exact dictionary, the fallback adds no new storage alternative.
    // Preserve the checker's wider dictionary reader for both inputs.
    if (
      !leftRetyped &&
      !absorbsRight &&
      rightType !== context.types.typeOf(checkerRight) &&
      checkerWhole.isUnion() &&
      checkerWhole.types.some((arm) => arm.getStringIndexType() !== undefined)
    ) {
      const left = membersOf(context, leftType)
      const right = membersOf(context, rightType)
      if (
        right.every((id) => left.includes(id)) &&
        right.some((id) => {
          const shape = context.table.get(id).shape
          return shape.kind === 'object' && shape.index.length !== 0
        })
      )
        return null
    }
    if (rightType === context.types.typeOf(checkerRight) && !absorbsRight && (!leftRetyped || !isRecordOrNullish(context, leftType)))
      return null
    // A cited descriptor read can be a nested union (payload sum plus
    // undefined). Remove absence across every level, preserving actual leaves.
    const presentRecords = (type: StructuralTypeId): readonly StructuralTypeId[] => {
      const shape = context.table.get(type).shape
      return shape.kind === 'union' ? shape.members.flatMap(presentRecords) : isNullish(context, type) ? [] : [type]
    }
    const records = leftRetyped && isRecordOrNullish(context, leftType) ? presentRecords(leftType) : null
    const kept = records
      ? records.length
        ? unionOf(context, records)
        : null
      : leftRetyped
        ? presentPartOf(context, leftType)
        : context.types.typeOf(context.checker.getNonNullableType(checkerLeft))
    if (kept === null) return rightType
    return kept === rightType ? kept : context.table.intern({ kind: 'union', members: [kept, rightType] })
  }
  if (operator !== '&&') return null
  const checkerWhole = context.checker.getTypeAtLocation(node)
  if (
    (checkerWhole.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0 &&
    rightType !== context.types.typeOf(checkerWhole) &&
    context.logicalLeftObjectTruthyAt?.(node.left) === true
  )
    return rightType
  // `&&` is the same merge as `||` and `??` above, and its result alone kept
  // coming from a second checker query at the whole expression -- which is
  // exactly the query that cannot see what the operand censuses proved.
  //
  // The shape: a JavaScript record field `denseFog: ( !! fog &&
  // fog.isDenseFog )`. `fog` is `?(Fog|DenseFog)` and `isDenseFog` is declared on
  // only ONE arm, so the checker types the property read `any` (a missing
  // member on a union is an error type, silent in JS) and therefore types the
  // whole `&&` `any`. The member census does NOT agree: it publishes the read
  // as `optional`, having proved the absent arm. The operation's own right
  // operand thus cites `optional` while its result cited `dynamic` -- one
  // expression, two authorities -- and the `dynamic` propagated into the
  // large record literal holding that field.
  //
  // The kept half of the left operand is the FALSY arms, not
  // `getNonNullableType`: `&&` discards the truthy ones. Where there are none
  // -- an object-typed guard, `obj && obj.x` -- the expression IS the right
  // operand, and saying so is what keeps a class carrier from being unioned
  // into a numeric answer.
  //
  // A left operand a census widened by absence alone -- `dict[key] && x`,
  // where the checker says `string` and the read's own carrier is `string |
  // undefined` -- keeps that absence as a falsy arm the checker's left type
  // never had, so the checker's answer for the whole expression (`"" | "x"`)
  // cannot stand: the kept branch would dereference the absent read. The
  // merge then holds the absent members, the present part where the
  // checker's rule finds a falsy arm in it (the whole part, wider but sound,
  // as `||` keeps it), and the right operand. A left the checker sees only
  // through `as any`/`as unknown` states no falsy arms at all, so there the
  // present members that can be falsy are read off the cited type itself.
  const checkerLeft = context.checker.getTypeAtLocation(node.left)
  const absent = absentPartOf(context, leftType)
  const erasedLeft = (checkerLeft.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0
  if (
    absent !== null &&
    leftType !== context.types.typeOf(checkerLeft) &&
    (erasedLeft || presentPartOf(context, leftType) === context.types.typeOf(context.checker.getNonNullableType(checkerLeft)))
  ) {
    const present = presentPartOf(context, leftType)
    if (erasedLeft) return unionOf(context, [absent, ...(present === null ? [] : falsyCapableMembersOf(context, present)), rightType])
    const presentKept = keptLeftPartTypeOf(context.checker, '&&', context.checker.getNonNullableType(checkerLeft))
    return unionOf(context, [absent, ...(present !== null && presentKept !== null ? [present] : []), rightType])
  }
  if (rightType === context.types.typeOf(context.checker.getTypeAtLocation(node.right))) return null
  const keptType = keptLeftPartTypeOf(context.checker, '&&', checkerLeft)
  // An `any`/`unknown` guard keeps an arm that states nothing, and a union
  // built on it states nothing either -- `inferred-logical-result` (`/**
  // @param {*} value */ value && value.isMarker`) is the measured case: this
  // rule fired because the right operand was re-typed, and unioned `dynamic`
  // against it, producing a carrier no producer publishes and losing the
  // program's emission entirely. The rule exists to stop a STALE expression
  // type from overriding PROVEN operand carriers; where the kept half is
  // itself unproven there is nothing to prove with, and the checker's own
  // answer for the expression -- equally unproven, but the one every consumer
  // already agrees on -- stands.
  if (keptType !== null && (keptType.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0) {
    const kept = context.types.typeOf(keptType)
    return kept === rightType ? kept : context.table.intern({ kind: 'union', members: [kept, rightType] })
  }
  // No falsy arm at all -- an object-typed guard -- means the expression IS
  // the right operand, which is exact and needs no union.
  if (keptType === null) return rightType
  return null
}
