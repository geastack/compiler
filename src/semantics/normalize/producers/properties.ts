import { isObjectTagCalleePart } from './object-tag.js'
import { isRecordOrNullish, logicalMergeTypeOf } from './logical-merge-type.js'
import { returnedObjectTestsMemberSnapshotAbsence } from '../flow/value-provenance.js'
import { isDomSidecarNativeCarrier, typedArrayTagNames } from '../../../representation/native-data-properties.js'
import { contributeIntrinsicAccessorGetter } from './intrinsic-accessor-getter.js'
import { isIntrinsicAccessorGetterPart } from '../intrinsic-accessor-getter.js'
import ts from '#typescript'
import { prototypeOnlyMemberDeclarationOf } from '../structural-members.js'
import { intrinsicStaticMemberIsIntact } from '../intrinsic-static-member.js'
import { standardIntrinsicNamespaceOf } from '../derived-expression-type.js'
import { explainIntrinsicProtocolFailure, intactIntrinsicPrototypeKeysType, objectPrototypePrefixIsAbsent } from '../intrinsic-prototype.js'
import { operationId, semanticResultId, type DeclarationId, type StructuralTypeId } from '../../../identity/ids.js'
import type { PrimitiveFamily } from '../../model/coverage.js'
import type { SemanticEdge } from '../../model/edges.js'
import {
  normalCompletion,
  pureEffects,
  throwingCompletion,
  type EffectBehavior,
  type OperandEvaluation,
  type OperandSource
} from '../../model/operands.js'
import type { NamespaceKeyedBinding, PropertyOperation } from '../../model/operations.js'
import type { CandidateContribution, FamilyProducer } from '../contribution.js'
import type { CensusCandidate } from '../census.js'
import { blocked, mintOperationId, mintResult, operand } from './mint.js'
import { optionalChainGuardOf, publishesShortCircuit } from './optional-chain.js'
import { excludesNullish, holdsUndefined, includesUndefined, stringIndexPresence, testsItsOperand } from './nullish.js'
import { guardedReceiverTypeOf } from './logical-merge-type.js'
import {
  calleeAwareTypeAt,
  isStrictContext,
  logicalAssignmentOperators,
  sourceForValue,
  constantClassKey,
  symbolMemberKeyOf
} from './shared.js'
import type { ProducerContext } from '../producer-context.js'
import { citeExpressionResult, intrinsicGlobalThisType } from './references.js'
import { plainAssignmentValueTypeAt } from './cited-value-type.js'
import { moduleNamespaceOf, namespaceMembersUnderClosedKeyOf } from '../flow/targets.js'
import { isSameNamedDataInitializer, linkedNamedPropertyStoreOf } from '../flow/source-property-key.js'
import {
  isGlobalFunctionConstructor,
  isHostMethodPresenceTest,
  isTruthinessOnlyPosition,
  completionCanBeAbsent,
  literalMemberNameOf,
  objectAssignedValueTypeOf
} from '../derived-expression-type.js'
import { assertsType, enclosingCallIfCallee, outermostErasureOf, unwrapErasedExpression } from './erasure.js'
import { isScriptGlobalObjectPropertyDeclaration } from '../script-global-redefinition.js'
import { freshWeakCollectionMemberIsAbsent, primitivePropertyIsAbsent } from '../primitive-property-absence.js'
import { nativeOwnSlotOf, nativePairedStoreOf } from './native-own-assignment.js'
import { sameKeyComputedStoreDonorOf } from '../flow/source-value-session.js'
import { isUnsharedFreshTableStore } from '../fresh-table-last-use.js'
import { nativeCallableReadonlySetSourceOf } from './native-callable-readonly-set.js'
import { assertedReceiverArmMayLackMember } from '../asserted-arm-absence.js'
import { globalBindingMayBeReplaced, keySetTouches } from '../host-mutation-keys.js'
import { privateNameKeyText } from '../../model/structural-types.js'
import {
  ordinaryCallableBuiltinDataWriteOf,
  ordinaryCallableDataWriteIsAbsent,
  ordinaryCallableProgramSymbolDataWriteIsAbsent,
  ordinaryCallableStockChainWriteOf,
  ordinaryObjectDataWriteIsAbsent,
  ordinaryFunctionDataWriteIsUnintercepted
} from '../callable-data-write.js'

type AccessNode = ts.PropertyAccessExpression | ts.ElementAccessExpression

const hasCallableSlotLayout = (context: ProducerContext, type: StructuralTypeId, seen = new Set<StructuralTypeId>()): boolean => {
  if (seen.has(type) || context.table.isOpen(type) || !context.table.reusable(type)) return false
  seen.add(type)
  const shape = context.table.get(type).shape
  if (shape.kind === 'signature') return shape.call.length > 0
  if (shape.kind === 'union') return shape.members.some((part) => hasCallableSlotLayout(context, part, seen))
  if (shape.kind === 'declared' || shape.kind === 'object-anchor')
    return shape.body !== null && hasCallableSlotLayout(context, shape.body, seen)
  return false
}

const isAbsenceOnly = (context: ProducerContext, id: StructuralTypeId): boolean => {
  if (!context.table.reusable(id) || context.table.isOpen(id)) return false
  const shape = context.table.get(id).shape
  return shape.kind === 'union'
    ? shape.members.every((member) => isAbsenceOnly(context, member))
    : shape.kind === 'primitive' && ['null', 'undefined', 'void'].includes(shape.primitive)
}

const isClosedPropertyValue = (context: ProducerContext, id: StructuralTypeId): boolean => {
  if (!context.table.reusable(id) || context.table.isOpen(id)) return false
  const shape = context.table.get(id).shape
  if (shape.kind === 'union') return shape.members.every((member) => isClosedPropertyValue(context, member))
  return (
    shape.kind !== 'unresolved' &&
    shape.kind !== 'type-parameter' &&
    (shape.kind !== 'primitive' || (shape.primitive !== 'any' && shape.primitive !== 'unknown'))
  )
}

const inferredAbsenceOnlyProperty = (
  context: ProducerContext,
  node: AccessNode,
  type: StructuralTypeId
): node is ts.PropertyAccessExpression => {
  if (
    !ts.isPropertyAccessExpression(node) ||
    ts.isPropertyAccessChain(node) ||
    (node.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
    assertsType(node.expression, context.checker) ||
    !isAbsenceOnly(context, type)
  )
    return false
  const receiver = context.checker.getNonNullableType(context.checker.getTypeAtLocation(node.expression))
  return (receiver.isUnion() ? receiver.types : [receiver]).every((arm) => {
    const member = context.checker.getPropertyOfType(arm, node.name.text)
    if (!member) return true
    const declared = context.checker.getTypeOfSymbol(member)
    const absent = ts.TypeFlags.Null | ts.TypeFlags.Undefined | ts.TypeFlags.Any | ts.TypeFlags.Unknown
    return (
      (declared.isUnion() ? declared.types : [declared]).every((part) => (part.flags & absent) !== 0) &&
      member.declarations?.every(
        (declaration) =>
          !declaration.getSourceFile().isDeclarationFile &&
          !ts.isPropertySignature(declaration) &&
          (!ts.isPropertyDeclaration(declaration) || declaration.type === undefined) &&
          ts.getJSDocType(declaration) === undefined
      ) === true
    )
  })
}

const originalDataReadOf = (context: ProducerContext, node: AccessNode, baseline: StructuralTypeId) => {
  if (!inferredAbsenceOnlyProperty(context, node, baseline) || intentOf(node).kind !== 'get' || enclosingCallIfCallee(node)) return null
  const slot = nativeOwnSlotOf(context, node.expression, node.name.text, node, true)
  if (!slot?.sealedOrdinaryRead) return null
  const undefinedType = context.table.intern({ kind: 'primitive', primitive: 'undefined' })
  const values = slot.roots.flatMap(({ values }) => (values.length ? values.map((value) => value.type) : [undefinedType]))
  if (!values.every((value) => isClosedPropertyValue(context, value)) || values.every((value) => isAbsenceOnly(context, value))) return null
  // The initializer can explain the checker result; the complete original
  // descriptors supply the present values. Keep the existing absence arms,
  // including missing receiver arms handled outside the native slot inventory.
  const absence = context.table.get(baseline).shape
  const members = [...new Set([...(absence.kind === 'union' ? absence.members : [baseline]), ...values])]
  return { slot, type: members.length === 1 ? members[0]! : context.table.intern({ kind: 'union', members }) }
}

/** Whichever internal method (or pair of methods) a property access's syntactic position calls for. */
type PropertyIntent =
  | { readonly kind: 'get' }
  | { readonly kind: 'set' }
  | { readonly kind: 'delete' }
  /** Compound assignment and `++`/`--` read the old value before writing the new one. */
  | { readonly kind: 'get-then-set' }
  /**
   * `o.p ??= v` -- ECMA-262 13.15.2. The `[[Get]]` runs unconditionally and is
   * the guard; the `[[Set]]` runs only on the branch the operator does not
   * short-circuit on, and stores the RIGHT-HAND side rather than the merge.
   */
  | { readonly kind: 'logical-set'; readonly takenWhen: 'truthy' | 'falsy' | 'nullish' }

/** Only a receiver that may hold a Function can consume the stock-chain fact. */
const receiverMayBeCallable = (checker: ts.TypeChecker, type: ts.Type): boolean =>
  (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter)) !== 0 ||
  (type.isUnionOrIntersection()
    ? type.types.some((member) => receiverMayBeCallable(checker, member))
    : type.getCallSignatures().length > 0 || ['Function', 'CallableFunction', 'NewableFunction'].includes(type.getSymbol()?.name ?? ''))

const compoundAssignmentOperators: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.PlusEqualsToken,
  ts.SyntaxKind.MinusEqualsToken,
  ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.AsteriskAsteriskEqualsToken,
  ts.SyntaxKind.SlashEqualsToken,
  ts.SyntaxKind.PercentEqualsToken,
  ts.SyntaxKind.LessThanLessThanEqualsToken,
  ts.SyntaxKind.GreaterThanGreaterThanEqualsToken,
  ts.SyntaxKind.GreaterThanGreaterThanGreaterThanEqualsToken,
  ts.SyntaxKind.AmpersandEqualsToken,
  ts.SyntaxKind.BarEqualsToken,
  ts.SyntaxKind.CaretEqualsToken
])

/**
 * `&&=`/`||=`/`??=` only write when the guard takes a particular branch, which
 * is the same short-circuit primitive optional chaining needs and that is not
 * installed yet. Modelling them as an unconditional get-then-set would write a
 * value the source program would have left untouched -- a silent miscompile,
 * not a simplification -- so they are blocked instead.
 */
const intentOf = (node: AccessNode): PropertyIntent => {
  // The position this access occupies is read past the wrappers that erase:
  // `o.p! = 1` and `(o.p) = 1` are the same store `o.p = 1` is, and reading
  // the raw `parent` saw the `!` and published no store at all.
  const placed = outermostErasureOf(node)
  const parent = placed.parent
  if (ts.isDeleteExpression(parent) && parent.expression === placed) return { kind: 'delete' }
  // `k in o.p` is deliberately NOT a `[[HasProperty]]` on `o`. ECMA-262 13.10.1
  // evaluates the right operand with GetValue -- an ordinary `[[Get]]` of `p`
  // -- and performs `HasProperty` on the RESULT, keyed by the LEFT operand. An
  // access classified here by its position under `in` would ask the wrong
  // question of the wrong object: `'value' in table.a` became `table.has("a")`,
  // which is a different key on a different receiver, and the boolean it
  // published then poisoned the operator's own object operand. The operator
  // owns its `[[HasProperty]]`; `ir/lower.ts` lowers it to the shared
  // primitive, and this family only ever reads.
  if (ts.isBinaryExpression(parent) && parent.left === placed) {
    const operator = parent.operatorToken.kind
    if (operator === ts.SyntaxKind.EqualsToken) return { kind: 'set' }
    if (logicalAssignmentOperators.has(operator)) {
      return {
        kind: 'logical-set',
        takenWhen:
          operator === ts.SyntaxKind.AmpersandAmpersandEqualsToken
            ? 'truthy'
            : operator === ts.SyntaxKind.BarBarEqualsToken
              ? 'falsy'
              : 'nullish'
      }
    }
    if (compoundAssignmentOperators.has(operator)) return { kind: 'get-then-set' }
  }
  if (
    (ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)) &&
    parent.operand === placed &&
    (parent.operator === ts.SyntaxKind.PlusPlusToken || parent.operator === ts.SyntaxKind.MinusMinusToken)
  ) {
    return { kind: 'get-then-set' }
  }
  return { kind: 'get' }
}

type KeyResolution =
  | { readonly kind: 'key'; readonly computed: boolean; readonly source: OperandSource; readonly type: StructuralTypeId }
  | { readonly kind: 'blocked'; readonly reason: string; readonly missingPrimitive: PrimitiveFamily | null }

export const keyOf = (node: AccessNode, context: ProducerContext): KeyResolution => {
  // A static key is a String, whatever the property it names holds. Asking the
  // checker for the type at the name node answers a different question -- it
  // gives the *property's* type -- and taking that answer spells the key with
  // the value's carrier, so `origin.y` looks up a `double` named `y`.
  const staticKeyType = context.table.intern({ kind: 'primitive', primitive: 'string' })

  if (ts.isPropertyAccessExpression(node)) {
    // A private name is a static key exactly as a written one is, and needs no
    // brand check *here*. ECMA-262 13.3.2.1 does perform one --
    // `PrivateElementFind` throws a `TypeError` when the receiver carries no
    // matching PrivateElement -- but the checker has already proven this
    // receiver does: a private name is in scope only inside the class that
    // declares it, and the checker refuses `o.#x` for any `o` whose type is not
    // that class. So the only receiver this syntax can ever reach is one whose
    // layout has the member, and the find cannot fail.
    //
    // What genuinely needs the brand check is `#x in o`, whose whole purpose is
    // asking about a receiver that might not be an instance; that reaches the
    // reference producer, not this one, and is refused by name there.
    //
    // A private name takes `privateNameKeyText`, the spelling `keyOfSymbol`
    // lays the member out under, so this read and `class-lifecycle.ts`'s
    // definition name one member and no string key (`o['#x']`) can.
    const text = ts.isPrivateIdentifier(node.name) ? privateNameKeyText(node.name.text) : node.name.text
    return { kind: 'key', computed: false, source: { kind: 'constant', text, literal: 'string' }, type: staticKeyType }
  }
  const argument = node.argumentExpression
  if (ts.isStringLiteralLike(argument) || ts.isNumericLiteral(argument)) {
    // ToPropertyKey turns a numeric index into a String too: `o[0]` and `o["0"]`
    // reach the same property, and giving one a numeric carrier would make two
    // spellings of one key look like two different keys.
    return { kind: 'key', computed: false, source: { kind: 'constant', text: argument.text, literal: 'string' }, type: staticKeyType }
  }
  const fixed = constantClassKey(context, argument)
  if (fixed !== null) {
    const field = context.checker.getPropertyOfType(context.checker.getTypeAtLocation(node.expression), fixed)
    if (field?.declarations?.some((d) => ts.isClassLike(d.parent)))
      return { kind: 'key', computed: false, source: { kind: 'constant', text: fixed, literal: 'string' }, type: staticKeyType }
  }
  const argumentType = context.types.typeAt(argument)
  // A `unique symbol` key that names a DECLARED member is compile-time-known:
  // `class C { [S]: T }` declares a member and `this[S]` reads it, exactly as
  // `this.x` reads `x`. Carrying it as a constant is what makes a symbol-named
  // field an ordinary struct member load rather than a dynamic lookup -- and
  // `staticKeyType` is right for it for the same reason it is right for
  // `o[0]`: what the operand carries is the key's canonical *text*, never a
  // runtime symbol value (which a literal could not reproduce anyway, since
  // `Symbol()` mints a fresh one per evaluation).
  //
  // The same syntax over an INDEX SIGNATURE (`(o as Record<symbol, T>)[S]`) is
  // deliberately left computed: that is a real dynamic-table lookup keyed by
  // the symbol's runtime value, and spelling it as a static text would file it
  // under the string half of the object's key space, where `Object.keys` would
  // list a property whose whole purpose is not being enumerated.
  // `symbolMemberKeyOf` asks the receiver's own shape which of the two this is.
  const symbolKey = symbolMemberKeyOf(context, node.expression, argumentType)
  if (symbolKey !== null) {
    return { kind: 'key', computed: false, source: { kind: 'constant', text: symbolKey, literal: 'string' }, type: staticKeyType }
  }
  const cited = citeExpressionResult(argument, context)
  if (cited.kind === 'unmodelled') return { kind: 'blocked', reason: cited.reason, missingPrimitive: null }
  return { kind: 'key', computed: true, source: cited.source, type: argumentType }
}

/**
 * What the `[[Get]]` inside `a?.b` produces.
 *
 * The checker types the whole expression `T | undefined`, and only part of that
 * `undefined` belongs to the operator. The rest can be the property's own:
 * `w.options?.name` where `name?: string` is `string | undefined` for two
 * independent reasons, and stripping both would tell the backend the read
 * yields a `string` wherever the receiver was present -- which it does not when
 * the property is simply absent.
 *
 * So the strip is licensed rather than assumed. The property's type on the
 * *narrowed* receiver is asked, and the `undefined` is removed only when that
 * type has none of its own. A key this cannot ask about -- a computed one, an
 * index signature, a receiver with no such property -- keeps the union, which
 * is wider than the truth and never narrower than it.
 */
const presentValueTypeOf = (
  node: AccessNode,
  key: Extract<KeyResolution, { kind: 'key' }>,
  valueType: StructuralTypeId,
  context: ProducerContext
): StructuralTypeId => {
  const keySource = key.source
  if (keySource.kind !== 'constant') return valueType
  // The `undefined` an arm lacking the member answers is the READ's, not the
  // operator's; the asserted receiver below declares the member and would
  // take it off.
  if (assertedReadMayLackMember(context, node)) return valueType
  // HOLDS: the receiver, read the census-aware way (`context.types.rawTypeAt`)
  // rather than the bare checker -- an under-typed receiver the parameter/
  // return census resolved must not fall back to `any` here, or
  // `getPropertyOfType` below finds nothing and this whole strip silently
  // never fires.
  const receiver = context.checker.getNonNullableType(context.types.rawTypeAt(node.expression))
  const property = context.checker.getPropertyOfType(receiver, keySource.text)
  // An optional property declares its own `undefined` in the modifier rather
  // than in the type, and a location-sensitive read can hand it back already
  // stripped, so the modifier is consulted first and believed.
  if (!property || (property.flags & ts.SymbolFlags.Optional) !== 0) return valueType
  // STATED: the resolved member's own type at this read location -- given a
  // real property symbol (found above, on the now-census-corrected
  // receiver), its declared/narrowed type is the checker's own question to
  // answer, not one a census re-derives.
  if (!excludesNullish(context.checker.getTypeOfSymbolAtLocation(property, node))) return valueType
  // HOLDS: this read's own value, which is `valueType` -- already the
  // census-aware, callee-aware answer for this exact node -- with the
  // operator's absence taken off. Re-deriving it from the checker
  // (`typeOf(getNonNullableType(rawTypeAt(node)))`) threw away every
  // node-keyed correction the mapper had made and published the checker's
  // raw reading instead: `host.realpath?.bind(host)` came back as
  // `Function.prototype.bind`'s five-overload set --
  // `unresolved(no primitive joining 2 overload signatures)` -- while the
  // non-optional `host.readFile.bind(host)` beside it resolved fine. One
  // read, two authorities, and the strip was the only place they parted.
  return withoutAbsentMembers(context, valueType)
}

/** One structural type with its `undefined`/`null` members removed -- the absence an optional chain's operator adds, taken back off. */
const withoutAbsentMembers = (context: ProducerContext, type: StructuralTypeId): StructuralTypeId => {
  const shape = context.table.get(type).shape
  if (shape.kind !== 'union') return type
  const members = shape.members.filter((member) => {
    const own = context.table.get(member).shape
    return own.kind !== 'primitive' || (own.primitive !== 'undefined' && own.primitive !== 'null')
  })
  if (members.length === 0 || members.length === shape.members.length) return type
  return members.length === 1 ? members[0]! : context.table.intern({ kind: 'union', members })
}

/** The function-object protocol's own keys -- see `fixedCallableSurface`'s use below. */
const fixedCallableSurface = new Set(['name', 'length', 'prototype', 'caller', 'arguments'])

/**
 * A callable's own non-fixed property, read at its DECLARED (never narrowed)
 * type, or `null` for every access this does not apply to.
 *
 * A callable value's own extra properties -- `validate.errors`,
 * `callableConstructor.sidecar` -- live in one shared, boxed `properties`
 * table on the callable's identity (`gea::callableDynamicGet`), reachable
 * through `Reflect.set`/`Object.defineProperty`/a computed write the checker
 * never models as an assignment to THIS property. TypeScript's control-flow
 * narrowing is sound only against assignments syntactically visible to it --
 * `callableConstructor.sidecar = 7` narrows the next read to `number`, a
 * `delete` narrows it to `undefined`, and neither narrowing is ever
 * invalidated by a `Reflect.set` that does the exact same write through a
 * call the analysis does not track. An ordinary struct field has no such gap:
 * its storage IS the declared type, so a narrowed read only ever narrows how
 * the call is RENDERED, never what the runtime can hold there. A callable's
 * sidecar has no struct field -- narrowing it therefore narrows what the
 * runtime is TRUSTED to hold, and `Reflect.set(callableConstructor,
 * 'sidecar', 8)` right before this exact read (`callable-intersection.ts`)
 * is a real, spec-legal write a narrowed `unboxAs<gea::Undefined>` aborts on.
 *
 * `checker.getTypeOfSymbol` is TypeScript's own "ignore control flow" escape
 * hatch: the member's declared type is, by definition, every value any
 * write -- visible to the checker or not -- may legally store. Excluded: a
 * callee position (`calleeAwareTypeAt` owns that, and correctly narrows to
 * the resolved signature actually invoked) and a computed key (handled
 * entirely dynamically elsewhere already).
 */
const declaredMemberTypeOf = (context: ProducerContext, node: AccessNode): StructuralTypeId | null => {
  if (!ts.isPropertyAccessExpression(node)) return null
  const call = enclosingCallIfCallee(node)
  if (call !== null) return null
  const receiverType = context.checker.getTypeAtLocation(node.expression)
  const isCallable =
    context.checker.getSignaturesOfType(receiverType, ts.SignatureKind.Call).length > 0 ||
    context.checker.getSignaturesOfType(receiverType, ts.SignatureKind.Construct).length > 0
  if (!isCallable) return null
  // The function-object's OWN fixed surface is not a sidecar and is not ours
  // to answer. `name`, `length` and `prototype` are decided by the callable
  // arm of `objectDescriptorReturnTypeAt`/`valueIdOfShape`
  // (semantics/normalize/structural.ts), which knows whether the callable is a
  // real function and what each key means for it. Claiming them here made this
  // a SECOND authority on one question, and it silently retyped every
  // reflective read of a builtin method -- `Date.prototype.getTime.length`,
  // `RegExp.prototype.test.name` -- taking ten Date/prototype-reflection
  // fixtures with it. A sidecar is what is left once the fixed surface is
  // excluded.
  if (fixedCallableSurface.has(node.name.text)) return null
  const symbol = context.checker.getSymbolAtLocation(node.name)
  if (symbol === undefined) return null
  return context.types.typeOf(context.checker.getTypeOfSymbol(symbol))
}

const primitiveReadIsAbsent = (context: ProducerContext, node: AccessNode): boolean =>
  ts.isPropertyAccessExpression(node) &&
  intentOf(node).kind === 'get' &&
  primitivePropertyIsAbsent(node.expression, context.types.typeAt(node.expression), node.name.text, context)

const provenNumericReadIsAbsent = (context: ProducerContext, node: AccessNode): boolean =>
  ts.isElementAccessExpression(node) &&
  intentOf(node).kind === 'get' &&
  node.argumentExpression !== undefined &&
  context.numericIndexAbsenceProvenAt?.(node.expression, node.argumentExpression) === true

/**
 * A named read (`x.name` or its bracket spelling `x[ 'name' ]`) proven absent
 * from every instance of a closed object-literal record or CommonJS exports
 * object -- a `getParameters()`
 * that builds its result as one literal, read back as `parameters.optionalCount`
 * for a key no allocation writes, is the motivating case: `closedLiteralMemberAbsenceProvenAt` (wired from
 * `closedLiteralMemberAbsenceProven`) is the ONLY thing that licenses treating
 * this GET as a compile-time `undefined` rather than a runtime lookup -- a
 * `record` receiver is typically `owned` (a by-value struct with no stable
 * identity), so the generic dynamic-property-sidecar path this function's
 * caller falls back to for an unmatched key cannot run for it at all.
 */
const provenClosedMemberReadIsAbsent = (context: ProducerContext, node: AccessNode): boolean => {
  if (intentOf(node).kind !== 'get') return false
  const published = context.parameters.preferredTypeAt?.(node)
  // A source-proven snapshot read can observe writes through a record view
  // that the checker's literal-family inventory does not associate with it.
  if (published && (published.flags & ts.TypeFlags.Undefined) === 0) return false
  const name = ts.isPropertyAccessExpression(node) ? node.name.text : ts.isElementAccessExpression(node) ? literalMemberNameOf(node) : null
  return (
    name !== null &&
    (context.commonJsMemberAbsenceProvenAt?.(node.expression, name) === true ||
      context.closedLiteralMemberAbsenceProvenAt?.(node.expression, name) === true)
  )
}

const testsAssignedMemberForUndefined = (context: ProducerContext, access: ts.PropertyAccessExpression): boolean => {
  const receiver = unwrapErasedExpression(access.expression)
  if (!ts.isPropertyAccessExpression(receiver) || ts.isPropertyAccessChain(receiver) || !ts.isIdentifier(receiver.expression)) return false
  const read = outermostErasureOf(access)
  const store = read.parent
  if (
    !ts.isBinaryExpression(store) ||
    store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
    store.right !== read ||
    !ts.isIdentifier(store.left)
  )
    return false
  const symbol = context.checker.getSymbolAtLocation(store.left)
  if (!symbol || context.checker.getSymbolAtLocation(receiver.expression) !== symbol) return false
  const statement = outermostErasureOf(store).parent
  if (!ts.isExpressionStatement(statement) || !ts.isBlock(statement.parent)) return false
  const statements = statement.parent.statements
  const following = statements[statements.indexOf(statement) + 1]
  if (!following || !ts.isExpressionStatement(following)) return false
  const effect = unwrapErasedExpression(following.expression)
  if (!ts.isBinaryExpression(effect) || effect.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return false
  const selected = unwrapErasedExpression(effect.right)
  if (!ts.isConditionalExpression(selected)) return false
  const condition = unwrapErasedExpression(selected.condition)
  if (
    !ts.isBinaryExpression(condition) ||
    (condition.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
      condition.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken)
  )
    return false
  const isBinding = (value: ts.Expression): boolean => ts.isIdentifier(value) && context.checker.getSymbolAtLocation(value) === symbol
  const left = unwrapErasedExpression(condition.left)
  const right = unwrapErasedExpression(condition.right)
  const absent = isBinding(left) ? right : isBinding(right) ? left : null
  return absent !== null && ts.isVoidExpression(absent) && ts.isNumericLiteral(unwrapErasedExpression(absent.expression))
}

const exactLiteralMemberReadIsAbsent = (context: ProducerContext, node: AccessNode): boolean => {
  if (!ts.isPropertyAccessExpression(node) || ts.isPropertyAccessChain(node) || intentOf(node).kind !== 'get') return false
  // This is a query nomination only. The source must still prove that every
  // actual ordinary receiver at the Get lacks the property, including via its prototype.
  if (ts.isIdentifier(node.expression) && context.types.nativeSidecarPayloadMemberReadCandidateAt?.(node.expression))
    return context.exactLiteralMemberAbsenceAt?.(node) === true
  if (ts.isIdentifier(node.expression) && nativeSidecarLogicalLocalTypeAt(context, node.expression) !== null)
    return context.exactLiteralMemberAbsenceAt?.(node) === true
  if (comparesWithUndefined(context, node)) {
    const receiver = unwrapErasedExpression(node.expression)
    if (
      ts.isPropertyAccessExpression(receiver) ||
      (ts.isIdentifier(receiver) && ts.isParameter(context.checker.getSymbolAtLocation(receiver)?.valueDeclaration ?? receiver))
    )
      return context.exactLiteralMemberAbsenceAt?.(node) === true
  }
  if ((context.checker.getTypeAtLocation(node).flags & ts.TypeFlags.Any) === 0) return false
  const access = outermostErasureOf(node)
  if (ts.isTypeOfExpression(access.parent) && access.parent.expression === access)
    return context.exactLiteralMemberAbsenceAt?.(node) === true
  if (!ts.isIdentifier(node.expression))
    return testsAssignedMemberForUndefined(context, node) && context.exactLiteralMemberAbsenceAt?.(node) === true
  // Only test an erased member used immediately as a value comparison.
  // The actual source descriptor proof, rather than the comparison, decides
  // whether the own property and its inherited lookup are both absent.
  const compare = access.parent
  if (returnedObjectTestsMemberSnapshotAbsence(node, context.checker)) return context.exactLiteralMemberAbsenceAt?.(node) === true
  if (
    !ts.isBinaryExpression(compare) ||
    compare.operatorToken.kind < ts.SyntaxKind.EqualsEqualsToken ||
    compare.operatorToken.kind > ts.SyntaxKind.ExclamationEqualsEqualsToken
  )
    return false
  const other = unwrapErasedExpression(compare.left === access ? compare.right : compare.left)
  if (other.kind !== ts.SyntaxKind.NullKeyword && !ts.isStringLiteralLike(other) && !ts.isNumericLiteral(other)) return false
  return context.exactLiteralMemberAbsenceAt?.(node) === true
}

/** The untyped member is the truth test on the right of a guarded statement. */
const logicalConditionMemberRead = (node: ts.PropertyAccessExpression): boolean => {
  const access = outermostErasureOf(node)
  const logical = access.parent
  if (!ts.isBinaryExpression(logical) || logical.right !== access || logical.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken)
    return false
  const evaluated = outermostErasureOf(logical)
  const branch = evaluated.parent
  return ts.isIfStatement(branch) && branch.expression === evaluated
}

const inertMemberReadIsAbsent = (context: ProducerContext, node: AccessNode): boolean =>
  exactLiteralMemberReadIsAbsent(context, node) ||
  (ts.isPropertyAccessExpression(node) &&
    intentOf(node).kind === 'get' &&
    (context.checker.getTypeAtLocation(node).flags & ts.TypeFlags.Any) !== 0 &&
    (freshWeakCollectionMemberIsAbsent(unwrapErasedExpression(node.expression), node.name.text, context) ||
      context.absentNativeMemberAt?.(node) === true ||
      (logicalConditionMemberRead(node) && context.callableOrPrimitiveMemberAbsenceAt?.(node) === true)))

const normalReadIsAbsent = (context: ProducerContext, node: AccessNode): boolean =>
  inertMemberReadIsAbsent(context, node) ||
  primitiveReadIsAbsent(context, node) ||
  provenNumericReadIsAbsent(context, node) ||
  provenClosedMemberReadIsAbsent(context, node) ||
  (ts.isPropertyAccessExpression(node) && enclosingCallIfCallee(node) !== null && context.absentNativeCalleeAt?.(node) === true)

/** A required Get in a leading strict comparison must complete before its branch. */
export const leadingComparisonGetOwnerOf = (access: ts.PropertyAccessExpression): ts.FunctionDeclaration | null => {
  const read = outermostErasureOf(access)
  const comparison = read.parent
  if (
    !ts.isBinaryExpression(comparison) ||
    (comparison.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
      comparison.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken) ||
    (comparison.left !== read && (comparison.right !== read || unwrapErasedExpression(comparison.left).kind !== ts.SyntaxKind.NullKeyword))
  )
    return null
  const tested = outermostErasureOf(comparison)
  const parent = tested.parent
  const statement =
    ts.isIfStatement(parent) && parent.expression === tested
      ? parent
      : ts.isBinaryExpression(parent) && parent.left === tested && parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
        ? outermostErasureOf(parent).parent
        : null
  if (
    !statement ||
    (!ts.isIfStatement(statement) && !ts.isExpressionStatement(statement)) ||
    !ts.isBlock(statement.parent) ||
    statement.parent.statements[0] !== statement ||
    !ts.isFunctionDeclaration(statement.parent.parent)
  )
    return null
  return statement.parent.parent
}

/** Nominate loop-head or leading local-initializer Gets for abrupt completion. */
const abruptSourceGetReceiverOf = (
  context: ProducerContext,
  access: AccessNode
): NonNullable<PropertyOperation['abruptGetReceiver']> | null => {
  if (!ts.isPropertyAccessExpression(access) || ts.isPropertyAccessChain(access) || !ts.isIdentifier(access.expression)) return null
  const outer = outermostErasureOf(access)
  const declaration = outer.parent
  if (
    ts.isVariableDeclaration(declaration) &&
    declaration.initializer === outer &&
    ts.isVariableDeclarationList(declaration.parent) &&
    declaration.parent.declarations[0] === declaration &&
    ts.isVariableStatement(declaration.parent.parent)
  ) {
    const statement = declaration.parent.parent
    const body = statement.parent
    if (ts.isBlock(body) && ts.isFunctionDeclaration(body.parent) && body.statements[0] === statement)
      return context.abruptGetReceiverAt?.(access) ?? null
  }
  if (leadingComparisonGetOwnerOf(access)) return context.abruptGetReceiverAt?.(access) ?? null
  let tested: ts.Node = access
  while (ts.isParenthesizedExpression(tested.parent) || ts.isBinaryExpression(tested.parent)) tested = tested.parent
  const loop = tested.parent
  if (!((ts.isForStatement(loop) && loop.condition === tested) || (ts.isWhileStatement(loop) && loop.expression === tested))) return null
  return context.abruptGetReceiverAt?.(access) ?? null
}

/** Whether `expression`'s outermost assertion names a `Map`, `Set` or Array -- a native collection a boxed arm can be checked into. */
const assertsNativeCollection = (checker: ts.TypeChecker, expression: ts.Expression): boolean => {
  const asserted = checker.getTypeAtLocation(expression)
  if (checker.isArrayType(asserted)) return true
  const name = asserted.getSymbol()?.getName()
  return name === 'Map' || name === 'Set'
}

/**
 * `(base as Derived).b = x` where `base: Base` is the same claim with a single
 * class arm; the receiver need not be a union.
 *
 * `(shape.style as OutlineStyle).outlineWidth = x` where
 * `style: Style | Style[]`: the assertion names a class that DESCENDS
 * from one of the union's class arms, and no class arm declares the member --
 * the member exists only on the asserted descendant. A per-arm dispatch has
 * nowhere to put it (the base arm declares no such field, the array arm is not
 * the class), so it fell back to a boxed `nativeDynamicSet` on every arm. The
 * author stated the class; the value is taken as that class through the checked
 * downcast, a TypeError when it is not. A member some class arm declares keeps
 * the arm-wise dispatch (`downcast-method-read-absent-on-other-arm.ts`).
 */
const assertsDescendantClassOfUnionArm = (checker: ts.TypeChecker, node: AccessNode, unwrapped: ts.Expression): boolean => {
  if (!ts.isPropertyAccessExpression(node)) return false
  const asserted = checker.getTypeAtLocation(node.expression)
  if (asserted.isUnion() || ((asserted.getSymbol()?.flags ?? 0) & ts.SymbolFlags.Class) === 0) return false
  const held = checker.getTypeAtLocation(unwrapped)
  // A receiver statically typed as the base class itself (`(base as Derived).b`)
  // is the one-arm case of the same claim.
  const classArms = (held.isUnion() ? held.types : [held]).filter((arm) => ((arm.getSymbol()?.flags ?? 0) & ts.SymbolFlags.Class) !== 0)
  if (classArms.length === 0) return false
  const ancestors = new Set<ts.Symbol>()
  const collect = (type: ts.Type): void => {
    for (const base of checker.getBaseTypes(type as ts.InterfaceType)) {
      const symbol = base.getSymbol()
      if (symbol === undefined || ancestors.has(symbol)) continue
      ancestors.add(symbol)
      collect(base)
    }
  }
  if (asserted.isClass()) collect(asserted)
  const name = node.name.text
  return (
    classArms.some((arm) => ancestors.has(arm.getSymbol() as ts.Symbol)) &&
    classArms.every((arm) => checker.getPropertyOfType(arm, name) === undefined)
  )
}

/**
 * Whether `expression`'s assertion names a carrier a boxed value's own runtime
 * tag answers for -- a primitive, an array or tuple, or a lib/host object --
 * so checking the box into it is exactly the claim the program makes. A
 * program class or interface is a SHAPE the author names, not a tag: `(boxed
 * as Expected).value` over a `Forged` with the same fields reads `1` in
 * JavaScript, and a nominal unbox would abort it
 * (`dynamic-class-family-wrong.ts`). Those keep the dynamic read.
 */
const assertsTaggedCarrier = (checker: ts.TypeChecker, expression: ts.Expression): boolean => {
  const asserted = checker.getTypeAtLocation(expression)
  const primitive = ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike | ts.TypeFlags.BooleanLike | ts.TypeFlags.BigIntLike
  if ((asserted.flags & primitive) !== 0 || checker.isArrayType(asserted) || checker.isTupleType(asserted)) return true
  const declarations = asserted.getSymbol()?.declarations ?? []
  return declarations.length > 0 && declarations.every((declaration) => declaration.getSourceFile().isDeclarationFile)
}

/** See `asserted-arm-absence.ts`; a read (not a store) at this exact node. */
const assertedReadMayLackMember = (context: ProducerContext, node: AccessNode): boolean =>
  intentOf(node).kind === 'get' && assertedReceiverArmMayLackMember(context.checker, node, (receiver) => context.types.rawTypeAt(receiver))

/**
 * `new NS.Cls(...)` reads the class's constructor object, as `new Cls(...)`
 * does -- `buildReference` (references.ts) keeps `new` out of the callee
 * narrowing for the reason it states: the resolved construct signature names
 * no class, and publishing it for one overload of an overloaded constructor
 * (`new ns.Long(lo, hi)` on a namespace-exported class) mints a carrier the class's own
 * `constructor-family` has no conversion into. A generic class is left to
 * `resolvedCalleeSignatureType`, which names the copy the site constructs.
 */
const classConstructorCalleeTypeOf = (context: ProducerContext, node: AccessNode): StructuralTypeId | null => {
  if (!ts.isPropertyAccessExpression(node)) return null
  const call = enclosingCallIfCallee(node)
  if (call === null || !ts.isNewExpression(call)) return null
  const plain = context.types.typeAt(node)
  const shape = context.table.get(plain).shape
  if (shape.kind !== 'class-constructor') return null
  const declaration = context.checker.getTypeAtLocation(node).getSymbol()?.valueDeclaration
  return declaration !== undefined && ts.isClassLike(declaration) && (declaration.typeParameters?.length ?? 0) === 0 ? plain : null
}

/**
 * `buf.equals && buf.equals(x)`: see `isHostMethodPresenceTest`. Folded only
 * while no write in the program may have replaced that key on some host
 * surface.
 */
const isHostMethodPresenceRead = (context: ProducerContext, node: AccessNode): boolean => {
  if (!ts.isPropertyAccessExpression(node) || ts.isPropertyAccessChain(node)) return false
  const { checker } = context
  if (isHostMethodPresenceTest(checker, node, context.types.rawTypeAt(node.expression))) {
    const taint = context.globalHostMutationTaint
    return !taint.has('*') && !keySetTouches(taint.surfaceKeys, { names: [node.name.text] })
  }
  // The actual standard Function also answers a presence test without
  // exporting its callable ABI. Mutation and binding identity still apply.
  if (!isTruthinessOnlyPosition(node) || standardIntrinsicNamespaceOf(checker, node.expression) === null) return false
  const member = checker.getSymbolAtLocation(node.name)
  return (
    member !== undefined &&
    (member.flags & (ts.SymbolFlags.Function | ts.SymbolFlags.Method)) !== 0 &&
    intrinsicStaticMemberIsIntact(context, checker.getSymbolAtLocation(node.expression), member, node.expression)
  )
}

/** Host getters retain their declared result even when this read is flow-narrowed. */
const hostReadTypeOf = (context: ProducerContext, node: AccessNode): StructuralTypeId | null => {
  if (ts.isPropertyAccessExpression(node) && context.nativeFixedScalarGetterTypeAt?.(node)) return null
  const receiver = context.checker.getNonNullableType(context.types.rawTypeAt(node.expression))
  const shape = context.table.get(context.types.typeOf(receiver)).shape
  if (shape.kind !== 'declared' || !context.hostProtocols.has(shape.declaration)) return null
  const key = ts.isPropertyAccessExpression(node) ? node.name.text : literalMemberNameOf(node)
  if (key === null) return null
  const member = context.checker.getPropertyOfType(receiver, key)
  if (!member) return null
  const declared = context.checker.getTypeOfSymbol(member)
  // Only nullable getter carriers need an explicit read-before-narrowing step.
  // Other host results may use their own call-site ABI (notably constructors
  // and reflective callable properties), which this data-property fact cannot
  // replace with the declaration's complete overload/generic type.
  if (!declared.isUnion() || !declared.types.some((type) => (type.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0)) return null
  const present = context.checker.getNonNullableType(declared)
  if (
    context.checker.getSignaturesOfType(present, ts.SignatureKind.Call).length > 0 ||
    context.checker.getSignaturesOfType(present, ts.SignatureKind.Construct).length > 0
  )
    return null
  return context.types.typeOf(declared)
}

const projectedNamedReadOf = (context: ProducerContext, node: AccessNode) => {
  if (!ts.isPropertyAccessExpression(node) || intentOf(node).kind !== 'get') return null
  const receiver = context.types.rawTypeAt(node.expression)
  return receiver.isUnion() &&
    receiver.types.some((arm) => {
      const shape = context.table.get(context.types.typeOf(arm)).shape
      return shape.kind === 'declared' && context.hostProtocols.has(shape.declaration)
    })
    ? (context.mixedScalarPropertyReadAt?.(node) ?? null)
    : null
}

/** Inferred native receivers can carry a host field even when the checker
 * has no type for the read. Use the actual Get contract of every live arm. */
export const declaredHostGetterResultOf = (
  context: Pick<
    ProducerContext,
    'table' | 'hostProtocols' | 'hostScalarGetterResults' | 'hostOptionalStringGetterAbsences' | 'hostHandleGetterResults'
  >,
  arm: StructuralTypeId,
  key: string
): readonly StructuralTypeId[] | null => {
  const { table } = context
  if (!table.reusable(arm) || table.isOpen(arm)) return null
  const shape = table.get(arm).shape
  if (shape.kind !== 'declared') return null
  const protocol = context.hostProtocols.get(shape.declaration)
  if (!protocol) return null
  const row = `${protocol.native ?? protocol.protocol}.${key}`
  const scalar = context.hostScalarGetterResults?.get(row)
  if (scalar) return [table.intern({ kind: 'primitive', primitive: scalar })]
  const absence = context.hostOptionalStringGetterAbsences?.get(row)
  if (absence) return [table.intern({ kind: 'primitive', primitive: 'string' }), table.intern({ kind: 'primitive', primitive: absence })]
  const handle = context.hostHandleGetterResults?.get(row)
  if (!handle || !shape.body || !table.reusable(shape.body) || table.isOpen(shape.body)) return null
  const body = table.get(shape.body).shape
  if (body.kind !== 'object') return null
  const field = body.members.find((member) => member.key.kind === 'string' && member.key.value === key)
  if (!field || !table.reusable(field.type) || table.isOpen(field.type)) return null
  const fieldShape = table.get(field.type).shape
  const leaves = fieldShape.kind === 'union' ? fieldShape.members : [field.type]
  let hasHandle = false
  for (const leaf of leaves) {
    if (!table.reusable(leaf) || table.isOpen(leaf)) return null
    const shape = table.get(leaf).shape
    if (shape.kind === 'declared' && context.hostProtocols.get(shape.declaration)?.protocol === handle) hasHandle = true
    else if (shape.kind !== 'primitive' || shape.primitive !== 'null') return null
  }
  return hasHandle ? leaves : null
}

const hostProjectedReadTypeOf = (context: ProducerContext, node: AccessNode): StructuralTypeId | null => {
  const getters = context.hostScalarGetterResults
  const optionalStrings = context.hostOptionalStringGetterAbsences
  if (
    (!getters && !optionalStrings && !context.hostHandleGetterResults) ||
    !ts.isPropertyAccessExpression(node) ||
    ts.isPropertyAccessChain(node) ||
    (node.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
    intentOf(node).kind !== 'get' ||
    enclosingCallIfCallee(node)
  )
    return null
  const checkerType = context.checker.getTypeAtLocation(node)
  if ((checkerType.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0) return null
  const root = context.types.typeAt(node.expression)
  const receiver = context.table.get(root).shape
  if (receiver.kind !== 'union' && receiver.kind !== 'declared') return null
  const key = node.name.text
  if (receiver.kind === 'declared') {
    const protocol = context.hostProtocols.get(receiver.declaration)
    if (!protocol) return null
    const row = `${protocol.native ?? protocol.protocol}.${key}`
    if (!getters?.has(row) && !optionalStrings?.has(row) && !context.hostHandleGetterResults?.has(row)) return null
  }
  const taint = context.globalHostMutationTaint
  const project = (exactAbsentArms?: ReadonlySet<StructuralTypeId>): StructuralTypeId | null => {
    const members = new Set<StructuralTypeId>()
    let native = false
    const add = (arm: StructuralTypeId): boolean => {
      const shape = context.table.get(arm).shape
      if (shape.kind === 'union') return shape.members.every(add)
      if (shape.kind === 'primitive' && (shape.primitive === 'null' || shape.primitive === 'undefined')) return true
      if (exactAbsentArms?.has(arm)) {
        members.add(context.table.intern({ kind: 'primitive', primitive: 'undefined' }))
        return true
      }
      if (shape.kind === 'declared') {
        const protocol = context.hostProtocols.get(shape.declaration)
        if (!protocol) return false
        const row = `${protocol.native ?? protocol.protocol}.${key}`
        if (exactAbsentArms && getters?.get(row) !== 'string' && !optionalStrings?.has(row)) return false
        const results = declaredHostGetterResultOf(context, arm, key)
        if (!results) return false
        native = true
        for (const result of results) members.add(result)
        return true
      }
      if (exactAbsentArms || !primitivePropertyIsAbsent(node.expression, arm, key, context)) return false
      members.add(context.table.intern({ kind: 'primitive', primitive: 'undefined' }))
      return true
    }
    if (!add(root) || !native) return null
    const types = [...members]
    return types.length === 1 ? types[0]! : context.table.intern({ kind: 'union', members: types })
  }
  if (!taint.hasEntry('*') && !keySetTouches(taint.surfaceKeys, { names: [key] }) && !taint.unresolvedMemberWrites?.has(key)) {
    const projected = project()
    if (projected !== null) return projected
  }
  // A complete source Get can account for competing writes by exact origin.
  // First identify the mixed host layout, then require its provider results
  // and authenticated absent arms to agree with the source result.
  const absent = context.absentNativeChoiceMemberArmsAt?.(node)
  if (!absent?.length) return null
  const projected = project(new Set(absent.map((arm) => context.types.typeOf(arm))))
  if (projected === null) return null
  const source = context.nativeStringReadAt?.(node)
  return source && projected === context.types.typeOf(source) ? projected : null
}

const nativeCallbackScalarReadTypeOf = (context: ProducerContext, node: AccessNode): StructuralTypeId | null => {
  const getters = context.hostScalarGetterResults
  if (
    !getters ||
    !ts.isPropertyAccessExpression(node) ||
    ts.isPropertyAccessChain(node) ||
    (node.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
    intentOf(node).kind !== 'get' ||
    enclosingCallIfCallee(node)
  )
    return null
  const read = context.checker.getTypeAtLocation(node)
  if ((read.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0) return null
  const receivers = context.nativeCallbackScalarReceiverTypesOf?.(node)
  if (!receivers?.length) return null
  let domain: 'number' | 'boolean' | 'string' | undefined
  for (const receiver of receivers) {
    const shape = context.table.get(context.types.typeOf(receiver)).shape
    const host = shape.kind === 'declared' ? context.hostProtocols.get(shape.declaration) : undefined
    const result = host && getters.get(`${host.native ?? host.protocol}.${node.name.text}`)
    if (!result || (domain !== undefined && domain !== result)) return null
    domain = result
  }
  return domain ? context.table.intern({ kind: 'primitive', primitive: domain }) : null
}

const nativeCallbackObjectReadTypeOf = (context: ProducerContext, node: AccessNode): StructuralTypeId | null => {
  const getters = context.hostNullableHandleGetterBackings
  if (
    !getters?.size ||
    !ts.isPropertyAccessExpression(node) ||
    ts.isPropertyAccessChain(node) ||
    (node.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
    intentOf(node).kind !== 'get'
  )
    return null
  const raw = context.checker.getTypeAtLocation(node)
  if ((raw.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0) return null
  const owner = context.table.get(context.types.typeAt(node.expression)).shape
  const protocol = owner.kind === 'declared' ? context.hostProtocols.get(owner.declaration) : undefined
  const backing = protocol && getters.get(`${protocol.native ?? protocol.protocol}.${node.name.text}`)
  if (!backing) return null
  const read = context.nativeCallbackObjectReadTypeAt?.(node)
  if (!read?.isUnion() || read.types.length !== 2 || !read.types.some((arm) => (arm.flags & ts.TypeFlags.Null) !== 0)) return null
  const present = context.table.get(context.types.typeOf(context.checker.getNonNullableType(read))).shape
  return present.kind === 'declared' && context.hostProtocols.get(present.declaration)?.native === backing
    ? context.types.typeOf(read)
    : null
}

const nullableStringCarrierOf = (context: ProducerContext, node: ts.Expression, allowArray = false): boolean => {
  const receiver = context.types.typeAt(node)
  let present = false
  const supported = (id: StructuralTypeId): boolean => {
    if (!context.table.reusable(id) || context.table.isOpen(id)) return false
    const shape = context.table.get(id).shape
    if (shape.kind === 'union') return shape.members.every(supported)
    if (
      (allowArray && shape.kind === 'array') ||
      ((shape.kind === 'primitive' || shape.kind === 'literal') && shape.primitive === 'string')
    ) {
      present = true
      return true
    }
    return shape.kind === 'primitive' && (shape.primitive === 'null' || shape.primitive === 'undefined')
  }
  return supported(receiver) && present
}

const nullableStringReadTypeOf = (context: ProducerContext, node: AccessNode): StructuralTypeId | null => {
  if (publishesShortCircuit(node, context) || intentOf(node).kind !== 'get') return null
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.text === 'length' &&
      (context.checker.getTypeAtLocation(node).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0 &&
      nullableStringCarrierOf(context, node.expression, true)
      ? context.table.intern({ kind: 'primitive', primitive: 'number' })
      : null
  }
  if (literalMemberNameOf(node) !== null) return null
  const numeric = (id: StructuralTypeId): boolean => {
    if (!context.table.reusable(id) || context.table.isOpen(id)) return false
    const shape = context.table.get(id).shape
    return shape.kind === 'union'
      ? shape.members.every(numeric)
      : (shape.kind === 'primitive' || shape.kind === 'literal') && shape.primitive === 'number'
  }
  const receiver = context.types.typeAt(node.expression)
  if (
    !numeric(context.types.typeAt(node.argumentExpression)) ||
    !context.table.reusable(receiver) ||
    context.table.isOpen(receiver) ||
    context.table.get(receiver).shape.kind !== 'union' ||
    !nullableStringCarrierOf(context, node.expression)
  )
    return null
  const string = context.table.intern({ kind: 'primitive', primitive: 'string' })
  const undefinedType = context.table.intern({ kind: 'primitive', primitive: 'undefined' })
  return context.table.intern({ kind: 'union', members: [string, undefinedType] })
}

// The library types Object.constructor as Function even when every
// possible receiver has a known intrinsic constructor. An outer construct
// signature supplies a requested ABI only. Each real handle still has to
// convert to that ABI in the certified field read. Otherwise publish the
// intrinsic handles themselves (for example, in an identity comparison).
const typedArrayConstructorRead = (context: ProducerContext, node: AccessNode): StructuralTypeId | null => {
  if (!ts.isPropertyAccessExpression(node) || node.name.text !== 'constructor' || intentOf(node).kind !== 'get') return null
  const outer = outermostErasureOf(node)
  const requested = outer !== node && context.checker.getTypeAtLocation(outer).getConstructSignatures().length > 0
  const taint = context.globalHostMutationTaint
  if (taint.has('*') || keySetTouches(taint.surfaceKeys, { names: ['constructor'] })) return null
  const receiver = context.types.typeAt(node.expression)
  const shape = context.table.get(receiver).shape
  const members = shape.kind === 'union' ? shape.members : [receiver]
  const constructors = new Set<StructuralTypeId>()
  for (const member of members) {
    const type = context.table.get(member).shape
    if (type.kind !== 'declared') return null
    const element = context.typedArrayElements.get(type.declaration)
    if (!element) return null
    // An extending interface can share this element layout without sharing
    // its built-in constructor. Check the actual declaration identity.
    const name = typedArrayTagNames[element]
    const instance = context.checker.resolveName(name, undefined, ts.SymbolFlags.Interface, false)
    if (!instance || context.identities.symbolDeclarationId(instance, node) !== type.declaration) return null
    if (requested) continue
    const source = context.checker.resolveName(name, undefined, ts.SymbolFlags.Value, false)
    if (!source) return null
    constructors.add(context.types.typeOf(context.checker.getTypeOfSymbol(source)))
  }
  if (requested && members.length) return context.types.typeAt(outer)
  return constructors.size > 1 ? context.table.intern({ kind: 'union', members: [...constructors] }) : ([...constructors][0] ?? null)
}

const propertyValueTypeAt = (
  context: ProducerContext,
  node: AccessNode,
  nativeSidecar = nativeDomExtensionReadOf(context, node),
  projected = projectedNamedReadOf(context, node)
): StructuralTypeId => {
  const undefinedType = context.table.intern({ kind: 'primitive', primitive: 'undefined' })
  if (nativeSidecar)
    return nativeSidecar.writers.length === 0
      ? undefinedType
      : context.table.intern({ kind: 'union', members: [nativeSidecar.payload, undefinedType] })
  // The checker joins TYield and TReturn, omitting the exhausted state.
  // Preserve it through the Get, including a discriminated done branch.
  if ((ts.isPropertyAccessExpression(node) ? node.name.text : literalMemberNameOf(node)) === 'value' && intentOf(node).kind === 'get') {
    const checker = context.checker
    const receiver = checker.getTypeAtLocation(node.expression)
    for (const arm of receiver.isUnion() ? receiver.types : [receiver]) {
      if (arm.getSymbol()?.name !== 'IteratorReturnResult') continue
      const property = checker.getPropertyOfType(arm, 'value')
      if (property && completionCanBeAbsent(property.valueDeclaration, checker.getTypeOfSymbolAtLocation(property, node))) {
        return context.types.typeOf(checker.getNullableType(checker.getTypeAtLocation(node), ts.TypeFlags.Undefined))
      }
    }
  }
  if (normalReadIsAbsent(context, node)) return undefinedType
  const typedConstructor = typedArrayConstructorRead(context, node)
  if (typedConstructor !== null) return typedConstructor
  const stringRead = nullableStringReadTypeOf(context, node)
  if (stringRead !== null) return stringRead
  if (isHostMethodPresenceRead(context, node)) return context.table.intern({ kind: 'primitive', primitive: 'boolean' })
  if (projected) return context.types.typeOf(projected.result)
  if (ts.isPropertyAccessExpression(node) && intentOf(node).kind === 'get') {
    const fixed = context.nativeFixedScalarGetterTypeAt?.(node)
    if (fixed) return context.types.typeOf(fixed)
  }
  const scalar =
    hostProjectedReadTypeOf(context, node) ?? nativeCallbackScalarReadTypeOf(context, node) ?? nativeCallbackObjectReadTypeOf(context, node)
  if (scalar !== null) return scalar
  if (ts.isPropertyAccessExpression(node) && intentOf(node).kind === 'get') {
    const relay = context.types.nativeSidecarRelayPropertyTypeAt?.(node)
    if (relay != null) return relay
    const payload = context.nativePayloadInitializerTypeAt?.(node) ?? context.nativePayloadIdentityReadTypeAt?.(node)
    if (payload) return context.types.typeOf(payload)
    const argument = context.guardedNativeHostArgumentTypeAt?.(node)
    if (argument) return context.types.typeOf(argument)
    const snapshot = context.types.propertySnapshotTypeAt(node)
    if (snapshot !== null) return snapshot
    if ((context.checker.getTypeAtLocation(node).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) {
      const alias = context.nativeSingletonAliasReadTypeAt?.(node)
      if (alias) return context.types.typeOf(alias)
      const read = outermostErasureOf(node)
      const store = read.parent
      if (
        context.guardedNativeFieldTypeAt &&
        ts.isBinaryExpression(store) &&
        store.right === read &&
        store.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(store.left)
      ) {
        const destination = context.table.get(context.types.typeAt(store.left)).shape
        const storesNative =
          destination.kind === 'declared'
            ? [destination]
            : destination.kind === 'union'
              ? destination.members.map((arm) => context.table.get(arm).shape)
              : []
        if (storesNative.some((arm) => arm.kind === 'declared' && !!context.hostProtocols.get(arm.declaration)?.native)) {
          const field = context.guardedNativeFieldTypeAt(node)
          if (field) return context.types.typeOf(field)
        }
      }
    }
  }
  const own = declaredMemberTypeOf(context, node) ?? classConstructorCalleeTypeOf(context, node) ?? calleeAwareTypeAt(context, node)
  const shape = context.table.get(own).shape
  if (
    shape.kind === 'primitive' &&
    shape.primitive === 'never' &&
    (node.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
    intentOf(node).kind === 'get'
  ) {
    // A checker-bottom path may have real completions after source writes
    // widen its receiver. Cite those exact values without folding the Get.
    const completion = context.nullishMemberCompletionTypeAt?.(node)
    if (completion) return completion
  }
  if (shape.kind === 'primitive' && shape.primitive === 'any' && (node.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) !== 0) {
    const receiver = context.checker.getTypeAtLocation(node.expression)
    const key = ts.isPropertyAccessExpression(node) ? node.name.text : literalMemberNameOf(node)
    if (
      key !== null &&
      (receiver.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0 &&
      context.checker.getPropertyOfType(receiver, key) === undefined &&
      context.checker.getIndexTypeOfType(receiver, ts.IndexKind.String) === undefined &&
      ordinaryObjectDataWriteIsAbsent(key, node, context)
    ) {
      const slot = nativeOwnSlotOf(context, node.expression, key)
      const stored = slot?.roots.flatMap((root) => root.values.map((value) => value.type)) ?? []
      if (
        stored.length > 0 &&
        stored.every((type) => {
          const value = context.table.get(type).shape
          return value.kind !== 'primitive' || (value.primitive !== 'any' && value.primitive !== 'unknown')
        })
      ) {
        // A missing checker member can still be a closed native own slot.
        // Keep the absent alternative until the IR proves the store dominates.
        return context.table.intern({ kind: 'union', members: [...new Set([...stored, undefinedType])] })
      }
    }
  }
  return assertedReadMayLackMember(context, node) ? context.table.intern({ kind: 'union', members: [own, undefinedType] }) : own
}

/**
 * The type an optional chain's own expression result publishes.
 *
 * The access's value type plus the `undefined` the operator produces. The
 * value type is the CALLEE-AWARE one, for the same reason the `[[Get]]`'s own
 * result uses it: `symbol.declarations?.find(isClassLike)` reads `find` for
 * one call, and that call's resolved signature is the one type the access has
 * there. The member's declared type is BOTH of `Array.prototype.find`'s
 * overloads, which no single calling convention joins, so publishing it here
 * put `unresolved(no primitive joining 2 overload signatures ...)` on the
 * chain's result -- 20 of tsc's `checker.ts` rows, every one
 * `x.declarations?.find(...)` -- while the very same access certified without
 * the `?.`.
 *
 * The `undefined` arm is the OPERATOR's and is stated whenever it could be
 * missing from `own`: when the checker has decided the receiver cannot be
 * nullish (see the call site for why that decision is not one this compiler
 * can adopt), and when the callee-aware type replaced the checker's, because
 * a resolved signature says what the method returns and nothing about the
 * branch on which it does not run. The earlier attempt published the
 * callee-aware type WITHOUT that arm, and the merge then had to store the
 * operator's `undefined` into a function carrier. An answer that is the
 * checker's own and already nullish is returned untouched, so the ordinary
 * chain is unaffected and no carrier moves.
 */
const chainValueTypeOf = (context: ProducerContext, node: AccessNode): StructuralTypeId => {
  const checkers = context.types.typeAt(node)
  const own = propertyValueTypeAt(context, node)
  if (own === checkers && !excludesNullish(context.types.rawTypeAt(node))) return own
  return context.table.intern({ kind: 'union', members: [own, context.table.intern({ kind: 'primitive', primitive: 'undefined' })] })
}

/**
 * A test that observes this value immediately: a condition, `!`, `typeof`,
 * `?.`, the left operand of `&&` / `||` / `??`, or a logical assignment's own guard.
 */
const directlyTestsItsOperand = (node: ts.Expression): boolean => {
  if (testsItsOperand(node)) return true
  let inner: ts.Node = node
  let parent = inner.parent
  while (parent && ts.isParenthesizedExpression(parent)) {
    inner = parent
    parent = parent.parent
  }
  return (
    parent !== undefined &&
    ts.isBinaryExpression(parent) &&
    parent.left === inner &&
    logicalAssignmentOperators.has(parent.operatorToken.kind)
  )
}

/** Whether an equality operation directly compares this expression with `undefined`. */
const comparesWithUndefined = (context: ProducerContext, node: ts.Expression): boolean => {
  let inner: ts.Node = node
  let parent = inner.parent
  while (parent && ts.isParenthesizedExpression(parent)) {
    inner = parent
    parent = parent.parent
  }
  if (!parent || !ts.isBinaryExpression(parent)) return false
  const operator = parent.operatorToken.kind
  if (
    operator !== ts.SyntaxKind.EqualsEqualsToken &&
    operator !== ts.SyntaxKind.ExclamationEqualsToken &&
    operator !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
    operator !== ts.SyntaxKind.ExclamationEqualsEqualsToken
  ) {
    return false
  }
  const other = parent.left === inner ? parent.right : parent.right === inner ? parent.left : null
  return other !== null && (context.types.rawTypeAt(other).flags & ts.TypeFlags.Undefined) !== 0
}

/**
 * Whether this compiler has normalized the receiver as an index-signature
 * object for the key at this access. This asks the same structural source of
 * truth the representation layer will later turn into a dictionary; asking
 * only the checker would miss an empty object whose object-bag census learned
 * its value type from indexed writes.
 */
const isIndexedObjectFor = (
  context: ProducerContext,
  type: StructuralTypeId,
  key: 'string' | 'number' | 'symbol',
  visiting: Set<StructuralTypeId> = new Set<StructuralTypeId>()
): boolean => {
  if (visiting.has(type)) return false
  const next = new Set(visiting)
  next.add(type)
  const shape = context.table.get(type).shape
  if (shape.kind === 'union')
    return shape.members.length > 0 && shape.members.every((member) => isIndexedObjectFor(context, member, key, next))
  if (shape.kind === 'declared' || shape.kind === 'class-instance' || shape.kind === 'object-anchor') {
    return shape.body !== null && isIndexedObjectFor(context, shape.body, key, next)
  }
  if (shape.kind !== 'object') return false
  return shape.index.some((index) => index.key === key || (key === 'number' && index.key === 'string'))
}

/**
 * An indexed read whose consumer can observe absence, as `T | undefined`.
 *
 * ECMA-262 gives no other answer: `[[Get]]` on an Array with an index that is
 * not a present element runs OrdinaryGet (10.1.8.1), finds no property, and
 * returns `undefined` -- unconditionally, exactly the way an optional chain
 * evaluates to `undefined` for a nullish base. `lib.es5.d.ts`'s number index
 * signature says `T` instead, which is a convenience the checker offers (and
 * withdraws under `noUncheckedIndexedAccess`), not a fact about the read.
 * A middleware composer relies on the real rule: `if (middleware[i])` walks
 * off the end of the array on its fall-through path, and under the checker's
 * carrier that guard
 * compiled to `if (true)` and the read aborted in `ArrayObject::elementAt`.
 *
 * Bounded to a test position, and that bound is not timidity: everywhere else
 * the program goes on to USE the value, and a carrier with an absence the
 * consumer has no home for turns one honest read into a conversion the whole
 * chain has to answer for. A test consumes nothing -- `ToBoolean(undefined)`
 * is `false` (7.1.2) -- so the widening is free of that, and the emitter
 * already renders the guarded read (`emit-carrier-members.ts`'s
 * `absentCapableElementText`) as soon as the carrier admits absence.
 *
 * A TUPLE is excluded: its element types are positional facts, and the checker
 * states out-of-range for one as an error rather than a silent `T`.
 */
/**
 * Whether `node` is the value assigned to a local declared without a type:
 * `let node; ... node = this.#children[key]`. The checker reports such a
 * local's declared type as `any` -- the auto type it then narrows by
 * assignment -- so that contextual `any` is no home for `undefined`. The
 * local's cell takes the read's own carrier, and an absence published at the
 * read is dereferenced on the way into it: Hono's RegExpRouter `Node.insert`
 * aborted on every route at its first missing child.
 */
const assignsAnUntypedLocal = (context: ProducerContext, node: AccessNode): boolean => {
  let inner: ts.Node = node
  let parent = inner.parent
  while (parent && ts.isParenthesizedExpression(parent)) {
    inner = parent
    parent = parent.parent
  }
  if (!parent || !ts.isBinaryExpression(parent) || parent.operatorToken.kind !== ts.SyntaxKind.EqualsToken || parent.right !== inner)
    return false
  if (!ts.isIdentifier(parent.left)) return false
  const declaration = context.checker.getSymbolAtLocation(parent.left)?.valueDeclaration
  return (
    declaration !== undefined &&
    ts.isVariableDeclaration(declaration) &&
    declaration.type === undefined &&
    ts.getJSDocType(declaration) === undefined
  )
}

const observablyAbsentElementTypeOf = (context: ProducerContext, node: AccessNode, valueType: StructuralTypeId): StructuralTypeId => {
  if (ts.isElementAccessExpression(node) && intentOf(node).kind === 'get') {
    // An authenticated original position supplies the normal Get result.
    // The local-binding absence census assumes an open indexed position.
    const positional = context.types.freshReturnedArrayIndexAt(node)
    if (positional !== null) return positional
  }
  // The local-binding census connects `const value = array[index]` to a later
  // direct `value === undefined` observation. Structural array reads normally
  // derive their bare element from the receiver before layout overrides run,
  // so honor that precise preferred answer here, where the [[Get]] result is
  // published. This is the same optional carrier the existing guarded array
  // emitter already consumes; unrelated reads have no preferred answer.
  const observedAbsence = context.parameters.preferredTypeAt?.(node)
  if (observedAbsence && includesUndefined(observedAbsence)) return context.types.typeOf(observedAbsence)
  const key = ts.isElementAccessExpression(node) ? context.types.rawTypeAt(node.argumentExpression) : null
  const numeric = key !== null && (key.flags & ts.TypeFlags.NumberLike) !== 0
  const symbol = key !== null && (key.flags & (ts.TypeFlags.ESSymbol | ts.TypeFlags.UniqueESSymbol)) !== 0
  if (ts.isPropertyAccessExpression(node) && context.checker.getPropertyOfType(context.types.rawTypeAt(node.expression), node.name.text))
    return valueType

  // A dictionary's `read` alone cannot distinguish a missing key from the
  // default value of its payload carrier. When the consumer explicitly has a
  // home for `undefined` -- an annotated return, declaration initializer, or
  // assignment target as reported by the checker's contextual type -- publish
  // that absence at the read itself. The C++ dictionary emitter can then use
  // `has(key)` and leave the optional empty; waiting until the return/store
  // conversion would wrap the already-defaulted payload as PRESENT.
  const contextual = context.checker.getContextualType(node)
  const receiverType = context.types.typeAt(node.expression)
  const indexedObject = isIndexedObjectFor(context, receiverType, symbol ? 'symbol' : numeric ? 'number' : 'string')
  if (
    ((contextual !== undefined &&
      (includesUndefined(contextual) || (holdsUndefined(contextual) && !assignsAnUntypedLocal(context, node)))) ||
      comparesWithUndefined(context, node) ||
      directlyTestsItsOperand(node)) &&
    (indexedObject || (key !== null && stringIndexPresence(context.types.rawTypeAt(node.expression), key) === 'unchecked')) &&
    excludesNullish(context.types.rawTypeAt(node))
  ) {
    return context.table.intern({
      kind: 'union',
      members: [valueType, context.table.intern({ kind: 'primitive', primitive: 'undefined' })]
    })
  }

  // An equality test against `undefined` consumes nothing either: three's
  // `if ( renderTargetProperties.__webglDepthbuffer[ i ] === undefined )`
  // reads an array it fills in that very branch, so the read is out of range
  // on its first pass, and the bare element carrier aborted the program at
  // the comparison meant to observe that absence.
  if (!ts.isElementAccessExpression(node) || !(testsItsOperand(node) || comparesWithUndefined(context, node))) return valueType
  // Each constituent, because a union of array types indexes the same way:
  // a parameter declared `middleware: [[Function, unknown], unknown][] |
  // [[Function]][]` is such a union, and asking `isArrayType` of the union answers no.
  const receiver = context.types.rawTypeAt(node.expression)
  const constituents = receiver.isUnion() ? receiver.types : [receiver]
  // A tuple guarantees its declared positions, not every number. The same
  // dynamic index may select a stored slot or fall past the tuple's end.
  const indexable = (one: ts.Type): boolean =>
    context.checker.isTupleType(one) ? key !== null && !key.isNumberLiteral() : context.checker.isArrayType(one)
  if (!constituents.every(indexable)) return valueType
  if (!numeric) return valueType
  if (!excludesNullish(context.types.rawTypeAt(node))) return valueType
  return context.table.intern({ kind: 'union', members: [valueType, context.table.intern({ kind: 'primitive', primitive: 'undefined' })] })
}

/**
 * The value type published for this exact property expression.
 *
 * Consumers cite the property producer's result by identity, so they must cite
 * its type from the same rule as well. In particular, an indexed dictionary
 * read can publish `T | undefined` even when TypeScript's unchecked index
 * signature reports only `T`; asking the checker again at a conditional merge
 * erases the missing-key state the property operation deliberately restored.
 * Optional chains cite their whole-expression result, including the synthetic
 * `undefined` branch, rather than the present-only internal `[[Get]]` result.
 */
export const nativeDomExtensionWriteOf = (
  context: Pick<
    ProducerContext,
    'types' | 'checker' | 'identities' | 'hostProtocols' | 'globalHostMutationTaint' | 'isStandardLibraryDeclaration'
  >,
  node: ts.PropertyAccessExpression
): boolean => {
  const receiver = context.types.rawTypeAt(node.expression)
  const symbol = receiver.getSymbol()
  const declaration = symbol && context.identities.symbolDeclarationId(symbol, node.expression)
  const carrier = declaration ? context.hostProtocols.get(declaration)?.native : undefined
  const native = carrier === 'gea::embedded::ui::NodeHandle'
  const declaredMember = native && receiver.getProperty(node.name.text)
  const inheritedAbsent = native && !declaredMember && ordinaryObjectDataWriteIsAbsent(node.name.text, node, context)
  if (process.env['GEA_DEBUG_NATIVE_DOM_EXTENSION'] === node.name.text && !inheritedAbsent) {
    const file = node.getSourceFile()
    const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
    const reason = !native
      ? `carrier ${carrier ?? 'unresolved'}`
      : declaredMember
        ? 'declared member'
        : `inherited absence unproven (${explainIntrinsicProtocolFailure(context, 'Object', node, { names: [node.name.text] })})`
    console.error(`[NATIVE-DOM-EXTENSION] ${file.fileName}:${line} ${node.getText(file)}: ${reason}`)
  }
  return inheritedAbsent
}

export const nativeDomExtensionPrefixOf = (
  context: Pick<
    ProducerContext,
    | 'checker'
    | 'identities'
    | 'hostProtocols'
    | 'globalHostMutationTaint'
    | 'isStandardLibraryDeclaration'
    | 'sourcePrefixedPropertyKeyAt'
    | 'nativeSidecarWriterOwnerTypesOf'
  > & { readonly types: Pick<ProducerContext['types'], 'rawTypeAt'> },
  node: ts.ElementAccessExpression,
  requireReadReceipt = false
): string | null => {
  const receiver = context.types.rawTypeAt(node.expression)
  const rawArms = (receiver.isUnion() ? receiver.types : [receiver]).filter(
    (arm) => (arm.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) === 0
  )
  const isNativeOwner = (arm: ts.Type): boolean => {
    const symbol = arm.getSymbol()
    const declaration = symbol && context.identities.symbolDeclarationId(symbol, node.expression)
    return isDomSidecarNativeCarrier(declaration ? context.hostProtocols.get(declaration)?.native : undefined)
  }
  const rawOwners = rawArms.length !== 0 && rawArms.every(isNativeOwner)
  // An inferred cursor can retain its nullish initializer type while its
  // executed Set follows a native rebinding. Both cases still require the
  // same complete native owner proof, and an actually nullish base declines.
  const intent = intentOf(node).kind
  const erasedWriter =
    (rawArms.length === 0 || (receiver.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) &&
    (intent === 'set' || intent === 'delete')
  // Mixed reads require a separate receipt for every non-DOM arm. This
  // nomination lets those candidates reach that proof without admitting a Set.
  const mixedReader = requireReadReceipt && receiver.isUnion() && rawArms.some(isNativeOwner) && intent === 'get'
  if (!rawOwners && !erasedWriter && !mixedReader) return null
  const key = context.sourcePrefixedPropertyKeyAt?.(node.argumentExpression)
  if (!key) return null
  const arms = rawOwners || mixedReader ? rawArms : context.nativeSidecarWriterOwnerTypesOf?.(node)
  if (!arms?.length || (erasedWriter && !arms.every(isNativeOwner))) return null
  if (
    arms.some(
      (arm) =>
        context.checker.getIndexInfosOfType(arm).length > 0 ||
        context.checker
          .getPropertiesOfType(arm)
          .some((member) => member.name.startsWith(key.prefix) || (key.possiblyUndefined && member.name === 'undefined'))
    )
  )
    return null
  const prototype = intactIntrinsicPrototypeKeysType(context, 'Object', { prefix: key.prefix }, node)
  if (
    !prototype ||
    !objectPrototypePrefixIsAbsent(context.checker, prototype, key.prefix) ||
    (key.possiblyUndefined && !ordinaryObjectDataWriteIsAbsent('undefined', node, context))
  )
    return null
  return key.prefix
}

const namedDomSidecarOf = (context: ProducerContext, node: ts.PropertyAccessExpression, writing: boolean): boolean => {
  if (nativeDomExtensionWriteOf(context, node)) return true
  if (ts.isOptionalChain(node) || !ordinaryObjectDataWriteIsAbsent(node.name.text, node, context)) return false
  const receiver = context.types.typeAt(node.expression)
  let native = false
  const admits = (id: StructuralTypeId): boolean => {
    if (context.table.isOpen(id)) return false
    const shape = context.table.get(id).shape
    if (shape.kind === 'union') return shape.members.every(admits)
    if (shape.kind === 'primitive') return shape.primitive === 'null' || shape.primitive === 'undefined'
    if (shape.kind !== 'declared') return false
    const binding = context.hostProtocols.get(shape.declaration)
    if (!isDomSidecarNativeCarrier(binding?.native)) return false
    if (binding && context.hostScalarGetterResults?.has(`${binding.native ?? binding.protocol}.${node.name.text}`)) return false
    native = true
    return true
  }
  if (!admits(receiver) || !native) return false
  if (!writing) return true
  const origins = context.nativeSidecarWriterOwnerTypesOf?.(node)
  return (
    !!origins?.length &&
    origins.every((type) => {
      const symbol = type.getSymbol()
      const declaration = symbol && context.identities.symbolDeclarationId(symbol, node.expression)
      return (
        isDomSidecarNativeCarrier(declaration ? context.hostProtocols.get(declaration)?.native : undefined) &&
        !context.checker.getPropertyOfType(type, node.name.text) &&
        !context.checker.getIndexInfosOfType(type).length
      )
    })
  )
}

const mixedDomSidecarReceiver = (context: ProducerContext, receiver: StructuralTypeId): boolean => {
  if (context.table.isOpen(receiver)) return false
  const root = context.table.get(receiver).shape
  if (root.kind !== 'union') return false
  const seen = new Set<StructuralTypeId>()
  const hasNativeArm = (id: StructuralTypeId): boolean => {
    if (seen.has(id) || context.table.isOpen(id)) return false
    seen.add(id)
    const shape = context.table.get(id).shape
    if (shape.kind === 'union') return shape.members.some(hasNativeArm)
    return shape.kind === 'declared' && isDomSidecarNativeCarrier(context.hostProtocols.get(shape.declaration)?.native)
  }
  return root.members.some(hasNativeArm)
}

const inactiveSidecarReceiverProjection = (
  context: ProducerContext,
  held: StructuralTypeId,
  proven: StructuralTypeId,
  allocationTypes: ReadonlySet<StructuralTypeId> = new Set()
): StructuralTypeId | null => {
  const carrierOf = (id: StructuralTypeId): string | null => {
    if (context.table.isOpen(id) || !context.table.reusable(id)) return null
    const shape = context.table.get(id).shape
    if (shape.kind === 'primitive' && (shape.primitive === 'null' || shape.primitive === 'undefined')) return shape.primitive
    if (allocationTypes.has(id)) return id
    if (shape.kind !== 'declared') return null
    const native = context.hostProtocols.get(shape.declaration)?.native
    return native && isDomSidecarNativeCarrier(native) ? native : null
  }
  const collect = (id: StructuralTypeId, leaf: (id: StructuralTypeId) => boolean): boolean => {
    if (context.table.isOpen(id) || !context.table.reusable(id)) return false
    const shape = context.table.get(id).shape
    return shape.kind === 'union' ? shape.members.every((member) => collect(member, leaf)) : leaf(id)
  }
  const provenCarriers = new Set<string>()
  const mapped = collect(proven, (id) => {
    const carrier = carrierOf(id)
    if (carrier === null) return false
    provenCarriers.add(carrier)
    return true
  })
  if (!mapped) return null
  const retainedCarriers = new Set<string>()
  const select = (id: StructuralTypeId): StructuralTypeId | null => {
    if (context.table.isOpen(id) || !context.table.reusable(id)) return null
    const shape = context.table.get(id).shape
    if (shape.kind === 'union') {
      const members = shape.members.map(select).filter((member) => member !== null)
      if (members.length === 0) return null
      if (members.length === shape.members.length && members.every((member, index) => member === shape.members[index])) return id
      return members.length === 1 ? members[0]! : context.table.intern({ kind: 'union', members })
    }
    const carrier = carrierOf(id)
    if (carrier === null || !provenCarriers.has(carrier)) return null
    retainedCarriers.add(carrier)
    return id
  }
  const selected = select(held)
  return selected !== null && retainedCarriers.size === provenCarriers.size ? selected : null
}

const namedDomSidecarWriteReceiverProjection = (context: ProducerContext, node: ts.PropertyAccessExpression): StructuralTypeId | null => {
  const held = context.types.typeAt(node.expression)
  if (!mixedDomSidecarReceiver(context, held) || !ordinaryObjectDataWriteIsAbsent(node.name.text, node, context)) return null
  const owners = context.nativeSidecarWriterOwnerTypesOf?.(node, true)
  if (!owners?.length) return null
  for (const owner of owners) {
    if (owner.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) continue
    const symbol = owner.getSymbol()
    const declaration = symbol && context.identities.symbolDeclarationId(symbol, node.expression)
    const binding = declaration ? context.hostProtocols.get(declaration) : undefined
    if (
      !isDomSidecarNativeCarrier(binding?.native) ||
      (binding && context.hostScalarGetterResults?.has(`${binding.native ?? binding.protocol}.${node.name.text}`)) ||
      context.checker.getPropertyOfType(owner, node.name.text) ||
      context.checker.getIndexInfosOfType(owner).length
    )
      return null
  }
  const arms = [...new Set(owners.map((owner) => context.types.typeOf(owner)))]
  const proven = arms.length === 1 ? arms[0]! : context.table.intern({ kind: 'union', members: arms })
  // Narrow the live union to its proven owner arms. This path cannot
  // manufacture a native carrier for scalar or erased receiver storage.
  const selected = inactiveSidecarReceiverProjection(context, held, proven)
  return selected === held ? null : selected
}

const nativeDomExtensionReadOf = (context: ProducerContext, node: AccessNode): PropertyOperation['nativeDomExtensionRead'] => {
  if (ts.isOptionalChain(node) || intentOf(node).kind !== 'get') return undefined
  const exactKey = ts.isPropertyAccessExpression(node) ? node.name.text : undefined
  const decline = (reason: string): undefined => {
    if (exactKey && process.env['GEA_DEBUG_NATIVE_DOM_EXTENSION'] === exactKey) {
      const file = node.getSourceFile()
      const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
      console.error(`[NATIVE-DOM-EXTENSION] ${file.fileName}:${line} ${node.getText(file)}: ${reason}`)
    }
    return undefined
  }
  const prefix = ts.isPropertyAccessExpression(node)
    ? namedDomSidecarOf(context, node, false)
      ? (exactKey ?? null)
      : null
    : nativeDomExtensionPrefixOf(context, node, true)
  if (
    prefix === null &&
    (!exactKey ||
      !ordinaryObjectDataWriteIsAbsent(exactKey, node, context) ||
      !mixedDomSidecarReceiver(context, context.types.typeAt(node.expression)))
  )
    return decline('read receiver not admitted')
  const stores = context.nativeSidecarReadWritersOf?.(node)
  if (!stores) return decline('writer inventory open')
  const projected =
    prefix === null &&
    stores.writers.length === 0 &&
    stores.abruptWriters.length > 0 &&
    stores.absentReceiverTypes.length === 0 &&
    ts.isPropertyAccessExpression(node)
      ? context.nativeSidecarReadOwnerTypeOf?.(node)
      : undefined
  let receiverProjection =
    projected && inactiveSidecarReceiverProjection(context, context.types.typeAt(node.expression), context.types.typeOf(projected))
  if (prefix === null && !receiverProjection) return decline('read has no exact owner projection')
  const absentReceiverTypes = stores.absentReceiverTypes.map((type) => context.types.typeOf(type))
  const absentAllocationTypes = [...new Set(stores.absentAllocations?.map((node) => context.types.typeAt(node)))]
  if (stores.receiverTypes && absentAllocationTypes.length && absentReceiverTypes.length === 0) {
    const members = [...new Set([...stores.receiverTypes.map((type) => context.types.typeOf(type)), ...absentAllocationTypes])]
    const original = context.types.typeAt(node.expression)
    const proven = context.table.intern({ kind: 'union', members })
    const projected = inactiveSidecarReceiverProjection(context, original, proven, new Set(absentAllocationTypes))
    if (projected !== null && projected !== original) receiverProjection = projected
  }
  const writerTypes: StructuralTypeId[] = []
  const writers = []
  const abruptWriters = stores.abruptWriters.map((access) => operationId(context.identities.nodeIdOf(access), 'property', 0))
  let mixed = false
  for (const access of stores.writers) {
    const position = outermostErasureOf(access)
    const assignment = position.parent
    if (!ts.isBinaryExpression(assignment) || assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken || assignment.left !== position)
      return undefined
    const raw = context.types.rawTypeAt(assignment.right)
    const type = raw.isLiteral()
      ? context.types.typeOf(context.checker.getBaseTypeOfLiteralType(raw))
      : context.types.typeAt(assignment.right)
    const shape = context.table.get(type).shape
    const writerId = operationId(context.identities.nodeIdOf(access), 'property', 0)
    if (shape.kind === 'primitive' && ['any', 'unknown', 'never', 'void'].includes(shape.primitive)) {
      if (!context.nativeSidecarWriterNeverCompletes?.(assignment.right)) return decline(`writer payload has ${shape.primitive} carrier`)
      abruptWriters.push(writerId)
      continue
    }
    if (ts.isPropertyAccessExpression(access)) {
      if (
        exactKey !== access.name.text ||
        (!namedDomSidecarOf(context, access, true) && namedDomSidecarWriteReceiverProjection(context, access) === null)
      )
        return decline('writer receiver not admitted')
    } else if (exactKey !== undefined || nativeDomExtensionPrefixOf(context, access) !== prefix) return undefined
    mixed ||=
      (writerTypes.length > 0 && writerTypes[0] !== type) ||
      shape.kind === 'union' ||
      (shape.kind === 'primitive' && (shape.primitive === 'null' || shape.primitive === 'undefined'))
    writerTypes.push(type)
    writers.push(writerId)
  }
  if (!writerTypes.length) {
    if (exactKey === undefined || !abruptWriters.length) return undefined
    return {
      prefix: exactKey,
      exactKey,
      ...(receiverProjection ? { receiverProjection } : {}),
      payload: context.table.intern({ kind: 'primitive', primitive: 'undefined' }),
      writers,
      abruptWriters,
      ...(absentReceiverTypes.length ? { absentReceiverTypes } : {})
    }
  }
  if (prefix === null) return undefined
  const distinct = [...new Set(writerTypes)]
  const payload = distinct.length === 1 ? distinct[0]! : context.table.intern({ kind: 'union', members: distinct })
  return {
    prefix,
    ...(exactKey === undefined ? {} : { exactKey }),
    payload,
    writers,
    ...(absentReceiverTypes.length ? { absentReceiverTypes } : {}),
    ...(absentAllocationTypes.length ? { absentAllocationTypes } : {}),
    ...(receiverProjection ? { receiverProjection } : {}),
    ...(mixed ? { mixedWriterTypes: writerTypes } : {}),
    ...(abruptWriters.length ? { abruptWriters } : {})
  }
}

const reflectedStringTypeOf = (context: ProducerContext, optional: boolean): StructuralTypeId => {
  const string = context.table.intern({ kind: 'primitive', primitive: 'string' })
  return optional
    ? context.table.intern({ kind: 'union', members: [string, context.table.intern({ kind: 'primitive', primitive: 'undefined' })] })
    : string
}

const nativeCallbackComputedReadOf = (context: ProducerContext, node: AccessNode) => {
  if (
    !ts.isElementAccessExpression(node) ||
    ts.isOptionalChain(node) ||
    intentOf(node).kind !== 'get' ||
    literalMemberNameOf(node) !== null ||
    !context.nativeCallbackComputedReadKindOf
  )
    return null
  const receiver = context.types.typeAt(node.expression)
  const shape = context.table.get(receiver).shape
  if (shape.kind !== 'declared' || !context.hostProtocols.has(shape.declaration)) return null
  const keys = context.computedKeyTextsOf?.(node.argumentExpression)
  if (!keys?.length) return null
  const arms: NonNullable<PropertyOperation['nativeCallbackComputedKeys']>[number][] = []
  const types = new Set<StructuralTypeId>()
  for (const key of keys) {
    const kind = context.nativeCallbackComputedReadKindOf(node, key)
    if (kind === null) return null
    arms.push({ key, kind: typeof kind === 'string' ? kind : 'array' })
    if (kind === 'absent') {
      types.add(context.table.intern({ kind: 'primitive', primitive: 'undefined' }))
    } else if (kind === 'scalar') {
      const offered = declaredHostGetterResultOf(context, receiver, key)
      if (!offered || offered.length !== 1) return null
      types.add(offered[0]!)
    } else {
      types.add(context.types.typeOf(kind))
    }
  }
  const [first, ...others] = types
  return first === undefined
    ? null
    : {
        arms,
        type: others.length ? context.table.intern({ kind: 'union', members: [first, ...others] }) : first
      }
}

const ordinaryNamedGetOf = (context: ProducerContext, node: AccessNode) =>
  ts.isPropertyAccessExpression(node) && intentOf(node).kind === 'get' && enclosingCallIfCallee(node) === null
    ? context.types.ordinaryNamedDataReadAt?.(node)
    : null

export const propertyExpressionValueTypeAt = (context: ProducerContext, node: AccessNode): StructuralTypeId => {
  const computed = nativeCallbackComputedReadOf(context, node)
  if (computed) return computed.type
  const reflected =
    ts.isPropertyAccessExpression(node) && intentOf(node).kind === 'get' ? context.nativeReflectedStringReadOf?.(node) : null
  if (reflected) return reflectedStringTypeOf(context, reflected.optional)
  const nativeDomExtensionRead = nativeDomExtensionReadOf(context, node)
  const baseline = observablyAbsentElementTypeOf(
    context,
    node,
    ordinaryNamedGetOf(context, node)?.type ??
      propertyValueTypeAt(context, node, nativeDomExtensionRead, projectedNamedReadOf(context, node))
  )
  const valueType = originalDataReadOf(context, node, baseline)?.type ?? baseline
  return publishesShortCircuit(node, context) && !isAlwaysPresentHostExpression(node.expression, context)
    ? chainValueTypeOf(context, node)
    : valueType
}

/** An inferred immutable binding gets the physical result of its initializer.
 * The library's broad Function type would otherwise box a constructor handle
 * between a proven Get and its identity comparison. */
export const inferredPropertyLocalTypeAt = (
  context: ProducerContext,
  node: ts.Identifier | ts.VariableDeclaration
): StructuralTypeId | null => {
  const known = ts.isVariableDeclaration(node) ? node : context.checker.getSymbolAtLocation(node)?.valueDeclaration
  if (!known || !ts.isVariableDeclaration(known) || !known.initializer) return null
  // Asserting a finite key set on a typed string dictionary leaves its
  // storage unchanged. Keep one dictionary for the const and its reads
  // when every asserted field accepts the entry and preserves its carrier.
  if (
    (ts.isAsExpression(known.initializer) || ts.isTypeAssertionExpression(known.initializer)) &&
    known.type === undefined &&
    ts.isIdentifier(known.name) &&
    ts.isVariableDeclarationList(known.parent) &&
    (known.parent.flags & ts.NodeFlags.Const) !== 0 &&
    ts.getJSDocType(known) === undefined
  ) {
    const source = known.initializer.expression
    const from = context.checker.getTypeAtLocation(source)
    const entry = from.getStringIndexType()
    if (
      entry &&
      !(entry.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) &&
      !from.getProperties().length &&
      !from.getCallSignatures().length &&
      !from.getConstructSignatures().length
    ) {
      const asserted = context.checker.getTypeAtLocation(known.initializer)
      const fields = asserted.getProperties()
      if (
        asserted.flags & ts.TypeFlags.Object &&
        !asserted.getStringIndexType() &&
        !asserted.getNumberIndexType() &&
        !asserted.getCallSignatures().length &&
        !asserted.getConstructSignatures().length &&
        fields.length &&
        fields.every((field) => {
          if (field.flags & ts.SymbolFlags.Optional || field.name.startsWith('__@')) return false
          const value = context.checker.getTypeOfSymbolAtLocation(field, known)
          if (entry === value) return true
          if (value.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return false
          if (!context.checker.isTypeAssignableTo(entry, value)) return false
          if (context.checker.isTypeAssignableTo(value, entry)) return true
          // A buffer parameter can widen while retaining the exact typed
          // array constructor. Preserve the actual backing store.
          const held = context.table.get(context.types.typeOf(entry)).shape
          const read = context.table.get(context.types.typeOf(value)).shape
          return (
            held.kind === 'declared' &&
            read.kind === 'declared' &&
            held.declaration === read.declaration &&
            context.typedArrayElements.has(held.declaration)
          )
        })
      )
        return context.types.typeAt(source)
    }
  }
  if (
    ts.isPropertyAccessExpression(known.initializer) &&
    known.initializer.name.text === 'constructor' &&
    !ts.isOptionalChain(known.initializer) &&
    known.type === undefined &&
    ts.isVariableDeclarationList(known.parent) &&
    (known.parent.flags & ts.NodeFlags.Const) !== 0 &&
    ts.getJSDocType(known) === undefined
  )
    return typedArrayConstructorRead(context, known.initializer)
  return nativeSidecarLogicalLocalTypeAt(context, node)
}

/** Reuse the certified descriptor result for an inferred local with one writer. */
const nativeSidecarLogicalLocalTypeAt = (
  context: ProducerContext,
  node: ts.Identifier | ts.VariableDeclaration
): StructuralTypeId | null => {
  const known = ts.isVariableDeclaration(node) ? node : context.checker.getSymbolAtLocation(node)?.valueDeclaration
  if (!known || !ts.isVariableDeclaration(known) || (known.flags & ts.NodeFlags.JavaScriptFile) === 0 || !known.initializer) return null
  const merge = unwrapErasedExpression(known.initializer)
  if (
    !ts.isBinaryExpression(merge) ||
    (merge.operatorToken.kind !== ts.SyntaxKind.BarBarToken && merge.operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken) ||
    unwrapErasedExpression(merge.right).kind !== ts.SyntaxKind.NullKeyword
  )
    return null
  const left = unwrapErasedExpression(merge.left)
  if (
    (!ts.isElementAccessExpression(left) && !ts.isPropertyAccessExpression(left)) ||
    ts.isOptionalChain(left) ||
    context.singleAssignmentLocalOf?.(node) !== known
  )
    return null
  const receipt = nativeDomExtensionReadOf(context, left)
  if (!receipt || !receipt.writers.length || !isRecordOrNullish(context, receipt.payload)) return null
  const leftType = propertyValueTypeAt(context, left, receipt)
  return logicalMergeTypeOf(
    context,
    merge.operatorToken.kind === ts.SyntaxKind.BarBarToken ? '||' : '??',
    merge,
    leftType,
    context.types.typeAt(merge.right)
  )
}

const buildOperations = (
  candidate: CensusCandidate,
  node: AccessNode,
  intent: Exclude<PropertyIntent, { kind: 'blocked-logical-assignment' }>,
  key: Extract<KeyResolution, { kind: 'key' }>,
  receiverSource: OperandSource,
  context: ProducerContext,
  resolvedBinding: DeclarationId | null,
  resolvedGlobalBinding: boolean,
  nativeView: StructuralTypeId | null = null,
  resolvedBindingsByKey: readonly NamespaceKeyedBinding[] | null = null
): { readonly operations: PropertyOperation[]; readonly edges: SemanticEdge[] } => {
  // A property access that is itself an invocation's callee reads its value
  // type off that call's own resolved signature rather than off the property
  // in isolation -- see `calleeAwareTypeAt`'s own comment for why that is
  // exact, not an approximation, for this one occurrence of the access.
  const domExtensionPrefix =
    (intent.kind === 'set' || intent.kind === 'delete') && ts.isElementAccessExpression(node)
      ? nativeDomExtensionPrefixOf(context, node)
      : null
  // The key/prototype receipt already proves that this is a native [[Set]].
  // Keep the exact point owners on its operand even when an aliased source
  // binding is stored in a wider carrier. Nullish receivers still throw.
  const sidecarWriteOwners = domExtensionPrefix === null ? null : context.nativeSidecarWriterOwnerTypesOf?.(node, true)
  const sidecarWriteArms = sidecarWriteOwners ? [...new Set(sidecarWriteOwners.map((type) => context.types.typeOf(type)))] : []
  const sidecarWriteReceiver =
    sidecarWriteArms.length > 1
      ? context.table.intern({ kind: 'union', members: sidecarWriteArms })
      : (sidecarWriteArms[0] ??
        (intent.kind === 'set' && ts.isPropertyAccessExpression(node) ? namedDomSidecarWriteReceiverProjection(context, node) : null) ??
        undefined)
  const nativeDomExtensionRead = nativeDomExtensionReadOf(context, node)
  const mixedScalarRead = projectedNamedReadOf(context, node)
  const ordinaryDataRead = ordinaryNamedGetOf(context, node)
  const ordinaryDataWriteReceiver =
    ts.isPropertyAccessExpression(node) && intent.kind === 'set' ? (context.types.ordinaryNamedDataWriteAt?.(node) ?? null) : null
  const reflectedStringReadProof =
    ts.isPropertyAccessExpression(node) && intent.kind === 'get' ? context.nativeReflectedStringReadOf?.(node) : null
  const nativeReflectedStringRead = reflectedStringReadProof
    ? { property: reflectedStringReadProof.property, optional: reflectedStringReadProof.optional }
    : null
  const nativeHostNumericIndexRead =
    ts.isElementAccessExpression(node) && intent.kind === 'get' && context.nativeHostNumericIndexReadAt?.(node) === true
  const nativeUnchangedHostMethod =
    ts.isPropertyAccessExpression(node) &&
    intent.kind === 'get' &&
    ts.isCallExpression(outermostErasureOf(node).parent) &&
    (context.types.rawTypeAt(node.expression).isUnion() ||
      context.table.get(context.types.typeAt(node.expression)).shape.kind === 'union') &&
    context.nativeUnchangedMethodReadOf?.(node) === true
  const nativeConditionalHostMethod =
    !nativeUnchangedHostMethod &&
    ts.isPropertyAccessExpression(node) &&
    intent.kind === 'get' &&
    context.nativeConditionalMethodReadOf?.(node) === true
  const nativeCallbackComputedRead = nativeCallbackComputedReadOf(context, node)
  const baselineValueType = nativeCallbackComputedRead
    ? nativeCallbackComputedRead.type
    : nativeReflectedStringRead
      ? reflectedStringTypeOf(context, nativeReflectedStringRead.optional)
      : observablyAbsentElementTypeOf(
          context,
          node,
          ordinaryDataRead?.type ?? propertyValueTypeAt(context, node, nativeDomExtensionRead, mixedScalarRead)
        )
  const originalDataRead = originalDataReadOf(context, node, baselineValueType)
  const valueType = originalDataRead?.type ?? baselineValueType
  // `a?.b` is typed `T | undefined` by the checker, and both halves are needed:
  // the whole expression really is that union, while the `[[Get]]` inside it
  // produces a `T` and never an `undefined` -- it does not run at all on the
  // branch where the receiver was absent. `getNonNullableType` is the language's
  // own answer to which type that is, asked rather than reconstructed.
  const shortCircuits = publishesShortCircuit(node, context)
  const shortCircuitAlwaysPresent = shortCircuits && isAlwaysPresentHostExpression(node.expression, context)
  // A computed key's proven finite name set (`PropertyOperation.provenKeyTexts`'s
  // own comment has the full contract). Asked only for a genuinely computed
  // element access -- a static key already carries its text as the key
  // operand's own constant, and `key.computed` is false for every
  // property-access spelling -- and published as nothing at all when the hook
  // is absent or refuses, which is the fail-closed default this producer must
  // never weaken.
  const provenKeyTexts: readonly string[] | undefined =
    key.computed && ts.isElementAccessExpression(node) ? (context.computedKeyTextsOf?.(node.argumentExpression) ?? undefined) : undefined
  const exactComputedPrototypeMethods =
    intent.kind === 'get' && provenKeyTexts?.length && ts.isElementAccessExpression(node)
      ? (context.exactComputedPrototypeMethodsOf?.(node, provenKeyTexts) ?? null)
      : null
  const guardExpression = optionalChainGuardOf(node, context)
  const guardSource = guardExpression === null ? null : sourceForValue(context, guardExpression)
  const presentValueType = shortCircuits ? presentValueTypeOf(node, key, valueType, context) : valueType
  // What the *expression* evaluates to is the checker's own type for it, never
  // the callee-aware one. The two part company at exactly one place: an access
  // that is a call's callee, where `calleeAwareTypeAt` deliberately answers
  // with the method's own signature -- correct for the `[[Get]]`'s value, and
  // wrong for a result that must also carry the `undefined` the operator
  // produces on the other branch. Publishing the callee-aware type here made
  // the merge try to store `undefined` into a function carrier.
  //
  // And the `undefined` is the OPERATOR's, so it is stated here rather than
  // taken on trust from the checker's type for the node. ECMA-262 13.3.9.1
  // evaluates an optional chain to `undefined` whenever the base is nullish,
  // which is unconditional -- but the checker drops that arm from the
  // expression's type whenever it believes the receiver cannot be nullish, and
  // an `as` assertion is enough to make it believe that. The case:
  // `(str as Escaped).callbacks as Callback[]` gives `callbacks` a non-nullable type, so
  // `callbacks?.length` is typed plain `number` while the cell the value came
  // from is still an optional this compiler placed from the initializer's own
  // type. `publishesShortCircuit` is syntactic and builds both arms either
  // way, so the merge then had to store `undefined` into a `scalar(number)`
  // and refused.
  //
  // Widening rather than dropping the arm, deliberately: the other repair is
  // to believe the non-nullish claim and emit the access unguarded, which
  // trades a compile error for an unchecked read of an absent optional on a
  // path the program may take on every call.
  const expressionValueType = shortCircuits && !shortCircuitAlwaysPresent ? chainValueTypeOf(context, node) : context.types.typeAt(node)
  // Only a link carrying ?. proves its own receiver present. A plain suffix
  // such as a?.b.c is gated on a, and must still throw when b itself is absent.
  // Its cited present value removes only the chain's synthetic undefined;
  // any absence belonging to the property remains in that value's carrier.
  // A non-null assertion erases; it must not license a presence conversion
  // before the property read can perform its runtime nullish check.
  let receiverExpression: ts.Expression = node.expression
  let receiverWasAsserted = false
  while (
    ts.isNonNullExpression(receiverExpression) ||
    ts.isParenthesizedExpression(receiverExpression) ||
    ts.isAsExpression(receiverExpression) ||
    ts.isTypeAssertionExpression(receiverExpression)
  ) {
    // In JavaScript, `/** @type {T} */ (value)` is represented as a
    // ParenthesizedExpression carrying a JSDoc type tag, not as an
    // AsExpression. It is nevertheless the same explicit runtime assertion:
    // when the wrapped value is `any`/`unknown`, this property read must use
    // the asserted receiver type so lowering emits the checked unbox before
    // native member lookup. Missing this case left the result type narrowed
    // (the checker sees `T.clone`) while the receiver stayed dynamic, yielding
    // a boxed `getProperty("clone")` on a class whose methods live on its
    // prototype.
    const jsDocTypeAssertion = ts.isParenthesizedExpression(receiverExpression) && ts.getJSDocTypeTag(receiverExpression) !== undefined
    receiverWasAsserted ||= ts.isAsExpression(receiverExpression) || ts.isTypeAssertionExpression(receiverExpression) || jsDocTypeAssertion
    receiverExpression = receiverExpression.expression
  }
  // A type assertion does not inspect or replace the receiver at runtime.
  // Preserve a statically known union so its property read dispatches on the
  // actual arm. Loading the asserted arm unconditionally turns a harmless
  // missing property on a string into an invalid native record dereference.
  // A genuinely unknown receiver still needs the assertion's checked unbox.
  // A union only the census built -- a `Document` parameter whose callers
  // hand a Map, a Document and an `any` alike, which the checker narrows to
  // one `Map` under `instanceof Map` -- is not a union the program states:
  // every arm is the asserted object, boxed or viewed. It enters the asserted type through
  // each arm's checked conversion (`lower-property.ts`), not a per-arm member
  // read that would look `entries` up on a native Map's own properties.
  let receiverIsAssertedCensusUnion = false
  // Marked `asserted` so the receiver view (`conversion/operand-view.ts`) is
  // the asserted carrier: the operand still cites the unwrapped box, and a
  // member read off the box itself looked `join` up as a detached function
  // -- `(value as string[]).join(',')` then called it with no receiver.
  let receiverIsAssertedDynamic = false
  let receiverIsAssertedClassArm = false
  if (receiverWasAsserted) {
    const physicalReceiverShape = context.table.get(context.types.typeAt(receiverExpression)).shape
    if (
      physicalReceiverShape.kind === 'primitive' &&
      (physicalReceiverShape.primitive === 'any' || physicalReceiverShape.primitive === 'unknown')
    ) {
      receiverExpression = node.expression
      receiverIsAssertedDynamic = assertsType(node.expression, context.checker) && assertsTaggedCarrier(context.checker, node.expression)
    } else if (
      physicalReceiverShape.kind === 'union' &&
      !context.checker.getTypeAtLocation(receiverExpression).isUnion() &&
      assertsNativeCollection(context.checker, node.expression)
    ) {
      receiverExpression = node.expression
      receiverIsAssertedCensusUnion = true
    } else if (assertsDescendantClassOfUnionArm(context.checker, node, receiverExpression)) {
      receiverExpression = node.expression
      receiverIsAssertedClassArm = true
    }
  }
  const guardsReceiver = node.questionDotToken !== undefined
  const originalReceiverType =
    resolvedGlobalBinding && intent.kind === 'set'
      ? intrinsicGlobalThisType(context)
      : guardsReceiver
        ? guardedReceiverTypeOf(context, receiverExpression)
        : (nativeDomExtensionRead?.receiverProjection ??
          sidecarWriteReceiver ??
          ordinaryDataWriteReceiver ??
          ordinaryDataRead?.receiverProjection ??
          (ts.isIdentifier(receiverExpression) ? inferredPropertyLocalTypeAt(context, receiverExpression) : null) ??
          context.types.typeAt(receiverExpression))
  const reflectedReceiverType = (() => {
    if (!reflectedStringReadProof?.excludedReceiverTypes?.length) return null
    const excluded = new Set(reflectedStringReadProof.excludedReceiverTypes.map((type) => context.types.typeOf(type)))
    const project = (id: StructuralTypeId): StructuralTypeId | null => {
      const shape = context.table.get(id).shape
      if (shape.kind === 'union') {
        const members = shape.members.map(project).filter((part) => part !== null)
        if (members.length === 0) return null
        if (members.length === 1) return members[0]!
        return members.every((part, index) => part === shape.members[index]) && members.length === shape.members.length
          ? id
          : context.table.intern({ kind: 'union', members })
      }
      if (!excluded.has(id) || shape.kind !== 'declared') return id
      const host = context.hostProtocols.get(shape.declaration)
      return host && host.native !== reflectedStringReadProof.property.native ? null : id
    }
    const projected = project(originalReceiverType)
    return projected === originalReceiverType ? null : projected
  })()
  const nonNullObjectGuard =
    ts.isPropertyAccessExpression(node) &&
    intent.kind === 'get' &&
    context.table.reusable(originalReceiverType) &&
    !context.table.isOpen(originalReceiverType) &&
    context.table.get(originalReceiverType).shape.kind === 'union' &&
    context.hasNonNullObjectReceiverGuardAt?.(node) === true
  const guardedObjectReceiverType = (() => {
    if (!nonNullObjectGuard || reflectedReceiverType !== null) return null
    let records = 0
    let unsupported = false
    const project = (id: StructuralTypeId): StructuralTypeId | null => {
      if (!context.table.reusable(id) || context.table.isOpen(id)) {
        unsupported = true
        return id
      }
      const shape = context.table.get(id).shape
      if (shape.kind === 'union') {
        const members = shape.members.map(project).filter((member) => member !== null)
        if (members.length === 0) return null
        if (members.length === 1) return members[0]!
        return members.length === shape.members.length && members.every((member, index) => member === shape.members[index])
          ? id
          : context.table.intern({ kind: 'union', members })
      }
      if (
        shape.kind === 'literal' ||
        (shape.kind === 'primitive' && ['string', 'number', 'boolean', 'bigint', 'symbol'].includes(shape.primitive))
      )
        return null
      if (shape.kind === 'object' || shape.kind === 'object-anchor' || shape.kind === 'array') records++
      else if (shape.kind !== 'primitive' || (shape.primitive !== 'null' && shape.primitive !== 'undefined')) unsupported = true
      return id
    }
    // Narrow this evaluated receiver, never the binding's wider storage.
    // Retain every original record as well as the existing nullish behavior.
    const projected = project(originalReceiverType)
    return records > 0 && !unsupported && projected !== originalReceiverType ? projected : null
  })()
  // A direct call, data field or indexed element access has the same receiver
  // contract as reading the constructed value into a typed temporary first.
  // Keep the Get's full storage bound. Only the evaluated receiver enters
  // the existing checked native selection. A stated union, assertion,
  // detached method or attributed alias write remains arm-wise.
  const mutableConstructedReceiver = (() => {
    if (
      receiverWasAsserted ||
      guardsReceiver ||
      !ts.isPropertyAccessExpression(receiverExpression) ||
      context.table.get(originalReceiverType).shape.kind !== 'union' ||
      (intent.kind !== 'get' && intent.kind !== 'set')
    )
      return null
    const project = (indexed: boolean) => context.types.mutableConstructedReceiverAt?.(receiverExpression, originalReceiverType, indexed)
    if (ts.isPropertyAccessExpression(node)) {
      const field = context.checker.getSymbolAtLocation(node.name)
      if (field?.valueDeclaration && ts.isPropertyDeclaration(field.valueDeclaration)) return project(false)
      return intent.kind === 'get' && enclosingCallIfCallee(node) !== null && ((field?.flags ?? 0) & ts.SymbolFlags.Method) !== 0
        ? project(false)
        : null
    }
    const key = context.checker.getTypeAtLocation(node.argumentExpression)
    if (key.flags & ts.TypeFlags.NumberLike) return project(true)
    // A computed key must name a declared data field in every alternative.
    const receiver = context.checker.getTypeAtLocation(receiverExpression)
    const keys = key.isUnion() ? key.types : [key]
    for (const arm of keys) {
      if (!arm.isStringLiteral()) return null
      const field = context.checker.getPropertyOfType(receiver, arm.value)
      if (!field?.valueDeclaration || !ts.isPropertyDeclaration(field.valueDeclaration)) return null
    }
    return keys.length ? project(false) : null
  })()
  const receiverType = reflectedReceiverType ?? guardedObjectReceiverType ?? mutableConstructedReceiver ?? originalReceiverType
  const receiverShape = context.table.get(receiverType).shape
  const exactAbsentMemberArms =
    ts.isPropertyAccessExpression(node) && intent.kind === 'get' && receiverShape.kind === 'union'
      ? (() => {
          const unionLeaves = (type: StructuralTypeId, seen: Set<StructuralTypeId>): readonly StructuralTypeId[] => {
            if (seen.has(type)) return []
            seen.add(type)
            const shape = context.table.get(type).shape
            return shape.kind === 'union' ? shape.members.flatMap((member) => unionLeaves(member, seen)) : [type]
          }
          const arms = new Set(unionLeaves(receiverType, new Set()))
          const yieldsUndefined = unionLeaves(valueType, new Set()).some((type) => {
            const shape = context.table.get(type).shape
            return shape.kind === 'primitive' && shape.primitive === 'undefined'
          })
          const resultShape = context.table.get(valueType).shape
          // A genuinely dynamic present slot can still return undefined on
          // a primitive receiver. The wrapper's own absence proof is exact
          // and independent of the present allocation's field type.
          const carriesDynamicUndefined = resultShape.kind === 'primitive' && resultShape.primitive === 'any'
          const mayHaveMember = new Set(mixedScalarRead?.ordinaryPresentOrOpenArms.map((arm) => context.types.typeOf(arm)))
          const absent = new Set([
            ...(ordinaryDataRead?.absent ?? []),
            ...(context.absentNativeChoiceMemberArmsAt?.(node) ?? []).map((arm) => context.types.typeOf(arm)),
            ...(mixedScalarRead?.ordinaryAbsentArms ?? []).map((arm) => context.types.typeOf(arm)).filter((arm) => !mayHaveMember.has(arm))
          ])
          for (const arm of yieldsUndefined || carriesDynamicUndefined ? arms : []) {
            if (primitivePropertyIsAbsent(receiverExpression, arm, node.name.text, context)) absent.add(arm)
          }
          return [...absent].filter((arm) => arms.has(arm))
        })()
      : undefined
  const canThrow = !guardsReceiver && !excludesNullish(context.types.rawTypeAt(receiverExpression))
  if (ts.isPropertyAccessExpression(node) && process.env['GEA_DEBUG_SEALED_ROOT']?.split('|').includes(node.name.text)) {
    const file = node.getSourceFile()
    const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
    const parent = outermostErasureOf(node).parent
    const value =
      (intent.kind === 'set' || intent.kind === 'logical-set') && ts.isBinaryExpression(parent)
        ? context.table.get(context.types.typeAt(parent.right)).shape
        : undefined
    console.error(
      `[HOST-OP] ${file.fileName}:${line} ${intent.kind} ${node.getText().replace(/\s+/g, ' ')}: ` +
        JSON.stringify({
          receiver: receiverShape,
          value,
          result: context.table.get(valueType).shape,
          nativeUnchangedHostMethod,
          exactAbsentMemberArms
        })
    )
  }
  const completion = canThrow ? throwingCompletion : normalCompletion
  const booleanResultType = context.table.intern({ kind: 'primitive', primitive: 'boolean' })
  const reads: EffectBehavior = { ...pureEffects, readsMutableState: true }
  const writes: EffectBehavior = { ...pureEffects, writesMutableState: true }
  const runtime: OperandEvaluation = { kind: 'runtime' }
  const provenance: OperandEvaluation = { kind: 'provenance' }

  /**
   * The value a `[[Set]]` at this site stores.
   *
   * It is the result of the computation at the assignment or update node --
   * `x` for `o.p = x`, the sum for `o.p += x`, the incremented number for
   * `o.p++`. Citing that one operation is what keeps "the value written" from
   * having two answers: this producer never re-derives it from the right-hand
   * side, which for a compound assignment would be the wrong value entirely.
   */
  const storedValue = (): OperandSource | null => {
    // Read through erasure for the same reason `intentOf` does, and it must be
    // the SAME reading: the intent decides that a store happens and this
    // decides which value it stores, so a disagreement between them would
    // publish a `[[Set]]` citing a computation at a node that has none.
    const parent = outermostErasureOf(node).parent
    const assignment = ts.isBinaryExpression(parent) || ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent)
    if (!assignment) return null
    // A logical assignment is the one shape where the computation's result is
    // NOT what gets stored: that result is the merge of both branches, and
    // storing it would write the property's own old value back over itself on
    // the branch where the language performs no store at all -- observable
    // through a setter, and a spurious mutation regardless. What it stores is
    // the right-hand side, which is exactly what this `[[Set]]` is gated on
    // having evaluated.
    if (intent.kind === 'logical-set' && ts.isBinaryExpression(parent)) return sourceForValue(context, parent.right)
    return { kind: 'result', result: semanticResultId(operationId(context.identities.nodeIdOf(parent), 'computation', 0), 'value') }
  }

  const storedValueType = (): StructuralTypeId => {
    if (!inferredAbsenceOnlyProperty(context, node, valueType)) return valueType
    const assignment = outermostErasureOf(node).parent
    if (!ts.isBinaryExpression(assignment) || assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return valueType
    const evaluated = plainAssignmentValueTypeAt(context, assignment.right)
    // Enter the value the plain assignment computed. The selected native
    // descriptor independently certifies that it can store that value.
    return isClosedPropertyValue(context, evaluated) && !isAbsenceOnly(context, evaluated) ? evaluated : valueType
  }

  // See `SemanticOperand.unsharedFreshTable`: only a plain `=` whose
  // right-hand side is the local itself.
  const unsharedFreshTableStore = (): boolean => {
    const parent = outermostErasureOf(node).parent
    return (
      ts.isBinaryExpression(parent) && parent.left === outermostErasureOf(node) && isUnsharedFreshTableStore(context.checker, parent.right)
    )
  }

  const makeOperation = (
    internalMethod: PropertyOperation['internalMethod'],
    receiverEvaluation: OperandEvaluation,
    keyEvaluation: OperandEvaluation,
    effects: EffectBehavior
  ): PropertyOperation => {
    const id = mintOperationId(context.ordinals, candidate.id, 'property')
    // A local, so each kind test narrows the reads that follow it.
    const keySource = key.source
    // A fresh array cannot have an own method override before this Get. Check
    // the exact inherited member too, since its declared signature alone says
    // nothing about replacement or deletion on Array.prototype.
    const stockArrayMethodDeclarations =
      !shortCircuits &&
      intent.kind === 'get' &&
      keySource.kind === 'constant' &&
      keySource.literal === 'string' &&
      ((ts.isArrayLiteralExpression(node.expression) &&
        ts.isCallExpression(node.parent) &&
        node.parent.questionDotToken !== undefined &&
        node.parent.expression === node) ||
        (keySource.text === 'forEach' &&
          !(ts.isCallExpression(node.parent) && node.parent.expression === node) &&
          (ts.isArrayLiteralExpression(node.expression) ||
            (ts.isCallExpression(node.expression) && context.types.returnsArrayLiteralAt(node.expression))))) &&
      intactIntrinsicPrototypeKeysType(context, 'Array', { names: [keySource.text] }, node)?.getProperty(keySource.text)?.declarations
    const stockArrayMethodPresent =
      stockArrayMethodDeclarations &&
      stockArrayMethodDeclarations.length > 0 &&
      stockArrayMethodDeclarations.every(
        (declaration) => ts.isMethodSignature(declaration) && context.isStandardLibraryDeclaration?.(declaration) === true
      )
    const stored = internalMethod === 'set' ? storedValue() : null
    const hostMethod = internalMethod === 'get' && !nativeReflectedStringRead ? context.hostMethodOf?.(node) : null
    const hostReadType = internalMethod === 'get' && !nativeReflectedStringRead ? hostReadTypeOf(context, node) : null
    const intrinsicValue =
      internalMethod === 'get' &&
      !key.computed &&
      keySource.kind === 'constant' &&
      keySource.text === 'prototype' &&
      isGlobalFunctionConstructor(context.checker, node.expression, context.checker.getTypeAtLocation(node.expression))
        ? 'function-prototype'
        : null
    // A computed key whose proven name set is one text is that key exactly.
    const callableBuiltinDataWrite =
      internalMethod === 'set' && keySource.kind === 'constant' && keySource.literal === 'string'
        ? ordinaryCallableBuiltinDataWriteOf(keySource.text, node, context)
        : internalMethod === 'set' && provenKeyTexts?.length === 1
          ? ordinaryCallableBuiltinDataWriteOf(provenKeyTexts[0]!, node, context)
          : null
    const readonlyCallableSet =
      internalMethod === 'set' ? nativeCallableReadonlySetSourceOf(context, node, receiverSource, keySource) : null
    const sealedOrdinaryRead =
      internalMethod === 'get' &&
      ts.isPropertyAccessExpression(node) &&
      (ordinaryDataRead ||
        exactAbsentMemberArms?.some((arm) => context.table.get(arm).shape.kind === 'array') ||
        (isSameNamedDataInitializer(node) && (receiverShape.kind === 'union' || hasCallableSlotLayout(context, valueType))) ||
        (nonNullObjectGuard && (receiverShape.kind === 'union' || guardedObjectReceiverType !== null)))
        ? node
        : undefined
    const sealedOrdinaryWrite =
      internalMethod === 'set' &&
      ts.isPropertyAccessExpression(node) &&
      (ordinaryDataWriteReceiver !== null ||
        linkedNamedPropertyStoreOf(node) !== null ||
        context.hasSiblingNullStoreSnapshotAt?.(node) ||
        (ts.isIdentifier(node.expression) &&
          (context.checker.getTypeAtLocation(node.expression).flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0))
        ? node
        : undefined
    const nativeOwnSlot =
      originalDataRead?.slot ??
      ((internalMethod === 'get' || internalMethod === 'set') && keySource.kind === 'constant' && keySource.literal === 'string'
        ? nativeOwnSlotOf(context, node.expression, keySource.text, sealedOrdinaryWrite ?? sealedOrdinaryRead)
        : null)
    const nativePairedStore =
      internalMethod === 'set' && key.source.kind === 'constant' && key.source.literal === 'string'
        ? nativePairedStoreOf(context, node, key.source.text)
        : null
    const ordinaryDirectBindTarget =
      internalMethod === 'get' && ts.isPropertyAccessExpression(node) && node.name.text === 'bind'
        ? context.ordinaryDirectBindTargetOf?.(node)
        : null
    const erasedLookup = outermostErasureOf(node)
    const observer = erasedLookup.parent
    const ordinaryLiteralCallableMember =
      internalMethod === 'get' &&
      observer &&
      (ts.isPropertyAccessExpression(observer) || ts.isElementAccessExpression(observer)) &&
      observer.expression === erasedLookup
        ? context.ordinaryLiteralCallableMemberOf?.(node)
        : null
    const freshLiteralCallableWriteOwner =
      internalMethod === 'set' && keySource.kind === 'constant' && keySource.literal === 'string'
        ? context.freshLiteralCallableWriteOwnerOf?.(node)
        : null
    if (
      process.env.GEA_DEBUG_NATIVE_CALLABLE_MEMBER !== undefined &&
      keySource.kind === 'constant' &&
      keySource.text === process.env.GEA_DEBUG_NATIVE_CALLABLE_MEMBER
    )
      process.stderr.write(
        `[NATIVE-CALLABLE-MEMBER] ${context.identities.nodeIdOf(node)} ${internalMethod} published ${ordinaryLiteralCallableMember ? context.identities.functionIdOf(ordinaryLiteralCallableMember) : 'none'}\n`
      )
    // A guard reading a finite key domain needs the same per-key proof as
    // the copy it controls. Authenticate each read at its own source site.
    const computedRead = internalMethod === 'get' && ts.isElementAccessExpression(node) ? node : undefined
    const nativeOwnSlots =
      (internalMethod === 'get' || internalMethod === 'set') && nativeOwnSlot === null && provenKeyTexts?.length
        ? provenKeyTexts.map((text) => nativeOwnSlotOf(context, node.expression, text, computedRead))
        : []
    const sameKeyCopySource = (() => {
      if (internalMethod !== 'set' || !ts.isElementAccessExpression(node)) return null
      const rhs = sameKeyComputedStoreDonorOf(context.checker, node)
      if (rhs === null) return null
      const source = sourceForValue(context, rhs)
      return source.kind === 'result' ? source.result : null
    })()
    const assertedType = receiverWasAsserted ? context.checker.getTypeAtLocation(node.expression) : null
    // An assertion to a document whose string index is any/unknown and which
    // declares no member of this name reads the key as the source's own any.
    const assertedDynamicIndex =
      assertedType !== null &&
      keySource.kind === 'constant' &&
      assertedType.getProperty(keySource.text) === undefined &&
      ((context.checker.getIndexTypeOfType(assertedType, ts.IndexKind.String)?.flags ?? 0) & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !==
        0
    // `Object.assign(target, source)` the program types `T & U`, which is
    // `any` once a source is: the census keeps the target's own carrier for
    // the object's identity (`objectAssignedValueTypeOf`), but a key beyond
    // that carrier is the source's any, read exactly as an asserted one.
    const assignedAnyRead =
      !receiverWasAsserted &&
      (context.checker.getTypeAtLocation(receiverExpression).flags & ts.TypeFlags.Any) !== 0 &&
      objectAssignedValueTypeOf(context.checker, receiverExpression, context.capturedStaticMemberAt) !== null
    const assertedAnyRead = assertedType !== null && ((assertedType.flags & ts.TypeFlags.Any) !== 0 || assertedDynamicIndex)
    const abruptGetReceiver = internalMethod === 'get' ? abruptSourceGetReceiverOf(context, node) : null
    return {
      ...(abruptGetReceiver === null ? {} : { abruptGetReceiver }),
      ...(internalMethod === 'get' && (assertedAnyRead || assignedAnyRead) ? { sourceAnyRead: true as const } : {}),
      ...(stockArrayMethodPresent ? { stockArrayMethodPresent: true as const } : {}),
      ...(readonlyCallableSet === null ? {} : { nativeCallableReadonlySet: readonlyCallableSet }),
      ...(nativeOwnSlot === null ? {} : { nativeOwnSlot }),
      ...(nativePairedStore === null ? {} : { nativePairedStore }),
      ...(ordinaryDirectBindTarget ? { ordinaryDirectBindTarget: context.identities.functionIdOf(ordinaryDirectBindTarget) } : {}),
      ...(ordinaryLiteralCallableMember
        ? { ordinaryLiteralCallableMember: context.identities.functionIdOf(ordinaryLiteralCallableMember) }
        : {}),
      ...(freshLiteralCallableWriteOwner
        ? { freshLiteralCallableWriteOwner: context.identities.functionIdOf(freshLiteralCallableWriteOwner) }
        : {}),
      ...(nativeOwnSlots.length > 0 && nativeOwnSlots.every((slot) => slot !== null)
        ? { nativeOwnSlots: nativeOwnSlots.filter((slot) => slot !== null) }
        : {}),
      ...(sameKeyCopySource !== null && nativeOwnSlots.length > 1 ? { nativeSameKeyDataCopy: sameKeyCopySource } : {}),
      ...(callableBuiltinDataWrite === null ? {} : { ordinaryCallableBuiltinDataWrite: callableBuiltinDataWrite }),
      ...(internalMethod === 'get' &&
      ((keySource.kind === 'constant' &&
        keySource.literal === 'string' &&
        ordinaryObjectDataWriteIsAbsent(keySource.text, node, context)) ||
        (nativeOwnSlots.length > 0 &&
          nativeOwnSlots.every((slot) => slot?.sealedOrdinaryRead && ordinaryObjectDataWriteIsAbsent(slot.key, node, context))))
        ? { ordinaryObjectPrototypeKeyAbsent: true as const }
        : {}),
      ...(internalMethod === 'set' &&
      keySource.kind === 'constant' &&
      keySource.literal === 'string' &&
      ordinaryCallableDataWriteIsAbsent(keySource.text, node, context)
        ? { ordinaryCallableDataWriteAbsent: true as const }
        : {}),
      ...(internalMethod === 'set' &&
      receiverMayBeCallable(context.checker, context.types.rawTypeAt(node.expression)) &&
      ordinaryCallableStockChainWriteOf(
        keySource.kind === 'constant' && keySource.literal === 'string' ? [keySource.text] : (provenKeyTexts ?? []),
        node,
        context
      )
        ? { ordinaryCallableStockChainWrite: true as const }
        : {}),
      ...(internalMethod === 'set' &&
      ts.isElementAccessExpression(node) &&
      ordinaryCallableProgramSymbolDataWriteIsAbsent(node.argumentExpression, node, context)
        ? { ordinaryCallableProgramSymbolDataWriteAbsent: true as const }
        : {}),
      ...(internalMethod === 'set' &&
      (domExtensionPrefix !== null ||
        (key.source.kind === 'constant' && key.source.literal === 'string'
          ? ordinaryObjectDataWriteIsAbsent(key.source.text, node, context)
          : provenKeyTexts !== undefined &&
            provenKeyTexts.length > 0 &&
            provenKeyTexts.every((text) => ordinaryObjectDataWriteIsAbsent(text, node, context))))
        ? { ordinaryObjectDataWriteAbsent: true as const }
        : {}),
      ...(hostMethod ? { hostMethod } : {}),
      ...(internalMethod === 'get' &&
      ts.isPropertyAccessExpression(node) &&
      node.name.text === 'hasOwnProperty' &&
      context.inheritedOwnMembershipAt?.(node)
        ? { inheritedOwnMembership: true as const }
        : {}),
      ...(internalMethod === 'set' && domExtensionPrefix !== null ? { nativeDomExtensionWrite: domExtensionPrefix } : {}),
      ...(internalMethod === 'delete' && domExtensionPrefix !== null ? { nativeDomExtensionDelete: domExtensionPrefix } : {}),
      ...(internalMethod === 'get' && nativeDomExtensionRead ? { nativeDomExtensionRead } : {}),
      ...(internalMethod === 'get' && nativeReflectedStringRead ? { nativeReflectedStringRead } : {}),
      ...(internalMethod === 'get' && nativeHostNumericIndexRead ? { nativeHostNumericIndexRead: true as const } : {}),
      ...(internalMethod === 'get' && nativeUnchangedHostMethod ? { nativeUnchangedHostMethod: true as const } : {}),
      ...(internalMethod === 'get' && nativeConditionalHostMethod ? { nativeConditionalHostMethod: true as const } : {}),
      ...(internalMethod === 'set' &&
      ts.isPropertyAccessExpression(node) &&
      (sidecarWriteReceiver !== undefined || namedDomSidecarOf(context, node, true))
        ? { nativeDomExtensionWrite: true as const }
        : {}),
      ...(hostReadType !== null ? { hostReadType } : {}),
      ...((internalMethod === 'get' || internalMethod === 'set') && resolvedBinding !== null ? { resolvedBinding } : {}),
      ...(internalMethod === 'get' && resolvedBindingsByKey !== null ? { resolvedBindingsByKey } : {}),
      ...((internalMethod === 'get' || internalMethod === 'set') && resolvedGlobalBinding ? { resolvedGlobalBinding: true as const } : {}),
      ...((internalMethod === 'get' || internalMethod === 'delete') && shortCircuitAlwaysPresent
        ? { shortCircuitAlwaysPresent: true as const }
        : {}),
      ...(intrinsicValue ? { intrinsicValue } : {}),
      ...(internalMethod === 'set' &&
      keySource.kind === 'constant' &&
      keySource.literal === 'string' &&
      ordinaryFunctionDataWriteIsUnintercepted(context.types.rawTypeAt(node.expression), keySource.text, node, context)
        ? { ordinaryFunctionDataWrite: true as const }
        : {}),
      ...(internalMethod === 'get' && originalDataRead === null && normalReadIsAbsent(context, node)
        ? { normalResult: 'undefined' as const }
        : {}),
      ...(internalMethod === 'get' && originalDataRead === null && inertMemberReadIsAbsent(context, node)
        ? { exactLiteralMemberAbsent: true as const }
        : {}),
      ...(internalMethod === 'get' && exactAbsentMemberArms?.length ? { exactAbsentMemberArms } : {}),
      ...(internalMethod === 'get' && !normalReadIsAbsent(context, node) && isHostMethodPresenceRead(context, node)
        ? { methodPresenceTest: true as const }
        : {}),
      ...(provenKeyTexts ? { provenKeyTexts } : {}),
      ...(exactComputedPrototypeMethods && {
        exactComputedPrototypeMethods: {
          owner: context.identities.declarationIdOf(exactComputedPrototypeMethods.owner),
          methods: exactComputedPrototypeMethods.methods.map(({ key, method }) => ({
            key,
            callable: method ? context.identities.functionIdOf(method) : null
          }))
        }
      }),
      ...(internalMethod === 'get' && nativeCallbackComputedRead ? { nativeCallbackComputedKeys: nativeCallbackComputedRead.arms } : {}),
      id,
      family: 'property',
      internalMethod,
      strict: isStrictContext(node, context.buildIsStrict),
      keyIsComputed: key.computed,
      // A property access consults the descriptor already installed on the
      // object; it never states one of its own.
      descriptor: null,
      caller: candidate.caller,
      operands: [
        internalMethod === 'get' && nativeView !== null
          ? { ...operand('receiver', 0, receiverSource, nativeView, receiverEvaluation), nativeBaseView: true as const }
          : receiverIsAssertedCensusUnion ||
              receiverIsAssertedDynamic ||
              receiverIsAssertedClassArm ||
              ordinaryDataWriteReceiver !== null ||
              sidecarWriteReceiver !== undefined ||
              reflectedReceiverType !== null ||
              guardedObjectReceiverType !== null ||
              nativeDomExtensionRead?.receiverProjection !== undefined ||
              ordinaryDataRead?.receiverProjection !== undefined
            ? { ...operand('receiver', 0, receiverSource, receiverType, receiverEvaluation), asserted: true as const }
            : operand('receiver', 0, receiverSource, receiverType, receiverEvaluation),
        operand('key', 0, keySource, key.type, keyEvaluation),
        ...(stored
          ? [
              unsharedFreshTableStore()
                ? { ...operand('value', 0, stored, valueType), unsharedFreshTable: true as const }
                : operand('value', 0, stored, storedValueType())
            ]
          : []),
        ...(guardSource && guardExpression
          ? [operand('short-circuit-guard', 0, guardSource, context.types.typeAt(guardExpression), { kind: 'provenance' })]
          : [])
      ],
      // A store's result is the receiver it wrote into, threaded onward. The
      // internal method's own answer is a success boolean, which nothing can
      // consume and which no native field store can ever report false; what a
      // consumer actually needs is the object *after* the write, and naming it
      // here is what orders a later reader after the store instead of leaving
      // the two unordered and hoping the tie-break lands the right way. The
      // enclosing expression's own value -- `v` in `o.x = v` -- is published by
      // the computation that owns the assignment, not by this.
      // An optional chain publishes a second result, and the two are different
      // values. `value` is the property, which exists only on the branch where
      // the receiver was present; `short-circuit` is what the *expression*
      // evaluates to, which is that property on one branch and `undefined` on
      // the other. A consumer of `a?.b` wants the second -- that is the whole
      // meaning of the operator -- and the first is what the `[[Get]]` itself
      // produced, which nothing outside the present branch may read.
      // `delete` and `in` publish a BOOLEAN, not the property's own type.
      // `[[Delete]]` answers "the property is gone" (ECMA-262 13.5.1.2 step 5)
      // and `[[HasProperty]]` answers "the key resolves" (13.10.2 step 7); the
      // property's type describes what a *read* would produce and no read
      // happens at either site. Publishing `valueType` for them told the
      // backend a `delete` yielded whatever the property held, which for an
      // `any`-typed property meant a boxed carrier where the operator's answer
      // is a `bool`.
      results:
        internalMethod === 'delete' && shortCircuits
          ? [mintResult(id, 'value', booleanResultType), mintResult(id, 'short-circuit', booleanResultType)]
          : internalMethod === 'get' && shortCircuits
            ? [mintResult(id, 'value', presentValueType), mintResult(id, 'short-circuit', expressionValueType)]
            : [
                mintResult(
                  id,
                  'value',
                  internalMethod === 'set'
                    ? receiverType
                    : internalMethod === 'delete' || internalMethod === 'has-property'
                      ? booleanResultType
                      : valueType
                )
              ],
      completion,
      effects,
      evaluationOrdinal: candidate.evaluationOrdinal
    }
  }

  switch (intent.kind) {
    case 'delete':
    case 'get': {
      const access = makeOperation(intent.kind, runtime, runtime, intent.kind === 'get' ? reads : writes)
      // The access runs only where the receiver is present. Stating that as a
      // conditional edge rather than as a flag on the operation is what lets one
      // machinery serve `if (a)`, `a && b` and `a?.b`: all three are a guard, a
      // gated region, and a join, and only the question asked of the guard
      // differs.
      if (!shortCircuits || shortCircuitAlwaysPresent || guardSource?.kind !== 'result') return { operations: [access], edges: [] }
      return {
        operations: [access],
        edges: [{ kind: 'conditional', guard: guardSource.result, to: access.id, takenWhen: 'present' }]
      }
    }
    case 'set':
      return {
        operations: [
          makeOperation('set', resolvedBinding === null ? runtime : provenance, resolvedBinding === null ? runtime : provenance, writes)
        ],
        edges: []
      }
    case 'logical-set': {
      // The get is the guard, so it is not gated; the set is, on the get's own
      // published value. Stated as a `conditional` edge because an edge is what
      // places an OPERATION -- `normalize/gating.ts` places the right-hand
      // subtree, and `producers/computations.ts` publishes the merge. The
      // receiver and key are evaluated once, by the get, exactly as in
      // `get-then-set`: `a[b()] ??= 1` calls `b` once even though both internal
      // methods run.
      const get = makeOperation('get', runtime, runtime, reads)
      const set = makeOperation('set', provenance, provenance, writes)
      const guard = get.results[0]
      if (!guard) {
        return {
          operations: [get],
          edges: []
        }
      }
      return {
        operations: [get, set],
        edges: [
          { kind: 'evaluation', from: get.id, to: set.id },
          { kind: 'conditional', guard: guard.id, to: set.id, takenWhen: intent.takenWhen }
        ]
      }
    }
    case 'get-then-set': {
      // The receiver and key are evaluated once, by the get; the set reuses
      // that same evaluation, exactly as the language evaluates `a[b()] += 1`'s
      // `a` and `b()` a single time even though both [[Get]] and [[Set]] run.
      const get = makeOperation('get', runtime, runtime, reads)
      const set = makeOperation('set', provenance, provenance, writes)
      return { operations: [get, set], edges: [{ kind: 'evaluation', from: get.id, to: set.id }] }
    }
  }
}

/** The live exported binding named by `namespace.member`, or `null`. */
const namespaceMemberBindingOf = (
  node: AccessNode,
  key: Extract<KeyResolution, { kind: 'key' }>,
  context: ProducerContext
): DeclarationId | null => {
  const keySource = key.source
  if (key.computed || keySource.kind !== 'constant') return null
  const receiver = node.expression
  // Any alias chain that ends at a source module names its namespace object
  // (`moduleNamespaceOf`), not only a `NamespaceImport` spelled right here.
  if (moduleNamespaceOf(context.checker, receiver) === null) return null
  // A member that is itself a module namespace (`dns.promises`) is one more
  // path segment: no cell holds it, and the read that follows names ITS member.
  if (ts.isPropertyAccessExpression(node) && moduleNamespaceOf(context.checker, node) !== null) return null
  const member = ts.isPropertyAccessExpression(node)
    ? context.checker.getSymbolAtLocation(node.name)
    : context.checker.getPropertyOfType(context.types.rawTypeAt(receiver), keySource.text)
  return member ? context.identities.symbolValueDeclarationId(member, node) : null
}

/**
 * The exported bindings a namespace read under a closed computed key selects
 * between (`namespaceMembersUnderClosedKeyOf`). Lowering reads the one the
 * run-time key names exactly as a static `ns.name` does; the namespace object,
 * which no cell holds, is never materialized.
 */
const namespaceMemberBindingsByKeyOf = (
  node: AccessNode,
  key: Extract<KeyResolution, { kind: 'key' }>,
  context: ProducerContext
): readonly NamespaceKeyedBinding[] | null => {
  if (!key.computed || key.source.kind === 'constant' || !ts.isElementAccessExpression(node)) return null
  const members = namespaceMembersUnderClosedKeyOf(context.checker, node)
  if (members === null) return null
  const bindings: NamespaceKeyedBinding[] = []
  for (const { key: text, member } of members) {
    const declaration = context.identities.symbolValueDeclarationId(member, node)
    if (declaration === null) return null
    bindings.push({ key: text, declaration })
  }
  return bindings
}

/**
 * The existing ambient binding named by an intrinsic-global-object property.
 *
 * `globalThis.process` and bare `process` are two language routes to the same
 * global binding.  Only a host-authenticated singleton or namespace root is
 * admitted here; an ordinary expando remains a property of the open global
 * dictionary.  The receiver must be TypeScript's declarationless intrinsic
 * `globalThis`, so a caller-owned variable with that spelling cannot acquire
 * host provenance.
 */
const hostGlobalMemberDeclarationOf = (
  node: AccessNode,
  key: Extract<KeyResolution, { kind: 'key' }>,
  context: ProducerContext
): DeclarationId | null => {
  const keySource = key.source
  if (keySource.kind !== 'constant') return null
  const receiver = unwrapErasedExpression(node.expression)
  if (!ts.isIdentifier(receiver) || !context.unresolvableNames.isIntrinsicGlobalThis(receiver)) return null
  const member = ts.isPropertyAccessExpression(node)
    ? context.checker.getSymbolAtLocation(node.name)
    : context.checker.getPropertyOfType(context.types.rawTypeAt(receiver), keySource.text)
  if (!member) return null
  const declaration = context.identities.symbolValueDeclarationId(member, node)
  if (declaration === null) return null
  if (!context.hostSingletonBindings.has(declaration) && !context.hostNamespaceBindings.has(declaration)) return null
  return declaration
}

const hostGlobalMemberBindingOf = (
  node: AccessNode,
  key: Extract<KeyResolution, { kind: 'key' }>,
  context: ProducerContext
): DeclarationId | null => {
  const declaration = hostGlobalMemberDeclarationOf(node, key, context)
  if (declaration === null) return null
  return globalBindingMayBeReplaced(context.globalHostMutationTaint, declaration) ? null : declaration
}

/**
 * The program's own global-object property a read off the intrinsic global
 * object names.
 *
 * `var Headers: typeof HeadersImpl = HeadersImpl` in a script, then
 * `globalThis.Headers` in another module: 9.1.1.4 makes
 * the `var` an own property of the global object, so the read IS the `var`'s
 * cell -- the same live-binding answer `hostGlobalMemberDeclarationOf` gives
 * a host singleton, for the same reason. Reading it through the open expando
 * dictionary instead found nothing there (the dictionary holds only what the
 * program installed at run time) and aborted at startup on the unbox.
 *
 * Refused, like the host case, once the global-object-mutation census saw
 * the property changed through the object in a way that is not a plain store
 * to the var: the binding then has a writer this backend does not reconcile,
 * and a stale read would be a silently wrong answer. A value-only
 * `Object.defineProperty(globalThis, 'Request', { value })` IS a plain store
 * (`script-global-redefinition.ts`) and taints nothing.
 */
const scriptGlobalMemberDeclarationOf = (
  node: AccessNode,
  key: Extract<KeyResolution, { kind: 'key' }>,
  context: ProducerContext
): DeclarationId | null => {
  const keySource = key.source
  if (keySource.kind !== 'constant') return null
  const receiver = unwrapErasedExpression(node.expression)
  if (!ts.isIdentifier(receiver) || !context.unresolvableNames.isIntrinsicGlobalThis(receiver)) return null
  const member = ts.isPropertyAccessExpression(node)
    ? context.checker.getSymbolAtLocation(node.name)
    : context.checker.getPropertyOfType(context.types.rawTypeAt(receiver), keySource.text)
  const valueDeclaration = member?.valueDeclaration
  if (!member || valueDeclaration === undefined || !isScriptGlobalObjectPropertyDeclaration(valueDeclaration)) return null
  return context.identities.symbolValueDeclarationId(member, node)
}

/** Whether an expression is an authenticated host identity that cannot be nullish in this program. */
export const isAlwaysPresentHostExpression = (expression: ts.Expression, context: ProducerContext): boolean => {
  const current = unwrapErasedExpression(expression)
  if (ts.isIdentifier(current)) {
    if (context.unresolvableNames.isIntrinsicGlobalThis(current)) return true
    const symbol = context.checker.getSymbolAtLocation(current)
    const declaration = symbol ? context.identities.symbolValueDeclarationId(symbol, current) : null
    if (declaration === null) return false
    if (!context.hostSingletonBindings.has(declaration) && !context.hostNamespaceBindings.has(declaration)) return false
    return !globalBindingMayBeReplaced(context.globalHostMutationTaint, declaration)
  }
  if (!ts.isPropertyAccessExpression(current) && !ts.isElementAccessExpression(current)) return false
  const key = keyOf(current, context)
  if (key.kind !== 'key') return false
  if (hostGlobalMemberBindingOf(current, key, context) !== null) return true
  return context.hostMethodOf?.(current) != null && isAlwaysPresentHostExpression(current.expression, context)
}

/**
 * Why a read of `instance.m` refuses when `m` was declared by `F.prototype.m =
 * function () {}` on a pre-`class` constructor function `F`.
 *
 * TypeScript puts such a member on `F`'s inferred instance type flagged
 * `SymbolFlags.Method`, and the instance layout leaves it out for the same
 * reason a `class` instance leaves its methods out (`structural-members.ts`'s
 * `data-only`): it is a prototype member, not per-instance storage. What a
 * `class` has and this constructor does not is a `class-ref` carrier with a
 * projected method table (`projection/classes.ts`), which is where a read of a
 * prototype method resolves to its body. A `record` has no such table and this
 * runtime models no prototype chain for one, so lowering the read as a dynamic
 * view over the instance's own fields could only ever find `undefined` and then
 * fail to unbox it as the callable the checker promised -- a certified program
 * that aborts on its first method call. Before the layout fix it was worse: the
 * method WAS a struct field, nothing ever wrote it, and the call segfaulted.
 *
 * Only a read through an INSTANCE refuses. `F.prototype.m` itself, read or
 * written, goes through the prototype object -- a boxed value whose expando
 * really does hold what the assignment stored -- and that path is sound.
 *
 * Refusing here rather than deeper keeps the defect in the census, ranked by
 * root, where the fix (model such a function as the class it is) can be
 * measured against it. The old `structural-declarations.ts` refusal that hid
 * this shape behind a construct-signature drop is gone; this is the honest
 * refusal it was standing in for.
 */
/**
 * Whether every instance this constructor makes is a boxed `DynamicObject`.
 *
 * `prototypeMutatedConstructorTypes` (semantics/dynamic-fallback.ts) marks the
 * return type of every construct signature under `--dynamic-fallback`, and
 * `Value::construct` links such an instance's `[[Prototype]]` to whatever
 * `F.prototype` holds. Spelled here exactly as the census spells it, so the
 * two ask one question: a constructor with no construct signature answers
 * `false`, because there is then no instance type that could have been marked.
 */
const constructedTypesAreBoxed = (constructor: ts.Expression, context: ProducerContext): boolean => {
  const signatures = context.checker.getTypeAtLocation(constructor).getConstructSignatures()
  if (signatures.length === 0) return false
  return signatures.every((signature) =>
    context.dynamicFallbackTypes.has(context.types.typeOf(context.checker.getReturnTypeOfSignature(signature)))
  )
}

const jsConstructorPrototypeMemberRefusalOf = (node: AccessNode, intent: PropertyIntent, context: ProducerContext): string | null => {
  if (intent.kind === 'set' || intent.kind === 'delete') return null
  const receiverExpression = unwrapErasedExpression(node.expression)
  if (ts.isPropertyAccessExpression(receiverExpression) && receiverExpression.name.text === 'prototype') return null
  const symbol = ts.isPropertyAccessExpression(node) ? context.checker.getSymbolAtLocation(node.name) : null
  if (!symbol) return null
  // EVERY declaration, not just one, and a DATA property is refused on the
  // same evidence as a method.
  //
  // Asking for `SymbolFlags.Method` scoped this to the shape that crashed, and
  // left the quieter half of the same defect answering. `Routed.prototype.kind
  // = 'route'` puts `kind` on the checker's instance type, so the record gets a
  // `std::string kind` field marked present -- and nothing ever writes it, so
  // `first.kind` reads `""` where the language reads `route`
  // (`dynamic-callable-abi-recovery.runtime.js`). A silently wrong answer is
  // the one outcome worse than the abort the method case produced.
  //
  // `every`, because a member the CONSTRUCTOR BODY also assigns (`this.kind =
  // ...` alongside `F.prototype.kind = 0`, the ordinary "declare a default,
  // then set it" pattern) has a declaration that is not a prototype assignment,
  // and its field really is written -- the prototype write is a default the
  // instance overwrites, not the only source of the value. Only a member whose
  // ONLY declaration is the prototype assignment has nothing to read.
  const prototypeOwner = prototypeOnlyMemberDeclarationOf(symbol)
  if (prototypeOwner === null) return null
  // Unless this program HAS a prototype chain for the instance. Under
  // `--dynamic-fallback`, `prototypeMutatedConstructorTypes` marks every
  // construct signature's return type, so the instance is a real
  // `DynamicObject` and `Value::construct` (gea_runtime.h) links its
  // `[[Prototype]]` to whatever `F.prototype` holds -- the read then finds
  // exactly what the language says it finds, through the same table the
  // assignment wrote. The premise of this refusal is the NATIVE carrier ("a
  // record with no prototype chain"), and where that premise is false the
  // refusal would be refusing a capability the program was given.
  //
  // Asked of the CONSTRUCTOR the prototype assignment names, in the same words
  // the census used -- `types.typeOf` of each construct signature's return
  // type -- rather than of the receiver expression here. Those are the ids the
  // census put in the set; `typeAt` on this read's own receiver is a different
  // derivation and would compare two things that only usually agree.
  if (ts.isPropertyAccessExpression(prototypeOwner.expression) && constructedTypesAreBoxed(prototypeOwner.expression.expression, context)) {
    return null
  }
  const what = (symbol.flags & ts.SymbolFlags.Method) !== 0 ? 'a method' : 'a data property'
  return (
    `"${symbol.name}" is ${what} assigned onto a pre-class constructor function's prototype; ` +
    'an instance of one is a record with no prototype chain and no method table, so the read can find nothing ' +
    '-- model the constructor as the class it is'
  )
}

const contributeAccess = (candidate: CensusCandidate, node: AccessNode, context: ProducerContext): CandidateContribution => {
  // `super.x`/`super.x(...)` used to be refused here by name -- a class
  // method's home object is a fully static fact (`references.ts`'s
  // `buildSuperReference`, which now publishes a value for the bare `super`
  // keyword typed as the class's base), so this access needs nothing special
  // once that receiver citation succeeds: it is an ordinary property/method
  // access on a `class-ref` receiver, exactly the path `this.x`/`obj.x`
  // already take, and `classMemberText` (emit-properties.ts) already starts
  // its member lookup from whichever class the receiver's representation
  // names -- here, the base, because that is what the citation published.

  const intent = intentOf(node)
  const key = keyOf(node, context)
  if (key.kind === 'blocked') return { kind: 'blocked', blocker: blocked(candidate.id, 'property', key.reason, key.missingPrimitive) }
  const globalDeclaration = hostGlobalMemberDeclarationOf(node, key, context)
  if (globalDeclaration !== null && globalBindingMayBeReplaced(context.globalHostMutationTaint, globalDeclaration)) {
    return {
      kind: 'blocked',
      blocker: blocked(
        candidate.id,
        'property',
        'an authenticated host global may be mutated through globalThis, so its native binding identity is not stable',
        'P0'
      )
    }
  }
  const scriptGlobalDeclaration = scriptGlobalMemberDeclarationOf(node, key, context)
  if (scriptGlobalDeclaration !== null && globalBindingMayBeReplaced(context.globalHostMutationTaint, scriptGlobalDeclaration)) {
    return {
      kind: 'blocked',
      blocker: blocked(
        candidate.id,
        'property',
        "a script's global var is redefined through the global object (Object.defineProperty(globalThis, ...)), so a read of it through globalThis has two writers this backend does not reconcile",
        'P0'
      )
    }
  }

  const receiver = citeExpressionResult(
    node.expression,
    context,
    ts.isOptionalChain(node) && node.questionDotToken === undefined ? 'present' : 'expression'
  )
  if (receiver.kind === 'unmodelled') return { kind: 'blocked', blocker: blocked(candidate.id, 'property', receiver.reason, null) }
  const prototypeMember = jsConstructorPrototypeMemberRefusalOf(node, intent, context)
  if (prototypeMember !== null) return { kind: 'blocked', blocker: blocked(candidate.id, 'property', prototypeMember, null) }

  const namespaceBinding = intent.kind === 'get' ? namespaceMemberBindingOf(node, key, context) : null
  const installedGlobalBinding = context.installedGlobalPropertyBindingAt?.(node) ?? null
  const globalBinding =
    installedGlobalBinding ?? (intent.kind === 'get' ? (hostGlobalMemberBindingOf(node, key, context) ?? scriptGlobalDeclaration) : null)
  const resolvedBinding = namespaceBinding ?? globalBinding
  const resolvedBindingsByKey =
    intent.kind === 'get' && resolvedBinding === null ? namespaceMemberBindingsByKeyOf(node, key, context) : null
  const nativeMember = intent.kind === 'get' ? nativeCollectionMemberOf(node, key, context) : null
  if (nativeMember?.kind === 'refused') return { kind: 'blocked', blocker: blocked(candidate.id, 'property', nativeMember.reason, null) }
  const { operations, edges } = buildOperations(
    candidate,
    node,
    intent,
    key,
    receiver.source,
    context,
    resolvedBinding,
    globalBinding !== null,
    nativeMember?.type ?? null,
    resolvedBindingsByKey
  )
  return { kind: 'operations', operations, edges }
}

/**
 * A member only the standard library declares, read off an instance of a
 * class extending a native collection: `lower.set(k, v)` on `class Lower
 * extends Map<string, string>`. The member is the native collection's, so
 * the receiver is read AS that collection (`SemanticOperand.nativeBaseView`)
 * and the read is the collection's own -- the class struct derives from the
 * runtime's collection object, and has no slot of its own for `set`.
 *
 * Refused where a class a value of the receiver's type may be redeclares the
 * member: the checker resolved the read to the library's declaration, but at
 * runtime a subclass's own method answers it, and the native view would skip
 * that override.
 */
const nativeCollectionMemberOf = (
  node: AccessNode,
  key: Extract<KeyResolution, { kind: 'key' }>,
  context: ProducerContext
): { readonly kind: 'view'; readonly type: StructuralTypeId } | { readonly kind: 'refused'; readonly reason: string } | null => {
  if (key.computed || !ts.isPropertyAccessExpression(node) || node.expression.kind === ts.SyntaxKind.SuperKeyword) return null
  const receiverType = context.types.typeOf(context.checker.getNonNullableType(context.types.rawTypeAt(node.expression)))
  const shape = context.table.get(receiverType).shape
  if (shape.kind !== 'class-instance') return null
  // A class extending the intrinsic `Promise` reads `then`/`catch`/`finally`
  // off its promise the same way: the struct derives from the runtime promise.
  const native = shape.nativeCollection ?? shape.nativePromise
  if (native === undefined) return null
  const member = context.checker.getSymbolAtLocation(node.name)
  const declarations = member?.getDeclarations() ?? []
  if (!member || declarations.length === 0 || !declarations.every((declaration) => declaration.getSourceFile().hasNoDefaultLib)) return null
  if (context.nativeCollectionOverrides.get(shape.declaration)?.has(String(member.escapedName))) {
    return {
      kind: 'refused',
      reason: `"${node.name.text}" is read as the native collection's own member, and a class a value of this type may be redeclares it; the read would skip that override`
    }
  }
  return { kind: 'view', type: native }
}

export const createPropertyProducer = (context: ProducerContext): FamilyProducer => ({
  family: 'property',
  contribute: (candidate) => {
    const node = candidate.node
    if (isObjectTagCalleePart(context, node)) return { kind: 'operations', operations: [], edges: [] }
    if (isIntrinsicAccessorGetterPart(context, node)) return { kind: 'operations', operations: [], edges: [] }
    const intrinsicGetter = contributeIntrinsicAccessorGetter(context, candidate, node)
    if (intrinsicGetter !== null) return intrinsicGetter
    // A modelled `Object.setPrototypeOf(C.prototype, B.prototype)` is a class
    // lifecycle step, not a call through a function value, so its callee is
    // never read as one (`invocations.ts`'s `contributePrototypeReparenting`).
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isCallExpression(node.parent) &&
      node.parent.expression === node &&
      context.prototypeReparentings.of(node.parent) !== null
    )
      return { kind: 'operations', operations: [], edges: [] }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) return contributeAccess(candidate, node, context)
    // census.ts assigns the 'property' family only to these two node kinds;
    // reaching here means the census and this producer have drifted apart.
    throw new Error(`property producer received a candidate of unexpected syntax kind ${ts.SyntaxKind[node.kind]}`)
  }
})
