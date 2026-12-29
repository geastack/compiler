import { flatteningOf, flatStores } from './array-flattening.js'
import type { ConversionNode } from '../conversion/algebra.js'
import type { ConversionCensus } from '../conversion/nodes.js'
import { recipeIsMaterializableWithoutPriorSourceGuard } from '../conversion/recipe-closure.js'
import { structuralConversionKey } from '../conversion/structural-plan.js'
import type { DeclarationId, IrValueId, StructuralTypeId } from '../identity/ids.js'
import { abiOfCallee } from '../projection/callee.js'
import type { ClassLayout } from '../projection/classes.js'
import { declaredRecordFieldOf, nativeBaseFieldOf, recordFieldsOfShape } from '../projection/fields.js'
import { canonicalIndexLiteral } from '../representation/array-index.js'
import { isNativeCallableCarrier } from '../representation/callable-object.js'
import type { RepresentationDeriver } from '../representation/derive.js'
import { storedCarrier } from '../representation/primitives.js'
import { typedArrayTagNames } from '../representation/native-data-properties.js'
import { isNativeError } from '../representation/prototype-domains.js'
import { hostReceiverProtocolOf } from '../representation/host-templates.js'
import { isCanonicalNumberPropertyKeyText, representationKey, type RecordField, type Representation } from '../representation/model.js'
import { fillHostTemplate, hostMemberOf, type HostSpellings } from '../targets/cpp/host/host-members.js'
import { allOperationsOf, type CallOperation, type IrBody, type IrOperand, type IrOperation } from './model.js'
import { operandsOfIrOperation } from './queries.js'
import { indexedRecordViewOf } from './certify/carrier-keys.js'
import { nativePrototypeCallClaimsOf } from './native-prototype-calls.js'
import { flatMapFlatteningOf } from './flat-map-flattening.js'
import type { HostMethodAlias } from './host-method-aliases.js'
import type { OperationConversionInput } from './operation-conversions.js'

const dynamic: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
const number: Representation = { kind: 'scalar', domain: 'number' }
const string: Representation = { kind: 'string' }
const undefinedValue: Representation = { kind: 'undefined' }

/** A host row is authenticated by the producer of the callee, never its C++ spelling. */
export const hostTemplateMemberOf = (
  operation: CallOperation,
  definitionOf: (value: IrValueId) => IrOperation | null,
  aliases?: ReadonlyMap<DeclarationId, HostMethodAlias>
): { readonly protocol: string; readonly member: string } | null => {
  if (operation.hostTemplate === 'object-assign') return { protocol: 'ObjectConstructor', member: 'assign' }
  const read = definitionOf(operation.callee.value)
  if (read?.kind === 'binding-read') return aliases?.get(read.declaration) ?? null
  if (read?.kind !== 'get') return null
  const protocol = read.hostMethod?.protocol ?? hostReceiverProtocolOf(read.receiver.representation)?.protocol ?? null
  const key = definitionOf(read.key.value)
  const member = read.hostMethod?.member ?? (key?.kind === 'constant' && key.literal === 'string' ? key.text : null)
  return protocol === null || member === null ? null : { protocol, member }
}

/** A public element carrier does not describe an original data descriptor.
 * Until its snapshot reader is selected, the exact installed live array
 * provenance must stop this template before it can sample target storage.
 */
export const nativeArrayDescriptorSnapshotRequired = (
  operation: CallOperation,
  definitionOf: (value: IrValueId) => IrOperation | null,
  liveValues: ReadonlySet<IrValueId> | undefined,
  aliases?: ReadonlyMap<DeclarationId, HostMethodAlias>
): boolean => {
  const source = operation.arguments[0]
  const carriesArray = (value: Representation): boolean =>
    value.kind === 'array-object' ||
    (value.kind === 'optional' && carriesArray(value.payload)) ||
    (value.kind === 'tagged-union' && value.arms.some((arm) => carriesArray(arm.value)))
  if (source === undefined || !carriesArray(source.representation) || liveValues?.has(source.value) !== true) return false
  const host = hostTemplateMemberOf(operation, definitionOf, aliases)
  return host?.protocol === 'ObjectConstructor' && host.member === 'getOwnPropertyDescriptor'
}

const leavesOf = (value: Representation): readonly Representation[] =>
  value.kind === 'optional'
    ? leavesOf(value.payload)
    : value.kind === 'tagged-union'
      ? value.arms.flatMap((arm) => leavesOf(arm.value))
      : [value]

/** A named host getter on a union arm needs a known native result before it can join the Get result. */
export const hostUnionGetterOf = (
  hosts: Pick<HostSpellings, 'members'>,
  receiver: Representation,
  member: string,
  published: Representation
): { readonly protocol: string; readonly emit: string; readonly result: Representation } | null => {
  const protocol = hostReceiverProtocolOf(receiver)?.protocol
  if (protocol === undefined) return null
  const row = hostMemberOf(hosts.members, protocol, member)
  if (row?.kind !== 'property' || row.emit === null || row.sidecar || fillHostTemplate(row.emit, 'receiver', []) === null) return null
  const matchingNativeRecords =
    row.unionResultBacking === undefined
      ? []
      : leavesOf(published).filter((leaf) => leaf.kind === 'native-record-ref' && leaf.native === row.unionResultBacking)
  const declared = row.unionResultRepresentation
  const nativeArrayElement = declared?.kind === 'array-object' && declared.element.kind === 'native-handle' ? declared.element.native : null
  const matchingNativeArrays = nativeArrayElement
    ? leavesOf(published).filter(
        (leaf) =>
          leaf.kind === 'array-object' &&
          leaf.extension === null &&
          leaf.ownership === 'shared-refcount' &&
          leaf.element.kind === 'native-record-ref' &&
          leaf.element.ownership === 'owned' &&
          leaf.element.native === nativeArrayElement
      )
    : []
  const result =
    row.resultRepresentation ??
    (matchingNativeRecords.length === 1 ? matchingNativeRecords[0] : matchingNativeArrays.length === 1 ? matchingNativeArrays[0] : declared)
  if (
    result?.kind !== 'native-handle' &&
    result?.kind !== 'native-record-ref' &&
    result?.kind !== 'array-object' &&
    result?.kind !== 'scalar' &&
    result?.kind !== 'string' &&
    result?.kind !== 'null' &&
    result?.kind !== 'optional'
  )
    return null
  const includes = (carrier: Representation, required: Representation, key = representationKey(required)): boolean =>
    representationKey(carrier) === key ||
    (carrier.kind === 'optional' && (carrier.absence === required.kind || includes(carrier.payload, required, key))) ||
    (carrier.kind === 'tagged-union' && carrier.arms.some((arm) => includes(arm.value, required, key)))
  if (
    !includes(published, result) &&
    !(result.kind === 'optional' && includes(published, result.payload) && includes(published, { kind: result.absence }))
  )
    return null
  return { protocol, emit: row.emit, result }
}

export const hostUnionGettersOf = (hosts: Pick<HostSpellings, 'members'>, operation: import('./model.js').GetOperation, member: string) => {
  let receiver = operation.receiver.representation
  // The target checks each outer nullish layer at Get time and then
  // dispatches the same tagged payload as a directly held union.
  while (receiver.kind === 'optional') receiver = receiver.payload
  if (receiver.kind !== 'tagged-union' || operation.normalResult === 'undefined') return []
  return leavesOf(receiver).flatMap((leaf) => {
    const getter = hostUnionGetterOf(hosts, leaf, member, operation.result.representation)
    return getter === null ? [] : [getter]
  })
}

/** Reuse the same provider result and conversion authority for each sealed key. */
export const hostComputedCallbackGettersOf = (hosts: Pick<HostSpellings, 'members'>, operation: import('./model.js').GetOperation) => {
  const keys = operation.provenKeyTexts
  const proof = operation.nativeCallbackComputedKeys
  if (!keys?.length || !proof?.length) return null
  const kinds = new Map(proof.map(({ key, kind }) => [key, kind]))
  const receiver = operation.receiver.representation
  const protocol = hostReceiverProtocolOf(receiver)?.protocol
  if (!protocol || (operation.key.representation.kind !== 'string' && operation.key.representation.kind !== 'dynamic')) return null
  const result = operation.result.representation
  const containsUndefined = (carrier: Representation): boolean =>
    carrier.kind === 'undefined' ||
    (carrier.kind === 'optional' && carrier.absence === 'undefined') ||
    (carrier.kind === 'tagged-union' && carrier.arms.some((arm) => containsUndefined(arm.value)))
  const arms: { readonly key: string; readonly protocol: string; readonly result: Representation; readonly emit: string | null }[] = []
  for (const key of keys) {
    const kind = kinds.get(key)
    if (kind === undefined) return null
    if (kind === 'absent') {
      if (!containsUndefined(result)) return null
      arms.push({ key, protocol, result: undefinedValue, emit: null })
    } else {
      const getter = hostUnionGetterOf(hosts, receiver, key, result)
      if (
        getter === null ||
        (kind === 'array' ? getter.result.kind !== 'array-object' : getter.result.kind !== 'string' && getter.result.kind !== 'scalar')
      )
        return null
      arms.push({ key, ...getter })
    }
  }
  return arms
}

const knownFieldsOf = (deriver: RepresentationDeriver, value: Representation): readonly RecordField[] | null =>
  value.kind === 'record' || value.kind === 'record-with-index'
    ? value.fields
    : value.kind === 'class-ref' || (value.kind === 'native-record-ref' && value.native === null)
      ? recordFieldsOfShape(deriver, value.shapeId)
      : null

const entryValueOf = (deriver: RepresentationDeriver, value: Representation): Representation | null => {
  if (value.kind === 'array-object' && value.element.kind === 'string' && value.ownership === 'shared-refcount') return value.element
  const fields = knownFieldsOf(deriver, value)
  const [first, second] = fields ?? []
  return fields?.length === 2 && first?.key === '0' && first.value.kind === 'string' && second?.key === '1' ? second.value : null
}

const descriptorValueOf = (deriver: RepresentationDeriver, result: Representation | undefined): Representation | null => {
  const payload = result?.kind === 'optional' ? result.payload : result
  return payload === undefined ? null : (knownFieldsOf(deriver, payload)?.find((field) => field.key === 'value')?.value ?? null)
}

/**
 * The `kValue` each `gea::runtime::array::from*` helper hands `Array.from`'s
 * mapper (ECMA-262 23.1.2.1), or `null` where the mapper is passed unadapted.
 *
 * `fromLength` reads no element: it hands `Undefined{}` for every k, which is
 * step 7.e.i's `Get(arrayLike, Pk)` only while the array-like holds none. The
 * carrier cannot say so -- `ArrayLike<T>`'s index signature gives even
 * `{ length: 8 }` an index table -- so the fresh literal proves it.
 */
const arrayFromElementOf = (
  call: CallOperation,
  definitionOf: (value: IrValueId) => IrOperation | null,
  body: IrBody | undefined
): Representation | null => {
  const source = call.arguments[0]
  if (source === undefined) return null
  const carrier = source.representation
  if (carrier.kind === 'array-object' || carrier.kind === 'iterator') return carrier.element
  if (carrier.kind === 'typed-array') return number
  if (carrier.kind === 'string') return string
  if (carrier.kind === 'keyed-collection' && carrier.family === 'set') return carrier.key
  return body && arrayLikeIndexPlanOf(call, definitionOf, body) === 'length-only' ? undefinedValue : null
}

export const arrayLikeInputOf = (
  call: CallOperation,
  definitionOf: (value: IrValueId) => IrOperation | null,
  body: IrBody
): CallOperation['arrayLikeInput'] => (call.hostTemplate === 'array-from' ? arrayLikeIndexPlanOf(call, definitionOf, body) : undefined)

// Only a candidate fresh allocation needs use evidence. Build it once for
// that immutable body, including terminator uses. Repeated Array.from,
// Promise.race and flat calls must not each rescan the entire function.
type UseSite = { op: IrOperation; operand: IrOperand; block: number; index: number }
const allocationBlocks = new WeakMap<IrBody, Map<IrValueId, number>>()
const allocationUses = new WeakMap<IrBody, Map<IrValueId, UseSite[]>>()
function usesIn(body: IrBody, id: IrValueId): readonly UseSite[] {
  let index = allocationUses.get(body)
  if (!index) {
    index = new Map()
    const recordBlocks = new Map<IrValueId, number>()
    allocationBlocks.set(body, recordBlocks)
    let block = 0
    for (const node of body.blocks.values()) {
      for (const [position, op] of allOperationsOf(node).entries()) {
        if (op.kind === 'allocate-record') recordBlocks.set(op.result.id, block)
        for (const operand of operandsOfIrOperation(op)) {
          const uses = index.get(operand.value)
          const site = { op, operand, block, index: position }
          if (uses) uses.push(site)
          else index.set(operand.value, [site])
        }
      }
      block++
    }
    allocationUses.set(body, index)
  }
  return index.get(id) ?? []
}

/** Prove the one fresh ArrayLike argument has a fixed, complete set of own
 * indices. Literal definitions can be siblings on the same allocation, so
 * searching only the last receiver chain would lose earlier numeric writes.
 * No object alias may escape before the mapper reads it. */
const arrayLikeIndexPlanOf = (
  call: CallOperation,
  definitionOf: (value: IrValueId) => IrOperation | null,
  body: IrBody
): CallOperation['arrayLikeInput'] => {
  const source = call.arguments[0]
  if (!source || call.argumentsAreSpread || call.arguments.length > 2) return undefined
  const carrier = source.representation
  if (carrier.kind !== 'record' && carrier.kind !== 'record-with-index' && carrier.kind !== 'native-record-ref') return undefined
  const final = definitionOf(source.value)
  if (final?.kind !== 'define-own-property') return undefined
  const root = final.receiver.value
  const allocation = definitionOf(root)
  if (
    allocation?.kind !== 'allocate-record' ||
    allocation.fields.length ||
    !allocation.ordinaryObjectPrototype ||
    allocation.accessorImplementations?.length
  )
    return undefined
  const indexes = new Set<number>()
  const definitions = new Set<IrValueId>()
  let length: number | undefined
  let hasLength = false
  const consumers = usesIn(body, source.value)
  const consumer = consumers[0]
  if (
    !consumer ||
    consumers.length !== 1 ||
    consumer.op.kind !== 'call' ||
    consumer.op.lineage !== call.lineage ||
    consumer.op.callee.value !== call.callee.value ||
    consumer.operand !== consumer.op.arguments[0]
  )
    return undefined
  if (allocationBlocks.get(body)?.get(root) !== consumer.block) return undefined
  const rootUses = usesIn(body, root)
  for (const { op, operand, index, block } of rootUses) {
    if (
      block !== consumer.block ||
      index >= consumer.index ||
      op.kind !== 'define-own-property' ||
      operand !== op.receiver ||
      !op.result ||
      !op.attributes.enumerable ||
      !op.attributes.writable ||
      !op.attributes.configurable
    )
      return undefined
    definitions.add(op.result.id)
    const key = definitionOf(op.key.value)
    if (key?.kind !== 'constant' || key.literal !== 'string') return undefined
    if (key.text === 'length') {
      if (hasLength) return undefined
      hasLength = true
      const value = definitionOf(op.value.value)
      if (value?.kind === 'constant' && value.literal === 'number') length = Number(value.text)
    } else if (isCanonicalNumberPropertyKeyText(key.text)) {
      const index = canonicalIndexLiteral(key.text)
      if (index === null || indexes.has(Number(index))) return undefined
      indexes.add(Number(index))
    }
  }
  if (!hasLength || !definitions.has(source.value)) return undefined
  for (const id of definitions) if (id !== source.value && usesIn(body, id).length) return undefined
  if (!indexes.size) return 'length-only'
  return indexes.size === length && [...indexes].every((index) => index < length) ? length : undefined
}

// An array of fresh empty arrays produces no values at positive depth.
// The receiver, each child, and any layout conversions must be unaliased.
export const flatEmptyChildren = (
  call: CallOperation,
  definitionOf: (value: IrValueId) => IrOperation | null,
  body: IrBody | undefined
): boolean => {
  if (
    !body ||
    call.result?.representation.kind !== 'array-object' ||
    call.argumentsAreSpread ||
    call.arguments.length > 1 ||
    (call.arguments[0] && call.arguments[0].representation.kind !== 'undefined')
  )
    return false
  const read = definitionOf(call.callee.value)
  if (
    read?.kind !== 'get' ||
    read.receiver.representation.kind !== 'array-object' ||
    read.receiver.representation.element.kind !== 'array-object'
  )
    return false
  const key = definitionOf(read.key.value)
  if (key?.kind !== 'constant' || key.literal !== 'string' || key.text !== 'flat') return false
  const outer = definitionOf(read.receiver.value)
  if (outer?.kind !== 'allocate-array-object' || !outer.elements.length) return false
  const ids = new Set<IrValueId>([read.receiver.value])
  for (const slot of outer.elements) {
    if (slot.kind !== 'element') return false
    let value = slot.value.value
    while (!ids.has(value)) {
      ids.add(value)
      const op = definitionOf(value)
      if (op?.kind === 'allocate-array-object' && op.elements.length === 0) break
      if (op?.kind !== 'convert' || op.source.representation.kind !== 'array-object') return false
      value = op.source.value
    }
    if (definitionOf(value)?.kind !== 'allocate-array-object' || value === read.receiver.value) return false
  }
  for (const id of ids)
    for (const { op } of usesIn(body, id)) {
      if (
        op === outer ||
        op === read ||
        (op.kind === 'convert' && ids.has(op.result.id)) ||
        (op.kind === 'call' && op.lineage === call.lineage && op.callee.value === call.callee.value)
      )
        continue
      return false
    }
  return true
}

export const emptyPromiseInput = (
  call: CallOperation,
  definitionOf: (value: IrValueId) => IrOperation | null,
  body: IrBody | undefined
): boolean => {
  const arg = call.arguments[0]
  if (!body || call.result?.representation.kind !== 'promise' || call.arguments.length !== 1 || call.argumentsAreSpread || !arg)
    return false
  const allocation = definitionOf(arg.value)
  if (allocation?.kind !== 'allocate-array-object' || allocation.elements.length !== 0) return false
  const uses = usesIn(body, arg.value)
  const op = uses[0]?.op
  return uses.length === 1 && op?.kind === 'call' && op.lineage === call.lineage && op.callee.value === call.callee.value
}

const typedArrayConstructors = new Set(Object.values(typedArrayTagNames).map((tag) => tag + 'Constructor'))

/** A mapped typed array can read absent elements only on the fresh, index-free literal proved above. */
export const typedArrayFromLengthOnly = (
  operation: CallOperation,
  definitionOf: (value: IrValueId) => IrOperation | null,
  body: IrBody | undefined,
  aliases?: ReadonlyMap<DeclarationId, HostMethodAlias>
): boolean => {
  if (operation.result?.representation.kind !== 'typed-array' || operation.arguments.length !== 2 || operation.argumentsAreSpread)
    return false
  const kind = operation.arguments[0]?.representation.kind
  if (kind !== 'record' && kind !== 'record-with-index' && kind !== 'native-record-ref') return false
  const host = hostTemplateMemberOf(operation, definitionOf, aliases)
  return (
    host?.member === 'from' &&
    typedArrayConstructors.has(host.protocol) &&
    arrayFromElementOf(operation, definitionOf, body) === undefinedValue
  )
}

/**
 * The native slice of an Array arm returns a fresh plain array of its own
 * element type. An extension sidecar on the receiver stays there. Each arm
 * must enter the published result as a whole, including when a type
 * assertion selected a single array type for a union receiver.
 */
export const unionSliceResultOf = (carrier: Representation): Representation =>
  carrier.kind === 'array-object'
    ? { kind: 'array-object', element: carrier.element, ownership: 'shared-refcount', extension: null }
    : carrier

/** Internal template stores and callback arguments, independent of the ambient callable ABI. */
export const hostTemplateConversionInputsOf = (
  operation: CallOperation,
  definitionOf: (value: IrValueId) => IrOperation | null,
  deriver: RepresentationDeriver,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  hosts?: Pick<HostSpellings, 'members'>,
  aliases?: ReadonlyMap<DeclarationId, HostMethodAlias>,
  body?: IrBody
): readonly OperationConversionInput[] => {
  if (operation.nativeArrayDescriptorSnapshot || operation.nativeArrayDescriptorReinstallation) return []
  const inputs = new Map<string, OperationConversionInput>()
  const add = (role: OperationConversionInput['role'], source: Representation, target: Representation): void => {
    if (representationKey(source) === representationKey(target)) return
    inputs.set(`${role}:${structuralConversionKey(source, target)}`, { role, source, target })
  }
  const result = operation.result?.representation
  for (const claim of nativePrototypeCallClaimsOf(operation, definitionOf, classes, deriver) ?? []) {
    const carrier = claim.carrier
    const member = claim.member
    if (member === 'slice' && result && result.kind !== 'void') {
      const read = definitionOf(operation.callee.value)
      const receiver = read?.kind === 'get' ? read.receiver.representation : null
      const source = receiver?.kind === 'optional' ? receiver.payload : receiver
      if (source?.kind === 'tagged-union') add('prototype-result', unionSliceResultOf(carrier), result)
    }
    if (carrier.kind === 'array-object') {
      const element = carrier.element
      if (member === 'push' || member === 'unshift') {
        const packed = operation.arguments[0]?.representation
        if (packed?.kind === 'array-object') add('prototype-argument', packed.element, element)
      }
      if (member === 'concat' && element.kind === 'tagged-union') {
        const packed = operation.arguments[0]?.representation
        if (
          packed?.kind === 'array-object' &&
          packed.element.kind === 'tagged-union' &&
          representationKey(packed.element) !== representationKey(element)
        ) {
          const held = new Set(element.arms.map(({ value }) => representationKey(value)))
          for (const { value } of packed.element.arms) if (held.has(representationKey(value))) add('prototype-argument', value, element)
        }
      }
      if (['map', 'filter', 'forEach', 'find', 'findIndex', 'findLast', 'findLastIndex', 'some', 'every', 'flatMap'].includes(member)) {
        const callback = operation.arguments[0]?.representation
        if (callback?.kind === 'function-value-dispatch' && callback.abi.receiver === null && callback.abi.parameters[0])
          add('prototype-callback', element, callback.abi.parameters[0].value)
        // `map` mints its result, so each callback result enters the call's
        // element as it is stored. A closure narrowed past the checker's `U`
        // returns a carrier the published element does not hold.
        if (
          member === 'map' &&
          result?.kind === 'array-object' &&
          callback?.kind === 'function-value-dispatch' &&
          callback.abi.receiver === null
        )
          add('prototype-result', storedCarrier(callback.abi.result), result.element)
        // `flatMap` mints its result too, flattening each callback result
        // into it. A flattened value the runtime template cannot store
        // as-is -- an element of one of two arrays of different fresh
        // records beside a declared `flatMap<Route>` -- enters the element
        // through this call's own conversion (`flat-map-flattening.ts`).
        const flattener = callback?.kind === 'optional' && callback.payload.kind === 'function-value-dispatch' ? callback.payload : callback
        if (
          member === 'flatMap' &&
          result?.kind === 'array-object' &&
          flattener?.kind === 'function-value-dispatch' &&
          flattener.abi.receiver === null
        )
          for (const value of flatMapFlatteningOf(flattener.abi.result, result)?.converted ?? [])
            add('prototype-result', value, result.element)
      }
      // `reduce(cb, initialValue)` threads ONE accumulator through the seed,
      // every callback argument 0 and every callback answer (23.1.3.24), so
      // the seed enters the callback's own accumulator carrier -- the checker's
      // `T`-overload with `T = any` (an `any[]` receiver) gives a `{}` seed an
      // `any` accumulator, and the runtime reducer has one accumulator type.
      if ((member === 'reduce' || member === 'reduceRight') && operation.arguments.length === 2) {
        const callback = operation.arguments[0]?.representation
        const seed = operation.arguments[1]?.representation
        const accumulator =
          callback?.kind === 'function-value-dispatch' && callback.abi.receiver === null ? callback.abi.parameters[0] : null
        if (seed && accumulator) add('prototype-argument', seed, accumulator.value)
      }
      // SortCompare hands the comparator two elements; the emitter converts
      // each into its parameter's carrier (`sortText`), so both pairs are
      // this call's own certified conversions.
      if (member === 'sort' || member === 'toSorted') {
        const comparator = operation.arguments[0]?.representation
        if (comparator?.kind === 'function-value-dispatch' && comparator.abi.receiver === null)
          for (const parameter of comparator.abi.parameters.slice(0, 2)) add('prototype-callback', element, parameter.value)
      }
      // A reducer with an initial value threads ONE accumulator carrier -- the
      // call's result, `reduce<U>`'s `U` -- through the runtime template
      // (`reduceText`): the initial value enters it, it enters the callback's
      // first parameter, the element its second, and the callback's result
      // re-enters it.
      if ((member === 'reduce' || member === 'reduceRight') && operation.arguments.length === 2) {
        const callback = operation.arguments[0]?.representation
        const initial = operation.arguments[1]!.representation
        const dispatch = callback?.kind === 'function-value-dispatch' && callback.abi.receiver === null ? callback : null
        const accumulator = result ?? dispatch?.abi.parameters[0]?.value ?? initial
        add('prototype-argument', initial, accumulator)
        if (dispatch && dispatch.abi.result.kind !== 'void') {
          const [previous, current] = dispatch.abi.parameters
          if (previous) add('prototype-callback', accumulator, previous.value)
          if (current) add('prototype-callback', element, current.value)
          add('prototype-result', dispatch.abi.result, accumulator)
        }
      }
      if (result && ['find', 'findLast', 'at', 'pop', 'shift'].includes(member))
        add('prototype-result', { kind: 'optional', payload: element, absence: 'undefined' }, result)
      if (member === 'filter' && result?.kind === 'array-object') add('prototype-result', element, result.element)
      if (member === 'flat' && result?.kind === 'array-object') {
        const depth = operation.arguments[0] && definitionOf(operation.arguments[0].value)
        const plan = flatteningOf(operation, element, deriver, depth?.kind === 'constant' ? depth.text : undefined)
        if (plan) for (const stored of flatStores(plan)) add('prototype-result', stored, result.element)
      }
      if (
        member === 'flat' &&
        element.kind === 'record' &&
        deriver.isTupleShape(element.shapeId as StructuralTypeId) &&
        result?.kind === 'array-object'
      )
        for (const field of element.fields) add('prototype-result', field.value, result.element)
      if (member === 'includes') {
        const search = operation.arguments[0]?.representation
        if (search && element.kind === 'tagged-union') {
          const arms = new Set(element.arms.map((arm) => representationKey(arm.value)))
          const searches = search.kind === 'tagged-union' ? search.arms.map((arm) => arm.value) : [search]
          if (searches.every((value) => arms.has(representationKey(value)))) add('prototype-argument', search, element)
        } else if (search?.kind === 'function-value-dispatch' && element.kind === 'function-value-dispatch')
          add('prototype-argument', search, element)
      }
      if (result?.kind === 'iterator') {
        if (member === 'keys') add('prototype-result', number, result.element)
        if (member === 'values') add('prototype-result', element, result.element)
        if (member === 'entries') {
          const yielded = result.element
          if (yielded.kind === 'array-object') {
            add('prototype-result', number, yielded.element)
            add('prototype-result', element, yielded.element)
          } else if (yielded.kind === 'record' && yielded.fields.length === 2) {
            const [first, second] = yielded.fields
            if (first?.key === '0' && second?.key === '1' && first.required && second.required) {
              add('prototype-result', number, first.value)
              add('prototype-result', element, second.value)
            }
          }
        }
      }
    }
    if (member === 'valueOf' && result && (carrier.kind === 'string' || carrier.kind === 'scalar')) {
      const read = definitionOf(operation.callee.value)
      const source = read?.kind === 'get' ? read.receiver.representation : null
      if (source?.kind === 'tagged-union') add('prototype-result', carrier, result)
    }
    if (carrier.kind === 'typed-array' && member !== 'slice' && result) {
      const read = definitionOf(operation.callee.value)
      const source = read?.kind === 'get' ? read.receiver.representation : null
      if (source?.kind === 'tagged-union')
        add('prototype-result', member === 'set' ? undefinedValue : member === 'toBase64' ? string : carrier, result)
    }
  }
  const host = hostTemplateMemberOf(operation, definitionOf, aliases)
  if (
    host?.member === 'from' &&
    (host.protocol === 'ArrayConstructor' || typedArrayFromLengthOnly(operation, definitionOf, body, aliases))
  ) {
    const callback = operation.arguments[1]?.representation
    const element = !callback
      ? null
      : host.protocol === 'ArrayConstructor'
        ? arrayFromElementOf(operation, definitionOf, body)
        : undefinedValue
    if (element && callback?.kind === 'function-value-dispatch' && callback.abi.receiver === null && callback.abi.parameters[0])
      add('prototype-callback', element, callback.abi.parameters[0].value)
  }
  if (host && hosts) {
    const row = hostMemberOf(hosts.members, host.protocol, host.member)
    if (row?.kind === 'method' && row.arity === 'pass-through') {
      const abi = abiOfCallee(operation.callee.representation)
      for (const [ordinal, argument] of operation.arguments.entries()) {
        if (argument.representation.kind !== 'dynamic') continue
        const parameter = abi?.parameters[ordinal]?.value
        const into = parameter?.kind === 'optional' ? parameter.payload : parameter
        if (into?.kind === 'scalar' || into?.kind === 'string') add('prototype-argument', argument.representation, into)
      }
    }
  }
  if (host === null || (host.protocol !== 'ObjectConstructor' && host.protocol !== 'Reflect' && host.protocol !== 'gea::ReflectNamespace'))
    return [...inputs.values()]
  const source = operation.arguments[0]?.representation
  if (source === undefined) return [...inputs.values()]
  const sources = leavesOf(source)
  if ((host.member === 'ownKeys' || host.member === 'getOwnPropertySymbols') && result?.kind === 'array-object') {
    if (host.member === 'ownKeys') add('prototype-result', string, result.element)
    add('prototype-result', { kind: 'symbol' }, result.element)
  }
  if (host.member === 'values' && result?.kind === 'array-object')
    for (const value of sources) {
      const fields = knownFieldsOf(deriver, value)
      if (fields) for (const field of fields) add('prototype-result', field.value, result.element)
    }
  if (host.member === 'entries' && result?.kind === 'array-object') {
    const target = entryValueOf(deriver, result.element)
    if (target)
      for (const value of sources) {
        if (value.kind === 'dynamic') add('prototype-result', dynamic, target)
        else if (value.kind === 'dictionary') {
          if (value.key !== 'symbol') add('prototype-result', value.value, target)
        } else if (value.kind === 'array-object') {
          add('prototype-result', value.element, target)
          add('prototype-result', dynamic, target)
        } else for (const field of knownFieldsOf(deriver, value) ?? []) add('prototype-result', field.value, target)
      }
  }
  if (host.member === 'assign' && operation.nativeOwnAssignment === undefined) {
    const target = source.kind === 'optional' ? source.payload : source
    for (const operand of operation.arguments.slice(1))
      for (const value of leavesOf(operand.representation)) {
        const fields = knownFieldsOf(deriver, value)
        if (target.kind === 'dictionary') {
          if (value.kind === 'dictionary') add('prototype-argument', value.value, target.value)
          else if (value.kind === 'dynamic' && target.key === 'string') add('prototype-argument', dynamic, target.value)
          else if (fields && target.key !== 'symbol')
            for (const field of fields)
              if (!nativeBaseFieldOf(deriver, value, field.key, classes)) add('prototype-argument', field.value, target.value)
        } else if (fields && !isNativeCallableCarrier(target.kind))
          for (const field of fields) {
            if (nativeBaseFieldOf(deriver, value, field.key, classes)) continue
            const into = target.kind === 'dynamic' ? dynamic : declaredRecordFieldOf(deriver, target, field.key, classes)?.value
            if (into) add('prototype-argument', field.value, into)
            else if ('ownership' in target && target.ownership === 'shared-refcount') add('prototype-argument', field.value, dynamic)
          }
      }
  }
  if (host.member === 'fromEntries' && result?.kind === 'dictionary') {
    const pair = source.kind === 'array-object' || source.kind === 'iterator' ? source.element : null
    if (pair?.kind === 'array-object') add('prototype-result', pair.element, result.value)
    else if (pair) {
      const fields = knownFieldsOf(deriver, pair)
      const [first, second] = fields ?? []
      if (fields?.length === 2 && first?.key === '0' && second?.key === '1' && first.required && second.required)
        add('prototype-result', second.value, result.value)
    }
  }
  if (host.member === 'getOwnPropertyDescriptor') {
    const into = descriptorValueOf(deriver, result)
    const key = operation.arguments[1] && definitionOf(operation.arguments[1].value)
    const text = key?.kind === 'constant' && (key.literal === 'string' || key.literal === 'number') ? key.text : null
    if (into)
      for (const value of sources) {
        if (value.kind === 'array-object') {
          if (text === null || text === 'length') add('prototype-result', number, into)
          if (text === null || canonicalIndexLiteral(text) !== null) add('prototype-result', value.element, into)
          if (text === null || (text !== 'length' && canonicalIndexLiteral(text) === null))
            add('prototype-result', { kind: 'dynamic', reason: 'opt-in-fallback' }, into)
        } else {
          const fields = knownFieldsOf(deriver, value)
          if (fields && indexedRecordViewOf(deriver, value) === null) {
            if (text === null) {
              for (const field of fields) add('prototype-result', field.value, into)
              add('prototype-result', dynamic, into)
            } else {
              const field = fields.find((field) => field.key === text)
              add('prototype-result', field?.value ?? dynamic, into)
            }
          } else add('prototype-result', dynamic, into)
        }
      }
  }
  return [...inputs.values()]
}

export interface HostObjectWalkPlan {
  readonly member: string
  /** Only complete admitted callbacks are present. Omitted routes retain their static copy. */
  readonly routes: ReadonlyMap<string, ReadonlyMap<string, ConversionNode>>
}

export const hostObjectRouteKey = (source: Representation, destination: string): string => `${representationKey(source)}|${destination}`

/** The operands whose own properties a planned walk enumerates and reads: `values`/`entries`' receiver, `assign`'s sources. */
export const hostObjectWalkedSourcesOf = (operation: CallOperation): readonly IrOperand[] => {
  switch (operation.hostObjectWalkPlan?.member) {
    case 'values':
    case 'entries':
      return operation.arguments.slice(0, 1)
    case 'assign':
      return operation.arguments.slice(1)
    default:
      return []
  }
}

/** Optional own-key walks are selected before certification, including their entire callback frame. */
export const hostObjectWalkPlanOf = (
  operation: CallOperation,
  definitionOf: (value: IrValueId) => IrOperation | null,
  deriver: RepresentationDeriver,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  census: Pick<ConversionCensus, 'nodeFor' | 'nodeById'>,
  aliases?: ReadonlyMap<DeclarationId, HostMethodAlias>
): HostObjectWalkPlan | undefined => {
  if (
    operation.nativeOwnAssignment !== undefined ||
    operation.nativeArrayDescriptorSnapshot !== undefined ||
    operation.nativeArrayDescriptorReinstallation !== undefined
  )
    return undefined
  const host = hostTemplateMemberOf(operation, definitionOf, aliases)
  if (
    host === null ||
    host.protocol !== 'ObjectConstructor' ||
    !['values', 'entries', 'assign', 'getOwnPropertyDescriptor'].includes(host.member)
  )
    return undefined
  const routes = new Map<string, ReadonlyMap<string, ConversionNode>>()
  const admit = (source: Representation, destination: string, targets: readonly Representation[], from: Representation = dynamic): void => {
    const nodes = targets.map((target) => census.nodeFor(from, target))
    if (!nodes.every((node) => recipeIsMaterializableWithoutPriorSourceGuard(node, census.nodeById))) return
    routes.set(
      hostObjectRouteKey(source, destination),
      new Map(nodes.map((node) => [structuralConversionKey(node.source, node.target), node]))
    )
  }
  const result = operation.result?.representation
  const source = operation.arguments[0]?.representation
  if (source !== undefined && (host.member === 'values' || host.member === 'entries') && result?.kind === 'array-object') {
    const into = host.member === 'values' ? result.element : entryValueOf(deriver, result.element)
    if (into)
      for (const value of leavesOf(source))
        if (knownFieldsOf(deriver, value) !== null && 'ownership' in value && value.ownership === 'shared-refcount')
          admit(value, host.member, [into])
  }
  if (source !== undefined && host.member === 'assign') {
    const target = source.kind === 'optional' ? source.payload : source
    const shared = 'ownership' in target && target.ownership === 'shared-refcount'
    // The Object walk emits one store per physical field. A class can
    // own slots not present in the structural view used at the call site.
    // Seal the same field list as object-protocol's knownShapeFieldsOf.
    const fields =
      target.kind === 'class-ref'
        ? (classes.get(target.declaration)?.nativeStorage?.fields ?? knownFieldsOf(deriver, target))
        : knownFieldsOf(deriver, target)
    const boxed = target.kind === 'dynamic' || isNativeError(target)
    const targets =
      target.kind === 'dictionary'
        ? [target.value]
        : boxed
          ? []
          : shared && fields !== null
            ? [
                ...fields
                  .filter((field) => !field.key.startsWith('sym('))
                  .map((field) => declaredRecordFieldOf(deriver, target, field.key, classes)?.value ?? field.value),
                dynamic
              ]
            : null
    if (targets !== null)
      for (const operand of operation.arguments.slice(1))
        for (const value of leavesOf(operand.representation))
          if (knownFieldsOf(deriver, value) !== null && 'ownership' in value && value.ownership === 'shared-refcount')
            admit(value, boxed ? 'assign:dynamic' : `assign:${representationKey(target)}`, targets)
  }
  if (source !== undefined && host.member === 'getOwnPropertyDescriptor') {
    const into = descriptorValueOf(deriver, result)
    const key = operation.arguments[1] && definitionOf(operation.arguments[1].value)
    const text = key?.kind === 'constant' && (key.literal === 'string' || key.literal === 'number') ? key.text : null
    if (into)
      for (const value of leavesOf(source))
        if (value.kind === 'array-object' && (text === null || canonicalIndexLiteral(text) !== null))
          admit(value, 'array-undefined', [into], undefinedValue)
  }
  return { member: host.member, routes }
}

/** The operation and census reconstruct the routes independently of the published fact. */
export const hostObjectWalkPlanMatches = (
  operation: CallOperation,
  actual: HostObjectWalkPlan | undefined,
  definitionOf: (value: IrValueId) => IrOperation | null,
  deriver: RepresentationDeriver,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  census: Pick<ConversionCensus, 'nodeFor' | 'nodeById'>,
  aliases?: ReadonlyMap<DeclarationId, HostMethodAlias>
): boolean => {
  const expected = hostObjectWalkPlanOf(operation, definitionOf, deriver, classes, census, aliases)
  if (expected === undefined) return actual === undefined
  return (
    actual !== undefined &&
    actual.member === expected.member &&
    actual.routes.size === expected.routes.size &&
    [...expected.routes].every(([key, leaves]) => {
      const cited = actual.routes.get(key)
      return (
        cited !== undefined &&
        cited.size === leaves.size &&
        [...leaves].every(([pair, node]) => cited.get(pair) === node && census.nodeById(node.id) === node)
      )
    })
  )
}
