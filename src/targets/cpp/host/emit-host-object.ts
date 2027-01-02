import { assignedArrayFrameOf, descriptorMapFrameOf } from '../../../ir/call-entry.js'
import { nativeCallableDataCarrierHasStorageIdentity } from '../../../representation/native-callable-data-storage.js'
import type { AbiParameter, CallableAbi, Ownership, RecordField, Representation } from '../../../representation/model.js'
import { absenceCarrier, passingOf, representationKey } from '../../../representation/model.js'
import { abiOfCallee } from '../../../projection/callee.js'
import { hostMemberTemplateOf } from '../../../representation/host-templates.js'
import type { FixedDataDefinitionRecipe } from '../../../ir/fixed-data-definition.js'
import type { CallOperation, IrOperand } from '../../../ir/model.js'
import { instanceReparentVerdictOf, isClassConstructorCarrier, type ReparentReads } from '../../../ir/instance-reparenting.js'
import { createCppEmitBlockedError, operandText, type EmitContext } from '../emit-context.js'
import { evaluatedOnceText } from '../evaluated-once.js'
import { canonicalIndexLiteral, memberAccessOperator } from '../emit-carrier-members.js'
import { callableIdentityEqualityText } from '../emit-equality.js'
import { classMemberOf, lazyArrowFieldPlanOf } from '../class-layout.js'
import { alignedValueText, dynamicCarrierBoxText, emptyArraySentinelText, namedConversionText, recipeText } from '../emit-narrowing.js'
import { nativeAccessorDefinitionText, nativeAccessorObservedFunctionText } from '../emit-native-accessor-definition.js'
import { assignSourceHasNoKeys } from '../../../ir/native-own-assignment.js'
import { nativeOwnAssignmentText } from '../emit-native-own-assignment.js'
import { nativeArrayDescriptorSnapshotText, nativeDescriptorSnapshotDefinitionLines } from '../emit-descriptor-snapshot.js'
import { nativeCallablePrototypeObservationText } from '../emit-native-callable-data.js'
import {
  getOwnValue,
  isDynamicCarrier,
  objectViewFrom,
  objectViewOf,
  nativeHandleShapeCallText,
  callableShapeCallText,
  type ObjectView,
  ownEnumerableKeysText,
  ownKeyFields,
  ownKeyPresenceText,
  refuseDictionaryArm,
  refuseObjectCarrier,
  runtimeOwnKeyText,
  setOwnCallableText,
  setOwnText
} from './object-protocol.js'
import { hasIntrinsicSidecarAccess, hostIntrinsicLengthOf, hostMemberOf } from './host-members.js'
import { hostFunctionValueText, hostPrototypeMethodValueText } from './emit-host-value.js'
import { armAt, armIs } from '../emit-union-properties.js'
import { constructorStateText, constructorViewFieldFor } from '../class-properties/emit-class-properties.js'
import { isNativeError } from '../error-types.js'
import { nativeBaseFieldOf, nativeFieldPolicyType, recordFieldsOfShape, recordIndexesOfShape } from '../records.js'
import { keyOrderUnobservedIn } from '../key-order-tracking.js'
import { indexedRecordViewOf } from '../../../ir/certify/carrier-keys.js'
import type { HostIntrinsicMember } from '../../../semantics/host-protocols.js'
import {
  cppArrayExtensionStructName,
  cppBodyName,
  cppClassName,
  cppRecordFieldAttributesName,
  cppRecordFieldName,
  cppRecordFieldPresenceName,
  cppRecordStructName,
  cppStringLiteral,
  cppTypeOf,
  cppUndefinedValue,
  fieldPropertyKeyText,
  unitFunctionName
} from '../types.js'
import {
  isNativeCallableCarrier,
  ownershipOfGeneratedCarrier,
  propertyKeyText as propertyKeyOperandText,
  stringKeyPreludeText,
  generatedNativeSidecarReceiver
} from '../emit-dynamic-properties.js'
import { regexpRoleOf } from '../prototype/emit-prototype-regexp.js'
import { ownPropertySymbolsText } from './emit-host-reflect.js'
import { hostObjectRouteKey, type HostObjectWalkPlan } from '../../../ir/host-template-conversions.js'
import { structuralConversionKey } from '../../../conversion/structural-plan.js'
import { nativeCallableDataDefinitionValueText } from '../emit-native-callable-data.js'

/**
 * `Object`'s statics -- the call-site half of the `ObjectConstructor@1`
 * boundary.
 *
 * Its own module rather than another block in `emit-host-invoke.ts` because
 * every member here answers the same question that file's other renderers do
 * not have to: *what is the receiver's carrier*. `Promise.resolve` renders
 * from the result's payload and `Symbol.for` from a literal's text, but
 * `Object.keys(x)` is two completely different programs depending on whether
 * the checker knows `x`'s shape -- and the split runs through all ten members,
 * so it is one file's subject rather than ten paragraphs in someone else's.
 *
 * ## Every member is a loop over three primitives
 *
 * The receiver question, the key list, the read and the store are not this
 * file's -- they are `object-protocol.ts`'s, which states them once as
 * `objectViewOf`, `ownEnumerableKeysText`, `getOwnValue` and `setOwnText`.
 * What is left here is what each member actually IS in terms of them, which is
 * the shape ECMA-262 gives it: `keys` is primitive 1, `values` is 1 then 2 per
 * key, `assign` is 1 then 2 then 3 per key, `hasOwn` is membership in 1.
 *
 * Before that split, each member rediscovered the receiver question and they
 * had drifted: `keys` and `values` grew a static arm, `entries`, `assign` and
 * `defineProperty` refused every known shape, and `values` enumerated in
 * DECLARATION order while `keys` enumerated in ECMA-262 10.1.11.1 order -- two
 * answers about one object's keys, which is the defect this whole file exists
 * to avoid.
 *
 * ## What still refuses, and why each refusal is its own
 *
 * A member whose static arm needs a capability beyond the three primitives
 * refuses NAMING THAT CAPABILITY rather than borrowing the enumeration
 * refusal. `freeze` needs an integrity level a C++ struct has no slot for;
 * `getOwnPropertyDescriptor` needs a descriptor synthesized from a field;
 * `defineProperty` needs the non-default attributes its own semantics install.
 * Those are three different missing features, and reporting all three as "this
 * carrier has no own-key enumeration" sent them to one wrong cure.
 */

/** A `dynamic` carrier, built where a member has to state the box it widens a known field into. */
const dynamicCarrier: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }

const objectValueConversionText = (
  ctx: EmitContext,
  operation: CallOperation,
  role: 'descriptor-value' | 'callable-property' | 'error-property',
  argument: number,
  field: string,
  source: Representation,
  text: string
): string => {
  const citation = operation.objectValueConversions?.find(
    (value) => value.role === role && value.argument === argument && value.field === field
  )
  const node = citation && ctx.conversions.nodeById(citation.conversion)
  if (!citation || !node || representationKey(citation.source) !== representationKey(source))
    throw createCppEmitBlockedError(
      'call-abi:object-value-conversions',
      `Object field value "${field}" carried as "${representationKey(source)}" has no matching certified conversion citation ` +
        `(cited: ${(operation.objectValueConversions ?? []).map((value) => `${value.field}:${representationKey(value.source)}`).join(', ') || 'none'})`
    )
  const rendered = recipeText(ctx, node, text)
  if (rendered === null)
    throw createCppEmitBlockedError(`conversion:${citation.conversion}`, 'Object field value conversion has no rendering')
  return rendered
}

/**
 * The receiver's argument, or a refusal naming the member that has no
 * receiver to work on.
 *
 * Every member here takes its target as the FIRST argument -- `Object` itself
 * is the callee, not the receiver -- so this is the one shape check they share.
 *
 * The argument is read THROUGH the box lowering put in front of it. The
 * declared parameter is `any`, so the slot census answers `dynamic` and
 * lowering converts a typed receiver (`Math`, an array, a callable) into a
 * `gea::Value` before this renderer sees it. The arms below are not callers of
 * that `any` parameter: each expands the member over the receiver's own
 * carrier (the intrinsic's member table, the array's elements, the function's
 * own properties), and only the arm for a receiver nothing else names goes
 * through the runtime's boxed entry point. Rendering the box instead of the
 * source lost the Math member table: `Object.getOwnPropertyDescriptor(Math,
 * "abs")` boxed `Math` to a `Value` with no own properties and answered
 * `undefined`. Until the census names these calls as expansions of the
 * receiver (Phase 3's `CallOperation.target`), the source is looked up the way
 * `emit-jsx.ts` looks up a slot's history -- `EmitContext.conversionSources`.
 */
const targetOf = (ctx: EmitContext, member: string, operation: CallOperation): IrOperand => {
  const target = operation.arguments[0]
  if (target === undefined) {
    throw createCppEmitBlockedError(
      `host-member-call:Object.${member}`,
      `"Object.${member}" takes a target object, and this call passes none`
    )
  }
  if (target.representation.kind !== 'dynamic') return target
  const source = ctx.conversionSources.get(target.value)
  return source !== undefined && source.representation.kind !== 'dynamic' ? source : target
}

/**
 * THE ENUMERATION OF A UNION IS THE ENUMERATION OF WHICHEVER ARM IS LIVE.
 *
 * A `tagged-union` receiver has no own properties of its own -- it is a
 * discriminated carrier over several shapes, each of which answers the
 * receiver question by itself. So the member renders once PER ARM and
 * dispatches on the discriminant, exactly as `emit-union-properties.ts`
 * renders a `get` over one: the arms all produce the member's own result type
 * (an `ArrayObject` of keys, of values, of entry structs), so the conditional
 * chain is well typed whatever mix of records and dictionaries the union
 * holds.
 *
 * The case: `Object.entries( headers )` where `headers` is
 * `Record<'Content-Type', Mime> | Record<HeaderName, string> |
 * Record<string, string>` -- two records and
 * a dictionary, and refusing the union outright refused a program in which
 * every arm on its own is renderable.
 *
 * An arm that CANNOT be enumerated still refuses, and now says which arm and
 * why rather than reporting the union as one unenumerable carrier.
 */
const overCarrier = (
  ctx: EmitContext,
  member: string,
  operation: CallOperation,
  render: (view: ObjectView) => string,
  renderArray?: (array: Extract<Representation, { kind: 'array-object' }>, receiver: string) => string
): string => {
  const target = targetOf(ctx, member, operation)
  return evaluatedOnce(ctx, target, (receiver) => overCarrierAt(ctx, member, target.representation, receiver, render, renderArray))
}

/**
 * The receiver's text, evaluated once however many times the rendering names it.
 *
 * A deferred value's text IS the expression that computes it
 * (`isDeferredValue`), and the static arms of `entries`, `values` and `keys`
 * name the receiver once per field -- in the read, the presence test, the
 * `[[Enumerable]]` test and the creation-order walk.
 * `Object.entries(this.options)` reading a class's options through a record
 * conversion pasted that conversion once per field use -- hundreds of times
 * over a wide options family, one multi-megabyte statement no C++ compiler
 * finishes -- and evaluated the options' sidecar reads as often at run time. A named value is
 * already evaluated once and renders unchanged; `evaluated-once.ts` is the one
 * binding rule, shared with the conversion printer.
 */
const evaluatedOnce = (ctx: EmitContext, target: IrOperand, render: (receiver: string) => string): string =>
  evaluatedOnceText(operandText(ctx, target), render)

const overCarrierAt = (
  ctx: EmitContext,
  member: string,
  representation: Representation,
  receiver: string,
  render: (view: ObjectView) => string,
  renderArray?: (array: Extract<Representation, { kind: 'array-object' }>, receiver: string) => string
): string => {
  // An Array is an object whose own keys are its present indices then its
  // sidecar's; a member that can enumerate one states how.
  const one = (value: Representation, text: string): string =>
    value.kind === 'array-object' && renderArray !== undefined
      ? renderArray(value, text)
      : render(objectViewFrom(ctx, member, value, text, 'object'))
  if (representation.kind !== 'tagged-union') return one(representation, receiver)
  const arms = representation.arms.map((arm, index) => one(arm.value, armAt(receiver, index)))
  const dispatched = arms.reduceRight<string | null>(
    (rest, text, index) => (rest === null ? text : `${armIs(receiver, index)} ? ${text} : (${rest})`),
    null
  )
  if (dispatched === null) {
    throw createCppEmitBlockedError(
      `host-member-call:Object.${member}`,
      `"Object.${member}" of a tagged union with no arms has nothing to enumerate`
    )
  }
  return arms.length > 1 ? `(${dispatched})` : dispatched
}

/** `Object.keys` / `Object.getOwnPropertyNames` -- primitive 1 alone, because a record has no non-enumerable member for the two to differ over. */
const keysText = (ctx: EmitContext, member: string, operation: CallOperation): string => {
  const target = targetOf(ctx, member, operation)
  if (member === 'keys' && target.representation.kind === 'native-handle' && ctx.hostClassReads.has(target.value)) {
    const protocol = target.representation.native ?? target.representation.protocol
    if (hasIntrinsicSidecarAccess(ctx.hosts.members, protocol))
      return `gea::host::ObjectConstructor::staticKeys(gea::detail::hostIntrinsicSidecar(${cppStringLiteral(protocol)}).enumerableStringKeys())`
  }
  const keysOf = (representation: Representation, receiver: string): string => {
    if (representation.kind === 'scalar' || representation.kind === 'symbol') {
      return `((void)(${receiver}), gea::host::ObjectConstructor::staticKeys({}))`
    }
    if (representation.kind === 'native-handle') {
      // `Object.keys` answers empty: ECMA-262 declares every one of a host
      // intrinsic's own members non-enumerable (21.3.1's constants, 10.2.4's
      // builtin methods), the identical fact `emitNativeHandleEnumerateIterator`
      // (emit-iterator.ts) already renders as an always-empty `for`-`in` walk.
      // `Object.getOwnPropertyNames` is NOT enumerable-filtered (6.1.7.1) --
      // it answers every own key regardless -- so it reads the full static
      // list `nativeHandleShapeCallText`'s own `hasOwnProperty` reads
      // (`ctx.hosts.intrinsicMembers`), never a hand-listed name.
      const protocol = representation.native ?? representation.protocol
      const names = member === 'keys' ? [] : (ctx.hosts.intrinsicMembers.get(protocol) ?? []).map((found) => found.name)
      if (member === 'keys' && hasIntrinsicSidecarAccess(ctx.hosts.members, protocol))
        return `((void)(${receiver}), gea::host::ObjectConstructor::staticKeys(gea::detail::hostIntrinsicSidecar(${cppStringLiteral(protocol)}).enumerableStringKeys()))`
      return `((void)(${receiver}), gea::host::ObjectConstructor::staticKeys({${names.map((name) => cppStringLiteral(name)).join(', ')}}))`
    }
    if (representation.kind === 'array-object') {
      const helper = member === 'keys' ? 'arrayOwnEnumerableKeys' : 'arrayOwnPropertyNames'
      return `gea::host::ObjectConstructor::staticKeys(gea::${helper}(${receiver}))`
    }
    if (regexpRoleOf(representation) === 'pattern') {
      const helper = member === 'keys' ? 'nativeDynamicKeys' : 'nativeOwnPropertyNames'
      return `gea::host::ObjectConstructor::staticKeys(gea::${helper}(${receiver}))`
    }
    return ownEnumerableKeysText(
      member,
      objectViewFrom(ctx, member, representation, receiver, 'object'),
      member === 'keys' ? 'keys' : 'getOwnPropertyNames'
    )
  }
  return evaluatedOnce(ctx, target, (receiver) => keysOverCarrier(member, target.representation, receiver, keysOf))
}

const keysOverCarrier = (
  member: string,
  representation: Representation,
  receiver: string,
  keysOf: (representation: Representation, receiver: string) => string
): string => {
  if (representation.kind !== 'tagged-union') return keysOf(representation, receiver)
  const arms = representation.arms.map((arm, index) => keysOf(arm.value, armAt(receiver, index)))
  const dispatched = arms.reduceRight<string | null>(
    (rest, text, index) => (rest === null ? text : `${armIs(receiver, index)} ? ${text} : (${rest})`),
    null
  )
  if (dispatched === null)
    throw createCppEmitBlockedError(
      `host-member-call:Object.${member}`,
      `"Object.${member}" of a tagged union with no arms has nothing to enumerate`
    )
  return arms.length > 1 ? `(${dispatched})` : dispatched
}

/**
 * `Object.values` -- primitive 1 for the order, primitive 2 for each entry.
 *
 * The static arm needs one more agreement than `keys` does: every field has to
 * carry the array's own element type, because a `std::vector<E>` has one
 * element type and a record's fields need not share one. A heterogeneous
 * record's `Object.values` is typed `(number | string)[]` by the checker, whose
 * element carrier is a `tagged-union` -- and building one arm-by-arm from a
 * struct field is a conversion per field this does not write, so it refuses
 * with the disagreement named instead of picking an arm.
 */
const valuesText = (ctx: EmitContext, operation: CallOperation): string =>
  overCarrier(ctx, 'values', operation, (view) => valuesOfView(ctx, operation, view))

const valuesOfView = (ctx: EmitContext, operation: CallOperation, view: ObjectView): string => {
  if (view.kind === 'dynamic') return `gea::host::ObjectConstructor::values(${view.receiver})`
  const result = operation.result?.representation
  if (view.kind === 'dictionary') {
    if (view.representation.key === 'symbol') {
      if (result === undefined || result.kind !== 'array-object') {
        throw createCppEmitBlockedError(
          'host-member-call:Object.values',
          `"Object.values" of a symbol dictionary mints an empty array, and this call's result carries ` +
            `"${result === undefined ? 'nothing' : representationKey(result)}"`
        )
      }
      return `gea::detail::hostArrayResult(std::vector<${cppTypeOf(result.element)}>{})`
    }
    // A dictionary's values all carry ONE type -- the table's own `V` -- so
    // the per-field disagreement the known-shape arm below refuses on cannot
    // arise. What has to agree is the result's element with that `V`; a
    // program whose `Object.values` result was typed wider than the table
    // would need a per-entry conversion, which is a real feature and not this
    // one.
    if (result === undefined || result.kind !== 'array-object' || representationKey(result.element) !== representationKey(view.value)) {
      return refuseDictionaryArm(
        'values',
        view,
        `its values all carry "${representationKey(view.value)}" and this call's result carries ` +
          `"${result === undefined ? 'nothing' : representationKey(result)}" -- converting each entry into a different ` +
          'element carrier is a per-entry conversion this arm does not write'
      )
    }
    return `gea::host::ObjectConstructor::valuesOf(${view.receiver})`
  }
  if (result === undefined || result.kind !== 'array-object') {
    throw createCppEmitBlockedError(
      'host-member-call:Object.values',
      `"Object.values" of a known shape mints an array, and this call's result carries ` +
        `"${result === undefined ? 'nothing' : representationKey(result)}"`
    )
  }
  if (!classOwnKeysAreStatic(ctx, view.representation)) {
    const walked = creationOrderedOwnCopyText(
      ctx,
      view,
      'values',
      (_key, value, walkCtx) => {
        const converted = alignedValueText(
          walkCtx,
          'host/emit-host-object.ts:values-of-class-instance',
          dynamicCarrier,
          result.element,
          value
        )
        return converted === null ? null : `__gea_values.push_back(${converted});`
      },
      null,
      true
    )
    if (walked === null) return refuseClassInstanceWalk('values', view.representation)
    return (
      `([&]() { ${classWalkProtocolAssertion(view)} std::vector<${cppTypeOf(result.element)}> __gea_values; ${walked}; ` +
      `return gea::detail::hostArrayResult(std::move(__gea_values)); })()`
    )
  }
  const element = representationKey(result.element)
  const ordered = ownKeyFields(view)
  // A field whose carrier differs from the element (`{ on: true, none: 'none' }`
  // read as `(boolean | string)[]`) widens into it through the conversion
  // census, the same authority every other slot write uses; a pair the census
  // refuses keeps the refusal, naming the field.
  const reads = ordered.map((field) => {
    const read = getOwnValue(ctx, view, field).text
    if (representationKey(field.value) === element) return read
    const converted = alignedValueText(ctx, 'host/emit-host-object.ts:values', field.value, result.element, read)
    if (converted === null) {
      throw createCppEmitBlockedError(
        'host-member-call:Object.values',
        `"Object.values" would build a std::vector<${cppTypeOf(result.element)}> from the field "${field.key}", which ` +
          `carries "${representationKey(field.value)}", and no conversion into the element carrier exists`
      )
    }
    return converted
  })
  // The one own-key order `keys` and `entries` also take: a key outside the
  // layout contributes its value, where it was created.
  const creationOrdered = creationOrderedOwnCopyText(ctx, view, 'values', (_key, value, walkCtx) => {
    const converted = alignedValueText(walkCtx, 'host/emit-host-object.ts:values-in-creation-order', dynamicCarrier, result.element, value)
    return converted === null ? null : `__gea_values.push_back(${converted});`
  })
  if (ordered.every((field) => field.required)) {
    const fixed = `gea::detail::hostArrayResult(std::vector<${cppTypeOf(result.element)}>{${reads.join(', ')}})`
    if (creationOrdered === null) return fixed
    return (
      `([&]() { std::vector<${cppTypeOf(result.element)}> __gea_values; ` +
      `if (${creationOrdered}) return gea::detail::hostArrayResult(std::move(__gea_values)); return ${fixed}; })()`
    )
  }
  // An optional field is an own key only while its presence bit says so, so
  // the array's LENGTH is a run-time fact: the same presence-and-enumerable
  // gate `entries` and `keys` apply, so the three cannot disagree.
  const pushes = ordered.map((field, index) => {
    const present = ownKeyPresenceText('values', view, field)
    const enumerable = `${view.receiver}${view.accessor}${cppRecordFieldAttributesName(field.key)}.enumerable`
    return `if (${present === null ? enumerable : `(${present} && ${enumerable})`}) __gea_values.push_back(${reads[index]});`
  })
  const walked = creationOrdered === null ? pushes.join(' ') : `if (!${creationOrdered}) { ${pushes.join(' ')} }`
  return (
    `([&]() { std::vector<${cppTypeOf(result.element)}> __gea_values; ${walked} ` +
    `return gea::detail::hostArrayResult(std::move(__gea_values)); })()`
  )
}

type EntryCarrier =
  | { readonly kind: 'array'; readonly element: Representation; readonly value: Representation }
  | {
      readonly kind: 'record'
      readonly name: string
      readonly element: Representation
      readonly value: Representation
      readonly shared: boolean
    }

/** Consume the representation already selected for the entry's [string, T] tuple. */
const entryCarrierOf = (ctx: EmitContext, operation: CallOperation): EntryCarrier => {
  const result = operation.result?.representation
  if (result === undefined || result.kind !== 'array-object') {
    throw createCppEmitBlockedError(
      'host-member-call:Object.entries',
      `"Object.entries" mints an array of entries, and this call's result carries ` +
        `"${result === undefined ? 'nothing' : representationKey(result)}"`
    )
  }
  const element = result.element
  // Homogeneous tuples share the native Array carrier with their array views.
  // The first entry position is always a string, so this carrier is valid only
  // when the value position is also a string. No record layout is invented.
  if (
    element.kind === 'array-object' &&
    element.element.kind === 'string' &&
    element.ownership === 'shared-refcount' &&
    element.extension === null &&
    !element.recursive
  ) {
    return { kind: 'array', element, value: element.element }
  }
  const fields =
    element.kind === 'record'
      ? element.fields
      : element.kind === 'native-record-ref' && element.native === null
        ? recordFieldsOfShape(ctx.deriver, element.shapeId)
        : null
  // A host-stated name wins where there is one -- `records.ts` emits no
  // definition for such a shape, so minting a `gea_record_type_N` name for it
  // would name a struct nothing declares.
  const name =
    element.kind === 'native-record-ref'
      ? (element.native ?? cppRecordStructName(element.shapeId))
      : element.kind === 'record'
        ? cppRecordStructName(element.shapeId)
        : null
  if (fields === null || name === null || fields.length !== 2) {
    throw createCppEmitBlockedError(
      'host-member-call:Object.entries',
      `"Object.entries" builds each entry as the two-position tuple the checker typed it, and this call's element carries ` +
        `"${representationKey(element)}", which is not a two-field record`
    )
  }
  const [first, second] = fields
  if (!first || !second || first.key !== '0' || second.key !== '1') {
    throw createCppEmitBlockedError(
      'host-member-call:Object.entries',
      `"Object.entries" expects its entry record to be keyed by tuple position ("0", "1"); this one is keyed ` +
        `"${fields.map((field) => field.key).join('", "')}"`
    )
  }
  // The KEY has to be a string -- `OwnPropertyKeys` yields one and there is
  // nothing to convert it into. The VALUE slot is whatever the checker typed
  // it: `dynamic` for a target the program declared `any`, and a real carrier
  // wherever the source's own values have one -- a header record's entries
  // are `[string, string | string[]]`, a tagged union and not a box. Demanding
  // `dynamic` here refused that program for having stated MORE than the arm
  // expected; each value is reconciled into the slot by `convertedValueText`
  // instead, which answers the `dynamic` case with the same widen this used to
  // require and every other case with the conversion it needs.
  if (first.value.kind !== 'string') {
    throw createCppEmitBlockedError(
      'host-member-call:Object.entries',
      `"Object.entries" yields a string key, and this call's entry carries "${representationKey(first.value)}" in its first ` +
        `position (its second carries "${representationKey(second.value)}")`
    )
  }
  // `->` when the element is held behind a pointer, `.` when it is a value:
  // the same ownership question every other struct write in this backend asks,
  // and the reason the allocation differs too.
  const ownership = element.kind === 'record' || element.kind === 'native-record-ref' ? element.ownership : 'owned'
  return { kind: 'record', name, element, value: second.value, shared: memberAccessOperator(ownership) === '->' }
}

/** One entry, with both positions already converted to their selected carriers. */
const entryText = (entry: EntryCarrier, key: string, value: string): string => {
  if (entry.kind === 'array') return `return gea::arrayOf<${cppTypeOf(entry.value)}>({${key}, ${value}});`
  // `gea::makeRef` and not `std::make_shared`: `gea::Ref` is its own handle
  // (gea_runtime.h), a `shared_ptr` does not convert to one, and every other
  // allocation in this backend already spells it this way -- so the entry
  // struct was the one place that built a handle no `std::vector<gea::Ref<T>>`
  // would take.
  const allocate = entry.shared ? `auto __gea_entry = gea::makeRef<${entry.name}>();` : `${entry.name} __gea_entry{};`
  const write = entry.shared ? '__gea_entry->' : '__gea_entry.'
  // Both makers take `__gea_key`/`__gea_value` by value, so the entry's slots can
  // take them over instead of copying a second time.
  const take = (text: string): string => (text === '__gea_key' || text === '__gea_value' ? `std::move(${text})` : text)
  return `${allocate} ${write}${cppRecordFieldName('0')} = ${take(key)}; ${write}${cppRecordFieldName('1')} = ${take(value)}; return __gea_entry;`
}

/**
 * `Object.entries` -- primitive 1 for the keys, primitive 2 for each value.
 *
 * The static arm's one extra obligation is the entry's second slot: whatever
 * the checker typed it, each own value has to be reconciled into it. That is
 * `convertedValueText` -- a widen where the slot really is `dynamic` (the
 * target the program declared `any`), an arm store where the source's values
 * have a type of their own, and a refusal by name where neither is licensed.
 *
 * An optional field makes the array's LENGTH a run-time fact -- an absent key
 * contributes no entry -- so a view with one renders as a push loop gated on
 * each field's presence bit rather than as a braced vector.
 */
const entriesText = (ctx: EmitContext, operation: CallOperation): string =>
  overCarrier(
    ctx,
    'entries',
    operation,
    (view) => entriesOfKnownView(ctx, operation, view),
    (array, receiver) => arrayEntriesText(ctx, operation, array, receiver)
  )

/**
 * A known view's entries depend on nothing at the site but the receiver: a
 * push per declared field behind its presence and `[[Enumerable]]` tests,
 * after the creation-order walk. Over a 100+-field options family that is a
 * tens-of-KB expression per call, so a unit defines it once per receiver carrier
 * and entry carrier and every site calls it (`unitFunctionName`).
 */
const entriesOfKnownView = (ctx: EmitContext, operation: CallOperation, view: ObjectView): string => {
  if (view.kind !== 'known') return entriesOfView(ctx, operation, view)
  const formal = 'gea_entries_source'
  const body = entriesOfView(ctx, operation, { ...view, receiver: formal })
  const element = cppTypeOf(entryCarrierOf(ctx, operation).element)
  const named = unitFunctionName(
    'gea_entries_of',
    (name) => `gea::Ref<gea::ArrayObject<${element}>> ${name}(const ${cppTypeOf(view.representation)}& ${formal})`,
    `return ${body};`
  )
  return named === null ? entriesOfView(ctx, operation, view) : `${named}(${view.receiver})`
}

/**
 * `Object.entries` of an Array: one entry per present index, then one per
 * enumerable sidecar key (`gea::host::ObjectConstructor::arrayEntriesOf`).
 * A program reaches it through a union whose `ReadonlyArray` arm
 * `Array.isArray` has already excluded -- the checker
 * keeps the arm, so the dispatch must still be able to spell it.
 */
const arrayEntriesText = (
  ctx: EmitContext,
  operation: CallOperation,
  array: Extract<Representation, { kind: 'array-object' }>,
  receiver: string
): string => {
  const entry = entryCarrierOf(ctx, operation)
  const intoSlot = (source: Representation, text: string, describe: string): string => {
    const converted = alignedValueText(ctx, 'host/emit-host-object.ts:array-entries', source, entry.value, text)
    if (converted !== null) return converted
    throw createCppEmitBlockedError(
      'host-member-call:Object.entries',
      `"Object.entries" would put ${describe}, carried as "${representationKey(source)}", into an entry's value slot ` +
        `carried as "${representationKey(entry.value)}", and no conversion between those is licensed`
    )
  }
  const element = intoSlot(array.element, '__gea_value', 'an array element')
  const property = intoSlot(dynamicCarrier, '__gea_value', 'an array sidecar property')
  return (
    `gea::host::ObjectConstructor::arrayEntriesOf<${cppTypeOf(entry.element)}>(${receiver}, ` +
    `[&](std::string __gea_key, const ${cppTypeOf(array.element)}& __gea_value) { ${entryText(entry, '__gea_key', element)} }, ` +
    `[&](std::string __gea_key, gea::Value __gea_value) { ${entryText(entry, '__gea_key', property)} })`
  )
}

const entriesOfView = (ctx: EmitContext, operation: CallOperation, view: ObjectView): string => {
  const entry = entryCarrierOf(ctx, operation)
  /**
   * One own value, reconciled into the entry's second slot.
   *
   * `convertedValueText` and not `widenedStoreText`: the slot is `dynamic`
   * only where the program declared the target `any`, and a widen is then
   * exactly what this returns -- but a typed source has a typed slot, and
   * `HeaderRecord`'s `string | string[]` needs an arm store rather than a box.
   */
  const intoSlot = (source: Representation, text: string, describe: string): string => {
    const converted = alignedValueText(ctx, 'host/emit-host-object.ts:371', source, entry.value, text)
    if (converted !== null) return converted
    throw createCppEmitBlockedError(
      'host-member-call:Object.entries',
      `"Object.entries" would put ${describe}, carried as "${representationKey(source)}", into an entry's value slot ` +
        `carried as "${representationKey(entry.value)}", and no conversion between those is licensed`
    )
  }
  if (view.kind === 'dynamic') {
    const value = intoSlot(dynamicCarrier, '__gea_value', 'a dynamic own value')
    return (
      `gea::host::ObjectConstructor::entriesAs<${cppTypeOf(entry.element)}>(${view.receiver}, ` +
      `[](std::string __gea_key, gea::Value __gea_value) { ${entryText(entry, '__gea_key', value)} })`
    )
  }
  if (view.kind === 'dictionary') {
    if (view.representation.key === 'symbol') {
      return `gea::detail::hostArrayResult(std::vector<${cppTypeOf(entry.element)}>{})`
    }
    // The same maker the dynamic arm passes, over the table's own entries: the
    // key comes from `propertyKeys()` (10.1.11 order, stated on the container)
    // and the value keeps the table's own `V` right up to the entry slot.
    const value = intoSlot(view.value, '__gea_value', 'a dictionary entry')
    return (
      `gea::host::ObjectConstructor::entriesOf<${cppTypeOf(entry.element)}>(${view.receiver}, ` +
      `[](std::string __gea_key, ${cppTypeOf(view.value)} __gea_value) { ${entryText(entry, '__gea_key', value)} })`
    )
  }
  if (!classOwnKeysAreStatic(ctx, view.representation)) {
    const walked = creationOrderedOwnCopyText(
      ctx,
      view,
      'entries',
      (key, value, walkCtx) => {
        const converted = alignedValueText(
          walkCtx,
          'host/emit-host-object.ts:entries-of-class-instance',
          dynamicCarrier,
          entry.value,
          value
        )
        return converted === null ? null : `__gea_entries.push_back([&]() { ${entryText(entry, key, converted)} }());`
      },
      null,
      true
    )
    if (walked === null) return refuseClassInstanceWalk('entries', view.representation)
    return (
      `([&]() { ${classWalkProtocolAssertion(view)} std::vector<${cppTypeOf(entry.element)}> __gea_entries; ${walked}; ` +
      `return gea::detail::hostArrayResult(std::move(__gea_entries)); })()`
    )
  }
  const ordered = ownKeyFields(view)
  const entryOf = (field: RecordField): string => {
    const read = getOwnValue(ctx, view, field)
    const value = intoSlot(read.representation, read.text, `the field "${field.key}"`)
    return `[&]() { ${entryText(entry, cppStringLiteral(field.key), value)} }()`
  }
  const creationOrdered = creationOrderedOwnCopyText(ctx, view, 'entries', (key, value, walkCtx) => {
    const converted = alignedValueText(walkCtx, 'host/emit-host-object.ts:entries-in-creation-order', dynamicCarrier, entry.value, value)
    return converted === null ? null : `__gea_entries.push_back([&]() { ${entryText(entry, key, converted)} }());`
  })
  if (creationOrdered === null && ordered.every((field) => field.required)) {
    return `gea::detail::hostArrayResult(std::vector<${cppTypeOf(entry.element)}>{${ordered.map(entryOf).join(', ')}})`
  }
  // An optional field is an own key only while its presence bit says so, so
  // the array's LENGTH is a run-time fact: the push loop over the one
  // enumeration order `ownEnumerableKeysText` also walks, gated on the same
  // `[[Enumerable]]`-and-present test, so `Object.keys(o)` and the keys of
  // `Object.entries(o)` cannot disagree (20.1.2.5 / 7.3.23 EnumerableOwnProperties).
  const pushes = ordered.map((field) => {
    const present = ownKeyPresenceText('entries', view, field)
    const enumerable = `${view.receiver}${view.accessor}${cppRecordFieldAttributesName(field.key)}.enumerable`
    const test = present === null ? enumerable : `(${present} && ${enumerable})`
    return `if (${test}) __gea_entries.push_back(${entryOf(field)});`
  })
  const walked = creationOrdered === null ? pushes.join(' ') : `if (!${creationOrdered}) { ${pushes.join(' ')} }`
  return (
    `([&]() { std::vector<${cppTypeOf(entry.element)}> __gea_entries; ${walked} ` +
    `return gea::detail::hostArrayResult(std::move(__gea_entries)); })()`
  )
}

/**
 * Whether a class instance's own keys are exactly the field list its carrier's
 * shape names, in that order, so the static arms of `values` and `entries`
 * may list them.
 *
 * A `class-ref` names the class its handle is DECLARED at, and the object
 * behind it can be any subclass: a `Material`-typed handle holding a
 * `DashedMaterial` owns `dashSize`, which no struct the handle can name has.
 * Its carrier's shape need not even be the class's own -- the struct is
 * rendered from the class's instance shape, a use site's handle may carry a
 * wider one (`model.ts`'s `class-ref`), and listing that shape's fields
 * read members the struct does not have. And with a base class, the base's
 * fields are created first while the shape lists the derived class's own
 * first. Each of those is a run-time or chain-order fact the struct's own
 * field dispatcher already answers (`nativeEnumerableStringKeys`), which is
 * how `keys` enumerates every shared object, so only a class with no base,
 * no subclass and its own instance shape keeps the static list.
 */
const classOwnKeysAreStatic = (ctx: EmitContext, representation: Representation): boolean => {
  if (representation.kind !== 'class-ref') return true
  if (representation.ancestors.length > 0 || representation.nativeBase !== undefined) return false
  const layout = ctx.classes.get(representation.declaration)
  const instance = layout?.instance
  if (layout === undefined || layout.base !== null || instance === null || instance === undefined) return false
  if (!('shapeId' in instance) || instance.shapeId !== representation.shapeId) return false
  for (const other of ctx.classes.values()) if (other.base === representation.declaration) return false
  return true
}

/**
 * The runtime walk is the only arm a class instance gets, and without the
 * struct's property protocol it answers false and copies nothing -- an empty
 * array where the instance has keys. Stated to the C++ compiler, so that case
 * cannot build at all.
 */
const classWalkProtocolAssertion = (view: Extract<ObjectView, { kind: 'known' }>): string =>
  `static_assert(gea::detail::NativeFieldTable<typename std::remove_cvref_t<decltype(${view.receiver})>::element_type>, ` +
  '"the own properties of a class instance are walked through its property protocol");'

const refuseClassInstanceWalk = (member: string, representation: Representation): never => {
  throw createCppEmitBlockedError(
    `host-member-call:Object.${member}`,
    `"Object.${member}" of a "${representationKey(representation)}" handle enumerates whatever class the instance really is, ` +
      "which only the runtime's creation-order walk can see, and no conversion from its dynamic values into this call's " +
      'result was admitted for that walk'
  )
}

/**
 * The own enumerable properties of a shared record, walked by the runtime in
 * creation order, as a call answering whether it walked them.
 *
 * The static arms of `entries`, `values` and `assign` list a known view's
 * declared fields, and a record can have more own keys than that -- its index
 * sidecar's entries, or the expando keys any shared record gains through a
 * dynamic write -- in an order interleaved with the fields once a key outside
 * the layout exists (`gea::copyOwnPropertiesInCreationOrder`). An indexed
 * record is walked whenever it has a property protocol, since the static arm
 * never sees its sidecar; any other only once it has such a key, since until
 * then the static arm is exactly its own keys. The call answers false where
 * it does not walk, so the static arm still runs. `each` renders the store of
 * one key and its property value, or null when that value has no conversion
 * into the destination; there is then no runtime walk. `always` walks
 * unconditionally, for a class instance with no static arm to fall back to
 * (`classOwnKeysAreStatic`).
 */
type HostObjectContext = EmitContext & { readonly hostObjectWalkPlan?: HostObjectWalkPlan }

const creationOrderedOwnCopyText = (
  ctx: EmitContext,
  view: Extract<ObjectView, { kind: 'known' }>,
  destination: string,
  each: (key: string, value: string, ctx: EmitContext) => string | null,
  assigned: { readonly target: string; readonly staticCopy: string; readonly orderless?: boolean } | null = null,
  always = false
): string | null => {
  const indexed = indexedRecordViewOf(ctx.deriver, view.representation)
  const ownership = indexed !== null ? indexed.ownership : ownershipOfGeneratedCarrier(view.representation)
  if (ownership !== 'shared-refcount') return null
  const leaves = (ctx as HostObjectContext).hostObjectWalkPlan?.routes.get(hostObjectRouteKey(view.representation, destination))
  if (leaves === undefined) return null
  const walkCtx: EmitContext = {
    ...ctx,
    conversions: {
      ...ctx.conversions,
      nodeFor: (source, target) => {
        const node = leaves.get(structuralConversionKey(source, target))
        if (node === undefined)
          throw createCppEmitBlockedError(
            'runtime-helper:host-object-walk-recipes',
            `an Object walk requested ${structuralConversionKey(source, target)} outside its sealed callback`
          )
        return node
      }
    }
  }
  const body = each('__gea_ordered_key', '__gea_ordered_value', walkCtx)
  if (body === null)
    throw createCppEmitBlockedError('runtime-helper:host-object-walk-recipes', 'an admitted Object walk callback has no rendering')
  // A copy into a known target with its static copy in hand: the runtime runs
  // that copy itself when the source's keys only left layout order
  // (`gea::assignOwnPropertiesInCreationOrderWith`).
  if (assigned !== null && indexed === null)
    return (
      `gea::${assigned.orderless === true ? 'assignOwnPropertiesUnorderedWith' : 'assignOwnPropertiesInCreationOrderWith'}(${view.receiver}, ${assigned.target}, ` +
      `[&](const std::string& __gea_ordered_key, const gea::Value& __gea_ordered_value) { ${body} }, ${assigned.staticCopy})`
    )
  return (
    `gea::copyOwnPropertiesInCreationOrder(${view.receiver}, ` +
    `[&](const std::string& __gea_ordered_key, const gea::Value& __gea_ordered_value) { ${body} }${indexed !== null || always ? ', true' : ''})`
  )
}

/**
 * A property key argument, as `gea::PropertyKey`.
 *
 * ECMA-262 6.1.7 admits a string or a symbol and nothing else, and
 * ToPropertyKey of anything else is a conversion that can run user code
 * (`ToPrimitive`), which this backend does not perform anywhere. So a `number`
 * key -- legal in the language, and `o[0]` really is the string key `"0"` --
 * refuses here rather than being spelled through a `std::to_string` that would
 * be right for an integer and wrong for `1e21`, `-0` and `NaN`.
 */
const propertyKeyText = (ctx: EmitContext, member: string, key: IrOperand): string => {
  return propertyKeyOperandText(ctx, key, `Object.${member}`)
}

/**
 * The native object expression for a generated record index sidecar.
 *
 * Enumeration still needs a single interleaved creation-order stream and is
 * deliberately not claimed for this carrier. Descriptor operations do not:
 * they address exactly one own key, so they can use the generated record's
 * authenticated index hooks without inventing an enumeration contract.
 */
const indexedRecordReceiver = (ctx: EmitContext, member: string, representation: Representation, receiver: string): string | null => {
  const indexed =
    representation.kind === 'record-with-index' ||
    (representation.kind === 'native-record-ref' &&
      representation.native === null &&
      recordIndexesOfShape(ctx.deriver, representation.shapeId).length > 0)
  if (!indexed) return null
  const ownership = representation.ownership
  if (ownership !== 'shared-refcount') {
    throw createCppEmitBlockedError(
      `host-member-call:Object.${member}`,
      `"Object.${member}" of a "${representationKey(representation)}" carrier needs an object identity for its descriptor sidecar, ` +
        `but this receiver is "${ownership}" rather than shared-refcount`
    )
  }
  return receiver
}

/** A generated shared record's fixed slots and typed index sidecar share one native [[DefineOwnProperty]] dispatch. */
const generatedRecordReceiver = (representation: Representation, receiver: string): string | null => {
  const generated =
    representation.kind === 'record' ||
    representation.kind === 'record-with-index' ||
    representation.kind === 'class-ref' ||
    (representation.kind === 'native-record-ref' && representation.native === null)
  return generated && representation.ownership === 'shared-refcount' ? receiver : null
}

/**
 * A literal key naming a declared fixed field of one of `generatedRecordReceiver`'s
 * own four carrier kinds -- asked directly against the shape rather than through
 * `objectViewOf`, which answers identically for these but can also THROW for a
 * fifth case that predicate matches (a `native-record-ref` deriving no record
 * layout at all), which must fall through to the generic dispatch below unchanged
 * rather than refuse.
 *
 * `definePropertyText` asks this BEFORE `generatedRecordReceiver`'s own
 * unconditional match: a key naming a declared field belongs to
 * `fixedFieldDefinePropertyText`'s per-field typed store (the one place that
 * knows the field's real C++ carrier and its own `existing`-vs-new distinction),
 * never to the class's generic index-descriptor virtual dispatch
 * (`gea_matchesOwnField`/`gea_defineOwnField`) that dispatch was built for
 * OTHER keys -- an index-sidecar entry, or a runtime one this static check
 * cannot name. Every declared field also has a `gea_present_<key>` bit for
 * that generic dispatch, and it defaults to `true` for a required field
 * (correct for a field a plain initializer or a `this.x =` sets before any
 * other code observes it) -- but a field established ONLY by
 * `Object.defineProperty` has no such write, so treating it as already
 * present there applies 6.2.5.6's REDEFINE rule to what is really a FIRST
 * definition, and a generic descriptor stating only "value" then short-circuits
 * against a `NativeIndexAttributes` default of writable/enumerable/configurable
 * all `true` -- silently granting three attributes the call never stated.
 */
const declaredFixedFieldOf = (ctx: EmitContext, representation: Representation, key: string): RecordField | null => {
  const fields =
    representation.kind === 'record' || representation.kind === 'record-with-index'
      ? representation.fields
      : representation.kind === 'class-ref'
        ? recordFieldsOfShape(ctx.deriver, representation.shapeId)
        : representation.kind === 'native-record-ref' && representation.native === null
          ? recordFieldsOfShape(ctx.deriver, representation.shapeId)
          : null
  return fields?.find((field) => field.key === key) ?? null
}

/** The native substrate dispatches fixed fields, available index hooks and expandos against one property identity. */
const generatedDefineOwnText = (receiver: string, key: string, descriptor: string): string =>
  `gea::record::defineLiveField(${receiver}, ${key}, ${descriptor})`

/**
 * `Object.freeze` / `Object.isFrozen` -- the two members of this family that
 * are NOT a loop over the three primitives.
 *
 * A generated shared object keeps this state in its identity-keyed native
 * sidecar. Static, computed and boxed writes all consult that same state, so
 * the object keeps its native carrier while `freeze` makes its declared fields
 * non-writable and its expando table non-extensible.
 */
const integrityText = (
  ctx: EmitContext,
  member: string,
  operation: CallOperation,
  call: 'freeze' | 'isFrozen' | 'isExtensible' | 'seal' | 'isSealed' | 'preventExtensions'
): string => {
  const target = targetOf(ctx, member, operation)
  if (isNativeCallableCarrier(target.representation.kind) && target.representation.kind !== 'function-and-constructor') {
    if (operation.nativeCallableIntegrity === undefined)
      return refuseObjectCarrier(member, target.representation, 'the source Function own-prototype descriptors are not authenticated')
    // Own facts and native payload holders share this exact Function table.
    // Integrity changes descriptor attributes without observing those payloads
    // or requesting the Function's dynamic materializer.
    const prepare =
      `const auto __gea_callable = ${operandText(ctx, target)}; ` +
      'const auto& __gea_identity = __gea_callable.functionObjectIdentity(); ' +
      `if (!__gea_identity) return ${call === 'isExtensible' ? 'false' : call === 'isFrozen' || call === 'isSealed' ? 'true' : '__gea_callable'}; ` +
      'gea::installCallableOwnFacts(__gea_identity, __gea_callable.name(), __gea_callable.length()); ' +
      (operation.nativeCallableIntegrity.prototype ? 'gea::installCallableNativePrototype(__gea_callable); ' : '') +
      'const auto& __gea_properties = __gea_identity->properties; '
    if (call === 'freeze') return `([&]() { ${prepare}__gea_properties->freezeIntegrity(); return __gea_callable; })()`
    if (call === 'isFrozen') return `([&]() -> bool { ${prepare}return __gea_properties->hasFrozenIntegrity(); })()`
    if (call === 'isExtensible') return `([&]() -> bool { ${prepare}return __gea_properties->extensible(); })()`
    if (call === 'preventExtensions') return `([&]() { ${prepare}__gea_properties->preventExtensions(); return __gea_callable; })()`
    if (call === 'seal')
      return (
        `([&]() { ${prepare}for (const auto& __gea_key : __gea_properties->ownKeys()) { ` +
        'gea::PropertyDescriptor __gea_update; __gea_update.hasConfigurable = true; __gea_update.configurable = false; ' +
        'if (!__gea_properties->defineOwnProperty(__gea_key, __gea_update)) gea::host::throwRuntimeError("TypeError", "Cannot seal Function own property"); } ' +
        '__gea_properties->preventExtensions(); return __gea_callable; })()'
      )
    return (
      `([&]() -> bool { ${prepare}if (__gea_properties->extensible()) return false; ` +
      'for (const auto& __gea_key : __gea_properties->ownKeys()) { ' +
      'const gea::PropertyDescriptor* __gea_descriptor = __gea_properties->ownProperty(__gea_key); ' +
      'if (__gea_descriptor != nullptr && __gea_descriptor->configurable) return false; } return true; })()'
    )
  }
  if (target.representation.kind === 'array-object' && target.representation.ownership === 'shared-refcount') {
    if (call === 'seal' || call === 'isSealed' || call === 'preventExtensions') {
      return refuseObjectCarrier(member, target.representation, 'this array path has no native seal/preventExtensions implementation')
    }
    const helper = call === 'freeze' ? 'Freeze' : call === 'isFrozen' ? 'IsFrozen' : 'IsExtensible'
    return `gea::native${helper}(${operandText(ctx, target)})`
  }
  if (regexpRoleOf(target.representation) === 'pattern') {
    const receiver = operandText(ctx, target)
    const expando = `gea::detail::expandoFor(gea::refCastToVoid(${receiver}), true)`
    if (call === 'freeze') return `gea::nativeFreeze(${receiver})`
    if (call === 'isFrozen') return `gea::nativeIsFrozen(${receiver})`
    if (call === 'isExtensible') return `gea::nativeIsExtensible(${receiver})`
    if (call === 'preventExtensions') return `([&]() { ${expando}->preventExtensions(); return ${receiver}; })()`
    if (call === 'seal') {
      return (
        `([&]() { const auto __gea_sidecar = ${expando}; ` +
        'for (const auto& __gea_key : __gea_sidecar->ownKeys()) { gea::PropertyDescriptor __gea_update; __gea_update.hasConfigurable = true; __gea_update.configurable = false; ' +
        'if (!__gea_sidecar->defineOwnProperty(__gea_key, __gea_update)) gea::host::throwRuntimeError("TypeError", "Cannot seal Pattern own property"); } ' +
        `__gea_sidecar->preventExtensions(); return ${receiver}; })()`
      )
    }
    return (
      `([&]() -> bool { const auto __gea_sidecar = gea::detail::expandoFor(gea::refCastToVoid(${receiver}), false); ` +
      'if (!__gea_sidecar || __gea_sidecar->extensible()) return false; for (const auto& __gea_key : __gea_sidecar->ownKeys()) { ' +
      'const gea::PropertyDescriptor* __gea_descriptor = __gea_sidecar->ownProperty(__gea_key); if (__gea_descriptor != nullptr && __gea_descriptor->configurable) return false; } return true; })()'
    )
  }
  const view = objectViewOf(ctx, member, target, 'object')
  if (view.kind === 'dynamic') {
    if (call === 'seal' || call === 'isSealed' || call === 'preventExtensions') {
      return refuseObjectCarrier(member, target.representation, 'the dynamic Object runtime has no seal/preventExtensions member')
    }
    return `gea::host::ObjectConstructor::${call}(${view.receiver})`
  }
  if (
    view.kind === 'known' &&
    (view.representation.kind === 'record' ||
      view.representation.kind === 'record-with-index' ||
      view.representation.kind === 'native-record-ref' ||
      view.representation.kind === 'class-ref') &&
    view.representation.ownership === 'shared-refcount'
  ) {
    const generated =
      view.representation.kind === 'record' ||
      view.representation.kind === 'record-with-index' ||
      view.representation.kind === 'class-ref' ||
      (view.representation.kind === 'native-record-ref' && view.representation.native === null)
    const receiver = view.receiver
    const indexed =
      view.representation.kind === 'class-ref'
        ? ctx.classIndexProtocols.get(view.representation.declaration) !== false
        : recordIndexesOfShape(ctx.deriver, view.representation.shapeId).length > 0
    const expando = `gea::detail::expandoFor(gea::refCastToVoid(${receiver}), true)`
    if (call === 'freeze') {
      const fields = generated ? `${receiver}->gea_freezeOwnFields(); ${indexed ? `${receiver}->gea_freezeOwnIndex(); ` : ''}` : ''
      return `([&]() { ${fields}gea::nativeFreeze(${receiver}); return ${receiver}; })()`
    }
    if (call === 'isFrozen') {
      const fields = generated ? `${receiver}->gea_ownFieldsFrozen() && ${indexed ? `${receiver}->gea_ownIndexFrozen() && ` : ''}` : ''
      return `${fields}gea::nativeIsFrozen(${receiver})`
    }
    if (call === 'isExtensible') return `gea::nativeIsExtensible(${receiver})`
    if (call === 'preventExtensions') return `([&]() { ${expando}->preventExtensions(); return ${receiver}; })()`
    if (call === 'seal') {
      const fields = generated ? `${receiver}->gea_sealOwnFields(); ${indexed ? `${receiver}->gea_sealOwnIndex(); ` : ''}` : ''
      return (
        `([&]() { ${fields}const auto __gea_sidecar = ${expando}; ` +
        'for (const auto& __gea_key : __gea_sidecar->ownKeys()) { gea::PropertyDescriptor __gea_update; __gea_update.hasConfigurable = true; __gea_update.configurable = false; ' +
        'if (!__gea_sidecar->defineOwnProperty(__gea_key, __gea_update)) gea::host::throwRuntimeError("TypeError", "Cannot seal native own property"); } ' +
        `__gea_sidecar->preventExtensions(); return ${receiver}; })()`
      )
    }
    const fields = generated
      ? `if (!${receiver}->gea_ownFieldsSealed()${indexed ? ` || !${receiver}->gea_ownIndexSealed()` : ''}) return false; `
      : ''
    return (
      `([&]() -> bool { ${fields}const auto __gea_sidecar = gea::detail::expandoFor(gea::refCastToVoid(${receiver}), false); ` +
      'if (!__gea_sidecar || __gea_sidecar->extensible()) return false; for (const auto& __gea_key : __gea_sidecar->ownKeys()) { ' +
      'const gea::PropertyDescriptor* __gea_descriptor = __gea_sidecar->ownProperty(__gea_key); if (__gea_descriptor != nullptr && __gea_descriptor->configurable) return false; } return true; })()'
    )
  }
  // A shared Document (a `{ ...doc }` copy a program freezes before handing it
  // on) has identity; its frozen state lives in the object the table migrates
  // into, see `gea::dictionary::freeze`. seal/preventExtensions are not wired.
  if (
    view.kind === 'dictionary' &&
    target.representation.kind === 'dictionary' &&
    target.representation.ownership === 'shared-refcount' &&
    isDynamicCarrier(view.value) &&
    (call === 'freeze' || call === 'isFrozen' || call === 'isExtensible')
  ) {
    // The helper takes the `gea::Ref` itself: `migrateTo` swaps the table's
    // storage in place, which every alias of that Ref observes.
    return `gea::dictionary::${call}(${operandText(ctx, target)})`
  }
  return refuseObjectCarrier(
    member,
    view.representation,
    'an integrity level needs a stable object identity; this carrier is held by value, so no identity-keyed native ' +
      'sidecar can preserve the state across aliases'
  )
}

/**
 * `Object.getPrototypeOf(o)` -- the target's own `[[Prototype]]` slot
 * (ECMA-262 20.1.2.9), for the one receiver shape that actually HAS one at
 * runtime: a value the program declared `any`/`unknown`, whose own
 * `gea::DynamicObject` already carries and honours a real `[[Prototype]]`
 * link (`instanceof`/`in` already walk it). A statically typed receiver --
 * a record, a class instance -- has no such slot this backend models at all
 * (this compiler's classes carry no runtime prototype chain, per this file's
 * own header comment), so those refuse by name rather than fabricating
 * `null` or `Object.prototype`.
 */
const getPrototypeOfText = (ctx: EmitContext, operation: CallOperation): string => {
  const member = 'getPrototypeOf'
  const view = objectViewOf(ctx, member, targetOf(ctx, member, operation), 'object')
  if (view.kind === 'dynamic' && operation.result && ctx.objectPrototypeTests.has(operation.result.id))
    return `gea::host::ObjectConstructor::hasObjectPrototype(${view.receiver})`
  if (view.kind === 'dynamic') return `gea::host::ObjectConstructor::getPrototypeOf(${view.receiver})`
  if (view.kind === 'dictionary') {
    return refuseDictionaryArm(member, view, 'a native Dictionary carries no [[Prototype]] slot this backend models')
  }
  return refuseObjectCarrier(
    member,
    view.representation,
    'this backend gives no statically typed carrier a runtime [[Prototype]] slot -- only a value the program itself ' +
      'declared dynamic carries one'
  )
}

/**
 * `Object.setPrototypeOf(instance, M.prototype)` -- the one form certification
 * admits (`ir/instance-reparenting.ts`), re-derived here from the printer's
 * own origin maps so a plan certification did not state is refused rather
 * than spelled. The call's value is the object itself, unchanged in carrier:
 * re-classing moves identity, not storage.
 */
const setPrototypeOfText = (ctx: EmitContext, operation: CallOperation): string => {
  const reads: ReparentReads = {
    convertSourceOf: (value) => ctx.conversionSources.get(value) ?? null,
    readsClassPrototype: (value) => {
      const read = ctx.propertyReadOrigins.get(value)
      return (
        read !== undefined &&
        isClassConstructorCarrier(read.receiver.representation) &&
        ctx.staticKeyTexts.get(read.key.value) === 'prototype'
      )
    }
  }
  const verdict = instanceReparentVerdictOf(ctx.classes, reads, operation.arguments)
  if (verdict.kind === 'refused') throw createCppEmitBlockedError('host-member-call:Object.setPrototypeOf', verdict.reason)
  const { plan } = verdict
  const classes = [plan.target, ...plan.sources.filter((source) => source !== plan.target)].map(cppClassName).join(', ')
  return `gea::reparentInstance<${classes}>(${operandText(ctx, plan.instance)}, ${operandText(ctx, plan.prototype)})`
}

/**
 * `Object.hasOwn(array, key)` for an Array exotic receiver -- its own
 * dedicated arm for the same reason `keysText` has one: an Array's own keys
 * are never a `RecordField` list `objectViewOf` could hand back, they are its
 * indices, `length`, and whatever the extended interface (`raw`) declares.
 *
 * Only a spelled-constant key answers: an index and `length` are exactly the
 * facts `arrayOwnPropertyNames` above already enumerates, checked here
 * directly rather than by building and scanning that list. `array->present`
 * is the same presence bit that distinguishes a `pushUndefined`-installed
 * cooked slot (present, valued `undefined`) from a hole -- ECMA-262's
 * invalid-escape cooked value is a real own property, not an absence, and
 * this has to agree with `Object.keys`/`getOwnPropertyNames` about that or
 * the two would disagree over the one array they both read.
 */
const arrayHasOwnText = (
  ctx: EmitContext,
  array: Extract<Representation, { kind: 'array-object' }>,
  receiver: string,
  key: IrOperand
): string => {
  const spelled = ctx.staticKeyTexts.get(key.value)
  if (spelled === undefined) {
    return refuseObjectCarrier(
      'hasOwn',
      array,
      "the key is not a constant this program spells, so the answer is a search over the array's own index/length/extension " +
        'keys, which is not installed'
    )
  }
  if (spelled === 'length') return 'true'
  const extensionField = array.extension?.find((field) => field.key === spelled)
  if (extensionField !== undefined) {
    if (extensionField.required) return 'true'
    const struct = cppArrayExtensionStructName(array.extension ?? [])
    return `${receiver}->template extensionFields<${struct}>().${cppRecordFieldPresenceName(extensionField.key)}`
  }
  const index = canonicalIndexLiteral(spelled)
  if (index === null) return 'false'
  return `(static_cast<std::size_t>(${index}) < ${receiver}->size() && ${receiver}->present(${index}))`
}

/**
 * `Object.hasOwn(o, key)` -- membership in primitive 1.
 *
 * With a literal key against a known shape the answer is a compile-time
 * constant, except for an optional field, where it is exactly the presence
 * test primitive 1 already uses to decide whether that key is in the list.
 * For a computed key, use the generated presence table and own sidecar.
 * Presence-only records have no descriptor reader, and a membership test
 * must not require reading the stored value or walking the prototype.
 */
const hasOwnText = (ctx: EmitContext, operation: CallOperation): string => {
  const target = targetOf(ctx, 'hasOwn', operation)
  const key = operation.arguments[1]
  if (key === undefined)
    throw createCppEmitBlockedError('host-member-call:Object.hasOwn', '"Object.hasOwn" takes a property key, and this call passes none')
  const carrier = target.representation
  if (carrier.kind === 'tagged-union' || (carrier.kind === 'optional' && carrier.payload.kind === 'tagged-union')) {
    const render = (carrier: Representation, receiver: string): string => {
      if (carrier.kind === 'optional') {
        const selected = render(carrier.payload, `(*${receiver})`)
        return `(${receiver}.has_value() ? ${selected} : gea::host::throwGetPropertyOfNullish<bool>("${carrier.absence}"))`
      }
      if (carrier.kind === 'tagged-union') {
        const arms = carrier.arms.map((arm, index) => render(arm.value, armAt(receiver, index)))
        const dispatched = arms.reduceRight<string | null>(
          (rest, text, index) => (rest === null ? text : `${armIs(receiver, index)} ? ${text} : (${rest})`),
          null
        )
        if (dispatched !== null) return `(${dispatched})`
      }
      if (carrier.kind === 'null' || carrier.kind === 'undefined') return `gea::host::throwGetPropertyOfNullish<bool>("${carrier.kind}")`
      const owner = generatedRecordReceiver(carrier, receiver)
      if (owner !== null) {
        const converted = operation.borrowedOwnKeyCall ? 'gea_own_key' : propertyKeyText(ctx, 'hasOwn', key)
        const membership = `gea::nativeDynamicHas(${owner}, ${converted}, /* includeExpandoPrototype */ false)`
        return `(${owner} ? ${membership} : gea::host::throwGetPropertyOfNullish<bool>(${owner}.isUndefined() ? "undefined" : "null"))`
      }
      throw createCppEmitBlockedError(
        'host-member-call:Object.hasOwn',
        `"${representationKey(carrier)}" has no native own property presence route`
      )
    }
    return evaluatedOnce(ctx, target, (receiver) => {
      const dispatch = render(carrier, receiver)
      if (!operation.borrowedOwnKeyCall) return dispatch
      return `([&]() { const auto gea_own_key = ${propertyKeyText(ctx, 'hasOwn', key)}; return ${dispatch}; })()`
    })
  }
  if (operation.borrowedOwnKeyCall) {
    const carrier = target.representation
    // The intrinsic singleton table is not the own-key table of a provider
    // instance. Keep the actual native instance operation outside this path
    // until the provider supplies an own-member/absence contract.
    if (carrier.kind === 'native-handle' && carrier.native !== null)
      throw createCppEmitBlockedError(
        'host-member-call:Object.hasOwn',
        'borrowed own membership on a native instance has no exact own-key projection'
      )
    if (
      carrier.kind === 'optional' &&
      key.representation.kind === 'dynamic' &&
      !ctx.constantTexts.has(key.value) &&
      !(carrier.payload.kind === 'dictionary' && carrier.payload.key === 'string' && carrier.payload.ownership === 'shared-refcount')
    )
      throw createCppEmitBlockedError(
        'host-member-call:Object.hasOwn',
        'borrowed own membership needs key coercion before checking the optional receiver'
      )
    // Shared record views carry null and undefined directly in Ref.
    // The descriptor helper reports absence for an empty Ref, so perform
    // the borrowed method's ToObject check after coercing the key.
    if (
      carrier.kind === 'class-ref' ||
      carrier.kind === 'record' ||
      carrier.kind === 'record-with-index' ||
      (carrier.kind === 'native-record-ref' && carrier.native === null)
    ) {
      if (carrier.ownership === 'shared-refcount') {
        const receiver = operandText(ctx, target)
        const converted = propertyKeyText(ctx, 'hasOwn', key)
        return (
          `([&]() { const auto gea_own_key = ${converted}; const auto& gea_own_receiver = ${receiver}; ` +
          'if (!gea_own_receiver) return gea::host::throwGetPropertyOfNullish<bool>(gea_own_receiver.isUndefined() ? "undefined" : "null"); ' +
          'return gea::nativeDynamicHas(gea_own_receiver, gea_own_key, /* includeExpandoPrototype */ false); })()'
        )
      }
    }
  }
  if (regexpRoleOf(target.representation) === 'pattern') {
    return `gea::nativeDynamicHas(${operandText(ctx, target)}, ${propertyKeyText(ctx, 'hasOwn', key)})`
  }
  if (target.representation.kind === 'native-handle')
    return nativeHandleShapeCallText(ctx, 'hasOwnProperty', target.representation.native ?? target.representation.protocol, [key])
  if (isNativeCallableCarrier(target.representation.kind))
    return callableShapeCallText(ctx, 'hasOwnProperty', operandText(ctx, target), [key])
  if (target.representation.kind === 'array-object') return arrayHasOwnText(ctx, target.representation, operandText(ctx, target), key)
  const view = objectViewOf(ctx, 'hasOwn', target, 'object')
  if (view.kind === 'dynamic') {
    const converted = propertyKeyText(ctx, 'hasOwn', key)
    if (operation.borrowedOwnKeyCall) return `gea::runtime::object::hasOwnProperty(${view.receiver}, ${converted})`
    return `gea::host::ObjectConstructor::hasOwn(${view.receiver}, ${converted})`
  }
  if (view.kind === 'dictionary') {
    // A dictionary answers membership itself, and for ANY key rather than only
    // a constant one: `has` is the table's own lookup, which is what
    // `HasOwnProperty` over an ordinary object with no prototype means.
    //
    // A number-keyed table's OWN Representation.kind is never literally
    // `'number'` -- there is no such carrier kind, a JS number is `scalar`
    // with `domain: 'number'` -- so it is matched by domain instead of by the
    // string/symbol carriers' direct kind equality below.
    const matches =
      view.representation.key === 'number'
        ? key.representation.kind === 'scalar' && key.representation.domain === 'number'
        : key.representation.kind === view.representation.key
    if (!matches) {
      if (view.representation.key === 'string' && view.representation.ownership === 'shared-refcount') {
        const receiver = operandText(ctx, target)
        const held = target.representation
        const table =
          held.kind === 'optional'
            ? `(${receiver}.has_value() ? *${receiver} : gea::host::throwGetPropertyOfNullish<${cppTypeOf(view.representation)}>("${held.absence}"))`
            : receiver
        // The borrowed intrinsic converts the key first. The Object static
        // first coerces its receiver to an object.
        const converted = `const auto gea_own_key = ${propertyKeyText(ctx, 'hasOwn', key)}; `
        return (
          `([&]() { ${operation.borrowedOwnKeyCall ? converted : ''}const auto& gea_own_table = ${table}; ` +
          'if (!gea_own_table) return gea::host::throwGetPropertyOfNullish<bool>(gea_own_table.isUndefined() ? "undefined" : "null"); ' +
          (operation.borrowedOwnKeyCall ? '' : converted) +
          'return gea::dictionary::hasOwnDocumentField(gea_own_table, gea_own_key); })()'
        )
      }
      return refuseDictionaryArm(
        'hasOwn',
        view,
        `the key carries "${representationKey(key.representation)}" rather than the table's "${view.representation.key}" key domain`
      )
    }
    // A string table may be a Document viewing an instance, whose inherited
    // getters `has` (the `in` operator's question) sees and `hasOwn` does not.
    return `${view.receiver}.${view.representation.key === 'string' ? 'hasOwn' : 'has'}(${operandText(ctx, key)})`
  }
  // A claim, not a fold: this decides whether the key is a name this backend
  // can resolve at compile time or must refuse below, so it must not see a
  // key text `constantTexts` only holds because the render minted it (e.g. a
  // folded `typeof` result reaching here as the tested key).
  const spelled = ctx.staticKeyTexts.get(key.value)
  const field = view.fields.find((candidate) => candidate.key === spelled)
  if (field !== undefined) return ownKeyPresenceText('hasOwn', view, field) ?? 'true'
  // Generated receivers can own extra properties outside their fixed layout.
  // Query that same native table instead of concluding absence from the type.
  const receiver = generatedNativeSidecarReceiver(ctx, target, 'Object.hasOwn')
  if (receiver !== null)
    return `gea::nativeDynamicHas(${receiver}, ${propertyKeyText(ctx, 'hasOwn', key)}, /* includeExpandoPrototype */ false)`
  if (spelled === undefined)
    return runtimeOwnKeyText(ctx, 'Object.hasOwn', key, view.fields, (field) => ownKeyPresenceText('hasOwn', view, field) ?? 'true')
  // An absent fixed key still observes ToObject. The false fold cannot
  // discard an optional receiver's otherwise unused unwrap and TypeError.
  return target.representation.kind === 'optional'
    ? `(${operandText(ctx, target)}.has_value() ? false : gea::host::throwGetPropertyOfNullish<bool>())`
    : 'false'
}

/**
 * A Math-shaped host method, materialized as a genuine captureless callable
 * VALUE rather than called -- for `getOwnPropertyDescriptor`'s own `.value`,
 * ECMA-262's declared `any` position (6.1.7.1), one of the four boundaries
 * where boxing is the correct carrier rather than the forbidden shortcut.
 *
 * The ABI is SYNTHESIZED rather than read off any declared signature, because
 * `HostMember`'s own `'method'` row states only a spelling and an arity, not
 * C++ parameter/result types -- and every intrinsic this arm reaches today
 * (`Math`'s own methods) really is `(number...) -> number`, the assumption
 * `gea_runtime.h`'s whole `Math` namespace and every one of its
 * `host-members.ts` rows already bakes in. A future protocol whose methods
 * are NOT all-double would need real per-member ABI data threaded through
 * `HostIntrinsicMember` -- this does not invent one, and would produce C++
 * that fails to compile for such a member rather than a silently wrong value,
 * which `hostFunctionValueText` returning `null` for an unbuilt shape already
 * guarantees.
 */
const mathShapedHostMethodValueText = (arity: number, spelling: string): string | null => {
  const parameter: Representation = { kind: 'scalar', domain: 'number' }
  // Built into a declared array: `Array.from` over an inferred literal element
  // is a different record carrier than `AbiParameter`.
  const parameters: AbiParameter[] = []
  for (let index = 0; index < arity; index += 1)
    parameters.push({ value: parameter, ownership: 'owned', passing: passingOf(parameter, 'owned') })
  const abi: CallableAbi = {
    parameters,
    result: parameter,
    receiver: null,
    restFrom: null
  }
  return hostFunctionValueText({ kind: 'function-value-dispatch', abi }, { kind: 'path', text: spelling })
}

/**
 * `Math.max`/`Math.min`/`Math.hypot` are the one exception `mathShapedHostMethodValueText`'s
 * own comment already flags as unbuilt: ECMA-262 declares each with a REST
 * parameter (`...values: number[]`), so `requiredArityOf` (host-protocols.ts)
 * correctly counts zero REQUIRED params -- but `gea_runtime.h` implements all
 * three as `gea::CallableObject<double(gea::Ref<gea::ArrayObject<double>>)>`
 * (`Math::max`/`min`/`hypot`, gea_runtime.h), one PACKED-ARRAY parameter, not
 * zero scalar ones. A zero-arity all-double wrapper compiles clean (nothing
 * checks a `CallableObject`'s signature against `arity` at build time) and
 * then fails to LINK the moment C++ actually resolves the call inside it --
 * `max_invoke`/`min_invoke`/`hypot_invoke` all take exactly one
 * `Ref<ArrayObject<double>>`, so `gea::host::Math::max()` (zero args) has no
 * overload. Named by protocol member rather than inferred from a signature
 * shape, for the same reason `mathShapedHostMethodValueText` does not invent
 * one: this is the one contained special case, not a general rule.
 */
const mathPackedRestMethods: ReadonlySet<string> = new Set(['max', 'min', 'hypot'])

const mathPackedRestHostMethodValueText = (spelling: string): string | null => {
  const element: Representation = { kind: 'scalar', domain: 'number' }
  const parameter: Representation = { kind: 'array-object', element, ownership: 'shared-refcount', extension: null }
  const abi: CallableAbi = {
    // `ownership` here is the ABI's own passing-mode override
    // (`cppAbiParameterType`, `types.ts`), separate from `parameter`'s own
    // representation ownership -- the real runtime signature takes a
    // `gea::Ref<gea::ArrayObject<double>>` (gea_runtime.h's own
    // `max`/`min`/`hypot` `CallableObject`), so this must match that
    // shared-refcount passing mode, not fall to `cppTypeOf`'s bare-value
    // default for `'owned'`.
    parameters: [{ value: parameter, ownership: 'shared-refcount' as const, passing: passingOf(parameter, 'shared-refcount') }],
    result: element,
    receiver: null,
    restFrom: null
  }
  return hostFunctionValueText({ kind: 'function-value-dispatch', abi }, { kind: 'path', text: spelling })
}

/**
 * The shared machinery `nativeHandleDescriptorText` and
 * `arrayObjectDescriptorText` both need: build the
 * `Object.getOwnPropertyDescriptor` result DIRECTLY in whatever record shape
 * the checker published for the call (`operation.result.representation` --
 * TS's own ambient `PropertyDescriptor | undefined`), rather than a native
 * `Descriptor` handle. Nothing converts a native record into the checker's
 * chosen shape (`hostResultText`, `emit-host-arity.ts`, only crosses
 * array/typed-array carriers), so building the wrong type here is a link
 * error, not a runtime one.
 *
 * A `record`/`record-with-index` carries its own `fields` inline; a
 * `native-record-ref` names a shape and goes through `recordFieldsOfShape`
 * instead, the same authority `knownDescriptorText` and
 * `cppRecordDeclarations` both read from (`records.ts`'s own header comment
 * on `recordFieldsOfShape`) -- so this is never a second, independently
 * drifting opinion about the descriptor's own layout.
 *
 * `aggregateOf`'s designated-init pattern mirrors `knownDescriptorText`'s
 * own a few lines below: every field not explicitly named defaults to its
 * declared type's own default (`gea::Optional<T>()` is absent, matching "no
 * accessor" for `get`/`set`, and "no id yet" for whichever `writable` /
 * `enumerable` / `configurable` field is not among the three passed).
 */
const descriptorAggregateBuilder = (
  ctx: EmitContext,
  resultRepresentation: Representation,
  contextLabel: string,
  operation?: CallOperation
): {
  readonly resultType: string
  readonly someText: (aggregate: string) => string
  readonly absentText: () => string
  readonly aggregateOf: (overrides: Readonly<Record<string, string>>, present: Readonly<Record<string, string>>) => string
  readonly convertValueField: (source: Representation, text: string) => string
  readonly attributeText: (key: string, has: string, value: string) => string
  readonly valueFieldRepresentation: Representation | null
  readonly accessorHalvesOf: (object: string) => { readonly overrides: Record<string, string>; readonly present: Record<string, string> }
} => {
  const optional = resultRepresentation.kind === 'optional' ? resultRepresentation : null
  const recordRepresentation = optional ? optional.payload : resultRepresentation
  const structNameAndFields = ((): {
    readonly structName: string
    readonly fields: readonly RecordField[]
    readonly ownership: Ownership
  } | null => {
    if (recordRepresentation.kind === 'record' || recordRepresentation.kind === 'record-with-index') {
      return {
        structName: cppRecordStructName(recordRepresentation.shapeId),
        fields: recordRepresentation.fields,
        ownership: recordRepresentation.ownership
      }
    }
    if (recordRepresentation.kind === 'native-record-ref') {
      const fields = recordFieldsOfShape(ctx.deriver, recordRepresentation.shapeId)
      if (fields === null) return null
      return {
        structName: recordRepresentation.native ?? cppRecordStructName(recordRepresentation.shapeId),
        fields,
        ownership: recordRepresentation.ownership
      }
    }
    return null
  })()
  if (structNameAndFields === null) {
    throw createCppEmitBlockedError(
      'host-member-call:Object.getOwnPropertyDescriptor',
      `${contextLabel} builds the descriptor as a native record, and the call's own published result is carried as ` +
        `"${representationKey(recordRepresentation)}" instead`
    )
  }
  const { structName, fields, ownership } = structNameAndFields
  const resultType = cppTypeOf(resultRepresentation)
  const someText = (aggregate: string): string => (optional ? `${resultType}(${aggregate})` : aggregate)
  const absentText = (): string => {
    if (optional === null) {
      throw createCppEmitBlockedError(
        'host-member-call:Object.getOwnPropertyDescriptor',
        `${contextLabel} whose result is not optional has no way to answer an absent key`
      )
    }
    return `${resultType}()`
  }
  // `records.ts`'s own struct-emission comment: presence bits follow every
  // value/index member "so existing aggregate initializers keep their
  // positional field layout; the conversion emitters that construct an
  // optional shape set these trailing bits explicitly after construction."
  // A field this arm actually populates (`value`/`writable`/`enumerable`/
  // `configurable` for a real descriptor) is meaningless without ALSO
  // setting its presence bit -- `d.value` and every other optional-field
  // read the emitter builds gates through `gea_present_<field>` before ever
  // looking at the value member (`emit-properties.ts`'s finite-record read),
  // so leaving it at its `= false` default answers `undefined` regardless of
  // what the value member holds. `present` states, per field key, the
  // boolean EXPRESSION its presence bit should hold (usually the literal
  // `'true'`, but a genuinely dynamic descriptor -- `dynamicDescriptorConversionText`
  // -- mirrors the native `Descriptor`'s own `hasX` flags instead).
  const aggregateOf = (overrides: Readonly<Record<string, string>>, present: Readonly<Record<string, string>>): string => {
    const fieldsText = fields
      .map((field) => `.${cppRecordFieldName(field.key)} = ${overrides[field.key] ?? `${cppTypeOf(field.value)}()`}`)
      .join(', ')
    const aggregate = `${structName}{${fieldsText}}`
    const built = ownership === 'shared-refcount' ? `gea::makeRef<${structName}>(${aggregate})` : aggregate
    // A field this record marks `required` was never given a presence bit at
    // all (`records.ts`'s own struct emission: `if (!field.required) ... bool
    // gea_present_<key>`), which is exactly the case for a descriptor whose
    // attributes are ALWAYS fully known -- an array's own "length", or a user
    // function's "name"/"length" -- so gate on the field's own required-ness,
    // not merely on whether `present` names it (every caller here states all
    // four keys in `present` unconditionally; a struct with no such member
    // would otherwise fail to compile, "no member named gea_present_<key>").
    const presentKeys = fields.filter((field) => present[field.key] !== undefined).map((field) => field.key)
    if (presentKeys.length === 0) return built
    const accessor = ownership === 'shared-refcount' ? '->' : '.'
    // `__gea_record`, not `__gea_desc`: the sidecar reader below binds
    // `const gea::PropertyDescriptor* __gea_desc` in the enclosing lambda and
    // then builds this record FROM it, so a same-named local here would shadow
    // the source inside its own initializer -- clang refuses "variable declared
    // with deduced type 'auto' cannot appear in its own initializer", which is
    // exactly how composed-field-descriptor.runtime.js failed to compile.
    const statements = presentKeys.map((key) => `__gea_record${accessor}${cppRecordFieldPresenceName(key)} = ${present[key]};`).join(' ')
    return `([&]() { auto __gea_record = ${built}; ${statements} return __gea_record; })()`
  }
  // The record's own `value` field carries whatever `objectDescriptorReturnTypeAt`
  // minted for the WHOLE call site -- a union across receivers when one call
  // (`describe`'s runtime key) reaches more than one arm here. A single arm's
  // own value text (a bare `double` cast, a boxed `gea::Value`, ...) carries a
  // narrower type than that union, so it must widen through the same
  // conversion `knownDescriptorText` already uses for its own "value" field,
  // rather than an implicit struct-literal conversion clang has none for.
  const valueField = fields.find((field) => field.key === 'value')
  const valueFieldRepresentation = valueField?.value ?? null
  // An attribute read back off a runtime `gea::PropertyDescriptor` (a
  // sidecar's own property) is a `bool` plus its presence flag. The record it
  // lands in spells the attribute either way: the ambient `PropertyDescriptor`
  // declares `writable?: boolean` (an `optional`, absent when the flag is
  // off), while the record `objectDescriptorReturnTypeAt` mints for an array
  // or object literal receiver declares it a required `boolean`. Only the
  // field's own carrier says which, so the spelling is read from it.
  const attributeText = (key: string, has: string, value: string): string => {
    const field = fields.find((candidate) => candidate.key === key)
    if (field === undefined || field.value.kind !== 'optional') return value
    const type = cppTypeOf(field.value)
    return `(${has} ? ${type}(${value}) : ${type}())`
  }
  const convertValueField = (source: Representation, text: string): string => {
    if (valueFieldRepresentation === null) {
      // A source-authenticated accessor descriptor states get/set rather
      // than a data value. aggregateOf ignores keys its native shape lacks.
      if (operation?.nativeAccessorObservation) return cppUndefinedValue
      throw createCppEmitBlockedError(
        'host-member-call:Object.getOwnPropertyDescriptor',
        `${contextLabel} descriptor names no "value" field to store into`
      )
    }
    if (representationKey(source) === representationKey(valueFieldRepresentation)) return text
    const converted = alignedValueText(ctx, 'host/emit-host-object.ts:853', source, valueFieldRepresentation, text)
    if (converted === null) {
      throw createCppEmitBlockedError(
        'host-member-call:Object.getOwnPropertyDescriptor',
        `${contextLabel} would store "${representationKey(source)}" into the descriptor's own "value" field carried as ` +
          `"${representationKey(valueFieldRepresentation)}", and no installed conversion performs that`
      )
    }
    return converted
  }
  /**
   * The `get`/`set` halves of a runtime `gea::PropertyDescriptor` (`object`
   * names a `const gea::PropertyDescriptor&`), as the record's callable
   * fields and their presence bits. An accessor property's descriptor states
   * no `value`, so a reader of `typeof desc.get` would otherwise find nothing.
   * A record whose half is carried as some other callable type has no
   * spelling here and keeps the half absent, exactly as before.
   */
  const accessorHalvesOf = (object: string): { readonly overrides: Record<string, string>; readonly present: Record<string, string> } => {
    const overrides: Record<string, string> = {}
    const present: Record<string, string> = {}
    const halves = [
      { key: 'get', has: 'hasGet', helper: 'descriptorGetCallable', type: 'gea::CallableObject<gea::Value()>' },
      { key: 'set', has: 'hasSet', helper: 'descriptorSetCallable', type: 'gea::CallableObject<void(gea::Value)>' }
    ] as const
    for (const half of halves) {
      const field = fields.find((candidate) => candidate.key === half.key)
      if (field === undefined) continue
      const carried = field.value.kind === 'optional' ? field.value.payload : field.value
      const observed = operation?.nativeAccessorObservation?.halves.find((candidate) => candidate.half === half.key)
      if (observed !== undefined) {
        if (representationKey(carried) !== representationKey(observed.target))
          throw createCppEmitBlockedError(
            `conversion:${observed.conversion}`,
            'a reflected accessor field changed its published Function carrier'
          )
        const built = nativeAccessorObservedFunctionText(ctx, observed, object)
        const fieldType = cppTypeOf(field.value)
        const presentFunction = `(${object}.${half.has} && static_cast<bool>(${object}.${half.key === 'get' ? 'nativeGet' : 'nativeSet'}))`
        overrides[half.key] = field.value.kind === 'optional' ? `(${presentFunction} ? ${fieldType}(${built}) : ${fieldType}())` : built
        present[half.key] = `${object}.${half.has}`
        continue
      }
      if (cppTypeOf(carried) !== half.type) continue
      const built = `gea::${half.helper}(${object})`
      const fieldType = cppTypeOf(field.value)
      // A complete accessor property states both halves, and a missing one is
      // present as `undefined` (10.1.6.3): the key is there, the callable is not.
      const native = half.key === 'get' ? 'nativeGet' : 'nativeSet'
      const callable = `(${object}.${half.has} && (static_cast<bool>(${object}.${half.key}) || static_cast<bool>(${object}.${native})))`
      overrides[half.key] = field.value.kind === 'optional' ? `(${callable} ? ${fieldType}(${built}) : ${fieldType}())` : built
      present[half.key] = `${object}.${half.has}`
    }
    return { overrides, present }
  }
  return { resultType, someText, absentText, aggregateOf, convertValueField, attributeText, valueFieldRepresentation, accessorHalvesOf }
}

/**
 * The descriptor a native-handle intrinsic's own member answers
 * `getOwnPropertyDescriptor` with, from the SAME static table
 * `nativeHandleShapeCallText`'s `hasOwnProperty` reads
 * (`ctx.hosts.intrinsicMembers`) -- see that table's own comment for where it
 * comes from. The two ECMA-262 attribute sets this backend states (21.3.1's
 * value constants; 10.2.4's builtin methods) are exactly the two
 * `HostIntrinsicMember.kind` arms, so the classification IS the descriptor.
 *
 * The result is built DIRECTLY in whatever record shape the checker
 * published for this call (`operation.result.representation` -- TS's own
 * ambient `PropertyDescriptor | undefined`, e.g. `gea_record_type_50`),
 * never a native `Descriptor` handle: nothing converts that native shape
 * into the checker's record (`hostResultText` only crosses array/typed-array
 * carriers), so building the wrong type here is a link error, not a runtime
 * one. `aggregateOf` mirrors `knownDescriptorText`'s own designated-init
 * pattern a few lines below: every field not explicitly named defaults to
 * its declared type's own default (`gea::Optional<T>()` is absent, matching
 * "no accessor" for `get`/`set`).
 *
 * A literal key folds at compile time; a runtime key (every call this
 * program makes reaches here through `describe`'s shared, unioned parameter,
 * so its key is a runtime string, never a literal) becomes a switch over the
 * same finite list `nativeHandleShapeCallText` switches over.
 */
/**
 * One host intrinsic member as the runtime sees it: its value boxed as a
 * `gea::Value`, and the three attributes ECMA-262 gives it by default (a
 * 21.3.1-style constant is non-writable, non-enumerable, non-configurable; a
 * builtin's own method is writable, non-enumerable, configurable, 10.2.4).
 *
 * This is the ONE place a member's value spelling and its attribute defaults
 * are stated together, because two readers need both and must never
 * disagree: `Object.getOwnPropertyDescriptor(Math, k)` (the descriptor built
 * below) and a COMPUTED-key access -- `obj[name]`, `obj[name] = v`,
 * `delete obj[name]` over a namespace-shaped native-handle
 * (`emit-host-properties.ts`, `emit-dynamic-properties.ts`) -- where
 * a conformance check that verifies a property descriptor reads the member
 * back, writes a fresh value to
 * probe writability and deletes it to probe configurability. Both answer from
 * this table; a member whose descriptor says non-writable and whose store
 * then succeeded would be a lie the harness detects.
 */
export interface IntrinsicMemberValue {
  readonly value: string
  readonly writable: boolean
  readonly enumerable: boolean
  readonly configurable: boolean
}

export const intrinsicMemberValueOf = (
  ctx: EmitContext,
  protocol: string,
  found: HostIntrinsicMember,
  site: string
): IntrinsicMemberValue => {
  const host = hostMemberOf(ctx.hosts.members, protocol, found.name)
  if (found.kind === 'value') {
    if (host?.kind !== 'property' || host.emit === null) {
      throw createCppEmitBlockedError(
        `host-invocation:${protocol}.${found.name}`,
        `${site}: "${protocol}.${found.name}" is a reflectable data member with no host property row to read its value from`
      )
    }
    return {
      value: `gea::Value::box(gea::Value::Tag::Number, static_cast<double>(${host.emit}))`,
      writable: false,
      enumerable: false,
      configurable: false
    }
  }
  if (host === undefined && protocol.endsWith('.prototype')) {
    const callable = hostPrototypeMethodValueText('void()', protocol, found.name, hostIntrinsicLengthOf(protocol, found.name, found.arity))
    return { value: `gea::Value::box(gea::Value::Tag::Function, ${callable})`, writable: true, enumerable: false, configurable: true }
  }
  const emit = host?.kind === 'property' ? host.emit : host?.kind === 'method' ? host.emit : null
  if (emit === null) {
    throw createCppEmitBlockedError(
      `host-invocation:${protocol}.${found.name}`,
      `${site}: "${protocol}.${found.name}" is a reflectable method with no host row stating a callable spelling to build a value from`
    )
  }
  const arity = host?.kind === 'method' && typeof host.arity === 'number' ? host.arity : (found.arity ?? 0)
  const callable =
    protocol === 'Math' && mathPackedRestMethods.has(found.name)
      ? mathPackedRestHostMethodValueText(emit)
      : mathShapedHostMethodValueText(arity, emit)
  if (callable === null) {
    throw createCppEmitBlockedError(
      `host-invocation:${protocol}.${found.name}`,
      `${site}: "${protocol}.${found.name}" has no callable-value rendering for its own value`
    )
  }
  return { value: `gea::Value::box(gea::Value::Tag::Function, ${callable})`, writable: true, enumerable: false, configurable: true }
}

const nativeHandleDescriptorText = (ctx: EmitContext, protocol: string, key: IrOperand, operation: CallOperation): string => {
  const resultRepresentation = operation.result?.representation ?? null
  if (resultRepresentation === null) {
    throw createCppEmitBlockedError(
      'host-member-call:Object.getOwnPropertyDescriptor',
      `"Object.getOwnPropertyDescriptor" of "${protocol}" published no result to build a descriptor into`
    )
  }
  const { resultType, someText, absentText, aggregateOf, attributeText, convertValueField } = descriptorAggregateBuilder(
    ctx,
    resultRepresentation,
    `"Object.getOwnPropertyDescriptor" of "${protocol}"`
  )
  const absent = absentText()
  // Every value here is a box (a member's own boxed value, or the sidecar's
  // stored one); the published `value` field may be the union of the
  // intrinsic's member types with a boxed remainder, so each is converted
  // into the field's own carrier rather than assigned as a bare `gea::Value`.
  const boxed = (text: string): string => convertValueField(dynamicCarrier, text)
  const descriptorOf = (found: HostIntrinsicMember): string => {
    const member = intrinsicMemberValueOf(ctx, protocol, found, `"Object.getOwnPropertyDescriptor" of "${protocol}"`)
    return someText(
      aggregateOf(
        {
          value: boxed(member.value),
          writable: String(member.writable),
          enumerable: String(member.enumerable),
          configurable: String(member.configurable)
        },
        { value: 'true', writable: 'true', enumerable: 'true', configurable: 'true' }
      )
    )
  }
  const members = ctx.hosts.intrinsicMembers.get(protocol) ?? []
  const site = `"Object.getOwnPropertyDescriptor" of "${protocol}"`
  // A claim, not a fold: this decides whether a non-configurable member folds
  // to a compile-time descriptor below or falls through to the sidecar/switch
  // dispatch, so it must not see a key text `constantTexts` only holds because
  // the render minted it (e.g. a folded `typeof` result reaching here as the key).
  const spelled = ctx.staticKeyTexts.get(key.value)
  const named = spelled === undefined ? undefined : members.find((candidate) => candidate.name === spelled)
  // A non-configurable, non-writable member is the one own property nothing
  // can change, so its descriptor folds at compile time. Every other key is
  // asked of the intrinsic's dynamic-property sidecar first: a member
  // `delete`d through a runtime key is absent, and one overridden (or a key
  // `Object.defineProperty` added) answers with the descriptor the sidecar
  // holds -- `hasOwnProperty` (`object-protocol.ts`) consults the same table
  // in the same order, so the two never disagree about membership.
  if (named !== undefined) {
    const fixed = intrinsicMemberValueOf(ctx, protocol, named, site)
    if (!fixed.configurable && !fixed.writable) return descriptorOf(named)
  }
  if (members.length === 0 && !hasIntrinsicSidecarAccess(ctx.hosts.members, protocol)) return absent
  const sidecarDescriptor = someText(
    aggregateOf(
      {
        value: boxed('__gea_own.value'),
        writable: attributeText('writable', '__gea_own.hasWritable', '__gea_own.writable'),
        enumerable: attributeText('enumerable', '__gea_own.hasEnumerable', '__gea_own.enumerable'),
        configurable: attributeText('configurable', '__gea_own.hasConfigurable', '__gea_own.configurable')
      },
      {
        value: '__gea_own.hasValue',
        writable: '__gea_own.hasWritable',
        enumerable: '__gea_own.hasEnumerable',
        configurable: '__gea_own.hasConfigurable'
      }
    )
  )
  const arms = members
    .map((candidate) => `if (__gea_name == ${cppStringLiteral(candidate.name)}) return ${descriptorOf(candidate)};`)
    .join(' ')
  return (
    `([&]() -> ${resultType} { const gea::PropertyKey __gea_key = ${propertyKeyOperandText(ctx, key, site)}; ` +
    `auto& __gea_side = gea::detail::hostIntrinsicSidecar(${cppStringLiteral(protocol)}); ` +
    `{ gea::PropertyDescriptor __gea_own; if (__gea_side.ownDescriptor(__gea_key, __gea_own)) return ${sidecarDescriptor}; } ` +
    `if (__gea_side.isRemoved(__gea_key) || __gea_key.isSymbol()) return ${absent}; ` +
    `const std::string& __gea_name = __gea_key.text(); ${arms} return ${absent}; })()`
  )
}

/**
 * The descriptor an `array-object` receiver answers with -- built the same
 * way `nativeHandleDescriptorText` builds its own, directly into whatever
 * record shape the checker published for this call rather than a native
 * `Descriptor` handle (see that function's own header comment for why).
 *
 * The TRUE intrinsic own-property set of an Array instance (ECMA-262
 * 10.4.1) is its numeric indices and its own `length`. `join`, `push`, and
 * every other `Array.prototype` member are inherited, never an array
 * INSTANCE's own property. Additional own properties installed through the
 * native identity sidecar (notably GetTemplateObject's non-enumerable `raw`)
 * are read from that same sidecar rather than being guessed absent.
 *
 * `Array.prototype` uses the same native array carrier. Its own method
 * descriptors are installed on its stable identity sidecar, so this lookup
 * also serves the intrinsic without guessing its origin from a source name.
 *
 * A canonical index literal (`arr[0]`, `arr.getOwnPropertyDescriptor(arr,
 * "0")`) answers a REAL data descriptor -- ECMA-262 10.4.1: `{writable: true,
 * enumerable: true, configurable: true}` -- guarded at runtime by
 * `ArrayObject::hasElement`, the exact presence test `elementAt` aborts on the
 * negation of (`emit-carrier-members.ts`'s own `absentCapableElementText`
 * uses the same pair for an ordinary `arr[i]` read), so "present" can never
 * drift between an ordinary element read and this descriptor. A runtime key
 * goes through the runtime's one canonical Array-index parser before the
 * identity sidecar fallback, so `"0"`, `"length"`, `"raw"`, and an absent
 * string key all observe the same own-property set as their literal forms.
 */
const arrayObjectDescriptorText = (
  ctx: EmitContext,
  receiver: string,
  representation: Extract<Representation, { kind: 'array-object' }>,
  key: IrOperand,
  operation: CallOperation
): string => {
  const snapshot = nativeArrayDescriptorSnapshotText(ctx, operation, receiver)
  if (snapshot !== null) return snapshot
  const resultRepresentation = operation.result?.representation ?? null
  if (resultRepresentation === null) {
    throw createCppEmitBlockedError(
      'host-member-call:Object.getOwnPropertyDescriptor',
      '"Object.getOwnPropertyDescriptor" of an array published no result to build a descriptor into'
    )
  }
  const { resultType, someText, absentText, aggregateOf, convertValueField, attributeText, valueFieldRepresentation } =
    descriptorAggregateBuilder(ctx, resultRepresentation, '"Object.getOwnPropertyDescriptor" of an array')
  const absent = absentText()
  const accessor = memberAccessOperator(representation.ownership)
  const writable = `gea::nativeOwnFieldsWritable(${receiver})`
  const sidecarDescriptor = (): string => {
    const aggregate = aggregateOf(
      {
        value: convertValueField({ kind: 'dynamic', reason: 'opt-in-fallback' }, '__gea_native->value'),
        writable: attributeText('writable', '__gea_native->hasWritable', '__gea_native->writable'),
        enumerable: attributeText('enumerable', '__gea_native->hasEnumerable', '__gea_native->enumerable'),
        configurable: attributeText('configurable', '__gea_native->hasConfigurable', '__gea_native->configurable')
      },
      {
        value: '__gea_native->hasValue',
        writable: '__gea_native->hasWritable',
        enumerable: '__gea_native->hasEnumerable',
        configurable: '__gea_native->hasConfigurable'
      }
    )
    const call = `gea::nativeOwnPropertyDescriptor(${receiver}, ${propertyKeyText(ctx, 'getOwnPropertyDescriptor', key)})`
    return (
      `([&]() -> ${resultType} { const auto __gea_native = ${call}; ` +
      `if (!__gea_native.has_value()) return ${absent}; return ${someText(aggregate)}; })()`
    )
  }
  const lengthDescriptor = (): string => {
    // The raw read is always a plain `double` -- `length()`'s own C++ return
    // type -- widened into whatever the descriptor's own "value" field is
    // ACTUALLY carried as for this call (a bare `double` when this is the
    // only arm reaching the call site, a wider union when `describe`'s
    // runtime key also reaches an object/function arm).
    const value = convertValueField({ kind: 'scalar', domain: 'number' }, `static_cast<double>(${receiver}${accessor}length())`)
    // ECMA-262 10.4.1: an Array's own "length" is {writable: true, enumerable: false, configurable: false}.
    return someText(
      aggregateOf(
        { value, writable, enumerable: 'false', configurable: 'false' },
        { value: 'true', writable: 'true', enumerable: 'true', configurable: 'true' }
      )
    )
  }
  // ECMA-262 10.4.1: a numeric index is {writable: true, enumerable: true,
  // configurable: true} when present, absent (never a partial descriptor)
  // otherwise -- `hasElement` is the exact presence test `elementAt` aborts
  // on the negation of, so the guard and the read can never disagree.
  const indexDescriptor = (index: string): string => {
    const descriptorWith = (value: string): string =>
      someText(
        aggregateOf(
          { value, writable, enumerable: 'true', configurable: writable },
          { value: 'true', writable: 'true', enumerable: 'true', configurable: 'true' }
        )
      )
    const value = convertValueField(representation.element, `${receiver}${accessor}elementAt(${index})`)
    // A malformed escape creates a PRESENT index whose value is undefined.
    // `elementAt` intentionally refuses that value under the checker's
    // string-only indexed type, so reflection must consult the explicit bit
    // first and build the descriptor's dynamic value without reading the
    // placeholder string cell. That bit is only ever set on a template's
    // raw-strings array; a descriptor whose "value" field cannot hold
    // `undefined` at all (a `number[]` literal's own minted record) is one
    // no such array reaches, and the branch is not spelled for it.
    const undefinedNode =
      valueFieldRepresentation === null
        ? undefined
        : (ctx as HostObjectContext).hostObjectWalkPlan?.routes
            .get(hostObjectRouteKey(representation, 'array-undefined'))
            ?.get(structuralConversionKey({ kind: 'undefined' }, valueFieldRepresentation))
    const undefinedValue = undefinedNode === undefined ? null : recipeText(ctx, undefinedNode, cppUndefinedValue)
    if (undefinedValue === null) return descriptorWith(value)
    return `(${receiver}${accessor}elementIsUndefined(static_cast<std::size_t>(${index})) ? ${descriptorWith(undefinedValue)} : ${descriptorWith(value)})`
  }
  // A claim, not a fold: this decides whether the key is "length", a canonical
  // index, or falls through to the runtime prelude below, so it must not see a
  // key text `constantTexts` only holds because the render minted it (e.g. a
  // folded `typeof` result reaching here as the tested key).
  const spelled = ctx.staticKeyTexts.get(key.value)
  if (spelled !== undefined) {
    if (spelled === 'length') return lengthDescriptor()
    const index = canonicalIndexLiteral(spelled)
    return index === null ? sidecarDescriptor() : `(${receiver}${accessor}hasElement(${index}) ? ${indexDescriptor(index)} : ${absent})`
  }
  const prelude = stringKeyPreludeText(ctx, key, '"Object.getOwnPropertyDescriptor" of an array', absent)
  const runtimeIndex = 'static_cast<double>(__gea_index)'
  return (
    `([&]() -> ${resultType} { ${prelude} if (__gea_key == "length") return ${lengthDescriptor()}; ` +
    `std::size_t __gea_index = 0; if (gea::detail::arrayIndexOfKey(gea::PropertyKey::string(__gea_key), __gea_index)) ` +
    `return ${receiver}${accessor}hasElement(${runtimeIndex}) ? ${indexDescriptor(runtimeIndex)} : ${absent}; ` +
    `return ${sidecarDescriptor()}; })()`
  )
}

/**
 * `Object.getOwnPropertyDescriptor` over a KNOWN (record, class-instance)
 * receiver -- the static half `emit-dynamic-properties.ts`'s
 * `finiteRecordUnionGetText` already renders for an ordinary member read,
 * adapted to build the four-field descriptor
 * `objectDescriptorReturnTypeAt` (`normalize/producers/shared.ts`) minted
 * for THIS call, rather than a bare member value.
 *
 * A literal key naming a declared field answers from that field directly,
 * with the ECMA-262 default data-descriptor attributes a plain object
 * literal's own property gets (10.1.11: `{writable:true, enumerable:true,
 * configurable:true}` -- this arm never runs for a key a `defineProperty`
 * call gave non-default attributes, because such a key names no declared
 * field and takes the sidecar arm below instead), gated by the field's own
 * presence bit when the field is declared optional. A runtime key switches
 * over the receiver's declared fields the same way `finiteRecordUnionGetText`
 * does for a plain read. A key -- literal or runtime -- naming no declared
 * field falls through to the object's dynamic-property sidecar, the one
 * place a key `Object.defineProperty` added after the fact lives, and reads
 * its `gea::PropertyDescriptor` back field-for-field: that boxed `value` is
 * the one accepted, bounded exception this feature carries (matching the
 * sidecar's own storage, `objectDescriptorReturnTypeAt`'s own header), never
 * a widening of a field this compiler already knows the type of.
 */
const knownDescriptorText = (
  ctx: EmitContext,
  member: string,
  view: Extract<ObjectView, { kind: 'known' }>,
  key: IrOperand,
  operation: CallOperation
): string => {
  const resultRepresentation = operation.result?.representation ?? null
  if (resultRepresentation === null) {
    throw createCppEmitBlockedError(
      `host-member-call:Object.${member}`,
      `"Object.${member}" published no result to build a descriptor into`
    )
  }
  const { resultType, someText, absentText, aggregateOf, convertValueField, attributeText, accessorHalvesOf } = descriptorAggregateBuilder(
    ctx,
    resultRepresentation,
    `"Object.${member}" of a known receiver`,
    operation
  )
  const aggregateFor = (valueSource: Representation, valueText: string, attributes: string): string =>
    aggregateOf(
      {
        value: convertValueField(valueSource, valueText),
        writable: attributeText('writable', 'true', `${attributes}.writable`),
        enumerable: attributeText('enumerable', 'true', `${attributes}.enumerable`),
        configurable: attributeText('configurable', 'true', `${attributes}.configurable`)
      },
      { value: 'true', writable: 'true', enumerable: 'true', configurable: 'true' }
    )
  // `gea::PropertyDescriptor::value` (gea_runtime.h) is a bare `gea::Value` --
  // ECMA-262's own descriptor stores `value` as `any`, and `Object.defineProperty`
  // only ever reaches the sidecar for a key with no declared field to type it
  // from (`definePropertyText`'s "known" arm), so a boxed carrier is this
  // path's genuinely correct, bounded source.
  const dynamicValueRepresentation: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
  const ownAccessorKeys = view.representation.kind === 'record' ? view.representation.accessors.map((accessor) => accessor.key) : []
  const sidecarText = (): string => {
    if (view.accessor !== '->') {
      throw createCppEmitBlockedError(
        `host-member-call:Object.${member}`,
        `"Object.${member}" of a "${representationKey(view.representation)}" carrier has an "owned" receiver; a ` +
          "dynamic-property sidecar needs the object's own shared identity to key on"
      )
    }
    const propertyKey = propertyKeyText(ctx, member, key)
    const halves = accessorHalvesOf('(*__gea_desc)')
    const fromDescriptor = aggregateOf(
      {
        value: convertValueField(dynamicValueRepresentation, '__gea_desc->value'),
        writable: attributeText('writable', '__gea_desc->hasWritable', '__gea_desc->writable'),
        enumerable: attributeText('enumerable', '__gea_desc->hasEnumerable', '__gea_desc->enumerable'),
        configurable: attributeText('configurable', '__gea_desc->hasConfigurable', '__gea_desc->configurable'),
        ...halves.overrides
      },
      {
        value: '__gea_desc->hasValue',
        writable: '__gea_desc->hasWritable',
        enumerable: '__gea_desc->hasEnumerable',
        configurable: '__gea_desc->hasConfigurable',
        ...halves.present
      }
    )
    // A literal's own accessor is an own property with no field and no
    // sidecar entry; the struct's own descriptor hook answers it, with the
    // expando consulted after, which is `nativeOwnPropertyDescriptor`'s order.
    if (ownAccessorKeys.length > 0) {
      return (
        `([&]() -> ${resultType} { const auto __gea_found = gea::nativeOwnPropertyDescriptor(${view.receiver}, ${propertyKey}); ` +
        `if (!__gea_found.has_value()) return ${absentText()}; ` +
        `const gea::PropertyDescriptor* __gea_desc = &*__gea_found; ` +
        `return ${someText(fromDescriptor)}; })()`
      )
    }
    return (
      `([&]() -> ${resultType} { const auto __gea_expando = gea::detail::expandoFor(gea::refCastToVoid(${view.receiver}), false); ` +
      `if (!__gea_expando) return ${absentText()}; ` +
      `const gea::PropertyDescriptor* __gea_desc = __gea_expando->ownProperty(${propertyKey}); ` +
      `if (__gea_desc == nullptr) return ${absentText()}; ` +
      `return ${someText(fromDescriptor)}; })()`
    )
  }
  // A claim, not a fold: this decides whether the key names a declared field
  // below or falls through to the dynamic-property sidecar, so it must not see
  // a key text `constantTexts` only holds because the render minted it (e.g. a
  // folded `typeof` result reaching here as the tested key).
  const literalKey = ctx.staticKeyTexts.get(key.value)
  if (literalKey !== undefined) {
    const field = view.fields.find((candidate) => candidate.key === literalKey)
    if (field === undefined) return sidecarText()
    const { text, representation: valueSource } = getOwnValue(ctx, view, field)
    const attributes = `${view.receiver}${view.accessor}${cppRecordFieldAttributesName(field.key)}`
    const aggregate = someText(aggregateFor(valueSource, text, attributes))
    const presence = ownKeyPresenceText(member, view, field)
    return presence === null ? aggregate : `(${presence} ? ${aggregate} : ${absentText()})`
  }
  if (key.representation.kind !== 'string') {
    throw createCppEmitBlockedError(
      `host-member-call:Object.${member}`,
      `"Object.${member}" of a known receiver received a key carried as "${representationKey(key.representation)}" rather ` +
        'than a string, and ToPropertyKey of anything else runs ToPrimitive, which this backend does not perform'
    )
  }
  const fields = ownKeyFields(view)
  if (fields.length === 0) return sidecarText()
  const runtimeKey = operandText(ctx, key)
  const arms = fields
    .map((field) => {
      const { text, representation: valueSource } = getOwnValue(ctx, view, field)
      const attributes = `${view.receiver}${view.accessor}${cppRecordFieldAttributesName(field.key)}`
      const aggregate = someText(aggregateFor(valueSource, text, attributes))
      const presence = ownKeyPresenceText(member, view, field)
      const answer = presence === null ? aggregate : `(${presence} ? ${aggregate} : ${absentText()})`
      return `if (__gea_key == ${cppStringLiteral(field.key)}) return ${answer};`
    })
    .join(' ')
  return `([&]() -> ${resultType} { const std::string& __gea_key = ${runtimeKey}; ${arms} return ${sidecarText()}; })()`
}

/**
 * `Object.getOwnPropertyDescriptor` of a genuinely dynamic (boxed
 * `gea::Value`) receiver -- e.g. `Array.from`, built as a real boxed
 * function value by `dynamicHostFunctionValueText` because its call-site
 * arity has no fixed ABI (one of the four sanctioned dynamic boundaries).
 * The runtime answers with its OWN `gea::Optional<Descriptor>`
 * (`Descriptor` inherits `PropertyDescriptor`'s real fields, `gea_runtime.h`
 * ~line 7790) computed at RUNTIME, since a dynamic receiver's own property
 * set cannot be enumerated statically -- but every arm a single call site
 * dispatches across (via `describe`'s own unioned parameter, when Math,
 * Array.prototype AND a dynamic function value all reach the same
 * `getOwnPropertyDescriptor` call) must share ONE C++ return type, so this
 * converts that native descriptor into the SAME checker-published record
 * shape `nativeHandleDescriptorText`/`arrayObjectDescriptorText` build into,
 * field for field, off `Descriptor`'s own `hasX` presence flags (6.2.6:
 * "states false" and "states nothing" are different, so a bare `bool` read
 * would silently invent an attribute the descriptor never claimed).
 *
 * `get`/`set` come across through `accessorHalvesOf`, the one bridge from a
 * runtime descriptor's accessor halves to the record's callable fields.
 */
const dynamicDescriptorConversionText = (
  ctx: EmitContext,
  member: string,
  receiver: string,
  key: IrOperand,
  operation: CallOperation,
  nativeDescriptorCall?: string
): string => {
  const resultRepresentation = operation.result?.representation ?? null
  if (resultRepresentation === null) {
    throw createCppEmitBlockedError(
      `host-member-call:Object.${member}`,
      `"Object.${member}" of a dynamic receiver published no result to build a descriptor into`
    )
  }
  const { resultType, someText, absentText, aggregateOf, attributeText, convertValueField, accessorHalvesOf } = descriptorAggregateBuilder(
    ctx,
    resultRepresentation,
    `"Object.${member}" of a dynamic receiver`,
    operation
  )
  const nativeCall = nativeDescriptorCall ?? `gea::host::ObjectConstructor::${member}(${receiver}, ${propertyKeyText(ctx, member, key)})`
  const halves = accessorHalvesOf('static_cast<const gea::PropertyDescriptor&>(*__gea_native)')
  const aggregate = aggregateOf(
    {
      // The runtime's own descriptor keeps `value` boxed (`gea::Value`) even
      // though the call-site result may have narrowed the field to a typed
      // carrier -- exactly the widening `nativeHandleDescriptorText`'s `boxed`
      // helper already performs for a host member's own value. Without this,
      // an unboxed `gea::Value` reaches a struct literal typed `double` or
      // `std::string` and clang refuses the initializer outright.
      value: convertValueField(dynamicCarrier, '__gea_native->value'),
      writable: attributeText('writable', '__gea_native->hasWritable', '__gea_native->writable'),
      enumerable: attributeText('enumerable', '__gea_native->hasEnumerable', '__gea_native->enumerable'),
      configurable: attributeText('configurable', '__gea_native->hasConfigurable', '__gea_native->configurable'),
      ...halves.overrides
    },
    {
      value: '__gea_native->hasValue',
      writable: '__gea_native->hasWritable',
      enumerable: '__gea_native->hasEnumerable',
      configurable: '__gea_native->hasConfigurable',
      ...halves.present
    }
  )
  return (
    `([&]() -> ${resultType} { const auto __gea_native = ${nativeCall}; ` +
    `if (!__gea_native.has_value()) return ${absentText()}; ` +
    `return ${someText(aggregate)}; })()`
  )
}

/** The same descriptor projection for a native object that keeps its concrete carrier (Pattern's lastIndex is the measured case). */
const nativeDescriptorConversionText = (
  ctx: EmitContext,
  member: string,
  receiver: string,
  key: IrOperand,
  operation: CallOperation
): string => {
  const resultRepresentation = operation.result?.representation ?? null
  if (resultRepresentation === null) {
    throw createCppEmitBlockedError(
      `host-member-call:Object.${member}`,
      `"Object.${member}" of a native receiver published no result to build a descriptor into`
    )
  }
  const { resultType, someText, absentText, aggregateOf, attributeText, convertValueField } = descriptorAggregateBuilder(
    ctx,
    resultRepresentation,
    `"Object.${member}" of a native receiver`
  )
  const aggregate = aggregateOf(
    {
      // Same widening `dynamicDescriptorConversionText` performs, for the
      // identical reason: `gea::nativeOwnPropertyDescriptor` answers with a
      // boxed `Descriptor` regardless of what typed carrier the call site's
      // own result narrowed "value" to.
      value: convertValueField(dynamicCarrier, '__gea_native->value'),
      writable: attributeText('writable', '__gea_native->hasWritable', '__gea_native->writable'),
      enumerable: attributeText('enumerable', '__gea_native->hasEnumerable', '__gea_native->enumerable'),
      configurable: attributeText('configurable', '__gea_native->hasConfigurable', '__gea_native->configurable')
    },
    {
      value: '__gea_native->hasValue',
      writable: '__gea_native->hasWritable',
      enumerable: '__gea_native->hasEnumerable',
      configurable: '__gea_native->hasConfigurable'
    }
  )
  return (
    `([&]() -> ${resultType} { const auto __gea_native = gea::nativeOwnPropertyDescriptor(${receiver}, ` +
    `${propertyKeyText(ctx, member, key)}); if (!__gea_native.has_value()) return ${absentText()}; return ${someText(aggregate)}; })()`
  )
}

/**
 * Every native callable carrier whose identity owns an ordinary Function
 * property table -- including the one that is nothing BUT that identity. A
 * builtin with no single calling convention (`Array.from`) is carried as
 * `callable-identity`, and the table a descriptor read walks is the same
 * table; only the step that reaches it differs, since there is no thunk to
 * ask for `name`/`length` and no callable to box as the accessor receiver.
 */
const callableObjectCarrier = (representation: Representation): boolean =>
  representation.kind === 'function' ||
  representation.kind === 'function-family' ||
  representation.kind === 'function-value-family' ||
  representation.kind === 'function-value-dispatch' ||
  representation.kind === 'function-and-constructor' ||
  representation.kind === 'callable-identity'

/**
 * `Object.getOwnPropertyDescriptor` over a callable's CURRENT identity-owned
 * property table.
 *
 * `name` and `length` begin with their 10.2.10 descriptors, but both are
 * configurable: delete/redefine must therefore be observed from the table,
 * not reconstructed from immutable thunk facts. The same lookup also covers
 * expandos and the non-configurable `prototype` installed for a carrier that
 * retains both [[Call]] and [[Construct]]. The callable itself never widens to
 * Value; only a descriptor's language-level `value: any` field is dynamic.
 */
const callableDescriptorText = (
  ctx: EmitContext,
  representation: Representation,
  receiver: string,
  key: IrOperand,
  operation: CallOperation
): string => {
  const resultRepresentation = operation.result?.representation ?? null
  if (resultRepresentation === null) {
    throw createCppEmitBlockedError(
      'host-member-call:Object.getOwnPropertyDescriptor',
      '"Object.getOwnPropertyDescriptor" of a function published no result to build a descriptor into'
    )
  }
  const { resultType, someText, absentText, aggregateOf, convertValueField, attributeText } = descriptorAggregateBuilder(
    ctx,
    resultRepresentation,
    '"Object.getOwnPropertyDescriptor" of a function'
  )
  const dynamic: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
  const aggregate = aggregateOf(
    {
      value: convertValueField(dynamic, '__gea_descriptor->dataValue()'),
      writable: attributeText('writable', '__gea_descriptor->hasWritable', '__gea_descriptor->writable'),
      enumerable: attributeText('enumerable', '__gea_descriptor->hasEnumerable', '__gea_descriptor->enumerable'),
      configurable: attributeText('configurable', '__gea_descriptor->hasConfigurable', '__gea_descriptor->configurable')
    },
    {
      value: '__gea_descriptor->hasValue',
      writable: '__gea_descriptor->hasWritable',
      enumerable: '__gea_descriptor->hasEnumerable',
      configurable: '__gea_descriptor->hasConfigurable'
    }
  )
  // The identity half arrives with its facts already installed (the runtime's
  // `builtinFunctionIdentity` installs them where the object is first made),
  // and has no thunk to read a `name`/`length` back off, so it walks straight
  // to the table every other arm reaches through its callable.
  if (representation.kind === 'callable-identity') {
    return (
      `([&]() -> ${resultType} { const auto& __gea_identity = ${receiver}; ` +
      `const gea::PropertyKey __gea_key = ${propertyKeyOperandText(ctx, key, '"Object.getOwnPropertyDescriptor" of a callable')}; ` +
      'const gea::PropertyDescriptor* __gea_descriptor = __gea_identity->properties->ownProperty(__gea_key); ' +
      `if (__gea_descriptor == nullptr) return ${absentText()}; return ${someText(aggregate)}; })()`
    )
  }
  const constructorSetup = operation.nativeCallablePrototypeDescriptor
    ? `${nativeCallablePrototypeObservationText(ctx, operation.nativeCallablePrototypeDescriptor, '__gea_callable')}; `
    : ''
  return (
    `([&]() -> ${resultType} { const auto& __gea_callable = ${receiver}; ` +
    // A heap-environment callable anchors its identity lazily in its
    // environment block (`gea_runtime.h`'s `EnvironmentIdentityHeader`), not
    // in the `functionObject` field itself, so the field is not necessarily
    // what `functionObjectIdentity()` just resolved -- bind its result
    // instead of re-reading `functionObject` directly afterward.
    'const auto& __gea_callable_identity = __gea_callable.functionObjectIdentity(); ' +
    'gea::installCallableOwnFacts(__gea_callable_identity, __gea_callable.name(), __gea_callable.length()); ' +
    `const gea::PropertyKey __gea_key = ${propertyKeyOperandText(ctx, key, '"Object.getOwnPropertyDescriptor" of a callable')}; ` +
    `${constructorSetup}const gea::PropertyDescriptor* __gea_descriptor = ` +
    `__gea_callable_identity->properties->ownProperty(__gea_key); ` +
    `if (__gea_descriptor == nullptr) return ${absentText()}; return ${someText(aggregate)}; })()`
  )
}

/** Descriptor reflection over one generated typed index entry. */
const indexedRecordDescriptorText = (
  ctx: EmitContext,
  member: string,
  representation: Representation,
  receiver: string,
  key: IrOperand,
  operation: CallOperation
): string | null => {
  const indexedReceiver = indexedRecordReceiver(ctx, member, representation, receiver)
  if (indexedReceiver === null) return null
  return nativeDescriptorConversionText(ctx, member, indexedReceiver, key, operation)
}

const descriptorMapText = (ctx: EmitContext, operation: CallOperation): string => {
  const member = 'getOwnPropertyDescriptors'
  const frame = descriptorMapFrameOf(operation)
  const view = objectViewOf(ctx, member, targetOf(ctx, member, operation), 'object')
  if (!frame || view.kind !== 'known')
    throw createCppEmitBlockedError(
      'host-member-call:Object.getOwnPropertyDescriptors',
      'a descriptor map needs a closed set of required own data fields'
    )
  const entries: Record<string, string> = Object.create(null)
  for (const { field, descriptor } of frame.pairs) {
    const { text } = getOwnValue(ctx, view, field)
    const attributes = `${view.receiver}${view.accessor}${cppRecordFieldAttributesName(field.key)}`
    entries[field.key] = descriptorAggregateBuilder(ctx, descriptor, member).aggregateOf(
      {
        value: text,
        writable: `${attributes}.writable`,
        enumerable: `${attributes}.enumerable`,
        configurable: `${attributes}.configurable`
      },
      Object.create(null)
    )
  }
  return descriptorAggregateBuilder(ctx, frame.result, member).aggregateOf(entries, Object.create(null))
}

/** `Object.getOwnPropertyDescriptor` -- primitive 2 plus a descriptor this arm does not synthesize. */
export const getOwnPropertyDescriptorText = (ctx: EmitContext, operation: CallOperation): string => {
  const member = 'getOwnPropertyDescriptor'
  const target = targetOf(ctx, member, operation)
  const key = operation.arguments[1]
  if (key === undefined)
    throw createCppEmitBlockedError(
      `host-member-call:Object.${member}`,
      `"Object.${member}" takes a property key, and this call passes none`
    )
  const renderArm = (representation: Representation, receiver: string): string => {
    if (representation.kind === 'array-object') return arrayObjectDescriptorText(ctx, receiver, representation, key, operation)
    if (representation.kind === 'native-handle') {
      return nativeHandleDescriptorText(ctx, representation.native ?? representation.protocol, key, operation)
    }
    if (callableObjectCarrier(representation)) return callableDescriptorText(ctx, representation, receiver, key, operation)
    if (regexpRoleOf(representation) === 'pattern') return nativeDescriptorConversionText(ctx, member, receiver, key, operation)
    const indexed = indexedRecordDescriptorText(ctx, member, representation, receiver, key, operation)
    if (indexed !== null) return indexed
    const view = objectViewFrom(ctx, member, representation, receiver, 'object')
    if (view.kind === 'dynamic') return dynamicDescriptorConversionText(ctx, member, view.receiver, key, operation)
    if (view.kind === 'dictionary') {
      if (
        representation.kind === 'dictionary' &&
        representation.key === 'string' &&
        representation.ownership === 'shared-refcount' &&
        representation.value.kind === 'dynamic' &&
        representation.value.reason === 'declared-any-never-narrowed' &&
        key.representation.kind === 'string'
      ) {
        // The original dictionary's document overlay owns accessor Functions;
        // project its descriptor through the same dynamic entry frame as any.
        const call =
          `([&]() -> gea::Optional<gea::PropertyDescriptor> { gea::PropertyDescriptor descriptor; ` +
          `if (!gea::detail::nativeDocumentDescriptor(${receiver}, ${propertyKeyText(ctx, member, key)}, descriptor)) return {}; ` +
          `return descriptor; })()`
        return dynamicDescriptorConversionText(ctx, member, receiver, key, operation, call)
      }
      return refuseDictionaryArm(
        member,
        view,
        'what is missing is the same thing the known-shape arm is missing -- minting the `gea::PropertyDescriptor` result, ' +
          'and the `undefined` a key the table does not hold answers with'
      )
    }
    return knownDescriptorText(ctx, member, view, key, operation)
  }
  if (target.representation.kind !== 'tagged-union') return renderArm(target.representation, operandText(ctx, target))
  const receiver = operandText(ctx, target)
  const arms = target.representation.arms.map((arm, index) => renderArm(arm.value, armAt(receiver, index)))
  const dispatched = arms.reduceRight<string | null>(
    (rest, text, index) => (rest === null ? text : `${armIs(receiver, index)} ? ${text} : (${rest})`),
    null
  )
  if (dispatched === null) {
    throw createCppEmitBlockedError(
      `host-member-call:Object.${member}`,
      `"Object.${member}" of a tagged union with no arms has nothing to enumerate`
    )
  }
  return arms.length > 1 ? `(${dispatched})` : dispatched
}

/**
 * `Object.create(proto)`, the one-argument, `proto === null` form only.
 *
 * The one member of the ten that is not about an object's properties at all --
 * it takes a PROTOTYPE, not a target, so it asks no receiver question and
 * routes through none of the three primitives.
 *
 * The absent explicit chain on a literal means the realm's Object prototype.
 * Record an explicit null instead, including for a typed allocation that can
 * later cross a dynamic boundary.
 *
 * A non-null prototype or a second (`propertiesObject`) argument refuses by
 * name: a real prototype chain needs `setPrototype` wired to a SOURCE object
 * this program produced, and a properties object needs the same
 * `Object.defineProperty`-per-key loop `definePropertyText` already writes --
 * both real features, neither one this row.
 */
const createText = (operation: CallOperation): string => {
  const proto = operation.arguments[0]
  if (proto === undefined) {
    throw createCppEmitBlockedError(
      'host-member-call:Object.create',
      '"Object.create" takes a prototype argument, and this call passes none'
    )
  }
  if (operation.arguments.length > 1) {
    throw createCppEmitBlockedError(
      'host-member-call:Object.create',
      '"Object.create" with a second (properties object) argument is not rendered: it is the same per-key ' +
        '`Object.defineProperty` loop this file writes for that call, not yet installed for this one'
    )
  }
  if (proto.representation.kind !== 'null') {
    throw createCppEmitBlockedError(
      'host-member-call:Object.create',
      `"Object.create" was passed a prototype carried as "${representationKey(proto.representation)}"; only the null-` +
        'prototype form renders, since every dynamic object this runtime builds starts with a null `[[Prototype]]` and ' +
        'nothing here installs any other one yet'
    )
  }
  const result = operation.result?.representation ?? null
  // The result's own carrier, whenever the program stated one. 20.1.2.2 makes
  // this call an OrdinaryObjectCreate with a null prototype and no own
  // properties -- and an empty `gea::Dictionary<V>` and a value-initialized
  // record struct are each exactly that object in the carrier the declaration
  // asked for, not an approximation of it. Boxing first and unboxing at the
  // store would be the wrong answer twice over: `gea::Value::object()` mints a
  // `DynamicObject`, so the store's `unboxValue<Ref<Dictionary<V>>>` finds a
  // payload of a different C++ type and refuses at runtime -- a program that
  // aborts on its first statement, which is what `const emptyParams: Params =
  // Object.create(null)` did.
  if (result !== null && (result.kind === 'dictionary' || result.kind === 'record' || result.kind === 'record-with-index')) {
    const storage = cppTypeOf(result, 'owned')
    return result.ownership === 'shared-refcount' ? `gea::host::ObjectConstructor::createNullPrototype<${storage}>()` : `${storage}{}`
  }
  // A NAMED shape is the same empty struct: a function fills
  // `const options = Object.create(null)` and returns it as a named
  // interface, so the census gives the call that interface's
  // carrier. Spelled the way `emitAllocateRecord` spells the same carrier --
  // the host's own struct when one is stated -- since `gea::Value::object()`
  // is not a value of it at all.
  if (result !== null && result.kind === 'native-record-ref' && result.ownership === 'shared-refcount') {
    return `gea::host::ObjectConstructor::createNullPrototype<${result.native ?? cppRecordStructName(result.shapeId)}>()`
  }
  return 'gea::host::ObjectConstructor::createNullPrototype()'
}

/**
 * `Object.assign(target, source)` -- 7.3.25, which is the three primitives and
 * nothing else: for each own enumerable key of source, `Set(target, key,
 * Get(source, key))`.
 *
 * The static arm unrolls that loop because its bounds are known, and each
 * iteration is `setOwnText(target, key, getOwnValue(source, field))` guarded by
 * `ownKeyPresenceText` -- the guard is the specification's own filter, not an
 * optimization: an absent optional is NOT an own key, so copying it anyway
 * would write the absent value over whatever the target already held.
 *
 * ## The condition that is `assign`'s own rather than a primitive's
 *
 * The RESULT. `Object.assign(a, b)` is typed `T & U` by the checker, an
 * intersection whose own carrier this compiler derives separately, and a field
 * copy that did not agree with it would put two answers behind one call. So a
 * consumed result has to carry the target's own carrier -- which is what the
 * intersection collapses to when every key of the source has a home in the
 * target -- and a result carrying anything else refuses rather than being
 * approximated.
 *
 * A `[[Get]]`/`[[Set]]` that runs an accessor is what keeps this arm off any
 * carrier but a struct's: the primitives render a member read and a member
 * store, so a source with a getter or a target with a setter is refused by
 * `setOwnText` naming the accessor rather than copied around it.
 */
/**
 * The source fields `Object.assign` copies.
 *
 * A class extending `Error` inherits `name`/`message`/`stack`/`cause` from
 * `gea::runtime::Error`, the only record a class can take as a native base.
 * JavaScript has them as non-enumerable own properties (or, for `name`, a
 * prototype one), so 7.3.25 never copies them -- and the struct has no
 * presence bit or attribute triple to test for them either.
 */
const assignedKeyFields = (ctx: EmitContext, view: Extract<ObjectView, { kind: 'known' }>): readonly RecordField[] =>
  ownKeyFields(view).filter((field) => !nativeBaseFieldOf(ctx.deriver, view.representation, field.key, ctx.classes))

/**
 * One source's copy, as a call to the unit function that copies this pair of
 * carriers.
 *
 * Between two known shapes the copy's text depends on nothing but the two
 * carriers and the two receivers: a static store per source field, then the
 * creation-order walk, whose callback routes every run-time key through the
 * target's own field list. Into a 100+-field options family that walk alone
 * is a 100+-branch chain, and `Object.assign({}, a, b)` over the same pair
 * recurs at dozens of sites -- megabytes of a unit in chains that differed
 * only in which local named the target. Rendered over the
 * function's own formals, the pair is defined once and every site calls it
 * (`unitFunctionName`). The target is shared, so the stores the function
 * makes through its formal are stores into the site's object.
 */
const assignSourceText = (ctx: EmitContext, targetView: ObjectView, sourceView: ObjectView): string => {
  if (
    targetView.kind !== 'known' ||
    sourceView.kind !== 'known' ||
    ownershipOfGeneratedCarrier(targetView.representation) !== 'shared-refcount'
  ) {
    return assignSourceTextAt(ctx, targetView, sourceView)
  }
  const target = 'gea_assign_target'
  const source = 'gea_assign_source'
  const body = assignSourceTextAt(ctx, { ...targetView, receiver: target }, { ...sourceView, receiver: source })
  const named = unitFunctionName(
    'gea_assign',
    (name) =>
      `void ${name}(const ${cppTypeOf(targetView.representation)}& ${target}, const ${cppTypeOf(sourceView.representation)}& ${source})`,
    body
  )
  return named === null ? assignSourceTextAt(ctx, targetView, sourceView) : `${named}(${targetView.receiver}, ${sourceView.receiver});`
}

const assignSourceTextAt = (ctx: EmitContext, targetView: ObjectView, sourceView: ObjectView): string => {
  if (targetView.kind === 'dynamic' && sourceView.kind === 'dynamic') {
    return `gea::host::ObjectConstructor::assign(${targetView.receiver}, ${sourceView.receiver});`
  }
  if (targetView.kind === 'dictionary' && sourceView.kind === 'dictionary') {
    if (targetView.representation.key !== sourceView.representation.key) {
      return refuseObjectCarrier(
        'assign',
        targetView.representation,
        `a "${sourceView.representation.key}"-keyed dictionary cannot copy its PropertyKeys into a ` +
          `"${targetView.representation.key}"-keyed target without changing their identity`
      )
    }
    if (targetView.representation.key === 'number') {
      // `NumericDictionary<V>::assignInto` (gea_runtime.h) takes its
      // destination as `gea::Dictionary<V2>&`, the SAME string-keyed table a
      // number-keyed table's own entries live in canonicalized -- there is no
      // `NumericDictionary<V2>&` overload, so calling it below with a
      // `NumericDictionary` target would be a C++ type this program never
      // declared. Own-key enumeration reads that canonicalized table and needs
      // no such overload (`keysOf`/`valuesOf`/`entriesOf` above); a per-entry
      // copy INTO one is a real capability nobody has written yet.
      return refuseDictionaryArm(
        'assign',
        targetView,
        'a number-keyed table has no `assignInto` overload of its own -- only enumerating and reading its canonicalized ' +
          'keys is written today, not copying entries into one'
      )
    }
    const converted = alignedValueText(ctx, 'host/emit-host-object.ts:1639', sourceView.value, targetView.value, '__gea_value')
    if (converted === null) {
      return refuseObjectCarrier(
        'assign',
        targetView.representation,
        `a dictionary source holds "${representationKey(sourceView.value)}" values while its target holds ` +
          `"${representationKey(targetView.value)}", and no installed conversion performs that per-entry store`
      )
    }
    // `assignInto` and not `copyInto`: 7.3.25 8.c.ii makes `Object.assign`'s
    // per-entry step an ordinary `[[Set]]` with Throw, while spread's is
    // `CreateDataProperty`. The two agreed while no dictionary property could
    // refuse a write, and this destination is a table the program already
    // has -- unlike spread's, which is one being built.
    return (
      `if (!${sourceView.receiver}.assignInto(${targetView.receiver}, ` +
      `[](const ${cppTypeOf(sourceView.value)}& __gea_value) { return ${converted}; })) ` +
      'gea::host::throwRuntimeError("TypeError", "Cannot assign to read only property");'
    )
  }
  if (targetView.kind === 'dictionary' && sourceView.kind === 'known') {
    if (targetView.representation.key === 'symbol') {
      return refuseDictionaryArm(
        'assign',
        targetView,
        'a statically named source field is a string PropertyKey and cannot be inserted into a symbol-keyed target'
      )
    }
    const stores = assignedKeyFields(ctx, sourceView).map((field) => {
      const value = getOwnValue(ctx, sourceView, field)
      const converted = alignedValueText(ctx, 'host/emit-host-object.ts:1660', value.representation, targetView.value, value.text)
      if (converted === null) {
        return refuseObjectCarrier(
          'assign',
          targetView.representation,
          `the source field "${field.key}" carries "${representationKey(value.representation)}" while the dictionary ` +
            `target holds "${representationKey(targetView.value)}", and no installed conversion performs that store`
        )
      }
      // 7.3.25 step 8.c.ii is `Set(to, key, value, true)` -- an ordinary
      // `[[Set]]` with Throw TRUE, so a non-writable destination property is a
      // TypeError rather than an overwrite. Reachable since a dictionary began
      // retaining attributes; `operator[]` here would have silently written
      // through the very flag `Object.defineProperty` installed.
      const store =
        `if (!${targetView.receiver}.setProperty(${cppStringLiteral(field.key)}, ${converted})) ` +
        'gea::host::throwRuntimeError("TypeError", "Cannot assign to read only property");'
      const presence = ownKeyPresenceText('assign', sourceView, field)
      return presence === null ? store : `if (${presence}) ${store}`
    })
    const creationOrdered = creationOrderedOwnCopyText(
      ctx,
      sourceView,
      `assign:${representationKey(targetView.representation)}`,
      (key, value, walkCtx) => {
        const converted = alignedValueText(
          walkCtx,
          'host/emit-host-object.ts:assign-in-creation-order',
          dynamicCarrier,
          targetView.value,
          value
        )
        return converted === null
          ? null
          : `if (!${targetView.receiver}.setProperty(${key}, ${converted})) gea::host::throwRuntimeError("TypeError", "Cannot assign to read only property");`
      }
    )
    return creationOrdered === null ? stores.join(' ') : `if (!${creationOrdered}) { ${stores.join(' ')} }`
  }
  if (
    targetView.kind === 'dictionary' &&
    targetView.representation.key === 'string' &&
    sourceView.kind === 'dynamic' &&
    targetView.value.kind === 'dynamic'
  ) {
    return `gea::host::ObjectConstructor::assignInto(${targetView.receiver}, ${sourceView.receiver});`
  }
  // A dynamic source into a string-keyed dictionary whose values are typed
  // (`Object.assign( this.table, source )` with an untyped `source`). The
  // source's keys exist only at runtime, so each
  // enumerable own string key is read as a `gea::Value` and stored through the
  // same checked per-value conversion a typed dictionary store uses -- an
  // entry the target's value type cannot hold is refused at run time by that
  // conversion, never boxed into the table.
  if (
    targetView.kind === 'dictionary' &&
    targetView.representation.key === 'string' &&
    sourceView.kind === 'dynamic' &&
    targetView.value.kind !== 'dynamic'
  ) {
    const converted = alignedValueText(
      ctx,
      'host/emit-host-object.ts:assign-dynamic-into-typed-dictionary',
      dynamicCarrier,
      targetView.value,
      '__gea_value'
    )
    if (converted === null) {
      return refuseObjectCarrier(
        'assign',
        targetView.representation,
        `a dynamic source's entries are stored into a dictionary of "${representationKey(targetView.value)}" values, ` +
          'and no installed conversion unboxes a dynamic value into that type'
      )
    }
    return (
      `{ const auto& __gea_source = ${sourceView.receiver}; ` +
      `for (const std::string& __gea_key : __gea_source.ownEnumerableStringKeys()) { ` +
      `const gea::Value __gea_value = __gea_source.getProperty(gea::PropertyKey::string(__gea_key)); ` +
      `if (!${targetView.receiver}.setProperty(__gea_key, ${converted})) ` +
      'gea::host::throwRuntimeError("TypeError", "Cannot assign to read only property"); } }'
    )
  }
  if (targetView.kind === 'dictionary' || sourceView.kind === 'dictionary') {
    if (
      sourceView.kind === 'dictionary' &&
      // `assignDynamicProperties` (gea_runtime.h) takes its source as
      // `const gea::Dictionary<gea::Value>&` specifically -- a number-keyed
      // table's own entries live canonicalized in exactly that container, but
      // the container itself is `gea::NumericDictionary<V>`, a distinct C++
      // type with no such overload. Restricting to `key === 'string'` keeps
      // this arm to the case the runtime function actually accepts.
      sourceView.representation.key === 'string' &&
      sourceView.value.kind === 'dynamic' &&
      targetView.kind === 'known' &&
      (targetView.representation.kind === 'record' ||
        targetView.representation.kind === 'native-record-ref' ||
        targetView.representation.kind === 'class-ref') &&
      targetView.representation.ownership === 'shared-refcount'
    ) {
      // `Object.assign` returns the target itself. The semantic producer
      // publishes that identity (rather than TypeScript's descriptive `T & U`
      // intersection), and the runtime copies each dynamic source entry
      // through the target struct's field dispatcher or its identity-keyed
      // expando table. Declared fields and extra keys therefore share the same
      // [[Set]] path and no typed target is boxed.
      return `gea::record::assignDynamicProperties(${targetView.receiver}, ${sourceView.receiver});`
    }
    const table = targetView.kind === 'dictionary' ? targetView : sourceView
    if (table.kind !== 'dictionary')
      throw createCppEmitBlockedError('host-member-call:Object.assign', '"Object.assign" reached a dictionary arm with no dictionary side')
    // Both sides, always. Which arm is missing is decided by the PAIRING, so a
    // refusal naming only the dictionary half sends a reader to look at the
    // half that is already fine -- the same complaint this file's header makes
    // about `assign` refusing "of a class-ref carrier" without saying whether
    // the class was being enumerated or written into.
    const describe = (view: ObjectView): string =>
      view.kind === 'dynamic' ? 'the dynamic object the runtime walks' : `"${representationKey(view.representation)}"`
    return refuseDictionaryArm(
      'assign',
      table,
      `this call copies ${describe(sourceView)} into ${describe(targetView)}: a dictionary SOURCE is ` +
        '`Dictionary::copyInto` (7.3.25 over the creation order it already walks) and a dictionary TARGET is a store per ' +
        'key -- both real arms, neither written for this pairing'
    )
  }
  if (
    targetView.kind === 'known' &&
    sourceView.kind === 'dynamic' &&
    (targetView.representation.kind === 'record' ||
      targetView.representation.kind === 'native-record-ref' ||
      targetView.representation.kind === 'class-ref') &&
    targetView.representation.ownership === 'shared-refcount'
  ) {
    // The source's key set only exists at runtime, while the native target's
    // generated dispatcher plus expando sidecar is its exact [[Set]]. Bind the
    // source once because an operand may be a deferred expression, then apply
    // the same enumerable-string-key loop the dynamic-to-dictionary arm uses.
    // A declared target field is checked and unboxed by its dispatcher; every
    // other key stays on the target identity's sidecar.
    return (
      `{ const auto& __gea_source = ${sourceView.receiver}; ` +
      `for (const std::string& __gea_key : __gea_source.ownEnumerableStringKeys()) ` +
      `gea::nativeDynamicSet(${targetView.receiver}, gea::PropertyKey::string(__gea_key), ` +
      `__gea_source.getProperty(gea::PropertyKey::string(__gea_key))); }`
    )
  }
  if (targetView.kind === 'dynamic' && sourceView.kind === 'known') {
    // The source's keys are known here and the target is an object the
    // program declared `any` and never narrowed --
    // `Object.assign(doc.nested, { field })` over a `Document`. 7.3.25 is then one `[[Set]]` per present source field on
    // the dynamic object; each value is boxed because the dynamic object is
    // where it lands, not because the source is. The target is bound once:
    // an operand may be a deferred expression.
    const stores: string[] = []
    for (const field of assignedKeyFields(ctx, sourceView)) {
      const value = getOwnValue(ctx, sourceView, field)
      const boxed = alignedValueText(
        ctx,
        'host/emit-host-object.ts:assign-into-dynamic',
        value.representation,
        { kind: 'dynamic', reason: 'declared-any-never-narrowed' },
        value.text
      )
      if (boxed === null) {
        return refuseObjectCarrier(
          'assign',
          sourceView.representation,
          `the source field "${field.key}" carries "${representationKey(value.representation)}", which has no store into ` +
            'the dynamic target this call copies into'
        )
      }
      const store = `__gea_target.setProperty(gea::PropertyKey::string(${cppStringLiteral(field.key)}), ${boxed});`
      const presence = ownKeyPresenceText('assign', sourceView, field)
      stores.push(presence === null ? store : `if (${presence}) ${store}`)
    }
    const creationOrdered = creationOrderedOwnCopyText(
      ctx,
      sourceView,
      'assign:dynamic',
      (key, value) => `__gea_target.setProperty(gea::PropertyKey::string(${key}), ${value});`
    )
    const walked = creationOrdered === null ? stores.join(' ') : `if (!${creationOrdered}) { ${stores.join(' ')} }`
    return `{ gea::Value __gea_target = ${targetView.receiver}; ${walked} }`
  }
  if (targetView.kind === 'dynamic' || sourceView.kind === 'dynamic') {
    const known = targetView.kind === 'known' ? targetView : sourceView
    if (known.kind !== 'known')
      throw createCppEmitBlockedError('host-member-call:Object.assign', '"Object.assign" reached a mixed arm with no known side')
    return refuseObjectCarrier(
      'assign',
      known.representation,
      'one side of this copy is the dynamic object the runtime walks and the other is a struct whose keys are known here, ' +
        "and the two arms render the loop on different sides -- bridging them means walking one object's runtime key " +
        "table against the other's compile-time one, which is the struct dispatcher's job and not this call's"
    )
  }
  const stepped = steppedAssignText(ctx, targetView, sourceView)
  const stores =
    stepped !== null
      ? []
      : assignedKeyFields(ctx, sourceView).map((field) => {
          const store = setOwnText(ctx, 'assign', targetView, field.key, getOwnValue(ctx, sourceView, field))
          const presence = ownKeyPresenceText('assign', sourceView, field)
          return presence === null ? store : `if (${presence}) ${store}`
        })
  // A source key outside its layout is copied too, in creation order: one the
  // target declares takes that field's own checked store, and any other is
  // created on the target's expando, as `[[Set]]` creates it.
  const targetShared = ownershipOfGeneratedCarrier(targetView.representation) === 'shared-refcount'
  const staticCopy = '__gea_assign_static_copy'
  const handsOver = targetShared && indexedRecordViewOf(ctx.deriver, sourceView.representation) === null
  const creationOrdered = !targetShared
    ? null
    : creationOrderedOwnCopyText(
        ctx,
        sourceView,
        `assign:${representationKey(targetView.representation)}`,
        (key, value, walkCtx) => {
          // The routing depends on the target alone, whichever source is being
          // walked, so it is one unit function per target carrier.
          const at = (target: string, name: string, property: string): string => {
            const view = { ...targetView, receiver: target }
            const declared = view.fields.filter((field) => !field.key.startsWith('sym('))
            const branches = declared.map(
              (field) =>
                `if (${name} == ${cppStringLiteral(field.key)}) { ` +
                `${setOwnText(walkCtx, 'assign', view, field.key, { text: property, representation: dynamicCarrier })} }`
            )
            const created =
              `{ if (!gea::nativeDynamicSet(${target}, gea::PropertyKey::string(${name}), ${property})) ` +
              'gea::host::throwRuntimeError("TypeError", "Cannot assign to read only property"); }'
            return [...branches, created].join(' else ')
          }
          const routed = unitFunctionName(
            'gea_assign_key_into',
            (name) =>
              `void ${name}(const ${cppTypeOf(targetView.representation)}& gea_set_target, const std::string& gea_set_key, const gea::Value& gea_set_value)`,
            at('gea_set_target', 'gea_set_key', 'gea_set_value')
          )
          return routed === null ? at(targetView.receiver, key, value) : `${routed}(${targetView.receiver}, ${key}, ${value});`
        },
        handsOver ? { target: targetView.receiver, staticCopy, orderless: keyOrderUnobservedIn(ctx, targetView.representation) } : null
      )
  const copied = stepped ?? stores.join(' ')
  if (creationOrdered === null) return copied
  if (handsOver) return `{ const auto ${staticCopy} = [&]() { ${copied} }; if (!${creationOrdered}) ${staticCopy}(); }`
  return `if (!${creationOrdered}) { ${copied} }`
}

/**
 * The static stores of a copy between two refcounted known shapes as a table
 * walk (`gea::record::assignSteps`), or `null` where the unrolled stores are
 * the better rendering.
 *
 * Each step is the SAME store `setOwnText` renders inline, as a captureless
 * lambda over the two receivers, beside the source field's presence member.
 * The loop tests presence from the table and calls only the present fields'
 * stores, so the code the copy executes is proportional to the fields the
 * source has rather than to the fields the layout declares:
 * `Object.assign({}, options, resolveOptions(...))` copied one 100+-field
 * family struct into another as tens of KB of straight-line code per call,
 * with measurable CPU spent in the front end on tests that nearly all failed.
 * Below `steppedAssignFields` the unrolled stores are shorter than the table
 * and its indirect calls, so a small record keeps them.
 */
const steppedAssignFields = 24
const steppedAssignText = (
  ctx: EmitContext,
  targetView: Extract<ObjectView, { kind: 'known' }>,
  sourceView: Extract<ObjectView, { kind: 'known' }>
): string | null => {
  const fields = assignedKeyFields(ctx, sourceView)
  if (fields.length < steppedAssignFields) return null
  if (
    ownershipOfGeneratedCarrier(targetView.representation) !== 'shared-refcount' ||
    ownershipOfGeneratedCarrier(sourceView.representation) !== 'shared-refcount' ||
    targetView.accessor !== '->' ||
    sourceView.accessor !== '->'
  ) {
    return null
  }
  const targetType = cppTypeOf(targetView.representation)
  const sourceType = cppTypeOf(sourceView.representation)
  const target = { ...targetView, receiver: 'gea_assign_target' }
  const source = { ...sourceView, receiver: 'gea_assign_source' }
  const steps = fields.map((field) => {
    const store = setOwnText(ctx, 'assign', target, field.key, getOwnValue(ctx, source, field))
    // A required field's bit is a `static` member of the struct when the
    // program-wide census made it constant (`records.ts`'s `constantPresence`),
    // and `&T::bit` is then a plain `bool*` no pointer-to-member can hold: the
    // step says "always present" instead, which is what that bit means.
    const present =
      field.required && ctx.fixedFieldStateConstant
        ? 'nullptr'
        : `&gea::record::RecordStructOf<${sourceType}>::type::${cppRecordFieldPresenceName(field.key)}`
    return `{ ${present}, [](const ${targetType}& gea_assign_target, const ${sourceType}& gea_assign_source) { ${store} } }`
  })
  return (
    `{ static constexpr gea::record::AssignStep<${targetType}, ${sourceType}> gea_assign_steps[] = { ${steps.join(', ')} }; ` +
    `static const auto gea_assign_runs = gea::record::assignRunsOf<${targetType}>(${sourceView.receiver}, gea_assign_steps); ` +
    `gea::record::assignSteps(${targetView.receiver}, ${sourceView.receiver}, gea_assign_steps, gea_assign_runs); }`
  )
}

/**
 * A native `Error` source copied into a struct target.
 *
 * An error subclass's constructor ending in `Object.assign(this, error)` over
 * a union one of whose arms is a plain `Error`. An Error's
 * own `name`/`message`/`stack` are non-enumerable (20.5.6.3), so its
 * enumerable own keys are exactly what the program added to its expando
 * sidecar -- a set that exists only at runtime, which `gea::nativeDynamicKeys`
 * already answers through the struct's own descriptor hooks. Each value lands
 * through the target's field dispatcher or its sidecar, the same `[[Set]]` the
 * dynamic-source arm uses, so neither object is boxed. Only `Error` is
 * admitted: other host structs (typed arrays, say) have enumerable own keys
 * the runtime's field table does not list, so the same loop would copy too few.
 */
const nativeErrorSourceText = (targetView: ObjectView, source: Representation, receiver: string): string | null => {
  if (!isNativeError(source) || targetView.kind !== 'known') return null
  const target = targetView.representation
  if (
    (target.kind !== 'record' && target.kind !== 'native-record-ref' && target.kind !== 'class-ref') ||
    target.ownership !== 'shared-refcount'
  ) {
    return null
  }
  // 7.3.25 8.c.ii is `Set(to, key, value, true)`: a refused store throws.
  return (
    `{ const auto& __gea_source = ${receiver}; ` +
    'for (const std::string& __gea_key : gea::nativeDynamicKeys(__gea_source)) ' +
    `if (!gea::nativeDynamicSet(${targetView.receiver}, gea::PropertyKey::string(__gea_key), ` +
    'gea::nativeDynamicGet(__gea_source, gea::PropertyKey::string(__gea_key)))) ' +
    'gea::host::throwRuntimeError("TypeError", "Cannot assign to read only property"); }'
  )
}

/** Copy one source using the live arm of a union. Arguments have been evaluated before copying begins. */
const assignOperandText = (ctx: EmitContext, targetView: ObjectView, source: IrOperand): string => {
  const representation = source.representation
  if (assignSourceHasNoKeys(representation)) return ''
  const nativeError = nativeErrorSourceText(targetView, representation, operandText(ctx, source))
  if (nativeError !== null) return nativeError
  if (representation.kind === 'optional') {
    const receiver = operandText(ctx, source)
    const payload = objectViewFrom(ctx, 'assign', representation.payload, `(*(${receiver}))`, 'source')
    return `if ((${receiver}).has_value()) { ${assignSourceText(ctx, targetView, payload)} }`
  }
  if (representation.kind !== 'tagged-union') {
    return assignSourceText(ctx, targetView, objectViewOf(ctx, 'assign', source, 'source'))
  }
  const receiver = operandText(ctx, source)
  const branches = representation.arms.map((arm, index) => {
    const body = assignSourceHasNoKeys(arm.value)
      ? ''
      : (nativeErrorSourceText(targetView, arm.value, armAt(receiver, index)) ??
        assignSourceText(ctx, targetView, objectViewFrom(ctx, 'assign', arm.value, armAt(receiver, index), 'source')))
    return `${index === 0 ? 'if' : 'else if'} (${armIs(receiver, index)}) { ${body} }`
  })
  return branches.join(' ')
}

/**
 * `Object.assign(fn, { ... })` -- the TARGET is a Function object.
 *
 * 7.3.25 is the same loop as every other target: for each own enumerable key
 * of the source, `Set(target, key, Get(source, key))`. What differs is only
 * where the store lands -- a Function's own properties live on its identity,
 * which `setOwnCallableText` writes through -- so the source side is read by
 * the very same `ObjectView` the struct arms use and nothing about enumeration
 * is duplicated here.
 *
 * Only a source whose keys the checker knows is admitted. A dynamic source
 * would need the runtime key walk the struct arm has (`assignDynamicProperties`
 * over a `gea::Value` target), and a Function object is not one; that stays
 * refused by name rather than approximated.
 */
const assignIntoCallableText = (ctx: EmitContext, operation: CallOperation, target: IrOperand): string => {
  const targetText = operandText(ctx, target)
  const result = operation.result?.representation
  if (result !== undefined && representationKey(result) !== representationKey(target.representation)) {
    throw createCppEmitBlockedError(
      'host-member-call:Object.assign',
      `"Object.assign" is typed "T & U" and this call's result carries "${representationKey(result)}", which is not the ` +
        `Function object target's own "${representationKey(target.representation)}" -- the copy writes into the target and ` +
        'returns it, so a result carrying anything else is a second answer this renderer may not invent'
    )
  }
  const copies = operation.arguments.slice(1).map((source, sourceIndex) => {
    if (assignSourceHasNoKeys(source.representation)) return ''
    const sourceView = objectViewOf(ctx, 'assign', source, 'source')
    if (sourceView.kind !== 'known')
      return refuseObjectCarrier(
        'assign',
        source.representation,
        "the target is a Function object, whose own properties this backend writes one key at a time, and the source's key " +
          'set is only known at run time -- walking it needs the runtime key loop the struct target has and a Function object ' +
          'does not'
      )
    return assignedKeyFields(ctx, sourceView)
      .map((field) => {
        const value = getOwnValue(ctx, sourceView, field)
        // The Function owns the original native payload. Only an actual
        // dynamic observer should run the certified observation recipe.
        const native = nativeCallableDataCarrierHasStorageIdentity(value.representation)
        const converted = objectValueConversionText(
          ctx,
          operation,
          'callable-property',
          sourceIndex + 1,
          field.key,
          value.representation,
          native ? 'gea_assigned' : value.text
        )
        const store = native
          ? `if (!gea::callableNativeDataSet<${nativeFieldPolicyType(value.representation)}>(${targetText}, gea::PropertyKey::string(${cppStringLiteral(field.key)}), ` +
            `static_cast<${cppTypeOf(value.representation)}>(${value.text}), +[](const ${cppTypeOf(value.representation)}& gea_assigned) -> gea::Value { return ${converted}; })) ` +
            'gea::host::throwRuntimeError("TypeError", "Cannot assign to read only property");'
          : setOwnCallableText(targetText, field.key, converted)
        const presence = ownKeyPresenceText('assign', sourceView, field)
        return presence === null ? store : `if (${presence}) ${store}`
      })
      .join(' ')
  })
  const body = copies.join(' ')
  if (operation.result === null) return `([&]() { ${body} })()`
  return `([&]() { ${body} return ${targetText}; })()`
}

const assignIntoNativeErrorText = (ctx: EmitContext, operation: CallOperation, target: IrOperand): string => {
  const result = operation.result?.representation
  if (result !== undefined && representationKey(result) !== representationKey(target.representation)) {
    throw createCppEmitBlockedError(
      'host-member-call:Object.assign',
      `"Object.assign" is typed "T & U" and this call's result carries "${representationKey(result)}", which is not the ` +
        `native Error target's own "${representationKey(target.representation)}" -- the copy writes into the target and ` +
        'returns it, so a result carrying anything else is a second answer this renderer may not invent'
    )
  }
  const store = (key: string, value: string): string =>
    `if (!gea::nativeDynamicSet(gea_assign_error, ${key}, ${value})) ` +
    'gea::host::throwRuntimeError("TypeError", "Cannot assign to read only property");'
  const copyText = (sourceView: ObjectView, sourceIndex: number, representation: Representation): string => {
    if (sourceView.kind !== 'known')
      return refuseObjectCarrier(
        'assign',
        representation,
        'the target is a native Error, whose added properties this backend writes one key at a time, and only a source ' +
          'whose own keys the checker knows is copied into one'
      )
    const storeText = (field: RecordField, snapshot: string | null = null): string => {
      const value = getOwnValue(ctx, sourceView, field)
      const boxed = objectValueConversionText(
        ctx,
        operation,
        'error-property',
        sourceIndex + 1,
        field.key,
        value.representation,
        value.text
      )
      const presence = ownKeyPresenceText('assign', sourceView, field)
      const enumerable = `${sourceView.receiver}${sourceView.accessor}${cppRecordFieldAttributesName(field.key)}.enumerable`
      const condition = [snapshot, presence, enumerable].filter((term) => term !== null).join(' && ')
      return `if (${condition}) ${store(fieldPropertyKeyText(field.key), boxed)}`
    }
    const fields = assignedKeyFields(ctx, sourceView)
    const stringStores = fields.filter((field) => !field.key.startsWith('sym(')).map((field) => storeText(field))
    const symbolFields = fields.filter((field) => field.key.startsWith('sym('))
    const snapshots = symbolFields.map((field, at) => {
      const presence = ownKeyPresenceText('assign', sourceView, field)
      return presence === null ? null : { name: `gea_assign_had_${sourceIndex}_${at}`, presence }
    })
    const captured = snapshots.flatMap((snapshot) => (snapshot === null ? [] : [`const bool ${snapshot.name} = ${snapshot.presence};`]))
    const symbolStores = symbolFields.map((field, at) => storeText(field, snapshots[at]?.name ?? null))
    const creationOrdered = creationOrderedOwnCopyText(ctx, sourceView, 'assign:dynamic', (key, value) =>
      store(`gea::PropertyKey::string(${key})`, value)
    )
    const strings = creationOrdered === null ? stringStores.join(' ') : `if (!${creationOrdered}) { ${stringStores.join(' ')} }`
    return [...captured, strings, ...symbolStores].join(' ')
  }
  const copies = operation.arguments.slice(1).map((source, sourceIndex) => {
    const representation = source.representation
    if (assignSourceHasNoKeys(representation)) return ''
    if (representation.kind !== 'optional') return copyText(objectViewOf(ctx, 'assign', source, 'source'), sourceIndex, representation)
    const receiver = operandText(ctx, source)
    const payload = objectViewFrom(ctx, 'assign', representation.payload, `(*(${receiver}))`, 'source')
    return `if ((${receiver}).has_value()) { ${copyText(payload, sourceIndex, representation)} }`
  })
  const body = `const auto& gea_assign_error = ${operandText(ctx, target)}; ${copies.join(' ')}`
  if (operation.result === null) return `([&]() { ${body} })()`
  return `([&]() { ${body} return gea_assign_error; })()`
}

const assignText = (ctx: EmitContext, operation: CallOperation): string => {
  const native = nativeOwnAssignmentText(ctx, operation)
  if (native !== null) return native
  const target = targetOf(ctx, 'assign', operation)
  const targetText = operandText(ctx, target)
  const sources = operation.arguments.slice(1)
  if (sources.length === 0)
    throw createCppEmitBlockedError('host-member-call:Object.assign', '"Object.assign" takes a source object, and this call passes none')
  if (isNativeCallableCarrier(target.representation.kind)) return assignIntoCallableText(ctx, operation, target)
  if (isNativeError(target.representation)) return assignIntoNativeErrorText(ctx, operation, target)
  const array = assignedArrayFrameOf(operation)
  if (array) {
    const donor = objectViewOf(ctx, 'assign', array.donor, 'source')
    if (donor.kind !== 'known')
      throw createCppEmitBlockedError('host-member-call:Object.assign', 'the fresh array donor needs closed own fields')
    const struct = cppArrayExtensionStructName(array.extension)
    const stores = array.fields
      .map((field) => `gea_fields.${cppRecordFieldName(field.key)} = ${getOwnValue(ctx, donor, field).text};`)
      .join(' ')
    return `([&]() { auto& gea_fields = ${targetText}->template extensionFieldsMut<${struct}>(); ${stores} return ${targetText}; })()`
  }
  const targetView = objectViewOf(ctx, 'assign', target, 'target')
  if (targetView.kind === 'known') {
    const result = operation.result?.representation
    if (result !== undefined && representationKey(result) !== representationKey(targetView.representation)) {
      throw createCppEmitBlockedError(
        'host-member-call:Object.assign',
        `"Object.assign" is typed "T & U" and this call's result carries "${representationKey(result)}", which is not the ` +
          `target's own "${representationKey(targetView.representation)}" -- the copy writes into the target and returns it, ` +
          'so a result carrying anything else is a second answer this renderer may not invent'
      )
    }
  }
  const copies = sources.map((source) => assignOperandText(ctx, targetView, source)).join(' ')
  if (operation.result === null) return `([&]() { ${copies} })()`
  return `([&]() { ${copies} return ${targetText}; })()`
}

/**
 * `Object.defineProperty(target, key, descriptor)`.
 *
 * The descriptor argument is where this gets interesting. A program writes it
 * as an object literal -- `{ value, writable: true, configurable: true,
 * enumerable: false }` -- and the checker types the parameter
 * `PropertyDescriptor & ThisType<any>`, so what actually arrives at this call
 * site is whatever carrier the literal's own type derived. Two shapes are
 * accepted, and each is spelled from what it is:
 *
 * - a `native-handle` on this protocol -- a descriptor the program is passing
 *   THROUGH, the shape `Object.getOwnPropertyDescriptor` hands back. It is
 *   already a `gea::PropertyDescriptor` and passes straight in.
 * - a `record` -- the object literal, whose fields are read one by one into a
 *   fresh descriptor, each field also SETTING the matching presence flag.
 *   That flag is the whole point: 6.2.6 distinguishes a descriptor that states
 *   `writable: false` from one that says nothing about writability, and a
 *   struct copy that set every field would rewrite attributes the program
 *   never mentioned.
 *
 * Accessor Functions stay in native holders. Each certified half names its
 * actual zero/one-argument invocation frame, forwarding this at access time.
 */
const defineDescriptorLines = (ctx: EmitContext, operation: CallOperation, descriptor: IrOperand, slot: string): string => {
  const snapshot = nativeDescriptorSnapshotDefinitionLines(ctx, operation, slot)
  if (snapshot !== null) return snapshot
  const restored = operation.nativeAccessorReinstallation
  if (restored !== undefined) {
    const lookup = `gea::nativeOwnPropertyDescriptor(${operandText(ctx, restored.snapshotReceiver)}, ${propertyKeyText(ctx, 'defineProperty', restored.snapshotKey)})`
    return `const auto ${slot}_snapshot = ${lookup}; if (!${slot}_snapshot.has_value()) gea::host::throwRuntimeError("TypeError", "An accessor descriptor snapshot lost its original property"); const gea::PropertyDescriptor& ${slot} = *${slot}_snapshot;`
  }
  return descriptorSlotLines(ctx, operation, descriptor.representation, operandText(ctx, descriptor), slot)
}

/**
 * The descriptor operand of `Object.defineProperty`, in every carrier a
 * program hands one over as: the host's own `gea::PropertyDescriptor`; an
 * object literal (a `record`, every stated field present); the record
 * `Object.getOwnPropertyDescriptor` published (a `native-record-ref` whose
 * OPTIONAL fields carry a presence bit -- a descriptor read back off an
 * accessor states no `value`, and `hasValue` must say so rather than copy a
 * default-constructed one); and an `optional` of that record, which is how
 * a property-descriptor check holds the descriptor it restores with. The
 * absent optional is ECMA-262 20.1.2.4 step 3's TypeError
 * (`ToPropertyDescriptor` of `undefined`), thrown where the language throws it.
 */
const descriptorSlotLines = (
  ctx: EmitContext,
  operation: CallOperation,
  representation: Representation,
  text: string,
  slot: string
): string => {
  if (representation.kind === 'native-handle' && representation.protocol === 'PropertyDescriptor') {
    return `const gea::PropertyDescriptor& ${slot} = ${text};`
  }
  if (representation.kind === 'optional') {
    return (
      `if (!(${text}).has_value()) gea::host::throwRuntimeError("TypeError", "Property description must be an object: ${representation.absence}"); ` +
      descriptorSlotLines(ctx, operation, representation.payload, `(*${text})`, slot)
    )
  }
  const fields =
    representation.kind === 'record'
      ? representation.fields
      : representation.kind === 'native-record-ref' && representation.native === null
        ? recordFieldsOfShape(ctx.deriver, representation.shapeId)
        : null
  if (fields === null || (representation.kind !== 'record' && representation.kind !== 'native-record-ref')) {
    return refuseObjectCarrier(
      'defineProperty',
      representation,
      'a descriptor is either one this program received from Object.getOwnPropertyDescriptor or an object literal whose ' +
        'fields the checker knows; nothing else states which attributes it means to set'
    )
  }
  const accessor = memberAccessOperator(representation.ownership)
  const assignments: string[] = []
  const push = (field: RecordField, assignment: string): void => {
    assignments.push(field.required ? assignment : `if (${text}${accessor}${cppRecordFieldPresenceName(field.key)}) { ${assignment} }`)
  }
  for (const field of fields) {
    const read = `${text}${accessor}${cppRecordFieldName(field.key)}`
    if (field.key === 'get' || field.key === 'set') {
      const half = operation.nativeAccessorDefinition?.halves.find((candidate) => candidate.half === field.key)
      if (half !== undefined) {
        if (representationKey(field.value) !== representationKey(half.source))
          throw createCppEmitBlockedError(
            `conversion:${half.conversion}`,
            'a native accessor field disagrees with its actual Function carrier'
          )
        push(
          field,
          `gea::${field.key === 'get' ? 'installNativeDescriptorGetter' : 'installNativeDescriptorSetter'}(${slot}, ${nativeAccessorDefinitionText(ctx, half, read)});`
        )
        continue
      }
    }
    if (field.key === 'value' && operation.nativeCallableDataWrite?.definition) {
      const receipt = operation.nativeCallableDataWrite
      if (representationKey(field.value) !== representationKey(receipt.storage))
        throw createCppEmitBlockedError(
          `conversion:${receipt.storageConversion}`,
          'a native Function definition disagrees with its descriptor value carrier'
        )
      push(field, `${slot}.hasValue = true; ${slot}.nativeValue = ${nativeCallableDataDefinitionValueText(ctx, receipt, read)};`)
      continue
    }
    if (field.key === 'value' && operation.nativeDataDefinition) {
      const recipe = operation.nativeDataDefinition
      const node = ctx.conversions.nodeById(recipe.conversion)
      const converted =
        node === null ||
        representationKey(field.value) !== representationKey(recipe.source) ||
        representationKey(node.source) !== representationKey(recipe.source) ||
        representationKey(node.target) !== representationKey(recipe.held)
          ? null
          : recipeText(ctx, node, read)
      if (converted === null)
        throw createCppEmitBlockedError(
          `conversion:${recipe.conversion}`,
          'a native descriptor value lacks its certified destination-field conversion'
        )
      // A dynamic observer (a `dynamic` arm, a view's original Document) reads
      // the native payload through its certified Value boundary, run lazily.
      const materializer = recipe.materialization === undefined ? null : ctx.conversions.nodeById(recipe.materialization)
      const materialized =
        materializer === null
          ? null
          : namedConversionText(ctx, 'emit-host-object.ts:data-definition-materializer', materializer, 'gea_data')
      if (recipe.materialization !== undefined && materialized === null)
        throw createCppEmitBlockedError(
          `conversion:${recipe.materialization}`,
          'a native descriptor value lacks its certified dynamic observation boundary'
        )
      const held = cppTypeOf(recipe.held)
      push(
        field,
        `${slot}.hasValue = true; ${slot}.nativeValue = gea::NativeDescriptorData::make<${held}, ${nativeFieldPolicyType(recipe.held)}>(${held}{${converted}}` +
          (materialized === null ? ')' : `, +[](const ${held}& gea_data) -> gea::Value { return ${materialized}; })`) +
          ';'
      )
      continue
    }
    // A field the descriptor record carries as `optional(T, undefined)` -- the
    // shape `Object.getOwnPropertyDescriptor` publishes for its `value?: any`
    // and `writable?: boolean` members -- states the attribute exactly when
    // the optional is present: the presence bit says the field was written,
    // the optional says it was written with a value rather than `undefined`,
    // and ECMA-262 6.2.6.5 ToPropertyDescriptor reads an attribute that IS
    // present but `undefined` as stated-false, which is what the unwrapped
    // read below yields for the absent optional it never reaches. An object
    // literal's field is never optional and takes the plain path.
    const carried = field.value.kind === 'optional' && field.value.absence === 'undefined' ? field.value.payload : field.value
    const held = field.value.kind === 'optional' ? `(*${read})` : read
    const stated = (assignment: string): string =>
      field.value.kind === 'optional' ? `if ((${read}).has_value()) { ${assignment} }` : assignment
    if ((field.key === 'get' || field.key === 'set') && (!field.required || field.value.kind === 'optional')) {
      // The record `Object.getOwnPropertyDescriptor` publishes declares
      // `get?`/`set?` beside the data fields, and for every data property --
      // which is what a property-descriptor check restores -- both are absent.
      // A PRESENT accessor is the case the compile-time refusal below states,
      // reached here at runtime rather than at compile time because the same
      // record carries both kinds; it refuses by name where the language would
      // have installed the accessor, never installs a data property in its
      // place. The guards `push`/`stated` wrap this in are exactly the
      // presence tests, so the throw is dead code for a data descriptor.
      push(
        field,
        stated(
          `gea::host::throwRuntimeError("TypeError", "Object.defineProperty with an accessor descriptor (${field.key}) is not rendered by this backend");`
        )
      )
      continue
    }
    // A genuinely dynamic half already carries Value. Typed Functions need
    // the native receipt above; the ambient PropertyDescriptor signature
    // cannot authorize boxing their source frame.
    if (field.key === 'get' || field.key === 'set') {
      if (carried.kind === 'undefined') {
        push(field, `${slot}.${field.key === 'get' ? 'hasGet' : 'hasSet'} = true;`)
        continue
      }
      if (carried.kind !== 'dynamic')
        throw createCppEmitBlockedError('call-abi:object-value-conversions', 'a typed accessor Function has no native installation receipt')
      push(field, `gea::${field.key === 'get' ? 'installDescriptorGetter' : 'installDescriptorSetter'}(${slot}, ${held});`)
      continue
    }
    if (field.key === 'value') {
      // A genuinely dynamic descriptor already carries Value. Typed data
      // fields use the certified native destination recipe above.
      if (carried.kind === 'dynamic') {
        push(field, stated(`${slot}.hasValue = true; ${slot}.value = ${held};`))
        continue
      }
      // The cited conversion retains callable receiver conventions as well as
      // payload type; the printer never chooses a dynamic box tag here.
      const boxed = objectValueConversionText(ctx, operation, 'descriptor-value', 2, field.key, carried, held)
      push(field, stated(`${slot}.hasValue = true; ${slot}.value = ${boxed};`))
      continue
    }
    if (field.key === 'writable' || field.key === 'enumerable' || field.key === 'configurable') {
      // The attribute is declared `boolean | undefined`; an optional carrier
      // was unwrapped above, so what reaches here is the plain boolean or a
      // carrier this renderer cannot read as one.
      if (!(carried.kind === 'scalar' && carried.domain === 'boolean')) {
        throw createCppEmitBlockedError(
          'host-member-call:ObjectConstructor.defineProperty',
          `"Object.defineProperty" was passed a descriptor whose "${field.key}" carries ` +
            `"${representationKey(carried)}" rather than a plain boolean; a descriptor states an attribute or does not ` +
            'state it, and an optional-carried attribute would put that fact in two flags at once'
        )
      }
      const flag = `has${field.key.charAt(0).toUpperCase()}${field.key.slice(1)}`
      push(field, stated(`${slot}.${flag} = true; ${slot}.${field.key} = ${held};`))
      continue
    }
    throw createCppEmitBlockedError(
      'host-member-call:ObjectConstructor.defineProperty',
      `"Object.defineProperty" was passed a descriptor with a field "${field.key}", which ECMA-262 6.1.7.1 does not define; ` +
        'a descriptor field this backend ignored would silently drop what the program asked for'
    )
  }
  const mixed = fields.some((field) => field.key === 'get' || field.key === 'set')
    ? ` if (${slot}.isAccessor() && ${slot}.isData()) gea::host::throwRuntimeError("TypeError", "Invalid property descriptor. Cannot both specify accessors and a value or writable attribute");`
    : ''
  return `gea::PropertyDescriptor ${slot}; ${assignments.join(' ')}${mixed}`
}

/**
 * The descriptor's `value`, still in the carrier the program wrote it in.
 *
 * A dictionary holds `V`, not `gea::Value`, so the value has to reach it
 * unboxed -- which the descriptor RECORD cannot supply, because its `value`
 * field is declared `any` and the allocation has already widened it.
 * `recordFieldSources` is the emitter's existing record of the literal
 * operands an object literal was built from, and it is read here for exactly
 * that: the typed operand behind a widened field.
 *
 * The three ATTRIBUTES do not come from here. They come from
 * `defineDescriptorLines`, the same reader the callable and known-receiver
 * arms use, so a descriptor states an attribute one way in this backend
 * rather than one way per receiver kind.
 */
const dictionaryDefinePropertyValue = (ctx: EmitContext, descriptor: IrOperand): IrOperand => {
  if (descriptor.representation.kind !== 'record') {
    throw createCppEmitBlockedError(
      'host-member-call:ObjectConstructor.defineProperty',
      `"Object.defineProperty" on a dictionary requires an object-literal descriptor whose \`value\` operand is still typed, ` +
        `but this descriptor carries "${representationKey(descriptor.representation)}" rather than a record`
    )
  }
  const value = ctx.recordFieldSources.get(descriptor.value)?.get('value')
  if (value === undefined) {
    throw createCppEmitBlockedError(
      'host-member-call:ObjectConstructor.defineProperty',
      '"Object.defineProperty" on a dictionary needs the descriptor\'s own `value` operand, and this descriptor either ' +
        'states no `value` or is not the object literal whose fields were recorded before allocation widened them'
    )
  }
  return value
}

/**
 * `Object.defineProperty` -- primitive 3 plus the attributes that make it not
 * a plain store.
 *
 * The static arm refuses, and the reason is the member's own semantics rather
 * than anything about the carrier: 6.2.5.6 defaults every unstated attribute
 * to FALSE, so `Object.defineProperty(o, 'k', { value: 1 })` installs a
 * non-writable, non-enumerable, non-configurable property. Primitive 3 renders
 * a struct member store, which is a writable, enumerable, configurable data
 * property -- the exact opposite -- so routing this through it would install a
 * property with three attributes the program did not ask for.
 */
/**
 * `Object.defineProperty` aimed at a namespace-shaped host intrinsic (`Math`):
 * the fourth reflection operation a property-descriptor check performs on one,
 * restoring a member with the descriptor it read. A non-configurable member
 * (every 21.3.1 constant) is validated at runtime by
 * `gea::detail::hostIntrinsicRedefineFixed` -- the one admitted redefinition
 * is the identical one, anything else is the TypeError 10.1.6.3 specifies --
 * and every other key defines into the same per-protocol sidecar the computed
 * get/set/delete consult (`computedNativeHandleGetText`, emit-host-properties.ts,
 * states the design and its one limit).
 */
const nativeHandleDefinePropertyText = (
  ctx: EmitContext,
  operation: CallOperation,
  target: IrOperand,
  key: IrOperand,
  descriptor: IrOperand
): string | null => {
  const representation = target.representation
  if (representation.kind !== 'native-handle' || representation.native !== null) return null
  const members = ctx.hosts.intrinsicMembers.get(representation.protocol)
  if (members === undefined) return null
  const { protocol } = representation
  const site = `"Object.defineProperty" of "${protocol}"`
  const slot = '__gea_descriptor'
  const targetText = operandText(ctx, target)
  const arms = members
    .map((member) => ({ name: member.name, value: intrinsicMemberValueOf(ctx, protocol, member, site) }))
    .filter((member) => !member.value.configurable)
    .map(
      (member) =>
        `if (__gea_key == ${cppStringLiteral(member.name)}) { gea::detail::hostIntrinsicRedefineFixed(${cppStringLiteral(member.name)}, ${member.value.value}, ${slot}); return ${targetText}; }`
    )
    .join(' ')
  return (
    `([&]() { ${defineDescriptorLines(ctx, operation, descriptor, slot)} const gea::PropertyKey __gea_property_key = ${propertyKeyOperandText(ctx, key, site)}; ` +
    `if (!__gea_property_key.isSymbol()) { const std::string& __gea_key = __gea_property_key.text(); ${arms} } ` +
    `gea::detail::hostIntrinsicSidecar(${cppStringLiteral(protocol)}).define(__gea_property_key, ${slot}); return ${targetText}; })()`
  )
}

/**
 * Define one fixed field from a closed data-descriptor record. The value
 * travels directly from the descriptor record into the field's selected
 * carrier; only reflective reads ever need the descriptor's dynamic Value
 * boundary.
 *
 * An OPTIONAL field is admitted too. 10.1.6.3 branches on whether the property
 * is already present -- absent means "create it, and every unstated attribute
 * defaults to false" (6.2.5.6), present means "validate the redefinition
 * against the attributes it already has" -- and for an optional field that
 * presence is a RUNTIME fact, not a compile-time one. It is already carried:
 * the field's selected carrier is `optional`, whose `has_value()` IS the
 * presence bit. So the same `exists` argument the required case computes
 * statically becomes that predicate, and `applyNativeFixedDataDescriptor`'s
 * two arms are reached exactly as the spec branches. Nothing new has to be
 * stored, and no second authority learns what "present" means -- the carrier
 * already answered it.
 */
const fixedFieldDefinePropertyText = (
  ctx: EmitContext,
  view: Extract<ObjectView, { kind: 'known' }>,
  recipe: FixedDataDefinitionRecipe,
  descriptor: IrOperand,
  targetOperand: IrOperand
): string => {
  const { field, held } = recipe
  const representation = descriptor.representation
  if (
    representation.kind !== 'record' ||
    recipe.target !== representationKey(targetOperand.representation) ||
    recipe.descriptor !== representationKey(representation)
  ) {
    throw createCppEmitBlockedError('host-member-call:ObjectConstructor.defineProperty', 'fixed data definition recipe carrier mismatch')
  }
  const accessor = memberAccessOperator(representation.ownership)
  const descriptorText = operandText(ctx, descriptor)
  const read = (member: RecordField): string => `${descriptorText}${accessor}${cppRecordFieldName(member.key)}`
  if (recipe.attributesOnly !== undefined) {
    if (recipe.value !== null || recipe.conversion !== null)
      throw createCppEmitBlockedError(
        'host-member-call:ObjectConstructor.defineProperty',
        'attribute-only definition carries a value recipe'
      )
    const receiver = 'gea_attributes_target'
    const description = 'gea_attributes_input'
    const fieldText = `${receiver}${view.accessor}${cppRecordFieldName(field.key)}`
    const attributesText = `${receiver}${view.accessor}${cppRecordFieldAttributesName(field.key)}`
    const presenceText = `${receiver}${view.accessor}${cppRecordFieldPresenceName(field.key)}`
    const flags = recipe.attributes
      .map(
        (member) =>
          `gea_attributes.has${member.key[0]!.toUpperCase()}${member.key.slice(1)} = true; ` +
          `gea_attributes.${member.key} = ${description}${accessor}${cppRecordFieldName(member.key)};`
      )
      .join(' ')
    let create = 'gea::host::throwRuntimeError("TypeError", "A native attribute definition lost its authenticated own property");'
    if (recipe.attributesOnly.absence !== null) {
      const node = ctx.conversions.nodeById(recipe.attributesOnly.absence)
      const value = node && recipeText(ctx, node, cppUndefinedValue)
      if (value === null || value === undefined)
        throw createCppEmitBlockedError(
          'host-member-call:ObjectConstructor.defineProperty',
          'attribute-only Undefined creation has no renderer'
        )
      create =
        `if (!gea::nativeIsExtensible(${receiver}) || !gea::applyNativeFixedDataDescriptor(` +
        `${fieldText}, ${attributesText}, ${cppTypeOf(held)}{${value}}, false, ` +
        'gea_attributes.hasWritable, gea_attributes.writable, gea_attributes.hasEnumerable, gea_attributes.enumerable, ' +
        'gea_attributes.hasConfigurable, gea_attributes.configurable)) ' +
        `gea::host::throwRuntimeError("TypeError", "Cannot redefine property: ${field.key}"); ` +
        `gea::detail::noteNativeDeclaredKeyCreated(${receiver}, ${cppStringLiteral(field.key)}); ` +
        `${presenceText} = true;`
    }
    return (
      `([&]() { const auto& ${receiver} = ${view.receiver}; const auto& ${description} = ${descriptorText}; ` +
      `gea::PropertyDescriptor gea_attributes; ${flags}bool gea_present = ${presenceText}; ` +
      `if (!gea_present) { ${create} } else if (!gea::applyNativeFieldDescriptor<${cppTypeOf(held)}, ${nativeFieldPolicyType(held)}>(` +
      `${fieldText}, ${attributesText}, gea_present, gea_attributes, true, gea::Value::Tag::Object)) ` +
      `gea::host::throwRuntimeError("TypeError", "Cannot redefine property: ${field.key}"); return ${receiver}; })()`
    )
  }
  const node = recipe.conversion === null ? null : ctx.conversions.nodeById(recipe.conversion)
  const incoming = node === null || recipe.value === null ? null : recipeText(ctx, node, read(recipe.value))
  if (incoming === null) {
    throw createCppEmitBlockedError('host-member-call:ObjectConstructor.defineProperty', 'fixed data definition conversion has no renderer')
  }
  const attribute = (name: string): readonly [string, string] => {
    const member = recipe.attributes.find((candidate) => candidate.key === name)
    return member === undefined ? ['false', 'false'] : ['true', read(member)]
  }
  const [hasWritable, writable] = attribute('writable')
  const [hasEnumerable, enumerable] = attribute('enumerable')
  const [hasConfigurable, configurable] = attribute('configurable')
  const target = view.receiver
  const fieldText = `${target}${view.accessor}${cppRecordFieldName(field.key)}`
  const attributesText = `${target}${view.accessor}${cppRecordFieldAttributesName(field.key)}`
  // A projected C++ field can precede the JavaScript property whose first
  // definition gives it a value. A real class-field initializer or an earlier
  // emitted store proves the property already exists; otherwise this call is
  // its creation and omitted attributes default to false.
  //
  // For an OPTIONAL field none of that static reasoning applies or is needed:
  // the record spends a presence bit precisely so the answer can differ per
  // execution. Handing the helper a predicate rather than a literal is the
  // whole of the create-versus-redefine support -- both arms were already
  // written, only the question was missing.
  //
  // The bit to read is `cppRecordFieldPresenceName`, which is what `in`
  // (emit-in.ts) and `gea_deleteOwnField` already consult -- NOT the payload
  // `Optional`'s `has_value()`. The two are different questions and this got
  // written the wrong way round first: `has_value()` asks whether the stored
  // value is present, the presence bit asks whether the JS PROPERTY exists.
  // Reading the payload made every define look like a creation, and since
  // nothing then set the property's own bit, the property never came to exist
  // at all -- a following `delete` took `gea_deleteOwnField`'s absent-key arm
  // and returned true instead of throwing on a non-configurable property.
  // Same class of defect this whole refactor is about: a second authority
  // answering a question one already owned.
  const presenceText = `${target}${view.accessor}${cppRecordFieldPresenceName(field.key)}`
  const existing = !field.required
    ? presenceText
    : (() => {
        if (ctx.recordFieldSources.get(targetOperand.value)?.has(field.key) === true) return 'true'
        if (view.representation.kind !== 'class-ref') return 'true'
        const site = classMemberOf(ctx.classes, view.representation.declaration, field.key)
        if (site?.kind !== 'field') return 'true'
        const projected = ctx.classes.get(site.owner)?.fields.find((candidate) => candidate.key === field.key)
        return projected === undefined || projected.initializer !== null ? 'true' : 'false'
      })()
  // `convertedValueText` is allowed to spell an authorized implicit widening
  // as the source text (bare T -> Optional<T>). Materialize the selected field
  // carrier before template deduction: the runtime helper deliberately takes
  // one T for both current and incoming values, so it cannot and should not
  // become a second conversion authority accepting arbitrary C++ sources.
  const incomingFieldValue = `${cppTypeOf(held)}{${incoming}}`
  // A define that CREATES an optional field has to publish the property, or
  // the value lands in the payload while every other reader -- `in`, `delete`,
  // `Object.keys`, the descriptor read -- still sees an absent property.
  const publish = field.required ? '' : ` ${presenceText} = true;`
  // `applyNativeFixedDataDescriptor` reads the CURRENT value through
  // `fieldText` when the field is present, non-configurable and
  // non-writable (a SameValue check against the incoming value) -- an
  // un-materialized lazy arrow field would hand it the empty sentinel there
  // instead of the real callable. `emit-properties.ts`'s
  // `lazyMaterializedFieldReadText` is the read-side counterpart: `target`
  // here is already a genuine `gea::Ref<T>` operand (`view.receiver`), not a
  // `this` pointer inside a const member function, so the call needs no
  // `Ref::adopt`/`const_cast` recovery the way `records.ts`'s dynamic
  // dispatcher does -- it can call the initializer thunk with `target`
  // directly, exactly like that read path calls it with `gea_lazy_receiver`.
  const lazyOwner = view.representation.kind === 'class-ref' ? classMemberOf(ctx.classes, view.representation.declaration, field.key) : null
  const lazyPlan = lazyOwner !== null && lazyOwner.kind === 'field' ? lazyArrowFieldPlanOf(ctx.classes, lazyOwner.owner, field.key) : null
  const materialize =
    lazyPlan !== null ? `if (${fieldText}.invoke == nullptr) { ${fieldText} = ${cppBodyName(lazyPlan.initializer)}(${target}); } ` : ''
  return (
    `([&]() { ${materialize}if (!gea::applyNativeFixedDataDescriptor(${fieldText}, ${attributesText}, ${incomingFieldValue}, ${existing}, ` +
    `${hasWritable}, ${writable}, ${hasEnumerable}, ${enumerable}, ${hasConfigurable}, ${configurable})) ` +
    `gea::host::throwRuntimeError("TypeError", "Cannot redefine property: ${field.key}");${publish} return ${target}; })()`
  )
}

/**
 * `Object.defineProperty` of a union whose every arm is a generated shared
 * record or a box: the live arm defines the key through its own protocol, as
 * the two single-carrier arms of `definePropertyText` below do. A recursive
 * walk holds the caller's adopted Document in the record arm and every nested
 * `doc[k]` its recursion passes in the box arm.
 * `null` for any other receiver.
 */
const unionDefinePropertyText = (
  ctx: EmitContext,
  operation: CallOperation,
  target: IrOperand,
  key: IrOperand,
  descriptor: IrOperand
): string | null => {
  const union = target.representation
  if (union.kind !== 'tagged-union') return null
  const slot = '__gea_descriptor'
  const receiver = '__gea_target'
  const propertyKey = propertyKeyOperandText(ctx, key, '"Object.defineProperty" of a union')
  const arms: string[] = []
  for (const [index, arm] of union.arms.entries()) {
    const generated = generatedRecordReceiver(arm.value, armAt(receiver, index))
    if (generated !== null)
      arms.push(
        `if (!${generatedDefineOwnText(generated, propertyKey, slot)}) ` +
          'gea::host::throwRuntimeError("TypeError", "Cannot define native record property");'
      )
    else if (arm.value.kind === 'dynamic')
      arms.push(`gea::host::ObjectConstructor::defineProperty(${armAt(receiver, index)}, ${propertyKey}, ${slot});`)
    else {
      const constructorArm = constructorViewDefineText(ctx, arm.value, armAt(receiver, index), key, propertyKey, slot)
      if (constructorArm === null) return null
      arms.push(constructorArm)
    }
  }
  const dispatched = arms.map((text, index) => (index === arms.length - 1 ? `{ ${text} }` : `if (${armIs(receiver, index)}) { ${text} }`))
  return (
    `([&]() { ${defineDescriptorLines(ctx, operation, descriptor, slot)} const auto& ${receiver} = ${operandText(ctx, target)}; ` +
    `${dispatched.join(' else ')} return ${receiver}; })()`
  )
}

/**
 * A class constructor arm of such a union, defining a key some record shape
 * class constructors are viewed as declares: the constructor's own property
 * lives in its view record (`constructorViewFieldFor`), the storage
 * `C.key = v` writes and `(this.constructor as { key?: T }).key` reads, so the
 * define goes through that record's own [[DefineOwnProperty]]: a helper
 * `f(target: { tags?: Set<symbol> }, ...)` receives each class itself.
 * `null` for any other arm, or a key no view declares.
 */
const constructorViewDefineText = (
  ctx: EmitContext,
  arm: Representation,
  armText: string,
  key: IrOperand,
  propertyKey: string,
  slot: string
): string | null => {
  if (arm.kind !== 'constructor-family' && arm.kind !== 'constructor-identity') return null
  if (arm.kind === 'constructor-family' && arm.members.some((member) => member.includes('@'))) return null
  const literalKey = ctx.staticKeyTexts.get(key.value)
  if (literalKey === undefined) return null
  const viewed = constructorViewFieldFor(ctx, literalKey)
  const state = constructorStateText(arm, armText)
  if (viewed === null || state === null) return null
  return (
    `auto __gea_view = gea::constructorStaticView<${viewed.struct}>(${state}); ` +
    `if (!${generatedDefineOwnText('__gea_view', propertyKey, slot)}) ` +
    'gea::host::throwRuntimeError("TypeError", "Cannot define class constructor property");'
  )
}

const definePropertyText = (ctx: EmitContext, operation: CallOperation): string => {
  const target = targetOf(ctx, 'defineProperty', operation)
  const key = operation.arguments[1]
  const descriptor = operation.arguments[2]
  if (key === undefined || descriptor === undefined) {
    throw createCppEmitBlockedError(
      'host-member-call:ObjectConstructor.defineProperty',
      '"Object.defineProperty" takes a target, a key and a descriptor; this call passes fewer'
    )
  }
  if (operation.nativeAccessorDefinition?.invalidMixed) {
    const targetCheck =
      target.representation.kind === 'dynamic'
        ? 'if (__gea_target.tag() != gea::Value::Tag::Object && __gea_target.tag() != gea::Value::Tag::Function) ' +
          'gea::host::throwRuntimeError("TypeError", "Object.defineProperty called on non-object"); '
        : ''
    return (
      `([&]() { const auto& __gea_target = ${operandText(ctx, target)}; (void)(${operandText(ctx, descriptor)}); ${targetCheck}` +
      'gea::host::throwRuntimeError("TypeError", "Invalid property descriptor. Cannot both specify accessors and a value or writable attribute"); ' +
      'return __gea_target; })()'
    )
  }
  // Changing only an index's attributes does not introduce a new data
  // carrier. ArrayObject::defineIndex retains the current native element in
  // its descriptor and Delete consults that descriptor's configurable bit.
  // A copied snapshot or a new value/get/set still needs its own receipt.
  if (
    !operation.nativeArrayDescriptorReinstallation &&
    target.representation.kind === 'array-object' &&
    target.representation.ownership === 'shared-refcount' &&
    target.representation.extension === null &&
    canonicalIndexLiteral(ctx.staticKeyTexts.get(key.value) ?? '') !== null &&
    descriptor.representation.kind === 'record' &&
    !descriptor.representation.accessors?.length &&
    descriptor.representation.fields.every(
      (field) =>
        field.required &&
        field.value.kind === 'scalar' &&
        field.value.domain === 'boolean' &&
        (field.key === 'configurable' || field.key === 'writable' || field.key === 'enumerable')
    )
  ) {
    return (
      `([&]() { const auto& __gea_target = ${operandText(ctx, target)}; ` +
      `${defineDescriptorLines(ctx, operation, descriptor, '__gea_descriptor')} ` +
      `if (!gea::nativeDynamicDefineProperty(__gea_target, ${propertyKeyOperandText(ctx, key, '"Object.defineProperty" of an array index')}, __gea_descriptor)) ` +
      'gea::host::throwRuntimeError("TypeError", "Cannot redefine array index"); return __gea_target; })()'
    )
  }
  if (operation.nativeArrayDescriptorReinstallation) {
    const receipt = operation.nativeArrayDescriptorReinstallation
    if (
      target.representation.kind !== 'array-object' ||
      target.value !== receipt.receiver.value ||
      key.value !== receipt.key.value ||
      descriptor.value !== receipt.descriptor.value
    )
      throw createCppEmitBlockedError('runtime-helper:native-array-descriptor-snapshot', 'the copied descriptor has no native array owner')
    const valueNames = new Map(ctx.valueNames)
      .set(target.value, '__gea_target')
      .set(key.value, '__gea_key_input')
      .set(descriptor.value, '__gea_descriptor_input')
    const deferredTexts = new Map(ctx.deferredTexts)
    const pendingPacks = new Map(ctx.pendingPacks)
    for (const operand of [target, key, descriptor]) {
      deferredTexts.delete(operand.value)
      pendingPacks.delete(operand.value)
    }
    const bound = { ...ctx, valueNames, deferredTexts, pendingPacks }
    return (
      `([&]() { const auto& __gea_target = ${operandText(ctx, target)}; const auto& __gea_key_input = ${operandText(ctx, key)}; ` +
      `const auto& __gea_descriptor_input = ${operandText(ctx, descriptor)}; ` +
      `${defineDescriptorLines(bound, operation, descriptor, '__gea_descriptor')} ` +
      `if (!gea::nativeDynamicDefineProperty(__gea_target, ${propertyKeyOperandText(bound, key, '"Object.defineProperty" of a captured native descriptor')}, __gea_descriptor)) ` +
      'gea::host::throwRuntimeError("TypeError", "Cannot reinstall native array descriptor"); return __gea_target; })()'
    )
  }
  const delegatedReceiver = generatedRecordReceiver(target.representation, '__gea_target')
  if (operation.nativeDataDefinition?.delegatesView && delegatedReceiver !== null) {
    const valueNames = new Map(ctx.valueNames)
      .set(target.value, '__gea_target')
      .set(key.value, '__gea_key_input')
      .set(descriptor.value, '__gea_descriptor_input')
    const deferredTexts = new Map(ctx.deferredTexts)
    const pendingPacks = new Map(ctx.pendingPacks)
    for (const operand of [target, key, descriptor]) {
      deferredTexts.delete(operand.value)
      pendingPacks.delete(operand.value)
    }
    const bound = { ...ctx, valueNames, deferredTexts, pendingPacks }
    return (
      `([&]() { const auto& __gea_target = ${operandText(ctx, target)}; const auto& __gea_key_input = ${operandText(ctx, key)}; ` +
      `const auto& __gea_descriptor_input = ${operandText(ctx, descriptor)}; ` +
      `${defineDescriptorLines(bound, operation, descriptor, '__gea_descriptor')} ` +
      `if (!${generatedDefineOwnText('__gea_target', propertyKeyOperandText(bound, key, '"Object.defineProperty" of a native view'), '__gea_descriptor')}) ` +
      'gea::host::throwRuntimeError("TypeError", "Cannot define a native view property"); return __gea_target; })()'
    )
  }
  if (operation.fixedDataDefinition !== undefined) {
    const view = objectViewOf(ctx, 'defineProperty', target, 'target')
    if (view.kind !== 'known')
      throw createCppEmitBlockedError('host-member-call:ObjectConstructor.defineProperty', 'fixed data definition requires native storage')
    return fixedFieldDefinePropertyText(ctx, view, operation.fixedDataDefinition, descriptor, target)
  }
  const overArms = unionDefinePropertyText(ctx, operation, target, key, descriptor)
  if (overArms !== null) return overArms
  const intrinsic = nativeHandleDefinePropertyText(ctx, operation, target, key, descriptor)
  if (intrinsic !== null) return intrinsic
  // RegExp's `lastIndex` is a native `Value` cell with the real fixed
  // descriptor, not a generated C++ field. Route it through the native-field
  // descriptor hook so Object.defineProperty and Object.freeze observe the
  // same property as static and computed writes.
  //
  // A claim, not a fold: this decides whether this dedicated `lastIndex` path
  // fires at all, so it must not see a key text `constantTexts` only holds
  // because the render minted it (e.g. a folded `typeof` result reaching here
  // as the key).
  if (regexpRoleOf(target.representation) === 'pattern' && ctx.staticKeyTexts.get(key.value) === 'lastIndex') {
    const slot = '__gea_descriptor'
    return (
      `([&]() { ${defineDescriptorLines(ctx, operation, descriptor, slot)} ` +
      `if (!gea::nativeDynamicDefineProperty(${operandText(ctx, target)}, ${propertyKeyOperandText(ctx, key, '"Object.defineProperty" of RegExp')}, ${slot})) ` +
      'gea::host::throwRuntimeError("TypeError", "Cannot redefine RegExp lastIndex"); ' +
      `return ${operandText(ctx, target)}; })()`
    )
  }
  // Tried before `generatedRecordReceiver` below: that check matches every
  // shared-refcount record/class/native-record-ref receiver unconditionally,
  // which used to intercept a defineProperty of a DECLARED field before this
  // dedicated per-field store ever ran -- see `declaredFixedFieldOf`'s own
  // comment for why that silently granted three attributes the call withheld.
  // `key.value`'s constant-ness is asked through `staticKeyTexts`, the same
  // authority `fixedFieldDefinePropertyText`'s caller below already trusted,
  // never `constantTexts` (a render-time fold, not something the program wrote).
  if (key.representation.kind === 'string') {
    const literalKey = ctx.staticKeyTexts.get(key.value)
    const fixedField = literalKey === undefined ? null : declaredFixedFieldOf(ctx, target.representation, literalKey)
    if (fixedField !== null) {
      throw createCppEmitBlockedError('host-member-call:ObjectConstructor.defineProperty', 'fixed data definition has no sealed recipe')
    }
  }
  const generatedReceiver = generatedRecordReceiver(target.representation, operandText(ctx, target))
  if (generatedReceiver !== null) {
    const slot = '__gea_descriptor'
    const propertyKey = propertyKeyOperandText(ctx, key, '"Object.defineProperty" of a generated record')
    return (
      `([&]() { ${defineDescriptorLines(ctx, operation, descriptor, slot)} ` +
      `if (!${generatedDefineOwnText(generatedReceiver, propertyKey, slot)}) ` +
      `gea::host::throwRuntimeError("TypeError", "Cannot define native record property"); ` +
      `return ${operandText(ctx, target)}; })()`
    )
  }
  if (callableObjectCarrier(target.representation)) {
    // A callable's own properties live in its one shared function-object
    // table (`callableDynamicGet`'s); the facts are installed first so a
    // redefinition of `name`/`length` is checked against the attributes
    // 10.2.10 gives them rather than against an empty slot.
    const slot = '__gea_descriptor'
    const constructorSetup =
      target.representation.kind === 'function-and-constructor'
        ? 'if (!__gea_key.isSymbol() && __gea_key.text() == "prototype") gea::installCallableConstructorPrototype(__gea_callable); '
        : ''
    return (
      `([&]() { ${defineDescriptorLines(ctx, operation, descriptor, slot)} const auto& __gea_callable = ${operandText(ctx, target)}; ` +
      // Same reasoning as `callableDescriptorText`: a heap-environment
      // callable's identity may be anchored in its environment block rather
      // than in `functionObject` itself, so bind what `functionObjectIdentity()`
      // resolved instead of re-reading `functionObject` directly afterward.
      'const auto& __gea_callable_identity = __gea_callable.functionObjectIdentity(); ' +
      'gea::installCallableOwnFacts(__gea_callable_identity, __gea_callable.name(), __gea_callable.length()); ' +
      `const gea::PropertyKey __gea_key = ${propertyKeyOperandText(ctx, key, '"Object.defineProperty" of a callable')}; ${constructorSetup}` +
      `if (!__gea_callable_identity->properties->defineOwnProperty(__gea_key, ${slot})) ` +
      'gea::host::throwRuntimeError("TypeError", "Cannot define callable property"); ' +
      'return __gea_callable; })()'
    )
  }
  const view = objectViewOf(ctx, 'defineProperty', target, 'target')
  if (view.kind === 'dictionary') {
    if (key.representation.kind !== view.representation.key) {
      return refuseDictionaryArm(
        'defineProperty',
        view,
        `the key carries "${representationKey(key.representation)}" rather than the table's "${view.representation.key}" key domain`
      )
    }
    if (
      view.representation.key === 'string' &&
      view.representation.ownership === 'shared-refcount' &&
      view.value.kind === 'dynamic' &&
      view.value.reason === 'declared-any-never-narrowed' &&
      operation.nativeAccessorDefinition !== undefined
    ) {
      // Only the certified native accessor installation reaches this branch.
      // Reuse the dictionary's owned document overlay, including replacement
      // compatibility and retained native accessor invocation frames.
      const slot = '__gea_descriptor'
      return (
        `([&]() { ${defineDescriptorLines(ctx, operation, descriptor, slot)} ` +
        `if (!gea::detail::nativeDocumentDefine(${operandText(ctx, target)}, ${propertyKeyText(ctx, 'defineProperty', key)}, ${slot})) ` +
        `gea::host::throwRuntimeError("TypeError", "Cannot redefine property"); return ${operandText(ctx, target)}; })()`
      )
    }
    const value = dictionaryDefinePropertyValue(ctx, descriptor)
    const raw = operandText(ctx, value)
    const stored =
      representationKey(value.representation) === representationKey(view.value)
        ? raw
        : alignedValueText(ctx, 'host/emit-host-object.ts:2242', value.representation, view.value, raw)
    if (stored === null) {
      throw createCppEmitBlockedError(
        `conversion:${representationKey(value.representation)}->${representationKey(view.value)}`,
        `"Object.defineProperty" would store "${representationKey(value.representation)}" into a dictionary held as ` +
          `"${representationKey(view.value)}", and no installed conversion performs that`
      )
    }
    // `[[DefineOwnProperty]]`, not a store. The two differ in three ways a
    // plain `table[k] = v` cannot express -- the attributes it installs,
    // 10.1.6.3's refusal to redefine a non-configurable property, and the
    // TypeError that refusal raises -- and until the table could retain an
    // attribute this arm proved all three were the ordinary ones and stored.
    //
    // The descriptor is read by `defineDescriptorLines`, the same reader the
    // callable and known-receiver arms use. Only the three attribute FLAGS
    // are taken from it: a dictionary holds `V`, so the value arrives from
    // `dictionaryDefinePropertyValue` still typed rather than through the
    // descriptor's boxed `value` field. `std::optional<bool>` and not a bare
    // bool because 6.2.5.6 distinguishes an attribute stated false from one
    // not stated at all, and only the table can complete the second (false on
    // a new property, unchanged on an existing one).
    const slot = '__gea_descriptor'
    const attribute = (name: string): string =>
      `${slot}.has${name.charAt(0).toUpperCase()}${name.slice(1)} ? std::optional<bool>(${slot}.${name}) : std::nullopt`
    return (
      `([&]() { ${defineDescriptorLines(ctx, operation, descriptor, slot)} ` +
      `if (!${view.receiver}.definePropertyFrom(${operandText(ctx, key)}, ${stored}, ` +
      `${attribute('writable')}, ${attribute('enumerable')}, ${attribute('configurable')})) ` +
      'gea::host::throwRuntimeError("TypeError", "Cannot redefine property"); ' +
      `return ${operandText(ctx, target)}; })()`
    )
  }
  // A key naming a declared fixed field never reaches here: the early check
  // above (`declaredFixedFieldOf`) already routed it to
  // `fixedFieldDefinePropertyText`. A key naming NO declared field is exactly
  // the shape `knownDescriptorText`'s own sidecar arm reads back
  // (`Object.getOwnPropertyDescriptor`'s "b" case), so it writes into the
  // SAME `gea::detail::expandoFor` table that arm reads, via
  // `gea::nativeDynamicDefineProperty` (gea_runtime.h) -- one sidecar, shared
  // by both the write and the read, keyed on the object's own identity.
  if (view.kind === 'known') {
    if (key.representation.kind !== 'string') {
      throw createCppEmitBlockedError(
        'host-member-call:ObjectConstructor.defineProperty',
        `"Object.defineProperty" of a known receiver received a key carried as "${representationKey(key.representation)}" rather ` +
          'than a string, and ToPropertyKey of anything else runs ToPrimitive, which this backend does not perform'
      )
    }
    if (view.accessor !== '->') {
      throw createCppEmitBlockedError(
        'host-member-call:ObjectConstructor.defineProperty',
        `"Object.defineProperty" of a "${representationKey(view.representation)}" carrier has an "owned" receiver; a ` +
          "dynamic-property sidecar needs the object's own shared identity to key on"
      )
    }
    const slot = '__gea_descriptor'
    return (
      `([&]() { ${defineDescriptorLines(ctx, operation, descriptor, slot)} ` +
      `if (!gea::nativeDynamicDefineProperty(${view.receiver}, ${propertyKeyText(ctx, 'defineProperty', key)}, ${slot})) ` +
      'gea::host::throwRuntimeError("TypeError", "Cannot define native property"); ' +
      `return ${view.receiver}; })()`
    )
  }
  const slot = '__gea_descriptor'
  return (
    `([&]() { ${defineDescriptorLines(ctx, operation, descriptor, slot)} ` +
    `return gea::host::ObjectConstructor::defineProperty(${view.receiver}, ` +
    `${propertyKeyText(ctx, 'defineProperty', key)}, ${slot}); })()`
  )
}

/**
 * `Object`'s statics, dispatched by member.
 *
 * Every member `host-members.ts` claims has an arm here, and every member it
 * does not claim never reaches this function at all -- `nativeHandleMemberText`
 * (emit-host-properties.ts) already refused the ACCESS by name. The final
 * refusal below is therefore for a row that was added to the table without an
 * arm here, which is a defect in this backend rather than in the program, and
 * it says so.
 */
/**
 * `Object.fromEntries` -- ECMA-262 20.1.2.7.
 *
 * The one `Object` static whose SOURCE is an iterable rather than an object, so
 * it does not go through the three primitives above: there is no own-property
 * set to enumerate, only entries to walk. What it does with each is primitive 3
 * (`CreateDataPropertyOrThrow` on a fresh ordinary object), and the fresh
 * ordinary object is a `gea::Dictionary` -- an insertion-ordered string-keyed
 * own-property table with no prototype -- so the runtime states the loop once
 * and this states which sources reach it.
 *
 * A `Map` is stated; every other iterable is refused by name. The specification
 * takes any iterable of entry-like objects, and each other shape this backend
 * can carry -- an array of pairs, a generator -- has its own iteration
 * protocol, so reaching a Map overload with one would be a wrong answer rather
 * than a missing one.
 */
/**
 * `Object.fromEntries` over an Array of `[key, value]` pairs or a native cursor
 * of them (`map.entries()`, a generator): 20.1.2.7 drains the iterable and, per
 * entry, reads `entry[0]`/`entry[1]` and `CreateDataPropertyOrThrow`s the pair
 * onto a fresh ordinary object -- a later duplicate key overwrites an earlier
 * one in place, keeping its first insertion position, which is `Dictionary`'s
 * own `operator[]`. A tuple is a positional record, so the pair's halves are
 * its "0"/"1" fields. Only a string key is admitted: ToPropertyKey of anything
 * else is a conversion this renderer does not spell. A hole is `undefined`,
 * which is not an entry object -- the TypeError AddEntriesFromIterable (24.1.1.2)
 * raises. `null` when the source is neither shape, so the caller keeps its Map
 * arm and its refusal.
 */
const pairWalkFromEntriesText = (ctx: EmitContext, operation: CallOperation, source: IrOperand): string | null => {
  const carrier = source.representation
  const pair = carrier.kind === 'array-object' ? carrier.element : carrier.kind === 'iterator' ? carrier.element : null
  if (pair === null) return null
  const refuse = (detail: string): never => {
    throw createCppEmitBlockedError(
      'host-member-call:Object.fromEntries',
      `Object.fromEntries over a "${representationKey(carrier)}" source: ${detail}`
    )
  }
  if (carrier.kind === 'array-object' && carrier.ownership !== 'shared-refcount') refuse('the source Array is not shared-refcount')
  const result = operation.result?.representation ?? abiOfCallee(operation.callee.representation)?.result
  if (result === undefined || result.kind !== 'dictionary' || result.key !== 'string' || result.ownership !== 'shared-refcount') {
    return refuse(
      `the result carries "${result === undefined ? 'nothing' : representationKey(result)}", and only a fresh shared string-keyed ` +
        'dictionary is the ordinary object 20.1.2.7 creates here'
    )
  }
  // A pair whose two halves share one carrier (`[string, string]`, what a
  // `Map<string, string>`'s entries are) is laid out as an Array rather than a
  // record; its halves are its elements 0 and 1, and a missing one aborts by
  // name rather than being read as a default.
  const halves = ((): {
    readonly key: Representation
    readonly value: Representation
    readonly keyText: string
    readonly valueText: string
  } | null => {
    if (pair.kind === 'array-object' && pair.ownership === 'shared-refcount') {
      const read = (index: number): string => `gea::runtime::array::elementOrRefuse(gea_pair, ${index}, "Object.fromEntries")`
      return { key: pair.element, value: pair.element, keyText: read(0), valueText: read(1) }
    }
    const fields =
      pair.kind === 'record'
        ? pair.fields
        : pair.kind === 'native-record-ref' && pair.native === null
          ? recordFieldsOfShape(ctx.deriver, pair.shapeId)
          : null
    if (fields === null || fields.length !== 2) return null
    const [first, second] = fields
    if (first?.key !== '0' || second?.key !== '1' || !first.required || !second.required) return null
    const access = memberAccessOperator(pair.kind === 'record' || pair.kind === 'native-record-ref' ? pair.ownership : 'owned')
    return {
      key: first.value,
      value: second.value,
      keyText: `gea_pair${access}${cppRecordFieldName('0')}`,
      valueText: `gea_pair${access}${cppRecordFieldName('1')}`
    }
  })()
  if (halves === null) return refuse(`its entry "${representationKey(pair)}" is not a two-position [key, value] pair`)
  // ToPropertyKey of an absent key is its ToString: an entry whose key is
  // `undefined` (an optional field used as the key) lands under
  // "undefined", exactly as node stores it.
  const keyCarrier = halves.key
  const keyText =
    keyCarrier.kind === 'string'
      ? halves.keyText
      : keyCarrier.kind === 'optional' && keyCarrier.payload.kind === 'string'
        ? `([&](const auto& gea_key) { return gea_key.has_value() ? std::string(*gea_key) : std::string(${cppStringLiteral(keyCarrier.absence)}); })(${halves.keyText})`
        : null
  if (keyText === null) {
    return refuse(`its keys carry "${representationKey(halves.key)}", and ToPropertyKey of anything but a string is not spelled here`)
  }
  // A `[key, []]` pair's `never[]` is its own array per entry, as for `new Map` (emit-callable.ts:mapSeedText).
  const value =
    emptyArraySentinelText(halves.value, result.value, halves.valueText, true) ??
    alignedValueText(ctx, 'host/emit-host-object.ts:fromEntries-pair', halves.value, result.value, halves.valueText)
  if (value === null) {
    return refuse(
      `its values carry "${representationKey(halves.value)}" and no conversion is installed into the result's own value ` +
        `carrier "${representationKey(result.value)}"`
    )
  }
  const store = `(*gea_object)[${keyText}] = ${value};`
  const dictionaryType = cppTypeOf({ ...result, ownership: 'owned' })
  const walk =
    carrier.kind === 'array-object'
      ? `if (gea_source) for (const auto& gea_slot : gea_source->readSlots()) { ` +
        `if (!gea_slot.present) gea::host::throwRuntimeError("TypeError", "Iterator value undefined is not an entry object"); ` +
        `const auto& gea_pair = gea_slot.value; ${store} }`
      : `auto gea_cursor = gea_source; while (true) { auto gea_pair = gea_cursor.arrayNext(); if (gea_cursor.done()) break; ${store} }`
  return (
    `([&](const ${cppTypeOf(carrier)}& gea_source) { auto gea_object = gea::makeRef<${dictionaryType}>(); ${walk} ` +
    `return gea_object; })(${operandText(ctx, source)})`
  )
}

const fromEntriesText = (ctx: EmitContext, operation: CallOperation): string => {
  const source = targetOf(ctx, 'fromEntries', operation)
  const representation = source.representation
  const walked = pairWalkFromEntriesText(ctx, operation, source)
  if (walked !== null) return walked
  if (representation.kind !== 'keyed-collection' || representation.family !== 'map') {
    throw createCppEmitBlockedError(
      'host-member-call:Object.fromEntries',
      `Object.fromEntries over a "${representationKey(representation)}" source is not rendered: 20.1.2.7 walks any iterable of ` +
        'entries, and only the Map family has a stated iteration here -- an array of pairs or a generator needs its own'
    )
  }
  const text = operandText(ctx, source)
  // A shared Map carrier is a `gea::Ref<Map<...>>`; the runtime primitive
  // deliberately consumes the Map itself so its iteration rule is stated
  // once. Dereference the carrier at this typed boundary rather than adding a
  // second overload or asking C++ template deduction to see through `Ref`.
  const entries = representation.ownership === 'shared-refcount' ? `*(${text})` : text
  const call = `gea::host::ObjectConstructor::fromEntries(${entries})`
  // `Object.fromEntries` is declared to return a dictionary, but a call made
  // through a genuinely dynamic boundary has a dynamic result cell. The
  // fresh dictionary is already a reference carrier, so boxing it here keeps
  // that one object identity while recording the boundary's Object tag.
  return operation.result?.representation.kind === 'dynamic' ? `gea::Value::box(gea::Value::Tag::Object, ${call})` : call
}

/** `Object.is` -- ECMA-262 SameValue over the statically carried operands. */
const isText = (ctx: EmitContext, operation: CallOperation): string => {
  const left = operation.arguments[0]
  const right = operation.arguments[1]
  if (left === undefined || right === undefined) {
    throw createCppEmitBlockedError(
      'host-member-call:Object.is',
      `"Object.is" takes two values, and this call passes ${operation.arguments.length}`
    )
  }
  return sameValueText(left.representation, operandText(ctx, left), right.representation, operandText(ctx, right))
}

/** The primitive type a leaf carrier holds, or null for an object carrier. */
const primitiveTypeOf = (carrier: Representation): string | null => {
  switch (carrier.kind) {
    case 'null':
    case 'undefined':
    case 'string':
    case 'symbol':
      return carrier.kind
    case 'void':
      return 'undefined'
    case 'scalar':
      return carrier.domain === 'boolean' || carrier.domain === 'bigint' ? carrier.domain : 'number'
    default:
      return null
  }
}

/**
 * ECMA-262 7.2.10 SameValue over two carriers.
 *
 * A composite carrier is taken apart before anything is compared: a union
 * holding `0` and a `number` holding `0` are the same value, and deciding by
 * the two carriers' spellings answered `false` for it -- constant-folded, with
 * no diagnostic (`Object.is(xs[0], 0)` over a `(string | number)[]`). Only a
 * pair of leaves is compared, and leaves of different primitive types are
 * different values by definition (step 1).
 */
const sameValueText = (
  leftCarrier: Representation,
  leftText: string,
  rightCarrier: Representation,
  rightText: string,
  depth = 0
): string => {
  if (leftCarrier.kind === 'dynamic' || rightCarrier.kind === 'dynamic') {
    const leftBox = leftCarrier.kind === 'dynamic' ? leftText : dynamicCarrierBoxText(leftCarrier, leftText)
    const rightBox = rightCarrier.kind === 'dynamic' ? rightText : dynamicCarrierBoxText(rightCarrier, rightText)
    if (leftBox === null || rightBox === null) {
      throw createCppEmitBlockedError(
        'host-member-call:Object.is',
        `"Object.is" of "${representationKey(leftCarrier)}" and "${representationKey(rightCarrier)}" cannot box the typed side to compare`
      )
    }
    return `gea::Value::sameValue(${leftBox}, ${rightBox})`
  }
  if (leftCarrier.kind === 'tagged-union' || leftCarrier.kind === 'optional') {
    // Named after the nesting depth: every composite opens a lambda inside the
    // last one, and a leaf's text names the outer lambdas' values, so no two
    // may share a name.
    const name = `gea_same_${depth}`
    return `([&](const ${cppTypeOf(leftCarrier)}& ${name}) -> bool { ${composite(leftCarrier, name, (arm, text) =>
      sameValueText(arm, text, rightCarrier, rightText, depth + 1)
    )} }(${leftText}))`
  }
  if (rightCarrier.kind === 'tagged-union' || rightCarrier.kind === 'optional') {
    return sameValueText(rightCarrier, rightText, leftCarrier, leftText, depth)
  }
  const leftType = primitiveTypeOf(leftCarrier)
  const rightType = primitiveTypeOf(rightCarrier)
  if (leftType !== rightType && (leftType !== null || rightType !== null)) return 'false'
  if (leftType === 'null' || leftType === 'undefined') return 'true'
  if (leftType === 'number') return `gea::sameNumberValue(static_cast<double>(${leftText}), static_cast<double>(${rightText}))`
  if (leftType !== null) return `${leftText} == ${rightText}`
  const callable = callableIdentityEqualityText(
    '===',
    { representation: leftCarrier, text: leftText },
    { representation: rightCarrier, text: rightText }
  )
  if (callable !== null) return callable
  if (
    representationKey(leftCarrier) === representationKey(rightCarrier) &&
    (leftCarrier.kind === 'array-buffer' ||
      leftCarrier.kind === 'shared-array-buffer' ||
      leftCarrier.kind === 'data-view' ||
      ('ownership' in leftCarrier && leftCarrier.ownership === 'shared-refcount'))
  ) {
    return `${leftText} == ${rightText}`
  }
  throw createCppEmitBlockedError(
    'host-member-call:Object.is',
    `"Object.is" over "${representationKey(leftCarrier)}" and "${representationKey(rightCarrier)}" carriers has no SameValue comparison; ` +
      'the backend will not substitute storage equality for JavaScript value or object identity'
  )
}

/** The statements of a lambda body answering `leaf` for whichever arm of `carrier` the value named `name` holds. */
const composite = (
  carrier: Extract<Representation, { kind: 'tagged-union' | 'optional' }>,
  name: string,
  leaf: (arm: Representation, text: string) => string
): string => {
  if (carrier.kind === 'optional') {
    return `return ${name}.has_value() ? (${leaf(carrier.payload, `(*${name})`)}) : (${leaf(absenceCarrier(carrier.absence), '')});`
  }
  const arms = carrier.arms.map((arm, index) => `if (${armIs(name, index)}) return ${leaf(arm.value, armAt(name, index))};`)
  return `${arms.join(' ')} return false;`
}

export const objectMemberText = (ctx: EmitContext, member: string, operation: CallOperation): string => {
  ctx = { ...ctx, hostObjectWalkPlan: operation.hostObjectWalkPlan } as HostObjectContext
  if (member === 'keys' || member === 'getOwnPropertyNames') return keysText(ctx, member, operation)
  if (member === 'getOwnPropertySymbols') return ownPropertySymbolsText(ctx, operation)
  if (member === 'values') return valuesText(ctx, operation)
  if (member === 'entries') return entriesText(ctx, operation)
  if (member === 'freeze') return integrityText(ctx, member, operation, 'freeze')
  if (member === 'isFrozen') return integrityText(ctx, member, operation, 'isFrozen')
  if (member === 'isExtensible') return integrityText(ctx, member, operation, 'isExtensible')
  if (member === 'seal') return integrityText(ctx, member, operation, 'seal')
  if (member === 'isSealed') return integrityText(ctx, member, operation, 'isSealed')
  if (member === 'preventExtensions') return integrityText(ctx, member, operation, 'preventExtensions')
  if (member === 'hasOwn') return hasOwnText(ctx, operation)
  if (member === 'getPrototypeOf') return getPrototypeOfText(ctx, operation)
  if (member === 'setPrototypeOf') return setPrototypeOfText(ctx, operation)
  if (member === 'is') return isText(ctx, operation)
  if (member === 'getOwnPropertyDescriptors') return descriptorMapText(ctx, operation)
  if (member === 'getOwnPropertyDescriptor') return getOwnPropertyDescriptorText(ctx, operation)
  if (hostMemberTemplateOf('ObjectConstructor', member) === 'object-assign') return assignText(ctx, operation)
  if (member === 'fromEntries') return fromEntriesText(ctx, operation)
  if (hostMemberTemplateOf('ObjectConstructor', member) === 'object-create') return createText(operation)
  if (member === 'defineProperty') return definePropertyText(ctx, operation)
  throw createCppEmitBlockedError(
    `host-member-call:Object.${member}`,
    `"ObjectConstructor.${member}" is claimed with a call-site spelling in host-members.ts, but this file states no arm ` +
      'for it -- the row and the renderer have to be added together'
  )
}
