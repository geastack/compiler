import { usesRealmStorage } from './realm-storage.js'
import { boxedValueText, propertyKeyText } from './emit-dynamic-properties.js'
import type {
  AllocateRecordOperation,
  ComputeOperation,
  AllocateRegExpOperation,
  AllocateTemplateObjectOperation,
  IrRecordFieldInit,
  SpreadCopyOperation
} from '../../ir/model.js'
import {
  isCanonicalNumberPropertyKeyText,
  representationKey,
  type Ownership,
  type RecordField,
  type Representation
} from '../../representation/model.js'
import {
  completeTemplateObjectCarrier,
  isCompleteTemplateObjectCarrier,
  templateObjectCapabilityKeyOf
} from '../../representation/template-object.js'
import { fieldPresenceOf, staticOwnFieldsOf } from '../../representation/record-fields.js'
import { nullableHandle } from '../../representation/optional.js'
import {
  regexpFlagSupportKeyOf,
  indexedRecordViewOf,
  isCopyableIndexedRecordIntoDictionary,
  isDynamicCopyableIntoFieldRecord,
  spreadFieldRecordReceiverOf,
  spreadIndexedRecordReceiverOf,
  spreadSourceCarrierKeyOf
} from '../../ir/certify/carrier-keys.js'
import {
  createCppEmitBlockedError,
  defineValue,
  internTemplateObject,
  operandText,
  cppThunkName,
  type EmitContext
} from './emit-context.js'
import { isPerObjectAccessor, perObjectAccessorAllocationLines, perObjectReceiverStruct } from './record-accessor-slots.js'
import { memberAccessOperator } from './emit-carrier-members.js'
import {
  cppArrayExtensionStructName,
  cppRecordFieldName,
  cppRecordAccessorEnvironmentName,
  cppRecordFieldPresenceName,
  cppRecordStructName,
  cppStringLiteral,
  cppTypeOf,
  unitFunctionName
} from './types.js'
import {
  cppRecordIndexAttributesNameFor,
  cppRecordIndexSidecarNameFor,
  declaredRecordFieldOf,
  declaredFieldRepresentationOf,
  recordAccessorsOfShape,
  recordFieldsOfShape,
  tailAwareFieldWriteText,
  tailAwareFieldReadText,
  staticKeyOrderText,
  nativeFieldPolicyType
} from './records.js'
import { keyOrderUnobservedIn, tracksKeyOrder } from './key-order-tracking.js'
import { alignedValueText, namedConversionText } from './emit-narrowing.js'
import type { SpreadCopyConversionPlan } from '../../ir/spread-conversions.js'
import { structuralConversionKey } from '../../conversion/structural-plan.js'
import { cppRegExpNativeTypes } from './regexp-types.js'
import { armAt, armIs } from './emit-union-properties.js'
import { packedEnvironmentText } from './emit-callable.js'

/**
 * How an object literal comes into being.
 *
 * One subject: the allocation itself, and the member writes that follow it.
 * Which of the three shapes a literal takes -- a struct by value, a struct
 * behind a `shared_ptr`, or a keyed container -- is decided by the carrier the
 * deriver already chose, never re-decided here.
 */

/**
 * The receiver's own `.fields` list, resolved for `tailAwareFieldWriteText`
 * -- the same question `emit-properties.ts`'s `recordFieldsForTailLookup`
 * asks of a later store, asked here of the FIRST one: a construction site's
 * sequential field stores (`emitFieldInits`, below) are the identical
 * mechanism a later store already goes through (`emit-allocation.ts` has no
 * separate positional/aggregate-initialization path), so a field this
 * layout moved behind the tail must be spelled through
 * `RecordTail::ensure()` on its very first write too, not only on a later
 * one. `class-ref` is included here (unlike the read-side helper, which a
 * class field read never reaches through this file's own record/native-ref
 * cases) because a class literal's own fields ARE initialized through this
 * exact function.
 */
const recordFieldsForTailLookup = (ctx: EmitContext, representation: Representation): readonly RecordField[] | null => {
  if (representation.kind === 'record' || representation.kind === 'record-with-index') return representation.fields
  if (representation.kind === 'native-record-ref' && representation.native === null)
    return recordFieldsOfShape(ctx.deriver, representation.shapeId)
  if (representation.kind === 'class-ref') return recordFieldsOfShape(ctx.deriver, representation.shapeId)
  return null
}

const emitFieldInits = (
  ctx: EmitContext,
  lines: string[],
  receiverName: string,
  representation: Representation,
  ownership: Ownership,
  fields: readonly IrRecordFieldInit[]
): void => {
  const accessor = memberAccessOperator(ownership)
  const tailLookupFields = recordFieldsForTailLookup(ctx, representation)
  for (const field of fields) {
    const rawValueText = operandText(ctx, field.value)
    // An object literal's OWN inferred carrier for a field can be narrower
    // than the struct it is physically allocated as: a call site that passes
    // `{ src: "x" }` where the parameter declares `src?: string | Uint8Array
    // | ...` allocates that WIDER struct directly, with no intermediate
    // narrow-typed literal ever constructed in between -- so the plain
    // `std::string` this field's own operand carries has to widen into the
    // struct's `Optional<TaggedUnion<...>>` member on this very first write,
    // exactly as `emit-properties.ts`'s `emitFieldStore` already widens a
    // later store into an existing field. Reusing `declaredFieldRepresentationOf`
    // -- the identical authority that store asks -- is what keeps an
    // allocation's first write and a later store from silently disagreeing
    // about whether a field needs one. Without this a `gea::TaggedUnion`
    // field initialized straight from a literal's narrower operand has no
    // implicit conversion clang will accept, and the mismatch was never a
    // narrowing this compiler could see: `AllocateRecordOperation.fields`
    // reads each value's own operand representation, never the receiver's
    // declared one.
    const held = declaredFieldRepresentationOf(ctx.deriver, representation, field.key, ctx.classes)
    const valueText =
      (held ? alignedValueText(ctx, 'emit-allocation.ts:71', field.value.representation, held, rawValueText) : null) ?? rawValueText
    // `field.key` is the layout's own key -- `"0"` for a tuple slot -- not a
    // C++ member name. `renderStructDefinition` declared that member through
    // `cppRecordFieldName` (tail-placed ones through `RecordTail::ensure()`
    // instead), so the initializer has to reach it the identical way.
    const member = tailLookupFields === null ? cppRecordFieldName(field.key) : tailAwareFieldWriteText(tailLookupFields, field.key)
    lines.push(`${receiverName}${accessor}${member} = ${valueText};`)
    const declared = declaredRecordFieldOf(ctx.deriver, representation, field.key, ctx.classes)
    if (declared && !declared.required) {
      lines.push(`${receiverName}${accessor}${cppRecordFieldPresenceName(field.key)} = true;`)
    }
  }
  // The struct lists its fields in the declared type's order, which is the
  // literal's creation order only when the literal writes them in that
  // order: `const o: Wide = { s3, id }` creates `s3` first. Such a literal
  // hands the runtime its own order up front; one in layout order costs
  // nothing.
  if (tailLookupFields !== null && tracksKeyOrder(ctx, representation)) {
    const positions = fields.map((field) => tailLookupFields.findIndex((candidate) => candidate.key === field.key))
    if (positions.some((position, index) => index > 0 && position < (positions[index - 1] ?? -1))) {
      lines.push(
        staticKeyOrderText(
          receiverName,
          fields.map((field) => field.key)
        )
      )
    }
  }
}

/**
 * An object literal whose layout is a DICTIONARY, not a struct.
 *
 * A declared type with an index signature (`{ [key: string]: Style }`, a
 * `Record<K, V>`) derives a `dictionary` carrier rather than a record --
 * `deriveObject` routes it there before it ever considers fields -- so a
 * literal written against one has no struct members to assign. Each member is
 * a keyed store instead, through the container's own `operator[]`, which is
 * exactly the store path `gea::Dictionary`/`gea::NumericDictionary` document
 * (`read` is the non-inserting counterpart, for the read side).
 *
 * Nothing here boxes: the container is `Dictionary<V>` over the value carrier
 * the deriver already chose, and each member's own text is written into it
 * unchanged. A numeric-keyed dictionary takes the key as the number it is --
 * `{ 0: x }` is `dict[0]`, not `dict["0"]` -- because the container is keyed by
 * `double` and quoting it would name a key nothing ever reads.
 */
const emitAllocateDictionary = (
  ctx: EmitContext,
  lines: string[],
  operation: AllocateRecordOperation,
  representation: Extract<Representation, { kind: 'dictionary' }>
): void => {
  const name = defineValue(ctx, operation.result)
  if (representation.ownership === 'borrowed') {
    throw createCppEmitBlockedError(
      'runtime-helper:allocation:object-literal:dictionary(borrowed)',
      'a "dictionary" allocation carries ownership "borrowed", but a borrowed reference names an object some other frame owns; ' +
        'there is nothing for an allocation to borrow from'
    )
  }
  // `cppTypeOf(representation, 'owned')` is the container itself, with the
  // ownership wrapper the carrier would otherwise add stripped off -- exactly
  // what `make_shared` needs as its type argument, read from the one authority
  // that spells `gea::Dictionary`/`gea::NumericDictionary` rather than naming
  // either here.
  const storage = cppTypeOf(representation, 'owned')
  lines.push(representation.ownership === 'shared-refcount' ? `${name} = gea::makeRef<${storage}>();` : `${name} = ${storage}{};`)
  const subscript = memberAccessOperator(representation.ownership) === '->' ? `(*${name})` : name
  for (const field of operation.fields) {
    if (representation.key === 'symbol') {
      throw createCppEmitBlockedError(
        'runtime-helper:allocation:object-literal:dictionary(symbol-key)',
        'a symbol-keyed dictionary literal needs the runtime symbol expression for each computed key, but this allocation operation records only its canonical field name'
      )
    }
    // A number-keyed container is keyed by `double`. A property name is always
    // a string in the source, so the numeric key is the name read back as the
    // number it spells -- and a name that does not spell one has no key in this
    // container at all, which refuses rather than silently storing under a
    // value nothing reads.
    if (representation.key === 'number' && !isCanonicalNumberPropertyKeyText(field.key)) {
      throw createCppEmitBlockedError(
        'runtime-helper:allocation:object-literal:dictionary(non-numeric-key)',
        `stores member "${field.key}" into a number-keyed dictionary, but that name does not spell a numeric key`
      )
    }
    // Numeric storage is keyed by the already-canonical PropertyKey text;
    // this safely includes NaN/infinities and preserves -0's alias with "0".
    const key = cppStringLiteral(field.key)
    const rawValueText = operandText(ctx, field.value)
    // A dictionary literal's own members can name narrower carriers than the
    // table's declared value type -- `{ a: true }` against `{ [k: string]:
    // string | number | boolean }` writes a `bool` into a `V` that is really a
    // `gea::TaggedUnion<...>`, exactly the reconciliation
    // `emit-properties.ts`'s own `defineOwnProperty` dictionary store already
    // applies to a LATER keyed write. Widening on the very first write too is
    // what keeps an allocation-time member and a later `dict[k] = v` store
    // from silently disagreeing about whether one needs it.
    const widened =
      alignedValueText(ctx, 'emit-allocation.ts:152', field.value.representation, representation.value, rawValueText) ?? rawValueText
    lines.push(`${subscript}[${key}] = ${widened};`)
  }
}

export const emitAllocateRecord = (ctx: EmitContext, lines: string[], operation: AllocateRecordOperation): void => {
  const representation = operation.result.representation
  if (representation.kind === 'dynamic') {
    const name = defineValue(ctx, operation.result)
    lines.push(`${name} = gea::Value::object();`)
    for (const field of operation.fields) {
      lines.push(
        `${name}.setProperty(gea::PropertyKey::string(${cppStringLiteral(field.key)}), ${boxedValueText(ctx, field.value, 'dynamic object field')});`
      )
    }
    return
  }
  if (representation.kind === 'dictionary') {
    emitAllocateDictionary(ctx, lines, operation, representation)
    return
  }
  // An object literal laid out as a data-only class (`lower-allocation.ts`):
  // the class's struct in a block whose header names a plain object, so
  // every instance test and boxed reflection still answers `Object`. Its
  // members are the literal's later `define-own-property` stores.
  if (representation.kind === 'class-ref' && representation.ownership === 'shared-refcount') {
    lines.push(`${defineValue(ctx, operation.result)} = gea::makePlainObjectRef<${cppTypeOf(representation)}>();`)
    return
  }
  if (representation.kind !== 'record' && representation.kind !== 'record-with-index' && representation.kind !== 'native-record-ref') {
    throw createCppEmitBlockedError(
      `runtime-helper:allocation:object-literal:${representation.kind}`,
      `carries a "${representation.kind}" result, but this emitter only allocates "record", "record-with-index", "native-record-ref" and "dictionary"`
    )
  }
  // Ownership decides how the object comes into being, and the carrier kind
  // does not. All three carriers name their storage through the same
  // authority (`cppRecordStructName`, rendered by `records.ts`), and what
  // separates them is identity semantics -- whether two references to this
  // object are the same object -- which is a question about the *carrier*,
  // already answered before anything reaches this emitter. Dispatching
  // allocation on the kind instead of the ownership is what made a shared
  // `record` refuse while a shared `native-record-ref` allocated, though the
  // two would emit the identical line; it also meant this file refused an
  // allocation the manifest already claimed a recipe for, which is the wrong
  // direction for an over-claim to point.
  //
  // `record-with-index` needs nothing beyond that: its index-signature half
  // (the `gea_dynamic` sidecar `records.ts`'s `renderStructDefinition`
  // already gives every such struct) is a MEMBER of the same struct
  // `cppRecordStructName` names, not a second allocation -- `cppTypeOf`
  // (`types.ts`) already spells `record` and `record-with-index` through the
  // identical `case 'record': case 'record-with-index':` fallthrough, for
  // exactly this reason. An object literal with no computed-key member (the
  // common case: `this.morphAttributes = {}`, later filled by separate
  // `define-own-property` stores -- see `AllocateRecordOperation`'s own
  // comment) allocates the empty struct here and every member, named or
  // indexed, is written afterward through `emit-properties.ts`'s
  // `emitFieldStoreLines` and `emit-carrier-members.ts`'s
  // `emitRecordIndexSidecarStore` -- the identical split a `record` allocation
  // with members installed as later stores already goes through. A literal
  // that DOES supply computed-key members inline reaches `emitFieldInits`
  // below for its named half exactly like a `record` does; nothing here
  // writes to the index sidecar, because `producers/shared.ts`'s own literal
  // lowering never puts an index-signature member in `operation.fields` --
  // only a real property name is.
  // The host's own struct name when one was stated, exactly as `types.ts`'s
  // `cppTypeOf` spells the same carrier -- a `gea_record_*` name minted here
  // would be a second, incompatible identity for a type the engine already
  // declares. The `owned` arm below goes through `cppTypeOf` and so always had
  // this; the shared arm did not, and a stated-native allocation
  // (`gea::runtime::regex::MatchResult`) named a struct nothing defines.
  const structName =
    (representation.kind === 'native-record-ref' ? representation.native : null) ?? cppRecordStructName(representation.shapeId)
  const name = defineValue(ctx, operation.result)
  switch (representation.ownership) {
    case 'owned':
      lines.push(`${name} = ${cppTypeOf(representation)}{};`)
      break
    case 'shared-refcount':
      lines.push(`${name} = gea::${operation.sharedEmpty === true ? 'sharedEmptyRef' : 'makeRef'}<${structName}>();`)
      break
    case 'borrowed':
      // A borrow is a reference to an object something else owns, and an
      // allocation has no such object to point at: emitting one would have to
      // invent a lifetime the program never states. This is the one ownership
      // that is genuinely unallocatable rather than merely unwritten.
      throw createCppEmitBlockedError(
        `runtime-helper:allocation:object-literal:${representation.kind}(borrowed)`,
        `a "${representation.kind}" allocation carries ownership "borrowed", but a borrowed reference names an object some other ` +
          'frame owns; there is nothing for an allocation to borrow from'
      )
  }
  emitFieldInits(ctx, lines, name, representation, representation.ownership, operation.fields)
  emitAccessorEnvironments(ctx, lines, name, representation, representation.ownership, structName, operation.accessorImplementations)
}

/**
 * The environment a capturing accessor is entered with, stored on the object
 * the accessor is reached through.
 *
 * An accessor has no `CallableObject` to carry its captures -- it is called by
 * name off the shape (`emit-properties.ts`) -- so `get current() { return n +
 * 1 }` written inside a function had nowhere to receive that function's `n`
 * from, and refused. The object IS the transport: it is allocated in the very
 * frame that owns the cells, so the environment is packed HERE, exactly as an
 * `allocate-callable` packs one, through the same `packedEnvironmentText`.
 * Which halves carry one is `captures.ts`'s admission, the same answer
 * `renderStructDefinition` declared the member from.
 */
const emitAccessorEnvironments = (
  ctx: EmitContext,
  lines: string[],
  receiverName: string,
  representation: Representation,
  ownership: Ownership,
  structName: string,
  chosen: AllocateRecordOperation['accessorImplementations']
): void => {
  const accessors =
    representation.kind === 'record'
      ? representation.accessors
      : representation.kind === 'native-record-ref'
        ? (recordAccessorsOfShape(ctx.deriver, representation.shapeId) ?? [])
        : []
  const member = memberAccessOperator(ownership)
  for (const accessor of accessors) {
    if (isPerObjectAccessor(accessor)) {
      lines.push(
        ...perObjectAccessorAllocationLines(perObjectReceiverStruct(representation, structName), accessor, receiverName, chosen, {
          abiOf: (body) => ctx.abiOfCallable(body),
          thunkName: (body) => cppThunkName(body),
          packedEnvironment: (body) => {
            const admission = ctx.captures.of(body)
            if (admission.kind === 'none') return null
            if (admission.kind === 'refused') {
              throw createCppEmitBlockedError(
                `capture:accessor:${accessor.key}`,
                `an implementer of "${accessor.key}" captures a cell this allocation cannot transport: ${admission.reason}`
              )
            }
            return packedEnvironmentText(ctx, lines, body, admission)
          }
        })
      )
      continue
    }
    for (const half of ['getter', 'setter'] as const) {
      const body = half === 'getter' ? accessor.getter : accessor.setter
      if (body === null) continue
      const admission = ctx.captures.of(body)
      if (admission.kind === 'none') continue
      if (admission.kind === 'refused') {
        throw createCppEmitBlockedError(
          `capture:accessor:${accessor.key}`,
          `the ${half} of "${accessor.key}" captures a cell this allocation cannot transport: ${admission.reason}`
        )
      }
      lines.push(
        `${receiverName}${member}${cppRecordAccessorEnvironmentName(accessor.key, half)} = ${packedEnvironmentText(ctx, lines, body, admission)};`
      )
    }
  }
}

/**
 * The lines that fill one array member with `texts`, through the same
 * `make_shared` + `push` sequence `emit-arrays.ts` allocates an array literal
 * with -- the identical carrier and the identical runtime call, so a template
 * object's arrays and an ordinary one's are one thing, not two.
 */
const templateArrayLines = (
  target: string,
  array: Extract<Representation, { kind: 'array-object' }>,
  texts: readonly string[],
  role: string
): readonly string[] => {
  if (array.element.kind !== 'string') {
    throw createCppEmitBlockedError(
      `runtime-helper:${templateObjectCapabilityKeyOf(array)}`,
      `a template object's ${role} array holds "${representationKey(array.element)}" elements; GetTemplateObject fills both arrays with strings`
    )
  }
  if (array.ownership !== 'shared-refcount') {
    throw createCppEmitBlockedError(
      `runtime-helper:${templateObjectCapabilityKeyOf(array)}`,
      `a template object's ${role} array carries ownership "${array.ownership}"; only a shared array is spelled with std::make_shared here`
    )
  }
  return [
    `${target} = gea::makeRef<gea::ArrayObject<${cppTypeOf(array.element)}>>();`,
    ...texts.map((text) => `${target}->push(${cppStringLiteral(text)});`)
  ]
}

/**
 * The ordinary `TemplateStringsArray` carrier: an Array whose one extra own
 * field, `raw`, lives in its typed extension sidecar.
 *
 * `raw` cannot be a separate record wrapped around the Array. The language
 * hands the cooked Array itself to the tag, and `raw` is an own property of
 * that same identity. The ArrayObject extension is the native representation
 * of exactly that shape, so this keeps the indexed cooked values and `raw`
 * together without boxing either one.
 */
const templateArrayObjectBody = (
  carrier: Extract<Representation, { kind: 'array-object' }>,
  operation: AllocateTemplateObjectOperation
): { readonly holder: string; readonly body: readonly string[] } => {
  if (carrier.ownership !== 'shared-refcount') {
    throw createCppEmitBlockedError(
      `runtime-helper:${templateObjectCapabilityKeyOf(carrier)}`,
      `a template object carries ownership "${carrier.ownership}", but per-site identity needs one shared object every evaluation reaches, not a per-evaluation copy`
    )
  }
  if (carrier.element.kind !== 'string') {
    throw createCppEmitBlockedError(
      `runtime-helper:${templateObjectCapabilityKeyOf(carrier)}`,
      `a template object's cooked array holds "${representationKey(carrier.element)}" elements; GetTemplateObject fills it with strings`
    )
  }
  const extension = carrier.extension
  const rawFields = extension?.filter((field) => field.key === 'raw') ?? []
  if (rawFields.length !== 1 || extension === null) {
    throw createCppEmitBlockedError(
      `runtime-helper:${templateObjectCapabilityKeyOf(carrier)}`,
      'a TemplateStringsArray carrier declares no unique "raw" extension field for GetTemplateObject to install'
    )
  }
  if (extension.some((field) => field.key !== 'raw')) {
    throw createCppEmitBlockedError(
      `runtime-helper:${templateObjectCapabilityKeyOf(carrier)}`,
      'a TemplateStringsArray carrier declares extension fields besides "raw"; GetTemplateObject does not invent values for them'
    )
  }
  const raw = rawFields[0]
  if (raw === undefined) {
    throw createCppEmitBlockedError(
      `runtime-helper:${templateObjectCapabilityKeyOf(carrier)}`,
      'a TemplateStringsArray carrier declared one "raw" extension field but did not retain it for GetTemplateObject to install'
    )
  }
  if (!raw.required || raw.value.kind !== 'array-object') {
    throw createCppEmitBlockedError(
      `runtime-helper:${templateObjectCapabilityKeyOf(raw.value)}`,
      `a template object's "raw" extension carries "${representationKey(raw.value)}"; GetTemplateObject sets it to a required Array of raw strings`
    )
  }

  const holder = cppTypeOf(carrier)
  const rawMember = `gea_object->template extensionFieldsMut<${cppArrayExtensionStructName(extension)}>().${cppRecordFieldName(raw.key)}`
  const body = [
    `${holder} gea_object = gea::makeRef<${cppTypeOf(carrier, 'owned')}>();`,
    ...operation.cooked.map((segment) =>
      segment.kind === 'undefined' ? 'gea_object->pushUndefined();' : `gea_object->push(${cppStringLiteral(segment.text)});`
    ),
    ...templateArrayLines(rawMember, raw.value, operation.raw, 'raw'),
    `gea::finalizeTemplateObject(gea_object, ${rawMember});`,
    'return gea_object;'
  ]
  return { holder, body }
}

/**
 * `` tag`a${b}c` ``'s first argument: the template object, built once per site.
 *
 * The per-site `static` IS the semantics. ECMA-262 13.2.8.3 caches
 * `GetTemplateObject` per Parse Node, so the tag must be handed the same object
 * on every evaluation -- that is what makes a `WeakMap`-keyed tag cache (the
 * dominant real use of tagged templates) work at all. A fresh object per
 * evaluation would compile, run, and be quietly wrong.
 *
 * Only the native Array exotic carrier is admitted. A record-with-index can
 * resemble the checker's structural declaration, but it cannot implement
 * Array index/length descriptors, frozen integrity, or the exact `raw` own
 * property. Treating that resemblance as a carrier was therefore a silent
 * semantic downgrade, not another valid lowering.
 */
export const emitAllocateTemplateObject = (ctx: EmitContext, lines: string[], operation: AllocateTemplateObjectOperation): void => {
  const representation = operation.result.representation
  if (isCompleteTemplateObjectCarrier(representation)) {
    // Render from the same canonical object the predicate compared against, so
    // this function cannot gradually grow a second, broader carrier contract.
    const { holder, body } = templateArrayObjectBody(completeTemplateObjectCarrier, operation)
    const accessor = internTemplateObject(ctx.templateObjects, operation, holder, body, usesRealmStorage(ctx.placements))
    const name = defineValue(ctx, operation.result)
    lines.push(`${name} = ${accessor}();`)
    return
  }
  throw createCppEmitBlockedError(
    `runtime-helper:${templateObjectCapabilityKeyOf(representation)}`,
    `a template object carries "${representationKey(representation)}"; the complete GetTemplateObject contract requires an ` +
      'array-object with a required raw string-array extension and shared ownership, because a structural record cannot implement Array exotic ' +
      'index/length descriptors, frozen integrity, or invalid-escape cooked undefined slots'
  )
}

/**
 * A regular-expression literal (ECMA-262 22.2.4.1 `RegExp(pattern, flags)`).
 *
 * Rendered as a construction of the runtime's own pattern type, never as a
 * struct with ten fields written one by one, and the difference is not
 * cosmetic. `RegExpInitialize` (22.2.3.2) parses the source, validates the
 * flags, and DERIVES `global`/`ignoreCase`/`multiline`/`sticky`/`unicode`/
 * `dotAll`/`hasIndices` from the flag string -- so the ten members a reader
 * sees are one constructor's answers, not ten independent stores. A field-by-
 * field allocation would also skip the SyntaxError 22.2.3.2 step 6 throws for
 * a repeated or unknown flag.
 *
 * The carrier check is a real gate rather than a formality: this operation is
 * only reachable for a result the deriver gave the pattern carrier to, and if
 * some other carrier ever reached here the honest answer is a refusal, not a
 * construction of a type the value is not held in.
 */
/**
 * Whether a pattern source contains an ES2018 Unicode PROPERTY ESCAPE
 * (`\p{...}` / `\P{...}`).
 *
 * `std::regex` has no such construct or Unicode Character Database. The
 * runtime rejects a computed source at construction; a LITERAL's source is
 * known here, so the honest answer is a refusal at build time instead.
 *
 * Only when the pattern is in Unicode mode: outside it, Annex B B.1.2 makes
 * `\p` an IdentityEscape for the letter `p`, which `std::regex` matches
 * correctly. Written as a character walk because the architecture gate
 * forbids a RegExp literal under `targets/cpp` -- and because a regular
 * expression that scans regular-expression source is the wrong instrument for
 * a question this simple.
 */
const namesAUnicodePropertyEscape = (source: string, flags: string): boolean => {
  if (!flags.includes('u') && !flags.includes('v')) return false
  for (let index = 0; index < source.length; index += 1) {
    if (source.charCodeAt(index) !== 92) continue
    const marker = source.charAt(index + 1)
    if ((marker === 'p' || marker === 'P') && source.charAt(index + 2) === '{') return true
    // Every other escape consumes its own next character, so `\\p{L}` -- an
    // escaped backslash followed by a literal `p` -- is not one of these.
    index += 1
  }
  return false
}

export const emitAllocateRegExp = (ctx: EmitContext, lines: string[], operation: AllocateRegExpOperation): void => {
  const representation = operation.result.representation
  const nativePattern = representation.kind === 'native-record-ref' && representation.native === cppRegExpNativeTypes.pattern
  if (!nativePattern && representation.kind !== 'dynamic') {
    throw createCppEmitBlockedError(
      `runtime-helper:allocation:regexp-object:${representation.kind}(${regexpFlagSupportKeyOf(operation.flags)})`,
      `a regular-expression literal is carried as "${representationKey(representation)}"; this backend builds one as ${cppRegExpNativeTypes.pattern} or boxes that exact Pattern at a dynamic boundary`
    )
  }
  if (namesAUnicodePropertyEscape(operation.source, operation.flags)) {
    throw createCppEmitBlockedError(
      `runtime-helper:allocation:regexp-object:${representation.kind}(${regexpFlagSupportKeyOf(operation.flags)})`,
      `the pattern /${operation.source}/${operation.flags} names an ES2018 Unicode property escape (\\p{...}); std::regex, which this backend's ` +
        "matcher and v1 geatsc's both compile against, has no such construct and no Unicode Character Database to answer one from. Refused here rather " +
        "than at run time because a literal's source is known now -- a pattern built from a computed string still fails closed as a SyntaxError during " +
        'RegExp construction'
    )
  }
  if (operation.flags.includes('v')) {
    throw createCppEmitBlockedError(
      `runtime-helper:allocation:regexp-object:${representation.kind}(${regexpFlagSupportKeyOf(operation.flags)})`,
      `the pattern /${operation.source}/${operation.flags} uses UnicodeSets RegExp semantics; the native matcher has no UnicodeSets parser or set-string ` +
        'implementation, so this literal is refused rather than being routed through an incompatible character-class grammar'
    )
  }
  if (operation.flags.includes('u') && operation.flags.includes('i')) {
    throw createCppEmitBlockedError(
      `runtime-helper:allocation:regexp-object:${representation.kind}(${regexpFlagSupportKeyOf(operation.flags)})`,
      `the pattern /${operation.source}/${operation.flags} combines Unicode matching with ignoreCase; std::regex has no ECMAScript Unicode simple-case-folding ` +
        'table, so this literal is refused rather than claiming locale-dependent case behavior is JavaScript Unicode semantics'
    )
  }
  const name = defineValue(ctx, operation.result)
  // `constructPatternOrThrow` rather than `gea::makeRef<Pattern>` directly:
  // it is the ported entry point that runs 22.2.3.2's validation first, so an
  // unknown or repeated flag throws where the language says it throws. The
  // ownership the deriver chose is `shared-refcount` unconditionally for this
  // carrier (see `derive.ts`), which is what the helper returns.
  const construct = `gea::runtime::regex::constructPatternOrThrow(${cppStringLiteral(operation.source)}, ${cppStringLiteral(operation.flags)})`
  lines.push(
    representation.kind === 'dynamic' ? `${name} = gea::Value::box(gea::Value::Tag::Object, ${construct});` : `${name} = ${construct};`
  )
}

// Re-exported so `emit.ts` can fold this into its existing single-line
// `emit-allocation.js` import instead of adding a whole new import line --
// `emit.ts` sits at the architecture gate's line cap. The implementation
// itself lives in `emit-tonumber.ts`, where the rest of ToNumber/ToNumeric
// conversion already lives; this file has nothing to do with allocation.
export { emitToNumericCoercion } from './emit-tonumber.js'

/**
 * Object spread's `CopyDataProperties` for a source whose own-property set is
 * not known until this runs -- `SpreadCopyOperation` (ir/model.ts), lowered
 * from `producers/protocol.ts`'s `protocol: 'spread'` operation by
 * `ir/lower-protocol.ts`. Lives here, not in a file of its own: it is one
 * more way an object's own storage gets written -- the same subject this
 * file's `emitAllocateDictionary` (above) already owns for a literal's own
 * keys -- and `targets/cpp` sits at the architecture gate's per-directory
 * file-count cap, so a new top-level file for one function is not free here.
 *
 * This backend renders two deliberately narrow receiver/source pairs:
 * `dynamic` into `dynamic`, with the full CopyDataProperties key,
 * descriptor, Get, and CreateDataProperty sequence; and a plain
 * `dictionary` receiver with the statically selected structural source
 * carriers below. A dynamic source does not certify the dictionary path: it
 * may contain symbol keys that the dictionary's string-key insertion loop
 * cannot preserve.
 *
 * The SOURCE may be a plain `dictionary`, a `tagged-union` whose arms are
 * each a `dictionary` or a `record`, or an `optional` wrapping either of
 * those -- a union type such as `Record<'Content-Type', Mime> |
 * Record<KnownHeader, string | string[]> | Record<string, string | string[]>`
 * is exactly one `record`, one `record` and one `dictionary`, and an optional
 * `headers?: ...` parameter of that type wraps the same union `optional`. A `dictionary` arm's copy is a
 * runtime walk (`gea::Dictionary::copyInto`, gea_runtime.h); a `record` arm's
 * copy is a static per-FIELD unroll, since its keys are known at compile
 * time; an `optional` source is `CopyDataProperties(obj, source)` itself --
 * spreading `null`/`undefined` is a no-op per that abstract operation, so an
 * absent optional renders no copy at all, and a present one recurses into
 * whichever of the two shapes its payload is. Any other kind -- `record-
 * with-index`, `native-record-ref`, `class-ref`, ... -- refuses by name:
 * unrolling those needs a field list this file does not have a uniform way
 * to read yet, and a record arm with an accessor member refuses for the same
 * reason `producers/shared.ts`'s `staticSpreadMembersOf` already refuses one
 * on the static-copy path -- an accessor must be CALLED, which is not
 * modelled here.
 */
interface SpreadContext extends EmitContext {
  readonly spreadPlan: SpreadCopyConversionPlan
}

const spreadConversionText = (
  ctx: EmitContext,
  site: string,
  source: Representation,
  target: Representation,
  text: string
): string | null => {
  const key = structuralConversionKey(source, target)
  const node = (ctx as SpreadContext).spreadPlan.leaves.get(key)
  if (node === undefined) throw new Error(`spread copy has no certified conversion for ${key}`)
  return namedConversionText(ctx, site, node, text)
}

const spreadWalkEnabled = (ctx: EmitContext, source: Representation): boolean =>
  (ctx as SpreadContext).spreadPlan.walks.has(representationKey(source))

/** CopyDataProperties excludes destructured keys before a descriptor lookup
 * or Get, so even an excluded accessor cannot run a second time. */
const emitDynamicCopy = (lines: string[], receiverText: string, sourceText: string, excluded: readonly string[] = []): void => {
  lines.push('{')
  lines.push(`const auto& __gea_spread_source = ${sourceText};`)
  lines.push('if (__gea_spread_source.tag() != gea::Value::Tag::Null && __gea_spread_source.tag() != gea::Value::Tag::Undefined) {')
  lines.push('for (const gea::PropertyKey& __gea_spread_key : __gea_spread_source.ownPropertyKeys()) {')
  if (excluded.length) lines.push(`if (${excluded.map((key) => '__gea_spread_key == ' + key).join(' || ')}) continue;`)
  lines.push('gea::PropertyDescriptor __gea_spread_descriptor;')
  lines.push(
    'if (!__gea_spread_source.ownDescriptor(__gea_spread_key, __gea_spread_descriptor) || !__gea_spread_descriptor.enumerable) continue;'
  )
  lines.push(
    `if (!${receiverText}.defineProperty(__gea_spread_key, gea::PropertyDescriptor::assignment(__gea_spread_source.getProperty(__gea_spread_key)))) {`
  )
  lines.push('gea::host::throwRuntimeError("TypeError", "object spread target rejected a property");')
  lines.push('}')
  lines.push('}')
  lines.push('}')
  lines.push('}')
}

export const emitObjectRest = (ctx: EmitContext, lines: string[], operation: ComputeOperation): void => {
  const [source, ...keys] = operation.operands
  const result = operation.result.representation
  if (
    source?.representation.kind !== 'dynamic' ||
    source.representation.reason !== 'declared-any-never-narrowed' ||
    result.kind !== 'dynamic' ||
    result.reason !== 'declared-any-never-narrowed'
  )
    throw createCppEmitBlockedError(
      'runtime-helper:destructuring:rest-element:object-pattern:dynamic',
      'dynamic object rest needs a declared dynamic source and result'
    )
  const excluded = keys.map((key) => propertyKeyText(ctx, key, 'an object rest exclusion'))
  const from = operandText(ctx, source)
  const name = defineValue(ctx, operation.result)
  lines.push(
    `if (${from}.tag() == gea::Value::Tag::Null || ${from}.tag() == gea::Value::Tag::Undefined) gea::host::throwGetPropertyOfNullish<void>();`
  )
  lines.push(`${name} = gea::Value::object();`)
  emitDynamicCopy(lines, name, from, excluded)
}

export const emitSpreadCopy = (ctx: EmitContext, lines: string[], operation: SpreadCopyOperation): void => {
  if (operation.spreadConversionPlan === undefined) throw new Error('spread copy has no certified conversion plan')
  ctx = { ...ctx, spreadPlan: operation.spreadConversionPlan } as SpreadContext
  const receiver = operation.receiver.representation
  const source = operation.source.representation
  if (
    source.kind === 'dynamic' &&
    receiver.kind !== 'dynamic' &&
    !isDynamicCopyableIntoFieldRecord(ctx.deriver, receiver) &&
    !(receiver.kind === 'dictionary' && receiver.key === 'string')
  ) {
    throw createCppEmitBlockedError(
      `runtime-helper:protocol:spread:next:${spreadSourceCarrierKeyOf(source.kind, source, receiver, ctx.deriver)}`,
      `requires a dynamic object-spread receiver for a dynamic source, but the receiver is a "${representationKey(receiver)}"; this runtime-key walk is installed only for a dynamic receiver`
    )
  }
  if (receiver.kind === 'dynamic') {
    if (source.kind !== 'dynamic') {
      throw createCppEmitBlockedError(
        `runtime-helper:protocol:spread:next:${spreadSourceCarrierKeyOf(source.kind, source, receiver, ctx.deriver)}`,
        `writes a dynamic object-spread receiver from a "${representationKey(source)}" source; this runtime-key walk is installed only for a dynamic source`
      )
    }
    const receiverText = operandText(ctx, operation.receiver)
    const sourceText = operandText(ctx, operation.source)
    emitDynamicCopy(lines, receiverText, sourceText)
    return
  }
  // The keys the literal created before this spread come first; a key the
  // copy creates is learned after them, in the copy's order
  // (`gea::detail::NativeOwnKeyOrder`).
  const prior = ctx.spreadPriorKeys.get(operation)
  if (prior !== undefined && tracksKeyOrder(ctx, receiver)) {
    const owner = operandText(ctx, operation.receiver)
    if (prior.length) lines.push(staticKeyOrderText(owner, prior))
    else if (receiver.kind === 'record-with-index' && receiver.ownership === 'shared-refcount')
      lines.push(`gea::detail::nativeOwnKeyOrderFor(gea::refCastToVoid(${owner}));`)
  }
  if (indexedRecordViewOf(ctx.deriver, receiver) !== null) {
    emitSpreadIntoIndexedRecord(ctx, lines, operation)
    return
  }
  if (spreadFieldRecordReceiverOf(ctx.deriver, receiver) !== null) {
    emitSpreadIntoFieldRecord(ctx, lines, operation)
    return
  }
  if (receiver.kind !== 'dictionary') {
    throw createCppEmitBlockedError(
      `runtime-helper:protocol:spread:next:${spreadSourceCarrierKeyOf(source.kind, source, receiver, ctx.deriver)}`,
      `writes a runtime object-spread copy into a "${receiver.kind}" receiver, but this emitter only renders one into a "dictionary" or a "record-with-index"`
    )
  }
  if (receiver.ownership === 'borrowed') {
    throw createCppEmitBlockedError(
      'runtime-helper:protocol:spread:next:dictionary(borrowed)',
      'writes into a dictionary receiver carried with ownership "borrowed", which names no object this copy may write through'
    )
  }
  const receiverText = operandText(ctx, operation.receiver)
  const receiverRef = memberAccessOperator(receiver.ownership) === '->' ? `(*${receiverText})` : receiverText
  const sourceText = operandText(ctx, operation.source)
  if (source.kind === 'dynamic') {
    emitDynamicSpreadIntoDictionary(ctx, lines, source, sourceText, receiver, receiverRef)
    return
  }
  emitSpreadSourceCopy(ctx, lines, source, sourceText, receiver, receiverRef, spreadKeysOf(operation))
}

/**
 * `{ ...value }` of a dynamic source into a string-keyed dictionary:
 * `props = { ...optionValue }`, where `optionValue` is declared
 * `unknown` and only bounded by an `isRecord` guard
 * (`producers/shared.ts`'s `dynamicSpreadSourceTypeOf`). The keys exist only at
 * runtime, so each own enumerable string key is read as a `gea::Value` and
 * stored through the dictionary's checked value conversion -- the same walk
 * `Object.assign` of a dynamic source into a typed dictionary uses
 * (`host/emit-host-object.ts`). `null`/`undefined` copy nothing.
 */
const emitDynamicSpreadIntoDictionary = (
  ctx: EmitContext,
  lines: string[],
  source: Representation,
  sourceText: string,
  receiver: Extract<Representation, { kind: 'dictionary' }>,
  receiverRef: string
): void => {
  const converted = spreadConversionText(
    ctx,
    'emit-allocation.ts:dynamic-spread-into-dictionary',
    source,
    receiver.value,
    '__gea_spread_value'
  )
  if (converted === null) {
    throw createCppEmitBlockedError(
      `conversion:${representationKey(source)}->${representationKey(receiver.value)}`,
      `copies a dynamic object-spread source into a dictionary of "${representationKey(receiver.value)}" values; ` +
        'no installed conversion unboxes a dynamic value into that type'
    )
  }
  lines.push('{')
  lines.push(`const auto& __gea_spread_source = ${sourceText};`)
  lines.push('if (__gea_spread_source.tag() != gea::Value::Tag::Null && __gea_spread_source.tag() != gea::Value::Tag::Undefined) {')
  lines.push('for (const std::string& __gea_spread_key : __gea_spread_source.ownEnumerableStringKeys()) {')
  lines.push('const gea::Value __gea_spread_value = __gea_spread_source.getProperty(gea::PropertyKey::string(__gea_spread_key));')
  lines.push(`${receiverRef}[__gea_spread_key] = ${converted};`)
  lines.push('}')
  lines.push('}')
  lines.push('}')
}

/**
 * The keys a statically fielded source may contribute: its TYPE's own keys
 * when the operation states them (`SpreadCopyOperation.keys`), since the
 * carrier can hold defaulted fields the object does not have. `null` when the
 * carrier's own field list is the key set.
 */
const spreadKeysOf = (operation: SpreadCopyOperation): ReadonlySet<string> | null =>
  operation.keys === undefined ? null : new Set(operation.keys)

const emitSpreadSourceCopy = (
  ctx: EmitContext,
  lines: string[],
  source: Representation,
  sourceText: string,
  receiver: Extract<Representation, { kind: 'dictionary' }>,
  receiverRef: string,
  keys: ReadonlySet<string> | null
): void => {
  // `null`/`undefined` copy nothing (`CopyDataProperties`'s own definition),
  // so the absent branch is simply empty rather than a converted "empty
  // dictionary" write -- there is no receiver mutation to make at all.
  if (source.kind === 'optional') {
    lines.push(`if (${sourceText}.has_value()) {`)
    emitSpreadSourceCopy(ctx, lines, source.payload, `(*${sourceText})`, receiver, receiverRef, keys)
    lines.push('}')
    return
  }
  const copyArm = (arm: Representation, text: string): void => {
    const nullable = nullableHandle(arm)
    if (nullable) lines.push(`if (${text}) {`)
    emitSpreadArmCopy(ctx, lines, arm, text, receiver, receiverRef, keys)
    if (nullable) lines.push('}')
  }
  if (source.kind !== 'tagged-union') {
    copyArm(source, sourceText)
    return
  }
  const arms = source.arms
  if (arms.length === 0) {
    throw createCppEmitBlockedError(
      'runtime-helper:protocol:spread:next:tagged-union(no-arms)',
      'reads a runtime object-spread source carried as a tagged union with no arms'
    )
  }
  if (arms.length === 1) {
    copyArm(arms[0]!.value, armAt(sourceText, 0))
    return
  }
  // Exactly one arm is live at runtime (`gea::TaggedUnion`'s own invariant),
  // so each arm's copy is guarded by `armIs` -- the same per-arm dispatch
  // style `emit-union-properties.ts`'s other renderers use. The last arm
  // needs no guard: the union has already proven live by elimination.
  arms.forEach((arm, index) => {
    const isLast = index === arms.length - 1
    lines.push(index === 0 ? `if (${armIs(sourceText, index)}) {` : isLast ? '} else {' : `} else if (${armIs(sourceText, index)}) {`)
    copyArm(arm.value, armAt(sourceText, index))
  })
  lines.push('}')
}

const emitSpreadArmCopy = (
  ctx: EmitContext,
  lines: string[],
  arm: Representation,
  armText: string,
  receiver: Extract<Representation, { kind: 'dictionary' }>,
  receiverRef: string,
  keys: ReadonlySet<string> | null
): void => {
  if (arm.kind === 'dictionary') {
    emitSpreadDictionaryArmCopy(ctx, lines, arm, armText, receiver, receiverRef)
    return
  }
  // A `class-ref` and a data-only `native-record-ref` name their field list
  // rather than carrying it, and `CopyDataProperties` copies exactly that
  // list: a class instance's own enumerable keys ARE the fields, since its
  // methods and accessors live on the prototype and are not own properties at
  // all. `staticOwnFieldsOf` (representation/record-fields.ts) is the one
  // place that rule is stated, and it is the same function the preflight key
  // admitting this source consulted -- reading a different list here than the
  // one that licensed the render is the certify-then-crash that key exists to
  // prevent.
  // An indexed record (a named interface with an index signature): its
  // declared fields unroll like a record's, then its string sidecar's
  // enumerable entries copy like a dictionary's.
  const indexed = isCopyableIndexedRecordIntoDictionary(ctx.deriver, arm, receiver) ? indexedRecordViewOf(ctx.deriver, arm) : null
  if (indexed !== null) {
    const member = `${armText}${memberAccessOperator(indexed.ownership)}`
    const ordered = creationOrderedCopyOpening(spreadWalkEnabled(ctx, arm), armText, null, (key, value) => {
      const converted = spreadConversionText(ctx, 'emit-allocation.ts:indexed-record-spread', dynamicSpreadValue, receiver.value, value)
      return converted === null ? null : `${receiverRef}[${key}] = ${converted};`
    })
    if (ordered !== null) lines.push(ordered)
    emitSpreadFieldCopy(ctx, lines, indexed.fields, member, receiver, receiverRef)
    const serial = lines.length
    for (const index of indexed.indexes) {
      const table = `${member}${cppRecordIndexSidecarNameFor(index, indexed.indexes)}`
      const attributes = `${member}${cppRecordIndexAttributesNameFor(index, indexed.indexes)}`
      const entry = `__gea_spread_entry_${serial}`
      const value =
        representationKey(index.value) === representationKey(receiver.value)
          ? `${entry}.second`
          : spreadConversionText(ctx, 'emit-allocation.ts:indexed-record-spread', index.value, receiver.value, `${entry}.second`)
      if (value === null) {
        throw createCppEmitBlockedError(
          `conversion:${representationKey(index.value)}->${representationKey(receiver.value)}`,
          `copies an index-signature entry carried as "${representationKey(index.value)}" into a receiver whose value is carried as ` +
            `"${representationKey(receiver.value)}"; no conversion between those is licensed`
        )
      }
      lines.push(`for (const auto& ${entry} : ${table}) {`)
      lines.push(`if (!${attributes}.attributes(${entry}.first).enumerable) continue;`)
      lines.push(`${receiverRef}[${entry}.first] = ${value};`)
      lines.push('}')
    }
    if (ordered !== null) lines.push('}')
    return
  }
  const fields = staticOwnFieldsOf(ctx.deriver, arm)
  if (fields !== null) {
    const copied = keys === null ? fields : fields.filter((field) => keys.has(field.key))
    // A key outside the layout (an expando) is an own property too; the
    // runtime walk copies it, in creation order, where the layout is the
    // whole key set the static copy would take.
    const ordered = creationOrderedCopyOpening(spreadWalkEnabled(ctx, arm), armText, null, (key, value) => {
      const converted = spreadConversionText(
        ctx,
        'emit-allocation.ts:record-spread-in-creation-order',
        dynamicSpreadValue,
        receiver.value,
        value
      )
      return converted === null ? null : `${receiverRef}[${key}] = ${converted};`
    })
    // A literal's own accessor has no struct member for the static copy to
    // read; only the runtime walk reaches it, through [[Get]].
    if (ordered === null && arm.kind === 'record' && arm.accessors.length > 0) {
      throw createCppEmitBlockedError(
        'runtime-helper:protocol:spread:next:record(accessors-without-walk)',
        'a spread of an object literal with accessors copies them only through the runtime creation-order walk, ' +
          'and this source/receiver pair has none; a static copy would drop the accessor keys'
      )
    }
    if (ordered !== null) lines.push(ordered)
    emitSpreadFieldCopy(ctx, lines, copied, `${armText}${memberAccessOperator(ownershipOfSpreadArm(arm))}`, receiver, receiverRef)
    if (ordered !== null) lines.push('}')
    return
  }
  throw createCppEmitBlockedError(
    `runtime-helper:protocol:spread:next:${spreadSourceCarrierKeyOf(arm.kind, arm, receiver, ctx.deriver)}`,
    `reads a runtime object-spread source carried as "${arm.kind}", but this emitter only copies a source whose own key set a static ` +
      'field list reproduces exactly: a "dictionary", or a record/class shape with no accessor member'
  )
}

/** A shape-named source's ownership, which decides whether its fields are reached through `.` or `->`. */
const ownershipOfSpreadArm = (arm: Representation): Ownership =>
  arm.kind === 'record' || arm.kind === 'class-ref' || arm.kind === 'native-record-ref' ? arm.ownership : 'owned'

/** A converting lambda for a value type this emitter cannot express as a bare identity -- `emit-narrowing.ts`'s own conversion text, wrapped as a callable `gea::Dictionary::copyInto` invokes per entry. */
const spreadConvertingLambda = (ctx: EmitContext, source: Representation, target: Representation): string => {
  const converted = spreadConversionText(ctx, 'emit-allocation.ts:640', source, target, '__v')
  if (converted === null) {
    throw createCppEmitBlockedError(
      `conversion:${representationKey(source)}->${representationKey(target)}`,
      `copies a dictionary source whose value is carried as "${representationKey(source)}" into a receiver whose value is carried as ` +
        `"${representationKey(target)}"; no conversion between those is licensed`
    )
  }
  return `[](const ${cppTypeOf(source)}& __v) { return ${converted}; }`
}

const emitSpreadDictionaryArmCopy = (
  ctx: EmitContext,
  lines: string[],
  arm: Extract<Representation, { kind: 'dictionary' }>,
  armText: string,
  receiver: Extract<Representation, { kind: 'dictionary' }>,
  receiverRef: string
): void => {
  if (arm.key !== receiver.key) {
    throw createCppEmitBlockedError(
      `runtime-helper:protocol:spread:next:${spreadSourceCarrierKeyOf('dictionary', arm, receiver, ctx.deriver)}`,
      `copies a "${arm.key}"-keyed dictionary source into a "${receiver.key}"-keyed dictionary receiver; the two key domains do not convert`
    )
  }
  const armMember = `${armText}${memberAccessOperator(arm.ownership)}`
  const sameValueShape = representationKey(arm.value) === representationKey(receiver.value)
  const converter = sameValueShape ? '[](const auto& __v) { return __v; }' : spreadConvertingLambda(ctx, arm.value, receiver.value)
  lines.push(`${armMember}copyInto(${receiverRef}, ${converter});`)
}

const emitSpreadFieldCopy = (
  ctx: EmitContext,
  lines: string[],
  fields: readonly RecordField[],
  armMember: string,
  receiver: Extract<Representation, { kind: 'dictionary' }>,
  receiverRef: string
): void => {
  if (receiver.key !== 'string' && fields.length > 0) {
    throw createCppEmitBlockedError(
      `runtime-helper:protocol:spread:next:record->dictionary(${receiver.key})`,
      `copies statically named string fields into a "${receiver.key}"-keyed dictionary receiver; CopyDataProperties cannot change their PropertyKey domain`
    )
  }
  for (const field of fields) {
    if (field.key.startsWith('sym(')) {
      throw createCppEmitBlockedError(
        'runtime-helper:protocol:spread:next:record(symbol-field)',
        `copies the symbol-named field "${field.key}", whose runtime Symbol identity cannot be reconstructed from its representation field name`
      )
    }
    // A field that may be absent is copied only when it IS there --
    // `CopyDataProperties` (ECMA-262 7.3.25) walks the source's OWN property
    // keys, and a missing key contributes nothing. Generated record storage's
    // explicit presence bit is independent of the value carrier, so a present
    // `undefined` is copied while an absent field is skipped.
    if (fieldPresenceOf(field) === 'unprovable') {
      throw createCppEmitBlockedError(
        'runtime-helper:protocol:spread:next:record(unprovable-presence)',
        `copies a record source field "${field.key}" whose presence is unprovable beside "${representationKey(field.value)}"; this ` +
          'emitter copies a required field or an optional generated field with an independent presence bit'
      )
    }
    const readText = tailAwareFieldReadText(fields, field.key, armMember)
    const converted = spreadConversionText(ctx, 'emit-allocation.ts:704', field.value, receiver.value, readText)
    if (converted === null) {
      throw createCppEmitBlockedError(
        `conversion:${representationKey(field.value)}->${representationKey(receiver.value)}`,
        `copies a record source field "${field.key}" carried as "${representationKey(field.value)}" into a receiver whose value is carried as ` +
          `"${representationKey(receiver.value)}"; no conversion between those is licensed`
      )
    }
    const write = `${receiverRef}[${cppStringLiteral(field.key)}] = ${converted};`
    lines.push(field.required ? write : `if (${armMember}${cppRecordFieldPresenceName(field.key)}) { ${write} }`)
  }
}

/**
 * `CopyDataProperties` into an object literal whose own type carries a string
 * index signature (`{ ...result.error, ...result }`).
 * The literal is a `record-with-index`: each copied key lands in the declared
 * field of that name when the receiver has one and in the string sidecar
 * otherwise -- the same split `recordIndexSidecarTableOf` draws for a single
 * store. A statically named source key is routed at compile time; a key read
 * off a source's own sidecar or dictionary at run time is compared against the
 * receiver's declared names first. The admission is
 * `carrier-keys.ts`'s `record-with-index<-copyable`, asked of the same pair.
 */
const emitSpreadIntoIndexedRecord = (ctx: EmitContext, lines: string[], operation: SpreadCopyOperation): void => {
  const source = operation.source.representation
  const receiverRepresentation = operation.receiver.representation
  const target = spreadIndexedRecordReceiverOf(ctx.deriver, receiverRepresentation)
  if (
    target === null ||
    spreadSourceCarrierKeyOf(source.kind, source, receiverRepresentation, ctx.deriver) !== 'indexed-record<-copyable'
  ) {
    throw createCppEmitBlockedError(
      `runtime-helper:protocol:spread:next:${spreadSourceCarrierKeyOf(source.kind, source, receiverRepresentation, ctx.deriver)}`,
      `copies a "${representationKey(source)}" source into an indexed-record receiver, which takes only string keys from a copyable source`
    )
  }
  const { view: receiver, index } = target
  emitSpreadIntoFields(
    ctx,
    lines,
    source,
    operandText(ctx, operation.source),
    operandText(ctx, operation.receiver),
    cppTypeOf(receiverRepresentation),
    receiver,
    { member: cppRecordIndexSidecarNameFor(index, receiver.indexes), value: index.value },
    spreadKeysOf(operation),
    operation.later ?? [],
    new Set(operation.overwritten ?? [])
  )
}

/**
 * `CopyDataProperties` into an object literal whose own type names its keys
 * and has no index signature (`spreadFieldRecordReceiverOf`): a method
 * returning `{ ...this.options, ...this.extraOptions, context }`, whose sources carry optional members and an optional
 * whole. Each key the source HAS lands in the receiver's field of that name,
 * with its presence bit; a key the literal's type does not name lands on the
 * receiver's expando, since it is still an own property of the copy.
 */
const emitSpreadIntoFieldRecord = (ctx: EmitContext, lines: string[], operation: SpreadCopyOperation): void => {
  const source = operation.source.representation
  const receiverRepresentation = operation.receiver.representation
  const receiver = spreadFieldRecordReceiverOf(ctx.deriver, receiverRepresentation)
  const carrier = spreadSourceCarrierKeyOf(source.kind, source, receiverRepresentation, ctx.deriver)
  if (receiver === null || (carrier !== 'field-record<-copyable' && carrier !== 'field-record<-dynamic')) {
    throw createCppEmitBlockedError(
      `runtime-helper:protocol:spread:next:${carrier}`,
      `copies a "${representationKey(source)}" source into a field-record receiver, which takes only a source whose keys a static field list reproduces`
    )
  }
  emitSpreadIntoFields(
    ctx,
    lines,
    source,
    operandText(ctx, operation.source),
    operandText(ctx, operation.receiver),
    cppTypeOf(receiverRepresentation),
    receiver,
    null,
    spreadKeysOf(operation),
    operation.later ?? [],
    new Set(operation.overwritten ?? []),
    keyOrderUnobservedIn(ctx, receiverRepresentation)
  )
}

/**
 * The copy both field-bearing receivers share: a statically named key lands
 * in the receiver's declared field of that name, and otherwise in the string
 * sidecar when the receiver has one -- or its expando, when it has none.
 */
const emitSpreadIntoFields = (
  ctx: EmitContext,
  lines: string[],
  source: Representation,
  sourceText: string,
  receiverText: string,
  receiverType: string,
  receiver: { readonly fields: readonly RecordField[]; readonly ownership: Ownership },
  sidecar: { readonly member: string; readonly value: Representation } | null,
  keys: ReadonlySet<string> | null,
  later: readonly string[],
  overwritten: ReadonlySet<string>,
  // The receiver's key creation order is read by nothing (`ir/key-order-observation.ts`): the copy keeps none.
  orderless = false
): void => {
  const accessor = memberAccessOperator(receiver.ownership)
  const converted = (from: Representation, to: Representation, text: string, what: string): string => {
    if (representationKey(from) === representationKey(to)) return text
    const aligned = spreadConversionText(ctx, 'emit-allocation.ts:spread-indexed-record', from, to, text)
    if (aligned === null) {
      throw createCppEmitBlockedError(
        `conversion:${representationKey(from)}->${representationKey(to)}`,
        `copies ${what} carried as "${representationKey(from)}" into a receiver slot carried as "${representationKey(to)}"; no conversion between those is licensed`
      )
    }
    return aligned
  }
  // Every store names the receiver, so each writer takes it: the walk's
  // run-time key routing is rendered over a unit function's formal as well as
  // over the site's own receiver (`keyedWriteText`).
  const fieldWrite = (target: string, field: RecordField, value: Representation, text: string): string => {
    const store = `${target}${accessor}${tailAwareFieldWriteText(receiver.fields, field.key)} = ${converted(value, field.value, text, `the key "${field.key}"`)};`
    return field.required ? store : `${store} ${target}${accessor}${cppRecordFieldPresenceName(field.key)} = true;`
  }
  // With no index sidecar, a key the layout does not declare is still an own
  // property of the copy: it lands on the receiver's expando, the sidecar
  // every shared record has, rather than nowhere.
  const expando = receiver.ownership === 'shared-refcount'
  // A typed value keeps its own carrier in the expando; the plan's certified
  // leaf to Value becomes the descriptor's materializer, run only when a
  // dynamic observer reads the key (`spread-conversions.ts`'s `expandoData`).
  const expandoWrite = (target: string, key: string, value: Representation, text: string): string => {
    const native = (ctx as SpreadContext).spreadPlan.expandoData.get(representationKey(value))
    if (native === undefined)
      return `gea::nativeSpreadExpandoSet(${target}, ${key}, ${converted(value, dynamicSpreadValue, text, 'a key the receiver does not declare')});`
    const stored = cppTypeOf(value)
    const materialized = namedConversionText(ctx, 'emit-allocation.ts:spread-expando-materializer', native.materializer, 'gea_data')
    if (materialized === null)
      throw createCppEmitBlockedError(
        `conversion:${representationKey(value)}->${representationKey(dynamicSpreadValue)}`,
        'a spread copy lost the certified Value materializer of a natively stored expando key'
      )
    return (
      `gea::nativeSpreadObjectDataSet<${nativeFieldPolicyType(value)}>(${target}, ${key}, static_cast<const ${stored}&>(${text}), ` +
      `+[](const ${stored}& gea_data) -> gea::Value { return ${materialized}; });`
    )
  }
  const sidecarWrite = (target: string, key: string, value: Representation, text: string): string | null =>
    sidecar !== null
      ? `${target}${accessor}${sidecar.member}[${key}] = ${converted(value, sidecar.value, text, 'an index-signature entry')};`
      : expando
        ? expandoWrite(target, key, value, text)
        : null
  // A dictionary, index or creation-order walk can supply a declared key
  // even without a static source field of that name. Omit the same dead
  // stores the spread conversion plan omitted, while preserving creation.
  const overwrittenInWalk = new Set(receiver.fields.filter((field) => overwritten.has(field.key)).map((field) => field.key))
  // A key the copy skips because a later member overwrites it is still
  // created BY the copy, at the copy's place, when the source holds it: the
  // presence bit is raised here so the later member's store is an overwrite,
  // not a creation (`declaredFieldCreationText`).
  const createdBySkip = (target: string, name: string): string => {
    const field = receiver.fields.find((candidate) => candidate.key === name)
    return field === undefined || field.required ? '' : `${target}${accessor}${cppRecordFieldPresenceName(name)} = true;`
  }
  const staticWrite = (target: string, key: string, value: Representation, text: string): string | null => {
    const field = receiver.fields.find((candidate) => candidate.key === key)
    if (field) return fieldWrite(target, field, value, text)
    // The static fallback owes the same excess keys as the runtime walk.
    // Shared records keep these in their expando even without an index signature.
    return sidecarWrite(target, cppStringLiteral(key), value, text)
  }
  // A run-time key is one of the receiver's declared names or an index entry.
  const dynamicWrite = (target: string, key: string, value: Representation, text: string, skipping = true): string => {
    const fields = receiver.fields.filter((field) => !field.key.startsWith('sym(') && !overwritten.has(field.key))
    const skipped = !skipping
      ? []
      : [...overwrittenInWalk].map((name) => `if (${key} == ${cppStringLiteral(name)}) { ${createdBySkip(target, name)} }`)
    const branches = [
      ...skipped,
      ...fields.map((field) => `if (${key} == ${cppStringLiteral(field.key)}) { ${fieldWrite(target, field, value, text)} }`)
    ]
    const rest = sidecarWrite(target, key, value, text)
    return [...branches, ...(rest === null ? [] : [`{ ${rest} }`])].join(' else ')
  }
  // The routing above is a branch per declared field -- over a hundred into
  // a wide options record -- and depends on nothing at the site but the
  // receiver, the key and the value. Into a shared receiver it is defined once
  // per receiver carrier, value carrier and set of live target fields, and
  // each walk calls it (`unitFunctionName`). Overwritten keys are skipped
  // before the call, so the helper only needs branches for live stores.
  const keyedWriteText = (key: string, value: Representation, text: string): string => {
    if (receiver.ownership !== 'shared-refcount') return dynamicWrite(receiverText, key, value, text)
    const body = dynamicWrite('gea_spread_target', 'gea_spread_key', value, 'gea_spread_value', false)
    const named = unitFunctionName(
      'gea_spread_key_into',
      (name) =>
        `void ${name}(const ${receiverType}& gea_spread_target, const std::string& gea_spread_key, const ${cppTypeOf(value)}& gea_spread_value)`,
      body
    )
    if (named === null) return dynamicWrite(receiverText, key, value, text)
    const call = `${named}(${receiverText}, ${key}, ${text});`
    if (overwrittenInWalk.size === 0) return call
    const marks = [...overwrittenInWalk].map((name) => `if (${key} == ${cppStringLiteral(name)}) { ${createdBySkip(receiverText, name)} }`)
    return `${marks.join(' else ')} else ${call}`
  }
  const copy = (from: Representation, text: string): void => {
    if (from.kind === 'optional') {
      lines.push(`if (${text}.has_value()) {`)
      copy(from.payload, `(*${text})`)
      lines.push('}')
      return
    }
    if (from.kind === 'tagged-union') {
      from.arms.forEach((arm, armIndex) => {
        const isLast = armIndex === from.arms.length - 1
        if (from.arms.length > 1) {
          lines.push(armIndex === 0 ? `if (${armIs(text, armIndex)}) {` : isLast ? '} else {' : `} else if (${armIs(text, armIndex)}) {`)
        }
        copy(arm.value, armAt(text, armIndex))
      })
      if (from.arms.length > 1) lines.push('}')
      return
    }
    const serial = lines.length
    // A key the receiver's layout does not declare lands in its sidecar and
    // would enumerate after every declared field; the receiver learns the
    // copy's order instead (`gea::detail::learnCopiedOwnKeys`).
    const copied = receiver.ownership === 'shared-refcount' && !orderless ? `__gea_spread_copied_${serial}` : null
    const noteCopied = (key: string): string => (copied === null ? '' : ` ${copied}.push_back(gea::PropertyKey::string(${key}));`)
    const openCopied = (): void => {
      if (copied !== null) lines.push(`{ std::vector<gea::PropertyKey> ${copied};`)
    }
    const closeCopied = (): void => {
      if (copied !== null) lines.push(`gea::detail::learnCopiedOwnKeys(${receiverText}, ${copied}${laterArgument(later, ', false')}); }`)
    }
    // A dynamic source is `CopyDataProperties` itself, the `dynamic->dynamic`
    // walk's sequence: `null`/`undefined` copy nothing, and each own
    // enumerable string key is read once -- a getter runs, in key order,
    // whether or not the literal names it -- and routed by name. Symbol keys
    // are skipped only because the admission refused every receiver with a
    // symbol-named field.
    if (from.kind === 'dynamic') {
      const source = `__gea_spread_source_${serial}`
      const key = `__gea_spread_key_${serial}`
      const descriptor = `__gea_spread_descriptor_${serial}`
      openCopied()
      lines.push('{')
      lines.push(`const auto& ${source} = ${text};`)
      lines.push(`if (${source}.tag() != gea::Value::Tag::Null && ${source}.tag() != gea::Value::Tag::Undefined) {`)
      lines.push(`for (const gea::PropertyKey& ${key} : ${source}.ownPropertyKeys()) {`)
      lines.push(`if (${key}.isSymbol()) continue;`)
      lines.push(`gea::PropertyDescriptor ${descriptor};`)
      lines.push(`if (!${source}.ownDescriptor(${key}, ${descriptor}) || !${descriptor}.enumerable) continue;`)
      lines.push(`const auto __gea_spread_value_${serial} = ${source}.getProperty(${key});`)
      lines.push(keyedWriteText(`${key}.text()`, from, `__gea_spread_value_${serial}`) + noteCopied(`${key}.text()`))
      lines.push('}')
      lines.push('}')
      lines.push('}')
      closeCopied()
      return
    }
    const member = `${text}${memberAccessOperator(ownershipOfSpreadSource(from))}`
    if (from.kind === 'dictionary') {
      openCopied()
      const key = `__gea_spread_key_${serial}`
      const read = `${member}read(${key})`
      lines.push(`for (const std::string& ${key} : ${member}enumerableKeys()) {`)
      // An aliased dictionary may invoke an own getter. Read it even when
      // the literal replaces its value and only the key's place survives.
      const value = overwrittenInWalk.size === 0 ? read : `__gea_spread_value_${serial}`
      if (value !== read) lines.push(`const auto ${value} = ${read};`)
      lines.push(keyedWriteText(key, from.value, value) + noteCopied(key))
      lines.push('}')
      closeCopied()
      return
    }
    // T | null can fold onto a bare Ref. Skip both the ordered walk and
    // its static fallback when CopyDataProperties sees an empty handle.
    const nullable = nullableHandle(from)
    if (nullable) lines.push(`if (${text}) {`)
    const view = indexedRecordViewOf(ctx.deriver, from)
    const fields = view !== null ? view.fields : staticOwnFieldsOf(ctx.deriver, from)
    // The walk copies every own key the source has; it stands in for the
    // static copy only where that copy's key set is the source's whole layout
    // -- a layout wider than the type's keys holds fields the value lacks.
    // The static copy is decided first: its routing is what the walk follows.
    // It is also spelled over a unit function's formals (`outlinedLines`), for
    // the out-of-line copy below.
    const staticLines: string[] = []
    const outlinedLines: string[] = []
    const outlinedMember = `gea_spread_source${memberAccessOperator(ownershipOfSpreadSource(from))}`
    // The SOURCE's own field list -- `tailAwareFieldReadText` needs it to
    // decide whether reading `field.key` off the source goes through that
    // source's own tail block, independent of whether the RECEIVER
    // (`fieldWrite`, above) placed the same-named field inline or in a tail
    // of its own. This is always a READ of the source: presence-gated below
    // for an optional field, but `peek()`-based regardless, so a source whose
    // tail was never allocated stays that way even for the required-field
    // (unconditional) branch.
    const sourceFields = fields ?? []
    const skipMarks: string[] = []
    // A shared source may be a live view whose struct slots are inert: its
    // own keys and values live behind its routes. The same stores, each read
    // through the view in the field's declared carrier, with presence from
    // the view's own-key route (`copiesThroughNativeView`).
    const viewSource =
      'ownership' in from && from.ownership === 'shared-refcount' && (from.kind === 'record' || from.kind === 'native-record-ref')
    const viewLines: string[] = []
    // The outlined line of each source field by layout position (null: no store).
    const outlinedByPosition: (string | null)[] = []
    for (const field of sourceFields) {
      outlinedByPosition.push(null)
      if (keys !== null && !keys.has(field.key)) continue
      // A later member of the literal writes this key unconditionally, so the
      // copied value is dead -- and a source carrying it in a shape the
      // literal's slot does not take (`{ ...pickOptions(options),
      // validation: parseValidation(options) }`) must not
      // refuse a store nothing can observe. A struct read has no getter to
      // run; the walk still [[Get]]s it, and only drops the store.
      if (overwritten.has(field.key)) {
        overwrittenInWalk.add(field.key)
        const mark = createdBySkip(receiverText, field.key)
        if (mark !== '') skipMarks.push(field.required ? mark : `if (${member}${cppRecordFieldPresenceName(field.key)}) ${mark}`)
        continue
      }
      const write = staticWrite(receiverText, field.key, field.value, tailAwareFieldReadText(sourceFields, field.key, member))
      if (write === null)
        throw createCppEmitBlockedError(
          'runtime-helper:protocol:spread:next:unrepresented-own-key',
          `a spread cannot preserve the source's own key "${field.key}" in a receiver with no field or sidecar for it`
        )
      staticLines.push(field.required ? write : `if (${member}${cppRecordFieldPresenceName(field.key)}) { ${write} }`)
      if (viewSource) {
        const plain = tailAwareFieldReadText(sourceFields, field.key, member)
        const type = cppTypeOf(field.value)
        const read =
          `gea::record::readDeclaredField<${type}, ${nativeFieldPolicyType(field.value)}>(${text}, ${cppStringLiteral(field.key)}, ` +
          `[&]() -> ${type} { return ${plain}; })`
        const viewWrite = staticWrite(receiverText, field.key, field.value, read)
        if (viewWrite !== null)
          viewLines.push(
            field.required
              ? viewWrite
              : `if (gea::record::hasOwnFieldView(gea::Ref<void>(${text}), gea::PropertyKey::string(${cppStringLiteral(field.key)}))) { ${viewWrite} }`
          )
      }
      const outlined = staticWrite(
        'gea_spread_target',
        field.key,
        field.value,
        tailAwareFieldReadText(sourceFields, field.key, outlinedMember)
      )
      if (outlined !== null) {
        const line = field.required ? outlined : `if (${outlinedMember}${cppRecordFieldPresenceName(field.key)}) { ${outlined} }`
        outlinedLines.push(line)
        outlinedByPosition[outlinedByPosition.length - 1] = line
      }
    }
    // A wide layout's copy is a guarded store per field -- over a hundred for
    // a wide options record spread at dozens of sites -- and depends on nothing at the site
    // but the two records. Between shared records it is defined once per
    // source and receiver carrier and each site calls it (`unitFunctionName`),
    // as the walk's key routing already is: the same stores, one copy of the
    // code instead of one per site in the instruction cache.
    const viewComplete = viewLines.length === staticLines.length
    const outlinedCall =
      receiver.ownership === 'shared-refcount' &&
      ownershipOfSpreadSource(from) === 'shared-refcount' &&
      staticLines.length >= outlinedCopyMinimumFields &&
      outlinedLines.length === staticLines.length
        ? unitFunctionName(
            'gea_spread_fields_into',
            (name) => `void ${name}(const ${receiverType}& gea_spread_target, const ${cppTypeOf(from)}& gea_spread_source)`,
            presenceSkippingBody(
              outlinedByPosition,
              sourceFields,
              (from.kind === 'record' || (from.kind === 'native-record-ref' && from.native === null)) &&
                layoutOrderAgrees(ctx.layouts.forShape(from.shapeId), sourceFields),
              outlinedMember
            )
          )
        : null
    if (outlinedCall !== null) staticLines.splice(0, staticLines.length, `${outlinedCall}(${receiverText}, ${text});`)
    // A copy into a shared record hands its static copy to the runtime, which
    // runs it for a source whose keys merely left layout order and walks only
    // what the static copy cannot see (`copyOwnPropertiesInCreationOrderWith`).
    const staticCopy = receiver.ownership === 'shared-refcount' ? `__gea_static_copy_${serial}` : null
    const ordered = creationOrderedCopyOpening(
      spreadWalkEnabled(ctx, from),
      text,
      receiver.ownership === 'shared-refcount' ? receiverText : null,
      (key, value) => keyedWriteText(key, dynamicSpreadValue, value),
      later,
      staticCopy,
      orderless
    )
    // A literal's own accessor has no struct member for the static copy below
    // to read; only the runtime walk reaches it, through [[Get]].
    if (ordered === null && from.kind === 'record' && from.accessors.length > 0) {
      throw createCppEmitBlockedError(
        'runtime-helper:protocol:spread:next:record(accessors-without-walk)',
        'a spread of an object literal with accessors copies them only through the runtime creation-order walk, ' +
          'and this source/receiver pair has none; a static copy would drop the accessor keys'
      )
    }
    const indexes = view?.indexes ?? []
    const viewAware = viewSource && ordered === null && indexes.length === 0 && viewComplete
    const copyLines = viewAware
      ? [`if (gea::detail::copiesThroughNativeView(${text})) {`, ...viewLines, '} else {', ...staticLines, '}', ...skipMarks]
      : [...staticLines, ...skipMarks]
    for (const sourceIndex of indexes) {
      const table = `${member}${cppRecordIndexSidecarNameFor(sourceIndex, indexes)}`
      const attributes = `${member}${cppRecordIndexAttributesNameFor(sourceIndex, indexes)}`
      copyLines.push(`for (const auto& __gea_spread_entry_${serial} : ${table}) {`)
      copyLines.push(`if (!${attributes}.attributes(__gea_spread_entry_${serial}.first).enumerable) continue;`)
      copyLines.push(keyedWriteText(`__gea_spread_entry_${serial}.first`, sourceIndex.value, `__gea_spread_entry_${serial}.second`))
      copyLines.push('}')
    }
    if (ordered !== null && staticCopy !== null) {
      lines.push(`{ const auto ${staticCopy} = [&]() {`, ...copyLines, '};', ordered, '}')
    } else if (ordered === null && copyLines.length > 0 && receiver.ownership === 'shared-refcount' && sharedRecordSpreadSource(from)) {
      // Without the walk, nothing else here sees a source that is a live view
      // at run time (a sealed literal handed out under a wider layout): its
      // struct slots are inert, and the static copy alone would copy nothing.
      const writer = viewSpreadWriterText(
        from,
        text,
        receiverText,
        receiverType,
        sourceFields,
        keys,
        overwritten,
        staticWrite,
        createdBySkip
      )
      lines.push(`if (!gea::spreadThroughNativeView(${text}, ${receiverText}, ${writer}${laterArgument(later, '')})) {`, ...copyLines, '}')
    } else {
      if (ordered !== null) lines.push(ordered)
      lines.push(...copyLines)
      if (ordered !== null) lines.push('}')
    }
    if (nullable) lines.push('}')
  }
  copy(source, sourceText)
}

/** The presence bits are declared in the struct's layout order: a run is only a run when the list agrees with it. */
const layoutOrderAgrees = (layout: readonly RecordField[] | null, fields: readonly RecordField[]): boolean =>
  layout !== null && layout.length === fields.length && layout.every((field, index) => field.key === fields[index]!.key)

/**
 * A wide record's presence-guarded stores, with each run of eight optional
 * fields that sit side by side in the layout skipped by ONE word test of their
 * presence bits. `records.ts` declares a bit per field in layout order and
 * gives an optional field a real, never-static one, so eight consecutive
 * optional fields own eight consecutive bytes; a wide options record holds
 * a handful of its hundred-plus fields, and a flag-by-flag walk tested every one on
 * every copy (`NativeLayoutInfo::presenceContiguous` is the runtime's twin of
 * the same fact). A layout position without a store (a key the literal skips)
 * stays inside its run: its bit may be set, which only enters the run.
 */
const presenceSkippingBody = (
  lineByPosition: readonly (string | null)[],
  fields: readonly RecordField[],
  contiguousBits: boolean,
  member: string
): string => {
  const out: string[] = []
  let position = 0
  while (position < fields.length) {
    const run = position + 8 <= fields.length && contiguousBits && fields.slice(position, position + 8).every((field) => !field.required)
    if (!run) {
      const line = lineByPosition[position]
      if (line !== null && line !== undefined) out.push(line)
      position += 1
      continue
    }
    const lines = lineByPosition.slice(position, position + 8).filter((line): line is string => line !== null && line !== undefined)
    const first = fields[position]!
    if (lines.length > 0)
      out.push(
        `{ std::uint64_t gea_run; std::memcpy(&gea_run, &${member}${cppRecordFieldPresenceName(first.key)}, 8); if (gea_run != 0) { ${lines.join(' ')} } }`
      )
    position += 8
  }
  return out.join(' ')
}

const dynamicSpreadValue: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }

/**
 * Below this many stores a spread's static copy stays at its site: a few
 * guarded stores cost less than the call, and a narrow copy is no weight in
 * the instruction cache.
 */
const outlinedCopyMinimumFields = 16

/**
 * The opening of a spread out of an indexed record that follows the source's
 * creation order when it has one, closed by the caller's `}` after its static
 * copy -- which walks the layout, declared fields before index entries, and
 * is the source's order only until the source has a key outside its layout
 * (`gea::copyOwnPropertiesInCreationOrder`). `write` stores one key and its
 * property value. The sealed operation plan has already admitted that frame;
 * a refused optional walk uses only the static copy.
 * With `receiver`, the record being built learns the copied keys' order too.
 */
const creationOrderedCopyOpening = (
  admitted: boolean,
  sourceText: string,
  receiver: string | null,
  write: (key: string, value: string) => string | null,
  later: readonly string[] = [],
  staticCopy: string | null = null,
  orderless = false
): string | null => {
  if (!admitted) return null
  const body = write('__gea_ordered_key', '__gea_ordered_value')
  if (body === null) throw new Error('an admitted spread creation-order frame has no renderable certified conversion')
  const receiverArgument = receiver === null || orderless ? '' : `${receiver}, `
  // With the static copy named, the call is the whole statement: it runs that
  // copy itself when it can, and the caller's fallback is the same copy.
  if (staticCopy !== null && receiver !== null)
    return (
      `if (!gea::${orderless ? 'copyOwnPropertiesUnorderedWith' : 'copyOwnPropertiesInCreationOrderWith'}(${sourceText}, ${receiver}, ` +
      `[&](const std::string& __gea_ordered_key, const gea::Value& __gea_ordered_value) { ${body} }, ${staticCopy}` +
      `${orderless ? '' : laterArgument(later, '')})) ${staticCopy}();`
    )
  return (
    `if (!gea::copyOwnPropertiesInCreationOrder(${sourceText}, ${receiverArgument}` +
    `[&](const std::string& __gea_ordered_key, const gea::Value& __gea_ordered_value) { ${body} }` +
    `${receiver === null || orderless ? '' : laterArgument(later, '')})) {`
  )
}

/**
 * `later` as the trailing `std::initializer_list` argument of the runtime's
 * copy helpers, after `lead` (the arguments it has to spell before it), or
 * nothing when the literal writes no key after the spread.
 */
const laterArgument = (later: readonly string[], lead: string): string =>
  later.length === 0 ? '' : `${lead}, {${later.map(cppStringLiteral).join(', ')}}`

/**
 * The per-key store a spread of a live-view source makes (`gea::spreadThroughNativeView`):
 * each declared source field is read through the view's own route in that
 * field's declared carrier -- never boxed, so a callable or union keeps its
 * typed identity -- and stored by the same routing as the static copy. A key
 * the writer does not name answers false; the runtime then puts an undeclared
 * key on the receiver's expando. Defined once per source and receiver carrier.
 */
const viewSpreadWriterText = (
  from: Representation,
  sourceText: string,
  receiverText: string,
  receiverType: string,
  sourceFields: readonly RecordField[],
  keys: ReadonlySet<string> | null,
  overwritten: ReadonlySet<string>,
  staticWrite: (target: string, key: string, value: Representation, text: string) => string | null,
  createdBySkip: (target: string, name: string) => string
): string => {
  const arms: string[] = []
  for (const field of sourceFields) {
    // The static copy's own field set: a field outside it has no certified store.
    if (keys !== null && !keys.has(field.key)) continue
    const test = `if (gea_spread_key.text() == ${cppStringLiteral(field.key)}) {`
    if (overwritten.has(field.key)) {
      arms.push(`${test} ${createdBySkip('gea_spread_target', field.key)} return true; }`)
      continue
    }
    const type = cppTypeOf(field.value)
    const read =
      `gea::record::readDeclaredField<${type}, ${nativeFieldPolicyType(field.value)}>(gea_spread_source, ${cppStringLiteral(field.key)}, ` +
      `[&]() -> ${type} { return ${tailAwareFieldReadText(sourceFields, field.key, 'gea_spread_source->')}; })`
    const write = staticWrite('gea_spread_target', field.key, field.value, read)
    if (write !== null) arms.push(`${test} ${write} return true; }`)
  }
  const body = `${arms.join(' ')} return false;`
  const named = unitFunctionName(
    'gea_spread_view_field',
    (name) =>
      `bool ${name}(const ${receiverType}& gea_spread_target, const ${cppTypeOf(from, 'shared-refcount')}& gea_spread_source, ` +
      'const gea::PropertyKey& gea_spread_key)',
    body
  )
  return named !== null
    ? `[&](const gea::PropertyKey& gea_spread_key) { return ${named}(${receiverText}, ${sourceText}, gea_spread_key); }`
    : `[&](const gea::PropertyKey& gea_spread_key) -> bool { const auto& gea_spread_target = ${receiverText}; ` +
        `const auto& gea_spread_source = ${sourceText}; ${body} }`
}

const sharedRecordSpreadSource = (source: Representation): boolean =>
  (source.kind === 'record' || source.kind === 'native-record-ref') && ownershipOfSpreadSource(source) !== 'owned'

/** A source's ownership, which decides whether its members are reached through `.` or `->`. */
const ownershipOfSpreadSource = (source: Representation): Ownership =>
  source.kind === 'record-with-index' || source.kind === 'dictionary' ? source.ownership : ownershipOfSpreadArm(source)
