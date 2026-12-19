import type { FunctionId } from '../../identity/ids.js'
import { representationKey, type CallableAbi, type RecordAccessor, type Representation } from '../../representation/model.js'
import type { AllocatedAccessorImplementation } from '../../semantics/model/operations.js'
import { createCppEmitBlockedError } from './emit-context.js'
import { cppRecordAccessorEnvironmentName, cppRecordFieldName, cppStringLiteral, cppTypeOf } from './types.js'

/**
 * A record accessor each OBJECT backs in its own way (`RecordAccessor.implementers`).
 *
 * Shapes intern by type, so two object literals implementing one declared
 * data member -- one with `get active() { ... }`, another with its own getter
 * or with plain `active: true` -- allocate the same struct, and no single body
 * answers for both. The struct therefore carries, per such member, the entry
 * point of the implementer that allocated it (a plain function pointer with one
 * convention for every implementer), that implementer's environment, and, when
 * a data implementer exists, the storage a data property keeps its value in.
 * Every read and write goes through the struct's own static dispatcher, so the
 * convention is spelled once per struct and never at a call site.
 *
 * An implementer's body keeps its own ABI; the allocation adapts its thunk to
 * the slot's convention with a captureless lambda, and refuses by name when the
 * body's frame is not the member's value in and out -- a conversion there would
 * be a second, unpublished recipe.
 */
export const isPerObjectAccessor = (accessor: RecordAccessor): boolean => accessor.implementers !== undefined

const halfText = (half: 'getter' | 'setter'): string => (half === 'getter' ? 'get' : 'set')

const cppAccessorSlotName = (key: string, half: 'getter' | 'setter'): string => `gea_accslot_${halfText(half)}_${cppRecordFieldName(key)}`

const cppAccessorDataName = (key: string): string => `gea_accdata_${cppRecordFieldName(key)}`

const cppAccessorDispatchName = (key: string, half: 'getter' | 'setter'): string =>
  `gea_dispatch_${halfText(half)}_${cppRecordFieldName(key)}`

/** Whether some implementer writes: an accessor with a setter, or a data property. */
export const perObjectAccessorWritable = (accessor: RecordAccessor): boolean =>
  (accessor.implementers ?? []).some((implementer) => implementer.kind === 'data' || implementer.setter !== null)

const perObjectHasData = (accessor: RecordAccessor): boolean =>
  (accessor.implementers ?? []).some((implementer) => implementer.kind === 'data')

/** The storage a data implementer keeps its value in, which the collector must see like any field. */
export const perObjectAccessorDataMembers = (accessors: readonly RecordAccessor[]): readonly string[] =>
  accessors
    .filter((accessor) => isPerObjectAccessor(accessor) && perObjectHasData(accessor))
    .map((accessor) => cppAccessorDataName(accessor.key))

/**
 * The members and dispatchers one per-object accessor adds to its record's
 * struct. The receiver is the shared handle every record accessor body takes;
 * a site holding the record by value is refused (`perObjectReceiverText`).
 */
export const perObjectAccessorMemberLines = (structName: string, accessor: RecordAccessor): readonly string[] => {
  const value = cppTypeOf(accessor.value)
  const self = `const gea::Ref<${structName}>&`
  const getSlot = cppAccessorSlotName(accessor.key, 'getter')
  const setSlot = cppAccessorSlotName(accessor.key, 'setter')
  const data = cppAccessorDataName(accessor.key)
  const getEnvironment = cppRecordAccessorEnvironmentName(accessor.key, 'getter')
  const setEnvironment = cppRecordAccessorEnvironmentName(accessor.key, 'setter')
  const writable = perObjectAccessorWritable(accessor)
  const hasData = perObjectHasData(accessor)
  const lines = [`  ${value} (*${getSlot})(void*, ${self}) = nullptr;`, `  gea::PackedEnvironment ${getEnvironment};`]
  if (writable) lines.push(`  void (*${setSlot})(void*, ${self}, ${value}) = nullptr;`, `  gea::PackedEnvironment ${setEnvironment};`)
  if (hasData) lines.push(`  ${value} ${data}{};`)
  // A data implementer leaves the getter slot empty; every accessor
  // implementer fills it at allocation (`perObjectAccessorAllocationLines`),
  // so an empty slot with no data storage is an allocation that was refused.
  const read = hasData
    ? `if (gea_self->${getSlot} == nullptr) return gea_self->${data}; return gea_self->${getSlot}(gea_self->${getEnvironment}.pointer, gea_self);`
    : `return gea_self->${getSlot}(gea_self->${getEnvironment}.pointer, gea_self);`
  lines.push(`  [[maybe_unused]] static ${value} ${cppAccessorDispatchName(accessor.key, 'getter')}(${self} gea_self) { ${read} }`)
  if (writable) {
    // A getter-only implementer's [[Set]] fails, and in strict code that is a
    // TypeError (ECMA-262 10.1.9.2 OrdinarySetWithOwnDescriptor step 7, then
    // PutValue's strict throw).
    const store = hasData ? ` if (gea_self->${getSlot} == nullptr) { gea_self->${data} = std::move(gea_value); return; }` : ''
    lines.push(
      `  [[maybe_unused]] static void ${cppAccessorDispatchName(accessor.key, 'setter')}(${self} gea_self, ${value} gea_value) {` +
        ` if (gea_self->${setSlot} != nullptr) { gea_self->${setSlot}(gea_self->${setEnvironment}.pointer, gea_self, std::move(gea_value)); return; }` +
        `${store} gea::host::throwRuntimeError("TypeError", ${cppStringLiteral(`Cannot set property ${accessor.key} of #<Object> which has only a getter`)}); }`
    )
  }
  return lines
}

/** A read of a per-object accessor member: the struct's own dispatcher. */
export const perObjectAccessorReadText = (structName: string, accessor: RecordAccessor, receiverText: string): string =>
  `${structName}::${cppAccessorDispatchName(accessor.key, 'getter')}(${receiverText})`

/** A `[[Set]]` of a per-object accessor member, or `null` when no implementer writes (every write then fails). */
export const perObjectAccessorWriteText = (
  structName: string,
  accessor: RecordAccessor,
  receiverText: string,
  valueText: string
): string | null =>
  perObjectAccessorWritable(accessor)
    ? `${structName}::${cppAccessorDispatchName(accessor.key, 'setter')}(${receiverText}, ${valueText})`
    : null

/**
 * A data property DEFINED on a per-object accessor member (the literal's own
 * `active: true`): the object becomes its data implementer, whatever slot it
 * held before.
 */
export const perObjectAccessorDefineDataText = (accessor: RecordAccessor, receiverText: string, valueText: string): string => {
  if (!perObjectHasData(accessor)) {
    throw createCppEmitBlockedError(
      'property-access:record:per-object-accessor:data',
      `the per-object accessor "${accessor.key}" has no data implementer, so its record keeps no storage for a data property`
    )
  }
  const resetSetter = perObjectAccessorWritable(accessor)
    ? ` ${receiverText}->${cppAccessorSlotName(accessor.key, 'setter')} = nullptr;`
    : ''
  return (
    `${receiverText}->${cppAccessorSlotName(accessor.key, 'getter')} = nullptr;${resetSetter} ` +
    `${receiverText}->${cppAccessorDataName(accessor.key)} = ${valueText};`
  )
}

export interface PerObjectAllocationFacts {
  readonly abiOf: (body: FunctionId) => CallableAbi | null
  readonly thunkName: (body: FunctionId) => string
  /** The packed environment for a capturing body, or `null` for one that captures nothing. */
  readonly packedEnvironment: (body: FunctionId) => string | null
}

/**
 * What one allocation installs for a per-object accessor member: the entry
 * points (and environments) of the implementer it names, or nothing for a data
 * implementer, whose own definition fills the storage next.
 */
export const perObjectAccessorAllocationLines = (
  structName: string,
  accessor: RecordAccessor,
  receiverText: string,
  chosen: readonly AllocatedAccessorImplementation[] | undefined,
  facts: PerObjectAllocationFacts
): readonly string[] => {
  const choice = chosen?.find((entry) => entry.key === accessor.key)
  const implementer = choice === undefined ? undefined : accessor.implementers?.[choice.implementer]
  if (implementer === undefined) {
    throw createCppEmitBlockedError(
      'property-access:record:per-object-accessor:unnamed',
      `an allocation of a record whose member "${accessor.key}" each object backs in its own way names no implementer for it; ` +
        'its accessor slot would stay unset'
    )
  }
  if (implementer.kind === 'data') return []
  const value = cppTypeOf(accessor.value)
  const self = `const gea::Ref<${structName}>&`
  const lines: string[] = []
  const install = (half: 'getter' | 'setter', body: FunctionId): void => {
    const abi = facts.abiOf(body)
    const expected = half === 'getter' ? 0 : 1
    const frameValue = half === 'getter' ? abi?.result : abi?.parameters[0]?.value
    if (
      abi === null ||
      abi === undefined ||
      abi.parameters.length !== expected ||
      abi.restFrom !== null ||
      frameValue === undefined ||
      representationKey(frameValue) !== representationKey(accessor.value)
    ) {
      throw createCppEmitBlockedError(
        'property-access:record:per-object-accessor:frame',
        `the ${half} implementing the per-object accessor "${accessor.key}" does not take or return the member's own value carrier ` +
          `${representationKey(accessor.value)}; adapting it would need a conversion no recipe publishes`
      )
    }
    const receiver = abi.receiver === null ? [] : ['gea_self']
    const call = `${facts.thunkName(body)}(${['gea_env', ...receiver, ...(half === 'setter' ? ['std::move(gea_value)'] : [])].join(', ')})`
    const adapter =
      half === 'getter'
        ? `+[](void* gea_env, ${self} gea_self) -> ${value} { ${abi.receiver === null ? '(void)gea_self; ' : ''}return ${call}; }`
        : `+[](void* gea_env, ${self} gea_self, ${value} gea_value) -> void { ${abi.receiver === null ? '(void)gea_self; ' : ''}${call}; }`
    lines.push(`${receiverText}->${cppAccessorSlotName(accessor.key, half)} = ${adapter};`)
    const environment = facts.packedEnvironment(body)
    if (environment !== null) lines.push(`${receiverText}->${cppRecordAccessorEnvironmentName(accessor.key, half)} = ${environment};`)
  }
  if (implementer.getter !== null) install('getter', implementer.getter)
  if (implementer.setter !== null) install('setter', implementer.setter)
  return lines
}

/**
 * The struct a per-object dispatch names for a receiver: the record's own,
 * held by shared handle. A record held by value has no handle to pass.
 */
export const perObjectReceiverStruct = (representation: Representation, structName: string | null): string => {
  if (structName === null || (representation.kind !== 'record' && representation.kind !== 'native-record-ref')) {
    throw createCppEmitBlockedError(
      'property-access:record:per-object-accessor:receiver',
      `a per-object accessor is reached through a ${representation.kind} receiver, which names no record struct to dispatch through`
    )
  }
  if (representation.ownership === 'owned') {
    throw createCppEmitBlockedError(
      'property-access:record:per-object-accessor:owned',
      'a per-object accessor belongs to a record held by value, which has no shared handle to pass its bodies'
    )
  }
  return structName
}
