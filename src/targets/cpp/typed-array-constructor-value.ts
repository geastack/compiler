import type { CallableAbi, Representation, TypedArrayElementDomain } from '../../representation/model.js'
import { typedArrayTagNames } from '../../representation/native-data-properties.js'
import { cppAbiParameterType, cppRecordFieldName, cppStringLiteral, cppTypeOf } from './types.js'

/**
 * The element domain of each standard typed-array constructor, by the
 * protocol its class object is carried under (`native-handle`). Mirrors the
 * semantic table that names these constructors (`semantics/host-protocols.ts`'s
 * `typedArrayConstructorDomains`), which a target cannot import.
 */
export const typedArrayConstructorProtocol = (element: TypedArrayElementDomain): string => `${typedArrayTagNames[element]}Constructor`

const typedArrayConstructorDomains: ReadonlyMap<string, TypedArrayElementDomain> = new Map(
  (Object.keys(typedArrayTagNames) as TypedArrayElementDomain[]).map((element) => [typedArrayConstructorProtocol(element), element])
)

// Each realm owns one function object per intrinsic. Adapting the same
// constructor to another signature preserves that object's identity and
// static members, even though its construct thunk is different.
export const typedArrayConstructorStateText = (element: TypedArrayElementDomain): string =>
  `gea::sharedConstructorStaticState(${cppStringLiteral('intrinsic:' + typedArrayConstructorProtocol(element))})`

export type TypedArray = Extract<Representation, { readonly kind: 'typed-array' }>

/** The instance a standard typed-array constructor's class object builds, or `null` for any other handle. */
export const typedArrayConstructedBy = (representation: Representation): TypedArray | null => {
  if (representation.kind !== 'native-handle' || representation.native !== null || representation.version !== 1) return null
  const element = typedArrayConstructorDomains.get(representation.protocol)
  return element === undefined ? null : { kind: 'typed-array', element, buffer: 'array-buffer', ownership: 'shared-refcount' }
}

/**
 * A standard typed-array constructor read as a value (`const Kind = Float32Array`).
 *
 * Its carrier is the protocol's own handle type, one per constructor, so the
 * handle needs no state: the type IS which constructor it is. Building one
 * happens only through a construct slot it is stored into
 * (`typedArrayConstructorAdapterText`).
 */
export const typedArrayConstructorValueText = (representation: Representation): string | null =>
  typedArrayConstructedBy(representation) === null ? null : `${cppTypeOf(representation)}(0)`

const isNumber = (carrier: Representation): boolean =>
  carrier.kind === 'scalar' &&
  (carrier.domain === 'number' || carrier.domain === 'int32' || carrier.domain === 'uint32' || carrier.domain === 'float64')

/**
 * ECMA-262 23.2.5.1 for one argument carrier, as an expression over `source`
 * building `target`, or `null` for a carrier whose overload this cannot
 * decide statically. `window` is the buffer overload's byte offset and
 * length texts over the block it views, already reduced to indices.
 */
const constructFromText = (target: string, carrier: Representation, source: string, window: (block: string) => string): string | null => {
  if (isNumber(carrier)) return `gea::makeRef<${target}>(gea::detail::typedArrayLengthIndex(gea::detail::toIntegerOrInfinity(${source})))`
  if (carrier.kind === 'array-object' && carrier.ownership === 'shared-refcount' && isNumber(carrier.element))
    return `gea::makeRef<${target}>(${target}::fromValues(${source}))`
  if (carrier.kind === 'typed-array' && carrier.ownership === 'shared-refcount')
    return (
      `[&]() { const auto& gea_typed_input = ${source}; auto gea_typed_result = gea::makeRef<${target}>(static_cast<std::size_t>(gea_typed_input->length())); ` +
      `gea_typed_result->setFrom(*gea_typed_input, 0.0); return gea_typed_result; }()`
    )
  // `ArrayLike<number>`: a record of a numeric `length` and a numeric index
  // sidecar (23.2.5.1.5 `InitializeTypedArrayFromArrayLike`). Each index below
  // the length is read through the sidecar; an absent one is `undefined`,
  // whose ToNumber is NaN, written through the element's own rule. A record
  // without that layout does not spell these members and fails to build.
  if (carrier.kind === 'native-record-ref' && carrier.ownership === 'shared-refcount' && carrier.recursive === undefined)
    return (
      `[&]() { const auto& gea_typed_input = ${source}; ` +
      `auto gea_typed_result = gea::makeRef<${target}>(gea::detail::typedArrayLengthIndex(gea::detail::toIntegerOrInfinity(gea_typed_input->${cppRecordFieldName('length')}))); ` +
      `for (std::size_t gea_index = 0; gea_index < gea_typed_result->length(); ++gea_index) { const double gea_key = static_cast<double>(gea_index); ` +
      `gea_typed_result->setElementAtIndex(static_cast<long long>(gea_index), gea_typed_input->gea_dynamic.has(gea_key) ? ` +
      `static_cast<double>(gea_typed_input->gea_dynamic.read(gea_key)) : std::numeric_limits<double>::quiet_NaN()); } ` +
      `return gea_typed_result; }()`
    )
  if (carrier.kind === 'array-buffer' || carrier.kind === 'shared-array-buffer')
    return `gea::makeRef<${target}>(${target}::${carrier.kind === 'shared-array-buffer' ? 'fromSharedBuffer' : 'fromBuffer'}(${source}, ${window(source)}))`
  if (carrier.kind === 'tagged-union' && carrier.arms.length > 0) {
    const arms: string[] = []
    for (const [index, arm] of carrier.arms.entries()) {
      const body = constructFromText(target, arm.value, `gea_typed_source.get<${index}>()`, window)
      if (body === null) return null
      arms.push(index === carrier.arms.length - 1 ? `return ${body};` : `if (gea_typed_source.is<${index}>()) return ${body};`)
    }
    // The buffer overload itself is often a sum. Evaluate the argument
    // outside this scope so a nested arm cannot initialize its own alias.
    return `[&](const ${cppTypeOf(carrier)}& gea_typed_source) -> gea::Ref<${target}> { ${arms.join(' ')} }(${source})`
  }
  return null
}

/** An optional numeric index argument of the buffer overload, as ToIndex reads it: absent is `absent`. */
const indexText = (carrier: Representation | undefined, name: string, absent: string): string | null => {
  if (carrier === undefined) return absent
  if (isNumber(carrier)) return `gea::detail::typedArrayLengthIndex(gea::detail::toIntegerOrInfinity(${name}))`
  if (carrier.kind === 'optional' && isNumber(carrier.payload))
    return `(${name}.has_value() ? gea::detail::typedArrayLengthIndex(gea::detail::toIntegerOrInfinity(*${name})) : ${absent})`
  if (carrier.kind === 'undefined') return absent
  return null
}

/**
 * The construct entry of a standard typed-array constructor over a
 * construct-signature slot's own convention, as the expression its body
 * returns, or `null` when the slot's first parameter names a carrier whose
 * overload (ECMA-262 23.2.5.1) this cannot decide: a number is a length, a
 * numeric Array or typed array is copied, a buffer is viewed through the
 * optional offset and length that follow it, and a union picks per arm at
 * run time. The result is the constructor's own instance; the caller
 * converts it into the slot's result (`emit-narrowing.ts`).
 */
export const typedArrayConstructionText = (built: TypedArray, abi: CallableAbi): string | null => {
  if (abi.receiver !== null || abi.restFrom !== null || abi.result.kind === 'void' || abi.parameters.length > 3) return null
  const pointee = cppTypeOf({ ...built, ownership: 'owned' })
  const [first, offset, length] = abi.parameters
  if (first === undefined) return `gea::makeRef<${pointee}>()`
  const offsetText = indexText(offset?.value, 'gea_argument_1', '0')
  if (offsetText === null) return null
  // Absent length is the rest of the block past the offset, in elements.
  const lengthOf = (block: string): string | null =>
    indexText(length?.value, 'gea_argument_2', `((${block})->size() - ${offsetText}) / sizeof(${pointee}::value_type)`)
  if (lengthOf('gea_probe') === null) return null
  return constructFromText(pointee, first.value, 'gea_argument_0', (block) => `${offsetText}, ${lengthOf(block) ?? ''}`)
}

/** The formals of a construct entry over `abi`, named the way `typedArrayConstructionText` reads them. */
export const typedArrayConstructFormals = (abi: CallableAbi): readonly string[] =>
  abi.parameters.map((parameter, index) => `${cppAbiParameterType(parameter)} gea_argument_${index}`)
