import type { GetOperation, SetOperation, IrOperand } from '../../ir/model.js'
import type { NativeFieldViewRead } from '../../ir/native-field-view-facts.js'
import { representationKey, type Representation } from '../../representation/model.js'
import { canonicalIndexLiteral } from '../../representation/array-index.js'
import { createCppEmitBlockedError, operandText, type EmitContext } from './emit-context.js'
import { emptyArraySentinelText, recipeText } from './emit-narrowing.js'
import { nativeFieldPolicyType, staticKeyOrderText } from './records.js'
import { tracksKeyOrder } from './key-order-tracking.js'
import {
  cppTypeOf,
  cppUndefinedIn,
  cppStringLiteral,
  cppRecordFieldAttributesName,
  cppRecordFieldKeyIsSymbol,
  cppRecordFieldPresenceName,
  fieldPropertyKeyText,
  unitFunctionName
} from './types.js'
import { propertyKeyText } from './emit-dynamic-properties.js'
import { nativeDataPropertyText } from './emit-buffers.js'
import { nativeDataPropertyOf } from '../../representation/native-data-properties.js'
import { staticOwnFieldsOf } from '../../representation/record-fields.js'
import type { StructuralTypeId } from '../../identity/ids.js'
import type { ConversionNode } from '../../conversion/algebra.js'
import { ASSERTED_UNION_MATERIALIZER } from '../../conversion/nodes.js'

const tokenOf = (type: string): string => `gea::detail::payloadTypeTagFor<${type}>()`
const routeTokenOf = (value: Representation): string =>
  `gea_type == ${tokenOf(cppTypeOf(value))} && gea_policy == ${tokenOf(nativeFieldPolicyType(value))}`

/** A static symbol member reaches the IR as its `sym(decl|...)` key text, never as a string property. */
const viewKeyText = (key: string): string =>
  cppRecordFieldKeyIsSymbol(key) ? fieldPropertyKeyText(key) : `gea::PropertyKey::string(${cppStringLiteral(key)})`

/**
 * The key a `readLiveField`/`writeLiveField` call names: a string key travels
 * as a literal (`gea::record::LiteralFieldKey`) the runtime turns into a
 * `PropertyKey` only for a receiver that is a live view, so the plain
 * allocation every hot read and write takes builds no key at all.
 */
const liveKeyText = (key: string): string =>
  cppRecordFieldKeyIsSymbol(key)
    ? fieldPropertyKeyText(key)
    : `gea::record::LiteralFieldKey{${cppStringLiteral(key)}, ${new TextEncoder().encode(key).length}}`

/**
 * A view route whose source slot no arm of can be the declared field type: a
 * descriptor installed through an unchecked cast (`set.has(key as never)`
 * viewing any object as the element record) is shared by every read of that
 * shape, so the read names the source even where no flow delivers it. The
 * asserted dispatch then has no home at all, and the read is the same
 * `TypeError` an unhomed arm already is, rather than a refused program.
 */
const unhomedAssertedLeaf = (ctx: EmitContext, node: ConversionNode, text: string): string | null =>
  node.capability.kind === 'static' &&
  node.capability.materializer.id === ASSERTED_UNION_MATERIALIZER &&
  node.source.kind === 'tagged-union' &&
  node.source.arms.every((arm) => ctx.conversions.nodeFor(arm.value, node.target).capability.kind === 'never')
    ? `gea::host::unhomedUnionArm<${cppTypeOf(node.target)}>((${text}).index())`
    : null

// A view read of a `never[]` slot converts the slot's own array, so it takes
// that array's twin (`gea::HeldSource`), not the one shared empty array.
const heldEmptyArrayLeaf = (node: ConversionNode | null, text: string): string | null =>
  node !== null && node.capability.kind === 'atom' && node.capability.materializer.id === 'gea::emptyArraySentinel'
    ? emptyArraySentinelText(node.source, node.target, text, false, true)
    : null

const renderedLeaf = (ctx: EmitContext, id: string, text: string): string => {
  const node = ctx.conversions.nodeById(id)
  const rendered = node === null ? null : (recipeText(ctx, node, text) ?? unhomedAssertedLeaf(ctx, node, text))
  if (rendered === null)
    throw createCppEmitBlockedError(`conversion:${id}`, 'a native field-view receipt has no exact certified conversion renderer')
  return rendered
}

/** Carrier wrappers select a native allocation; the route itself is never inferred from its copied fields. */
export const withFieldReceiver = (
  value: Representation,
  text: string,
  emit: (carrier: Representation) => string,
  dynamic?: (carrier: Representation, text: string) => string,
  nativeData?: (carrier: Representation, text: string) => string,
  array?: (carrier: Representation, text: string) => string,
  dictionary?: (carrier: Representation, text: string) => string,
  absent?: (carrier: Representation) => string | undefined
): string => {
  const missing = absent?.(value)
  if (missing !== undefined) return missing
  if (value.kind === 'borrowed-ref') return withFieldReceiver(value.referent, text, emit, dynamic, nativeData, array, dictionary, absent)
  if (value.kind === 'optional')
    return (
      `if (!${text}.has_value()) gea::host::throwRuntimeError("TypeError", "Cannot access a nullish native view"); ` +
      withFieldReceiver(value.payload, `(*${text})`, emit, dynamic, nativeData, array, dictionary, absent)
    )
  // A `dynamic` arm is a `gea::Value` already; its own [[Get]] is the read.
  if (value.kind === 'dynamic' && dynamic !== undefined) return dynamic(value, text)
  // A `Record<string, any>` arm answers a named key with its own entry.
  if (value.kind === 'dictionary' && dictionary !== undefined) return dictionary(value, text)
  // A binary-view arm reads its own internal slot (`nativeData` routes).
  if ((value.kind === 'typed-array' || value.kind === 'data-view' || value.kind === 'array-buffer') && nativeData !== undefined)
    return nativeData(value, text)
  // An Array arm reads its own element (`arrayElement` routes).
  if (value.kind === 'array-object' && array !== undefined) return array(value, text)
  if (value.kind === 'tagged-union')
    return (
      value.arms
        // `text` is a generic lambda's `const auto&` parameter, so its member
        // templates are dependent names.
        .map(
          (arm, index) =>
            `if (${text}.template is<${index}>()) { ${withFieldReceiver(arm.value, `${text}.template get<${index}>()`, emit, dynamic, nativeData, array, dictionary, absent)} }`
        )
        .join(' ') + ' gea::host::throwRuntimeError("TypeError", "No native field-view receiver arm");'
    )
  if (
    (value.kind === 'record' || value.kind === 'record-with-index' || value.kind === 'class-ref' || value.kind === 'native-record-ref') &&
    value.ownership === 'shared-refcount'
  )
    return `{ const auto& gea_field_receiver = ${text}; ${emit(value)} }`
  return 'gea::host::throwRuntimeError("TypeError", "Cannot access a non-object native view receiver");'
}

/** Bind deferred operands once before either the live route or an ordinary allocation is observed. */
export const nativeFieldViewOperandContext = (ctx: EmitContext, operation: GetOperation | SetOperation): EmitContext => {
  const valueNames = new Map(ctx.valueNames).set(operation.receiver.value, 'gea_field_receiver')
  const deferredTexts = new Map(ctx.deferredTexts)
  const pendingPacks = new Map(ctx.pendingPacks)
  deferredTexts.delete(operation.receiver.value)
  pendingPacks.delete(operation.receiver.value)
  if ((operation.kind === 'get' ? operation.nativeFieldViewRead : operation.nativeFieldViewWrite)?.keyDomain) {
    valueNames.set(operation.key.value, 'gea_field_key_input')
    deferredTexts.delete(operation.key.value)
    pendingPacks.delete(operation.key.value)
  }
  if (operation.kind === 'set') {
    valueNames.set(operation.value.value, 'gea_field_value')
    deferredTexts.delete(operation.value.value)
    pendingPacks.delete(operation.value.value)
  }
  return { ...ctx, valueNames, deferredTexts, pendingPacks }
}

/**
 * Whether `key` is an optional, non-accessor field of a plain record's own
 * layout (the record itself, or the shared allocation of one): a member whose
 * presence bit says whether it holds the property. A class is left out -- its
 * own accessors may shadow an inherited slot -- as is a host record, whose
 * fields a host layout owns.
 */
const optionalRecordMember = (ctx: EmitContext, carrier: Representation, key: string): boolean => {
  const layout =
    carrier.kind === 'native-record-ref' && carrier.native === null ? ctx.deriver.layoutOf(carrier.shapeId as StructuralTypeId) : carrier
  return (
    layout.kind === 'record' &&
    !layout.accessors.some((accessor) => accessor.key === key) &&
    layout.fields.some((field) => field.key === key && !field.required)
  )
}

export const nativeFieldViewReadForText = (
  ctx: EmitContext,
  receiver: IrOperand,
  target: Representation,
  receipt: NativeFieldViewRead,
  ordinaryReadOf: (
    carrier: Representation,
    key: string
  ) => { readonly source: Representation; readonly text: string; readonly accessor?: true; readonly absentReadsUndefined?: true } | null,
  keyOperand?: IrOperand,
  absentMemberArms?: ReadonlySet<string>
): string => {
  const result = cppTypeOf(target)
  const defaultRoutes = fieldViewRoutesText(ctx, receipt, result)
  const dynamicRead =
    (key: string) =>
    (carrier: Representation, text: string): string => {
      const route = receipt.sources.find((entry) => representationKey(entry.source) === representationKey(carrier))
      return route === undefined
        ? 'gea::host::throwRuntimeError("TypeError", "Cannot access a non-object native view receiver");'
        : `return ${renderedLeaf(ctx, route.conversion, `${text}.getProperty(${viewKeyText(key)})`)};`
    }
  const nativeDataRead =
    (key: string) =>
    (carrier: Representation, text: string): string => {
      const property = nativeDataPropertyOf(carrier, key)
      const route = property && receipt.sources.find((entry) => representationKey(entry.source) === representationKey(property.result))
      const read = property && route ? nativeDataPropertyText(text, carrier, property) : null
      return read === null || !route
        ? 'gea::host::throwRuntimeError("TypeError", "a binary view arm has no certified native data route");'
        : `return ${renderedLeaf(ctx, route.conversion, read)};`
    }
  const arrayRead =
    (key: string) =>
    (carrier: Representation, text: string): string => {
      if (absentMemberArms?.has(representationKey(carrier))) {
        const absent = cppUndefinedIn(target)
        if (absent === null)
          throw createCppEmitBlockedError(
            'property-access:tagged-union:get:false',
            'the certified absent Array member lost its undefined result carrier'
          )
        return `return ${absent};`
      }
      if (carrier.kind !== 'array-object' || canonicalIndexLiteral(key) === null)
        return 'gea::host::throwRuntimeError("TypeError", "an Array arm has no certified element route");'
      const source: Representation = { kind: 'optional', payload: carrier.element, absence: 'undefined' }
      const route = receipt.sources.find((entry) => representationKey(entry.source) === representationKey(source))
      const optional = cppTypeOf(source)
      return route === undefined
        ? 'gea::host::throwRuntimeError("TypeError", "an Array arm has no certified element route");'
        : `return ${renderedLeaf(
            ctx,
            route.conversion,
            // `readElement`, not `elementAt`: a Document arm's Array may be a live
            // view over a dynamic array, whose cells only its source answers.
            `(${text}->hasElementValue(${key}) ? ${optional}(${text}->readElement(${key})) : ${optional}())`
          )};`
    }
  // `gea::Dictionary<gea::Value>::read`'s value-initialized miss IS `undefined`,
  // so the entry read is the whole answer, routed like a `dynamic` arm's.
  const dictionaryRead =
    (key: string) =>
    (carrier: Representation, text: string): string => {
      const route =
        carrier.kind === 'dictionary'
          ? receipt.sources.find((entry) => representationKey(entry.source) === representationKey(carrier.value))
          : undefined
      return route === undefined
        ? 'gea::host::throwRuntimeError("TypeError", "a dictionary arm has no certified entry route");'
        : `return ${renderedLeaf(ctx, route.conversion, `${text}->read(${cppStringLiteral(key)})`)};`
    }
  const forKey = (key: string): string =>
    withFieldReceiver(
      receiver.representation,
      'gea_field_input',
      (carrier) => {
        const checked = receipt.receiverReads?.find((route) => route.receiver === representationKey(carrier))
        const { adapter, accepted } = checked === undefined ? defaultRoutes : fieldViewRoutesText(ctx, receipt, result, checked)
        const actual = ordinaryReadOf(carrier, key)
        const ordinary = actual && receipt.sources.find((entry) => representationKey(entry.source) === representationKey(actual.source))
        // A getter is the plain allocation's whole answer: there is no own
        // field for the native route to find, and a live view still answers
        // first through `readLiveField`.
        // `gea_field_receiver` is a generic lambda's parameter, so its member
        // is a dependent expression, and a recipe spelling a union's
        // `.is<N>()` on it does not parse. Read through the source's own
        // carrier type and the recipe sees a concrete value.
        const concrete = actual ? `static_cast<const ${cppTypeOf(actual.source)}&>(${actual.text})` : ''
        // A declared, always-present field (not optional, no absent-descriptor
        // route) is the plain allocation's own C++ member: read it the way an
        // ordinary receipt-free read does, rather than through the string-keyed
        // own-field protocol. A program-wide view target (any record a dynamic
        // writer may store a view into) otherwise sends every plain read of the
        // type through `gea_readOwnFieldNative`.
        const memberAnswer =
          ordinary && actual && actual.accessor !== true && actual.source.kind !== 'optional' && receipt.originalAbsent !== true
            ? `return ${renderedLeaf(ctx, ordinary.conversion, concrete)};`
            : null
        const getterAnswer =
          ordinary && actual?.accessor === true ? `return ${renderedLeaf(ctx, ordinary.conversion, concrete)};` : memberAnswer
        const missing = receipt.originalAbsent === true ? receipt.sources.find((entry) => entry.source.kind === 'undefined') : undefined
        const plain =
          ordinary && actual && (actual.source.kind === 'optional' || actual.absentReadsUndefined === true)
            ? `return ${renderedLeaf(ctx, ordinary.conversion, concrete)};`
            : missing !== undefined
              ? `return ${renderedLeaf(ctx, missing.conversion, 'gea::Undefined{}')};`
              : 'gea::host::throwRuntimeError("TypeError", "a native view receiver has no admitted plain allocation");'
        // An optional declared member of a plain record that is present holds
        // its own value: the own-field protocol would find that same member by
        // comparing the key against every field name. Only an absent key (an
        // original allocation's answer, or undefined) needs the protocol.
        // three's uniform `needsUpdate` is one, read for every uniform every
        // frame.
        const presentMember =
          ordinary && actual && actual.accessor !== true && memberAnswer === null && optionalRecordMember(ctx, carrier, key)
            ? `if (gea_field_receiver->${cppRecordFieldPresenceName(key)}) return ${renderedLeaf(ctx, ordinary.conversion, concrete)}; `
            : ''
        const property = `${viewKeyText(key)}`
        const native =
          `std::optional<${result}> gea_plain_answer; auto gea_plain_adapter = ${adapter}; ` +
          `struct PlainRead { std::optional<${result}>* answer; decltype(gea_plain_adapter)* adapter; }; ` +
          'PlainRead gea_plain_context{&gea_plain_answer, &gea_plain_adapter}; ' +
          'gea::NativeFieldRead gea_plain_read(gea_plain_answer, ' +
          '+[](void* slot, const void* type, const void* policy, const void* value) -> bool { ' +
          'auto& context = *static_cast<PlainRead*>(slot); return (*context.adapter)(context.answer, type, policy, value); }, ' +
          `${accepted}); gea_plain_read.slot = &gea_plain_context; ` +
          `if (gea_field_receiver->gea_readOwnFieldNative(${property}, gea_plain_read) && gea_plain_answer) ` +
          'return std::move(*gea_plain_answer); ' +
          (receipt.originalAbsent === true
            ? `if (!gea_field_receiver->gea_matchesOwnField(${property}) && ` +
              `gea::nativeObjectDataReadNative(gea_field_receiver, ${property}, gea_plain_read) && gea_plain_answer) ` +
              'return std::move(*gea_plain_answer); '
            : '') +
          'bool gea_plain_present = false; ' +
          `if (!gea_field_receiver->gea_ownFieldPresent(${property}, gea_plain_present) || gea_plain_present) ` +
          'gea::host::throwRuntimeError("TypeError", "a native allocation read has no certified carrier route"); '
        return (
          `return gea::record::readLiveField<${result}>(gea_field_receiver, ${liveKeyText(key)}, ` +
          `${adapter}, ${accepted}, [&]() -> ${result} { ${getterAnswer ?? `${presentMember}${native}${plain}`} });`
        )
      },
      dynamicRead(key),
      nativeDataRead(key),
      arrayRead(key),
      dictionaryRead(key),
      (carrier) => {
        if (
          (carrier.kind !== 'scalar' && carrier.kind !== 'string' && carrier.kind !== 'symbol') ||
          !absentMemberArms?.has(representationKey(carrier))
        )
          return undefined
        const absent = cppUndefinedIn(target)
        if (absent === null)
          throw createCppEmitBlockedError(
            'property-access:tagged-union:get:false',
            'the certified absent primitive member lost its undefined result carrier'
          )
        return `return ${absent};`
      }
    )
  // The receiver is the statement-lambda's ARGUMENT, not a local bound inside
  // it: a withheld receiver can be `(*presentOrThrow(<element read>))`, a
  // reference into a temporary `Optional`. A local `const auto&` outlives that
  // temporary by the length of the body and reads a freed view; an argument's
  // temporaries live until the call returns.
  if (receipt.keyDomain === undefined)
    return `([&](const auto& gea_field_input) -> ${result} { ${forKey(receipt.key)} })(${operandText(ctx, receiver)})`
  if (keyOperand === undefined) throw new Error('a computed native field-view receipt has no key operand')
  const bound = {
    ...ctx,
    valueNames: new Map(ctx.valueNames).set(keyOperand.value, 'gea_field_key_input'),
    deferredTexts: new Map(ctx.deferredTexts),
    pendingPacks: new Map(ctx.pendingPacks)
  }
  bound.deferredTexts.delete(keyOperand.value)
  bound.pendingPacks.delete(keyOperand.value)
  const selected = receipt.keyDomain.map((key) => `if (gea_field_key == ${viewKeyText(key)}) { ${forKey(key)} }`).join(' ')
  // Any other runtime key: a live view forwards it to its original allocation's
  // expando table or Document entry; a plain allocation misses every slot and
  // reads its own expando table. Either answer goes through the same adapter.
  const otherKey =
    receipt.openKeys === true
      ? withFieldReceiver(
          receiver.representation,
          'gea_field_input',
          () =>
            `return gea::record::readLiveField<${result}>(gea_field_receiver, gea_field_key, ${defaultRoutes.adapter}, ${defaultRoutes.accepted}, [&]() -> ${result} { ` +
            `std::optional<${result}> gea_plain_answer; auto gea_plain_adapter = ${defaultRoutes.adapter}; ` +
            `struct PlainRead { std::optional<${result}>* answer; decltype(gea_plain_adapter)* adapter; }; ` +
            'PlainRead gea_plain_context{&gea_plain_answer, &gea_plain_adapter}; ' +
            'gea::NativeFieldRead gea_plain_read(gea_plain_answer, ' +
            '+[](void* slot, const void* type, const void* policy, const void* value) -> bool { ' +
            'auto& context = *static_cast<PlainRead*>(slot); return (*context.adapter)(context.answer, type, policy, value); }, ' +
            `${defaultRoutes.accepted}); gea_plain_read.slot = &gea_plain_context; ` +
            'if (!gea_field_receiver->gea_matchesOwnField(gea_field_key) && ' +
            'gea::nativeObjectDataReadNative(gea_field_receiver, gea_field_key, gea_plain_read) && gea_plain_answer) ' +
            'return std::move(*gea_plain_answer); ' +
            'gea::host::throwRuntimeError("TypeError", "a native allocation read has no certified carrier route"); });',
          (carrier, text) => {
            const route = receipt.sources.find((entry) => representationKey(entry.source) === representationKey(carrier))
            return route === undefined
              ? 'gea::host::throwRuntimeError("TypeError", "Cannot access a non-object native view receiver");'
              : `return ${renderedLeaf(ctx, route.conversion, `${text}.getProperty(gea_field_key)`)};`
          },
          undefined,
          undefined,
          () => {
            throw createCppEmitBlockedError('property-access:native-field-view-open-key', 'a dictionary arm has no open-key entry route')
          }
        )
      : 'gea::host::throwRuntimeError("TypeError", "No admitted native field-view key");'
  return (
    `([&](const auto& gea_field_input) -> ${result} { ` +
    `const auto& gea_field_key_input = ${operandText(ctx, keyOperand)}; ` +
    `const gea::PropertyKey gea_field_key = ${propertyKeyText(bound, keyOperand, 'a computed native field-view read')}; ` +
    `${selected} ${otherKey} })(${operandText(ctx, receiver)})`
  )
}

/**
 * A field-view read whose one use is the receiver of the next member read
 * (`gull.pos.x` on a view-target record): spelled as a reference instead of a
 * copied handle, so the plain allocation's answer costs no retain and no
 * release. A live view's answer is held by `gea_field_slot`, a temporary of
 * the caller's full expression, so the reference outlives the member load
 * that consumes it (`readLiveFieldBorrowed`). Only the exact shape the plain
 * read answers with its own member: a plain shared receiver, a declared,
 * always-present, getter-free field already carried as the result; anything
 * else keeps `nativeFieldViewReadText`.
 */
export const nativeFieldViewBorrowedReadText = (
  ctx: EmitContext,
  operation: GetOperation,
  ordinaryReadOf: (
    carrier: Representation,
    key: string
  ) => { readonly source: Representation; readonly text: string; readonly accessor?: true; readonly absentReadsUndefined?: true } | null,
  /**
   * A frame slot a live view's answer is moved into, so the reference outlives
   * the expression (`EmitContext.fieldPointerValues`). Without one the slot is
   * a temporary of the full expression, which only a consumer in that same
   * expression may read through.
   */
  slot?: string
): string | null => {
  const receipt = operation.nativeFieldViewRead
  if (receipt === undefined || receipt.keyDomain !== undefined || receipt.originalAbsent === true) return null
  const carrier = operation.receiver.representation
  if (
    (carrier.kind !== 'record' && carrier.kind !== 'class-ref' && carrier.kind !== 'native-record-ref') ||
    carrier.ownership !== 'shared-refcount'
  )
    return null
  const target = operation.result.representation
  if (
    (target.kind !== 'record' && target.kind !== 'class-ref' && target.kind !== 'native-record-ref') ||
    target.ownership !== 'shared-refcount'
  )
    return null
  const actual = ordinaryReadOf(carrier, receipt.key)
  if (actual === null || actual.accessor === true || actual.source.kind === 'optional' || actual.absentReadsUndefined === true) return null
  const ordinary = receipt.sources.find((entry) => representationKey(entry.source) === representationKey(actual.source))
  const result = cppTypeOf(target)
  if (ordinary === undefined || cppTypeOf(actual.source) !== result) return null
  const concrete = `static_cast<const ${result}&>(${actual.text})`
  if (renderedLeaf(ctx, ordinary.conversion, concrete) !== concrete) return null
  const { adapter, accepted } = fieldViewRoutesText(ctx, receipt, result)
  return (
    `([&](const auto& gea_field_receiver, ${result}${slot === undefined ? '&&' : '&'} gea_field_slot) -> const ${result}& { ` +
    `return gea::record::readLiveFieldBorrowed<${result}>(gea_field_receiver, ${liveKeyText(receipt.key)}, ${adapter}, ${accepted}, ` +
    `gea_field_slot, [&]() -> const ${result}& { return ${concrete}; }); })(${operandText(ctx, operation.receiver)}, ${slot ?? `${result}()`})`
  )
}

export const nativeFieldViewReadText = (
  ctx: EmitContext,
  operation: GetOperation,
  ordinaryReadOf: (
    carrier: Representation,
    key: string
  ) => { readonly source: Representation; readonly text: string; readonly accessor?: true; readonly absentReadsUndefined?: true } | null
): string | null =>
  operation.nativeFieldViewRead === undefined
    ? null
    : nativeFieldViewReadForText(
        ctx,
        operation.receiver,
        operation.result.representation,
        operation.nativeFieldViewRead,
        ordinaryReadOf,
        operation.key,
        operation.exactAbsentMemberArms === undefined
          ? undefined
          : new Set(operation.exactAbsentMemberArms.map((arm) => representationKey(ctx.deriver.derive(arm))))
      )

export const nativeFieldViewWriteText = (
  ctx: EmitContext,
  operation: SetOperation,
  /** The receiver's ordinary store of `operation`, rendered in `bound`: what an open write's plain indexed allocation runs. */
  ordinaryStore?: (bound: EmitContext, receiver?: IrOperand) => readonly string[]
): string | null => {
  const receipt = operation.nativeFieldViewWrite
  if (!receipt) return null
  const arms = receipt.targets.flatMap(({ target, conversion }) => {
    if (target === null || conversion === null) return []
    const result = cppTypeOf(target)
    const converted = renderedLeaf(ctx, conversion, 'gea_field_value')
    return [`if (${routeTokenOf(target)}) { static_cast<std::optional<${result}>*>(gea_out)->emplace(${converted}); return true; }`]
  })
  const adapter = '[&](const void* gea_type, const void* gea_policy, void* gea_out) -> bool { ' + `${arms.join(' ')} return false; }`
  // The carrier and materializer an extension store keeps (`receipt.open`).
  const openMaterializer = (open: NonNullable<typeof receipt.open>): string =>
    `+[](const ${cppTypeOf(open.carrier)}& gea_data) -> gea::Value { return ${renderedLeaf(ctx, open.materializer, 'gea_data')}; }`
  // A declared, always-present member of the receiver's own record layout:
  // the write counterpart of the read side's member answer. The plain
  // allocation takes exactly the store a receiver that is no view target
  // renders (`ordinaryStore`), instead of the string-keyed own-field protocol
  // and its per-write policy dispatch. A program-wide view target -- a record
  // a dynamic writer may store a view into, such as three's uniform
  // `{ value }` -- otherwise sends every plain store of the type, every
  // frame, through `gea_writeOwnFieldNative`.
  // An optional member takes the same store while it is present and writable;
  // creating it, or refusing a read-only one, stays with the protocol.
  const memberStore = (carrier: Representation, key: string): 'required' | 'optional' | null => {
    // The receiver as `withFieldReceiver` binds it: presence and borrowing
    // peeled, never a union arm (an arm's member store is that arm's own).
    let held = operation.receiver.representation
    while (held.kind === 'optional' || held.kind === 'borrowed-ref') held = held.kind === 'optional' ? held.payload : held.referent
    if (ordinaryStore === undefined || representationKey(carrier) !== representationKey(held)) return null
    if (carrier.kind !== 'record' && carrier.kind !== 'native-record-ref') return null
    if (carrier.kind === 'record' && carrier.accessors.some((accessor) => accessor.key === key)) return null
    const field = (staticOwnFieldsOf(ctx.deriver, carrier) ?? []).find((entry) => entry.key === key)
    if (field === undefined) return null
    if (field.required) return 'required'
    return optionalRecordMember(ctx, carrier, key) ? 'optional' : null
  }
  const forKey = (key: string): string =>
    withFieldReceiver(operation.receiver.representation, 'gea_field_input', (carrier) => {
      // A forwarded key no source behind a view declares is created on that
      // source: the write names its carrier, as an open key's does. A plain
      // allocation keeps it in its own slot.
      if (receipt.open !== undefined && receipt.forwardedKeys?.includes(key))
        return (
          `return gea::record::writeLiveOpenField<${nativeFieldPolicyType(receipt.open.carrier)}>(gea_field_receiver, ${viewKeyText(key)}, ` +
          `gea_field_value, ${adapter}, ${openMaterializer(receipt.open)}, [&](const gea::NativeFieldWrite& gea_open_write) -> bool { ` +
          `return gea_field_receiver->gea_writeOwnFieldNative(${viewKeyText(key)}, gea_open_write, gea::nativeIsExtensible(gea_field_receiver)); });`
        )
      const member = receipt.keyDomain === undefined ? memberStore(carrier, key) : null
      if (member === 'required')
        return (
          `return gea::record::writeLiveField(gea_field_receiver, ${liveKeyText(key)}, ` +
          `gea_field_value, ${adapter}, [&]() -> bool { ` +
          `${ordinaryStore!(bound, { value: operation.receiver.value, representation: carrier }).join(' ')} return true; });`
        )
      const plain =
        `auto gea_plain_adapter = ${adapter}; auto gea_plain_write = gea::NativeFieldWrite::exact(gea_field_value); ` +
        'gea_plain_write.exactOnly = false; gea_plain_write.slot = &gea_plain_adapter; ' +
        'gea_plain_write.readFn = +[](const void* slot, const void* type, const void* policy, void* answer) -> bool { ' +
        'return (*static_cast<const decltype(gea_plain_adapter)*>(slot))(type, policy, answer); }; ' +
        `return gea_field_receiver->gea_writeOwnFieldNative(${viewKeyText(key)}, ` +
        'gea_plain_write, gea::nativeIsExtensible(gea_field_receiver));'
      const presentStore =
        member === 'optional'
          ? `if (gea_field_receiver->${cppRecordFieldPresenceName(key)} && gea_field_receiver->${cppRecordFieldAttributesName(key)}.writable) { ` +
            `${ordinaryStore!(bound, { value: operation.receiver.value, representation: carrier }).join(' ')} return true; } `
          : ''
      return (
        `return gea::record::writeLiveField(gea_field_receiver, ${liveKeyText(key)}, ` +
        `gea_field_value, ${adapter}, [&]() -> bool { ${presentStore}${plain} });`
      )
    })
  // A fresh record's out-of-layout-order store states the order its literal
  // created its keys in (`ir/facts.ts`'s `outOfOrderFreshStores`), exactly as
  // the plain field store does: the literal's own stores carry no note, so a
  // store routed through the view protocol that dropped this statement left
  // the record enumerating its keys in layout order.
  const createdKeys = ctx.outOfOrderFreshStores.get(operation)
  const pendedOrder =
    createdKeys !== undefined && tracksKeyOrder(ctx, operation.receiver.representation)
      ? `${staticKeyOrderText('gea_field_input', createdKeys)} `
      : ''
  const bound = nativeFieldViewOperandContext(ctx, operation)
  const computedKey =
    receipt.keyDomain === undefined
      ? ''
      : `const auto& gea_field_key_input = ${operandText(ctx, operation.key)}; ` +
        `const gea::PropertyKey gea_field_key = ${propertyKeyText(bound, operation.key, 'a computed native field-view write')}; `
  // Any other runtime key of an open write: a live view takes it through its
  // own routes to the original allocation (`nativeLiveViewSourceWrite` or a
  // Document entry), carrying the receipt's value carrier and materializer as
  // the typed policy an expando store needs. A plain allocation stores it in
  // its own expando, or -- an indexed record -- through exactly the ordinary
  // sidecar store a receiver that is no view target renders.
  const open = receipt.open
  const otherKey =
    receipt.openKeys !== true || open === undefined
      ? ' gea::host::throwRuntimeError("TypeError", "No admitted native field-view key");'
      : ` ${withFieldReceiver(operation.receiver.representation, 'gea_field_input', (carrier) => {
          const materializer = openMaterializer(open)
          let plain =
            '[&](const gea::NativeFieldWrite& gea_open_write) -> bool { return gea::nativeObjectDataExtend(gea_field_receiver, gea_field_key, gea_open_write); }'
          if (carrier.kind === 'record-with-index') {
            if (ordinaryStore === undefined) throw new Error('an open indexed field-view write has no ordinary sidecar store')
            const plainContext = { ...bound, valueNames: new Map(bound.valueNames).set(operation.receiver.value, 'gea_field_input') }
            plain = `[&](const gea::NativeFieldWrite&) -> bool { ${ordinaryStore(plainContext).join(' ')} return true; }`
          }
          return (
            `return gea::record::writeLiveOpenField<${nativeFieldPolicyType(open.carrier)}>(gea_field_receiver, gea_field_key, ` +
            `gea_field_value, ${adapter}, ${materializer}, ${plain});`
          )
        })}`
  const selected =
    receipt.keyDomain === undefined
      ? forKey(receipt.key)
      : receipt.keyDomain.map((key) => `if (gea_field_key == ${viewKeyText(key)}) { ${forKey(key)} }`).join(' ') + otherKey
  return (
    `([&](const auto& gea_field_input) -> bool { ` +
    computedKey +
    `const ${cppTypeOf(operation.value.representation)} gea_field_value = ${operandText(ctx, operation.value)}; ` +
    pendedOrder +
    `${selected} })(${operandText(ctx, operation.receiver)})`
  )
}

/**
 * One fixed-key read of an entry the caller already holds as `receiver`: a
 * live view answers through its certified routes, any other allocation with
 * `plain`, its own slot read. Used where the language performs the Get
 * internally (24.1.1.1's `entry[0]`/`entry[1]`) and no Get operation exists.
 */
export const nativeHeldFieldViewReadText = (
  ctx: EmitContext,
  receipt: NativeFieldViewRead,
  target: Representation,
  receiver: string,
  plain: string
): string => {
  const result = cppTypeOf(target)
  const { adapter, accepted } = fieldViewRoutesText(ctx, receipt, result)
  return `gea::record::readLiveField<${result}>(${receiver}, ${liveKeyText(receipt.key)}, ${adapter}, ${accepted}, [&]() -> ${result} { return ${plain}; })`
}

/**
 * The adapter a live view's certified routes answer through, and the policy
 * check naming them. Both depend on the receipt's routes and result carrier
 * alone, so a unit defines each once (`unitFunctionName`): spelled inline they
 * were re-emitted for every read, every receiver arm and both the live and the
 * plain path of each.
 */
const fieldViewRoutesText = (
  ctx: EmitContext,
  receipt: NativeFieldViewRead,
  result: string,
  checked?: NonNullable<NativeFieldViewRead['receiverReads']>[number]
): { adapter: string; accepted: string } => nativeFieldReadRoutesText(ctx, receipt.sources, result, checked)

export const nativeFieldReadRoutesText = (
  ctx: EmitContext,
  sources: NativeFieldViewRead['sources'],
  result: string,
  checked?: NonNullable<NativeFieldViewRead['receiverReads']>[number]
): { adapter: string; accepted: string } => {
  const routes = sources.map(({ source, conversion }) => {
    const native = `(*static_cast<const ${cppTypeOf(source)}*>(gea_native))`
    return {
      guard: routeTokenOf(source),
      value: heldEmptyArrayLeaf(ctx.conversions.nodeById(conversion), native) ?? renderedLeaf(ctx, conversion, native)
    }
  })
  if (checked !== undefined) {
    const node = ctx.conversions.nodeById(checked.checked)
    if (node === null) throw createCppEmitBlockedError(`conversion:${checked.checked}`, 'a native receiver has no certified entry check')
    const native = `(*static_cast<const ${cppTypeOf(node.source)}*>(gea_native))`
    routes.push({
      guard: routeTokenOf(node.source),
      value: renderedLeaf(ctx, checked.lift, renderedLeaf(ctx, checked.checked, native))
    })
  }
  const arms = routes.map(
    ({ guard, value }) => `if (${guard}) { static_cast<std::optional<${result}>*>(gea_out)->emplace(${value}); return true; }`
  )
  const accepts = routes.map(({ guard }) => `(${guard})`).join(' || ') || 'false'
  const adapterParameters = '(void* gea_out, const void* gea_type, const void* gea_policy, const void* gea_native)'
  const adapterBody = `${arms.join(' ')} return false;`
  const acceptedParameters = '(const void* gea_type, const void* gea_policy)'
  const acceptedBody = `return ${accepts};`
  return {
    adapter:
      unitFunctionName('gea_field_view_adapter', (name) => `bool ${name}${adapterParameters}`, adapterBody) ??
      `[&]${adapterParameters} -> bool { ${adapterBody} }`,
    accepted:
      unitFunctionName('gea_field_view_accepts', (name) => `bool ${name}${acceptedParameters}`, acceptedBody) ??
      `+[]${acceptedParameters} -> bool { ${acceptedBody} }`
  }
}
