import type { ConversionCensus } from '../conversion/nodes.js'
import {
  recipeClosureOf,
  recipeIsMaterializableWithoutPriorSourceGuard,
  recipePreservesNativePayload
} from '../conversion/recipe-closure.js'
import { isMaterializable, type ConversionNodeId, type ConversionNode } from '../conversion/algebra.js'
import {
  operationOfResult,
  type DeclarationId,
  type IrValueId,
  type OperationId,
  type SemanticResultId,
  type StructuralTypeId
} from '../identity/ids.js'
import { abiOfCallee } from '../projection/callee.js'
import type { ClassLayout } from '../projection/classes.js'
import { nativePrototypeShapeMethodOf } from '../projection/native-prototype-methods.js'
import { representationKey, type Representation } from '../representation/model.js'
import type { NativeCallableFlow } from './callable-class-flow.js'
import { allOperationsOf, type GetOperation, type SetOperation, type IrBody, type IrOperand, type IrOperation } from './model.js'
import { nativeFieldViewDynamicValueIsNative, nativeFieldViewPlansOf, type NativeFieldViewPlan } from '../conversion/native-field-view.js'
import { nativeFieldViewForwardedWriteKey, type NativeFieldStorageDomain } from './native-field-view-domains.js'
import type { ProgramConversionRecipe } from './program-conversions.js'
import type { HostNamespaceCensus } from './host-namespace-reads.js'
import type { RepresentationDeriver } from '../representation/derive.js'
import { nativeCallableDataCarrierHasStorageIdentity } from '../representation/native-callable-data-storage.js'
import type { pairedPropertyStoreRoutesOf } from './paired-property-store.js'
import type { SemanticGraph } from '../semantics/model/graph.js'
import { nativeOwnAssignmentLayoutOf } from './native-own-assignment.js'
import { nativePropertyPrototypeAbsenceMatches } from './native-property-presence.js'
import type { RetiredRecordAllocations } from './shake.js'

export interface NativeFieldViewRead {
  readonly receiver: IrValueId
  readonly carrier: string
  readonly key: string
  /** A computed read selects one of these complete, authenticated fixed-key routes. */
  readonly keyDomain?: readonly string[]
  readonly result: string
  /** Reconstruct this receipt from the sealed source allocation and slot inventory. */
  readonly originalAllocationRead?: true
  /** A source-proven absent descriptor can return undefined without reading a view's placeholder field. */
  readonly originalAbsent?: true
  /**
   * A runtime key with no proven finite set: `keyDomain` is every key a live
   * descriptor names, and any other key reads the original allocation's
   * expando table or an installed Document entry (`absentRoutesOf`).
   */
  readonly openKeys?: true
  readonly sources: readonly { readonly source: Representation; readonly conversion: ConversionNodeId }[]
  /** A dictionary entry checked in the selected native receiver's layout, then lifted to the result. */
  readonly receiverReads?: readonly {
    readonly receiver: string
    readonly checked: ConversionNodeId
    readonly lift: ConversionNodeId
  }[]
}

export const nativeFieldViewReadConversionIds = (read: NativeFieldViewRead): readonly ConversionNodeId[] => [
  ...read.sources.map((entry) => entry.conversion),
  ...(read.receiverReads ?? []).flatMap((entry) => [entry.checked, entry.lift])
]

export interface NativeFieldViewWrite {
  readonly receiver: IrValueId
  readonly carrier: string
  readonly key: string
  /** A computed write selects one of these complete, authenticated fixed-key routes. */
  readonly keyDomain?: readonly string[]
  readonly value: IrValueId
  readonly source: string
  readonly originalAllocations?: readonly SemanticResultId[]
  readonly targets: readonly { readonly target: Representation | null; readonly conversion: ConversionNodeId | null }[]
  /**
   * A runtime key a descriptor may not name: `keyDomain` is every key a live
   * descriptor names (of the proven set, when there is one), each keeping its
   * exact slot route, and any other key is
   * stored on the allocation's own extension -- the original source's
   * expando behind a view, an installed Document's entry, or the plain
   * allocation's own expando or index sidecar (`nativeFieldViewOpenWriteHomesOf`).
   */
  readonly openKeys?: true
  /**
   * The carrier an unnamed key keeps in an expando: the value's own, which the
   * write threads to the runtime as its typed policy, with the certified Value
   * materializer only a dynamic observer runs. Both are also `targets`, so the
   * same adapter answers an expando, a Document entry, and every named slot.
   */
  readonly open?: { readonly carrier: Representation; readonly materializer: ConversionNodeId }
  /**
   * Named keys a live view forwards to an original source whose own layout
   * does not declare them (a `sourceAbsent` descriptor): JavaScript creates
   * the property on that source, so the write carries `open` as well and
   * the source's expando keeps it, exactly as for an unnamed key.
   */
  readonly forwardedKeys?: readonly string[]
}

type FieldFlow = Pick<NativeCallableFlow, 'nativeFieldStorageValues' | 'nativeAccessorStorageValues' | 'nativeFieldMethodValues'> &
  Partial<
    Pick<
      NativeCallableFlow,
      | 'nativeFieldViewStorageValues'
      | 'nativeFieldOperationStorageValues'
      | 'nativeFieldViewOrigins'
      | 'nativeFieldViewAbsentRoutesOf'
      | 'nativeFieldViewOpenWriteValues'
      | 'nativeFieldViewForwardedWrites'
    >
  >

/** Reachability follows exact published receipts, including recipes created by an earlier publication pass. */
const appendFieldViewCitations = (ids: ConversionNodeId[], operation: IrOperation): void => {
  if (operation.kind === 'call' && operation.nativeArrayDescriptorSnapshot) ids.push(operation.nativeArrayDescriptorSnapshot.conversion)
  if (operation.kind === 'get' || operation.kind === 'set') {
    const document = operation.nativeDocumentEntry
    if (document) {
      for (const view of document.views) ids.push(view)
      if (document.arrayEntry) for (const reader of document.arrayEntry.readers) ids.push(reader.array)
      ids.push(document.conversion)
    }
    const slot = operation.nativeObjectDataSlot
    if (slot) {
      for (const entry of slot.read) ids.push(entry.conversion)
      for (const entry of slot.writesByKey ?? []) {
        ids.push(entry.conversion)
        if (entry.materialization !== undefined) ids.push(entry.materialization)
      }
      if (slot.write) ids.push(slot.write.conversion)
      if (slot.materialization !== undefined) ids.push(slot.materialization)
    }
    // A Function property read can adapt a stored record without a separate convert.
    if (operation.kind === 'get') {
      const data = operation.nativeCallableDataSlot
      if (data?.optionalRead) ids.push(data.optionalRead.present)
      if (data?.presentRead) ids.push(data.presentRead.conversion)
    }
  }
  if (operation.kind === 'convert') ids.push(operation.conversionUse)
  // CopyDataProperties installs a live view through its copy plan's leaves.
  if (operation.kind === 'spread-copy' && operation.spreadConversionPlan)
    for (const leaf of operation.spreadConversionPlan.leaves.values()) ids.push(leaf.id)
  if (operation.conversionRecipes) for (const recipe of operation.conversionRecipes) ids.push(recipe.conversion)
  switch (operation.kind) {
    case 'get':
      // The selected key converts its slot inline. If that conversion
      // installs a view, all consumers of the result must read through
      // the original allocation, even after capture by another function.
      if (operation.typedComputedRead) {
        for (const arm of operation.typedComputedRead.arms) {
          ids.push(arm.conversion)
          if (arm.absent !== undefined) ids.push(arm.absent)
        }
        if (operation.typedComputedRead.receiverBounded) ids.push(operation.typedComputedRead.receiverBounded.missing)
      }
      for (const recipe of operation.methodValueRecipes ?? []) ids.push(recipe.conversion)
      if (operation.nativeFieldViewRead) for (const id of nativeFieldViewReadConversionIds(operation.nativeFieldViewRead)) ids.push(id)
      break
    case 'call':
      for (const recipe of operation.objectValueConversions ?? []) ids.push(recipe.conversion)
      if (operation.nativeDataDefinition) {
        ids.push(operation.nativeDataDefinition.conversion)
        if (operation.nativeDataDefinition.materialization !== undefined) ids.push(operation.nativeDataDefinition.materialization)
      }
      break
    case 'get-iterator':
      for (const recipe of operation.nativeNextMethodRead?.read.sources ?? []) ids.push(recipe.conversion)
      break
    case 'construct':
      if (operation.nativeEntryFieldReads) {
        for (const recipe of operation.nativeEntryFieldReads.key.sources) ids.push(recipe.conversion)
        for (const recipe of operation.nativeEntryFieldReads.value.sources) ids.push(recipe.conversion)
      }
      break
    case 'iterator-next':
    case 'iterator-close':
      for (const recipe of operation.nativeMethodRead?.read.sources ?? []) ids.push(recipe.conversion)
      break
    case 'set':
      for (const recipe of operation.nativeFieldViewWrite?.targets ?? []) if (recipe.conversion !== null) ids.push(recipe.conversion)
      break
  }
}

export const nativeFieldViewCitationsOf = (operation: IrOperation): readonly ConversionNodeId[] => {
  const ids: ConversionNodeId[] = []
  appendFieldViewCitations(ids, operation)
  return ids
}

// Publication preserves unchanged bodies across dispatch and reflection rounds.
// Only the ordered IDs belong to the body. Resolve them against the caller's
// current conversion census each time, including after a rewrite.
const bodyCitations = new WeakMap<IrBody, readonly ConversionNodeId[]>()

export const nativeFieldViewBodyCitationsOf = (body: IrBody): readonly ConversionNodeId[] => {
  const known = bodyCitations.get(body)
  if (known !== undefined) return known
  const ids: ConversionNodeId[] = []
  for (const block of body.blocks.values()) {
    for (const operation of block.operations) appendFieldViewCitations(ids, operation)
    appendFieldViewCitations(ids, block.terminator)
  }
  for (const region of body.iteratorCloseRegions ?? [])
    for (const entry of region.nativeMethodRead?.read.sources ?? []) ids.push(entry.conversion)
  bodyCitations.set(body, ids)
  return ids
}

/** Only exact cited live recipes can require a field-view protocol on a carrier. */
export const nativeFieldViewTargetsOf = (
  bodies: readonly IrBody[],
  conversions: Pick<ConversionCensus, 'nodeById'>,
  programConversions?: readonly ProgramConversionRecipe[]
): ReadonlySet<string> => nativeFieldViewTargetSetOf(nativeFieldViewLivePlansOf(bodies, conversions, programConversions))

/** The installed live plans themselves: a consumer reading a view's fields needs each plan's source carriers. */
export const nativeFieldViewLivePlansOf = (
  bodies: readonly IrBody[],
  conversions: Pick<ConversionCensus, 'nodeById'>,
  programConversions?: readonly ProgramConversionRecipe[]
): readonly NativeFieldViewPlan[] => {
  const nodes = [...bodies].flatMap((body) => nativeFieldViewBodyCitationsOf(body).map((id) => conversions.nodeById(id)))
  for (const recipe of programConversions ?? [])
    if (conversions.nodeById(recipe.conversion.id) === recipe.conversion) nodes.push(recipe.conversion)
  const admitted = nodes.filter((node): node is ConversionNode => node !== null)
  return nativeFieldViewPlansOf([...recipeClosureOf(admitted, conversions.nodeById).values()])
}

export const nativeFieldViewTargetSetOf = (plans: readonly NativeFieldViewPlan[]): ReadonlySet<string> =>
  new Set(plans.map((plan) => plan.target.shapeId))

/**
 * Targets whose every live view is an installed Document view. Such a view
 * answers a runtime key itself -- `makeDocumentViewWithOrigin` marks its
 * origin `documentEntries`, and the ordinary native [[Get]]
 * (`nativeDynamicRead`) consults that original Document before any copied
 * field -- so an open key needs no per-key slot route through it.
 */
export const nativeFieldViewDocumentTargetSetOf = (plans: readonly NativeFieldViewPlan[]): ReadonlySet<string> => {
  const document = (plan: NativeFieldViewPlan): boolean =>
    plan.source.kind === 'dictionary' && plan.fields.every((field) => field.declaredAnyEntry === true)
  const other = new Set(plans.filter((plan) => !document(plan)).map((plan) => plan.target.shapeId))
  return new Set(plans.filter((plan) => document(plan) && !other.has(plan.target.shapeId)).map((plan) => plan.target.shapeId))
}

const carrierTargetsAreDocuments = (value: Representation, targets: ReadonlySet<string>, documents: ReadonlySet<string>): boolean => {
  if (value.kind === 'optional' || value.kind === 'borrowed-ref')
    return carrierTargetsAreDocuments(value.kind === 'optional' ? value.payload : value.referent, targets, documents)
  if (value.kind === 'tagged-union') return value.arms.every((arm) => carrierTargetsAreDocuments(arm.value, targets, documents))
  return !('shapeId' in value) || !targets.has(value.shapeId) || documents.has(value.shapeId)
}

/**
 * A runtime-keyed read with no proven finite key set (`parameters[key]` under
 * `for (const key in parameters)`) over Document-only live views. No fixed-key
 * receipt can exist for it, and none is needed: the ordinary native [[Get]]
 * reads the view's original Document entry, and a plain allocation its own
 * slots and sidecar.
 *
 * A fixed key that no layout, accessor or installed view of the receiver
 * names (`parameters.morphAttributeCount` off a record that never declares
 * it) is the same read once no receipt exists for it. Its only receipt route
 * claims `undefined` and needs an unescaped allocation
 * (`originalDescriptorAbsent`); a published record can gain the key in its
 * sidecar, and the ordinary [[Get]] answers that too.
 */
export const nativeFieldViewOpenDocumentRead = (
  operation: GetOperation | SetOperation,
  constantKey: string | null | undefined,
  targets: ReadonlySet<string>,
  documents: ReadonlySet<string>,
  flow?: Pick<FieldFlow, 'nativeFieldViewAbsentRoutesOf'>
): boolean =>
  operation.kind === 'get' &&
  operation.provenKeyTexts === undefined &&
  documents.size > 0 &&
  carrierTargetsAreDocuments(operation.receiver.representation, targets, documents) &&
  (constantKey === null || constantKey === undefined || keyNamedByNoDescriptor(operation.receiver.value, constantKey, flow))

const keyNamedByNoDescriptor = (receiver: IrValueId, key: string, flow?: Pick<FieldFlow, 'nativeFieldViewAbsentRoutesOf'>): boolean =>
  flow
    ?.nativeFieldViewAbsentRoutesOf?.(receiver, key)
    ?.every((route) => route.originalAbsent === true || route.declaredAnyEntry === true) ?? false

/**
 * A receiver the host census resolved to a namespace PATH is no allocation:
 * `navigator.bluetooth.keyboard` has no object behind it, only spellings for
 * its members. Its checker type can still be the very interface a program
 * literal of the same shape is a live view of (`const BLE: typeof
 * navigator.bluetooth = { keyboard: {...} }`), so the carrier alone would
 * demand a heap-slot receipt for `navigator.bluetooth.keyboard.tap` and render
 * the path itself as a value. The census is the one authority on which
 * values are paths; publication and certification both ask it here.
 */
export const nativeFieldViewOperationNeedsReceipt = (
  operation: GetOperation | SetOperation,
  targets: ReadonlySet<string>,
  hostNamespaces: HostNamespaceCensus | undefined,
  /** The read's constant key, when it has one. */
  key?: string | null,
  layoutOf?: Pick<RepresentationDeriver, 'layoutOf'> | null,
  flow?: Pick<FieldFlow, 'nativeFieldStorageValues' | 'nativeFieldViewOrigins'> | null
): boolean =>
  !(hostNamespaces?.reads.has(operation.receiver.value) || hostNamespaces?.values.has(operation.receiver.value)) &&
  (operation.kind === 'get' &&
  key !== null &&
  key !== undefined &&
  (operation.receiver.representation.kind === 'tagged-union' || plainAllocationsOnly(operation.receiver.value, key, flow))
    ? unionReadNeedsReceipt(operation.receiver.representation, key, targets, layoutOf)
    : nativeFieldViewCarrierNeedsReceipt(operation.receiver.representation, targets))

/**
 * A plain record receiver answers a key its layout lacks with the ordinary
 * [[Get]] only where every allocation behind it is a known plain one: an
 * installed live view forwards the key to native slots whose dynamic
 * observation exists only through a receipt's adapter (`options = {}` handed an
 * `Object.assign` result viewed as `{}`).
 */
const plainAllocationsOnly = (
  receiver: IrValueId,
  key: string,
  flow: Pick<FieldFlow, 'nativeFieldStorageValues' | 'nativeFieldViewOrigins'> | null | undefined
): boolean => {
  const slots = flow?.nativeFieldStorageValues.get(receiver)
  return slots !== undefined && !slots.has(key) && flow?.nativeFieldViewOrigins?.has(receiver) !== true
}

/**
 * A constant-key read off a union is the per-arm dispatch of
 * `emit-union-properties.ts`, and only an arm read through its own C++ member
 * can meet a live view's placeholder slot. A record arm whose layout declares
 * no such key is read through `gea::nativeDynamicGet`, whose native [[Get]]
 * asks a live view's original allocation -- its Document entry or its
 * source's expando -- before anything else, so that arm needs no receipt.
 * node-compat's `Request` reads `init.body.type` after a call that may write
 * `init.body`, so the read is off the whole `BodyInit` union, and its
 * Document-viewed `ArrayBufferView` arm declares no `type`.
 *
 * A plain record receiver is that arm on its own: `options?.session` inside a
 * generic `resolveOptions<T>` copy whose `T` is a literal record lacking
 * `session` is the same ordinary [[Get]].
 */
const unionReadNeedsReceipt = (
  value: Representation,
  key: string,
  targets: ReadonlySet<string>,
  layoutOf: Pick<RepresentationDeriver, 'layoutOf'> | null | undefined
): boolean => {
  if (value.kind === 'optional') return unionReadNeedsReceipt(value.payload, key, targets, layoutOf)
  if (value.kind === 'tagged-union') return value.arms.some((arm) => unionReadNeedsReceipt(arm.value, key, targets, layoutOf))
  if (!nativeFieldViewCarrierNeedsReceipt(value, targets)) return false
  const layout =
    value.kind === 'record'
      ? value
      : value.kind === 'native-record-ref' && value.native === null
        ? layoutOf?.layoutOf(value.shapeId as StructuralTypeId)
        : null
  return (
    layout?.kind !== 'record' ||
    layout.fields.some((field) => field.key === key) ||
    layout.accessors.some((accessor) => accessor.key === key)
  )
}

export const nativeFieldViewCarrierNeedsReceipt = (value: Representation, targets: ReadonlySet<string>): boolean => {
  if (value.kind === 'optional' || value.kind === 'borrowed-ref')
    return nativeFieldViewCarrierNeedsReceipt(value.kind === 'optional' ? value.payload : value.referent, targets)
  if (value.kind === 'tagged-union') return value.arms.some((arm) => nativeFieldViewCarrierNeedsReceipt(arm.value, targets))
  return 'shapeId' in value && 'ownership' in value && value.ownership === 'shared-refcount' && targets.has(value.shapeId)
}

export const isNativeOwnMembershipViewRead = (
  operation: GetOperation,
  key: string | null | undefined,
  targets: ReadonlySet<string>,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  deriver: RepresentationDeriver | undefined
): boolean => {
  const receiver = operation.receiver.representation
  return (
    key === 'hasOwnProperty' &&
    (receiver.kind === 'record' || (receiver.kind === 'native-record-ref' && receiver.native === null)) &&
    nativeFieldViewCarrierNeedsReceipt(receiver, targets) &&
    deriver !== undefined &&
    nativePrototypeShapeMethodOf(receiver, key, classes, deriver)
  )
}

/** The actual allocation slots, rather than a structural alias's covariant declaration.
 * Whole domains rather than a `Pick` view: the flow's domain arrays are returned
 * as they are, and a narrower element type would need a per-element copy.
 */
const fieldSourcesOf = (
  flow: FieldFlow,
  receiver: IrValueId,
  key: string,
  at?: GetOperation
): readonly NativeFieldStorageDomain[] | null => {
  const actual = at === undefined ? undefined : flow.nativeFieldOperationStorageValues?.get(at)
  if (actual !== undefined) return actual.get(key) ?? null
  const data = flow.nativeFieldStorageValues.get(receiver)?.get(key)
  const accessor = flow.nativeAccessorStorageValues.get(receiver)?.get(key)
  const method = flow.nativeFieldMethodValues.get(receiver)?.get(key)
  if (data && accessor) return null
  const physical = data ?? accessor?.map((entry) => entry.read) ?? (method ? [method] : null)
  const carried = flow.nativeFieldViewStorageValues?.get(receiver)?.get(key)
  // A key no live descriptor names reads each original allocation's expando
  // table or an installed Document's own entry; only a read asks, and its
  // `undefined` route still needs the operation's own prototype-absence proof.
  if (physical === null) return carried ?? (at === undefined ? null : (flow.nativeFieldViewAbsentRoutesOf?.(receiver, key) ?? null))
  // Physical allocation slots are the whole answer where they exist; a union
  // arm's certified absence speaks only for a receiver with none.
  const domains = carried?.some(
    (entry) => entry.originalAbsent === true || entry.dynamicGet === true || entry.nativeData === true || entry.arrayElement === true
  )
    ? undefined
    : carried
  const routes = physical.flatMap((read): readonly NativeFieldStorageDomain[] => {
    const selected = domains?.filter((entry) => representationKey(entry.read) === representationKey(read))
    // The only consumer reads `read` and the optional route flags; `write` is never asked of a route.
    return selected?.length ? selected : [{ read, write: null }]
  })
  // Heaps name only allocations. A value that arrived through an installed
  // live view (a record parent recast into a class-or-record union)
  // is no heap, so its descriptor routes are reachable beside the physical ones.
  if (domains === undefined || !flow.nativeFieldViewOrigins?.has(receiver)) return routes
  const held = new Set(routes.map((entry) => representationKey(entry.read)))
  return [...routes, ...domains.filter((entry) => !held.has(representationKey(entry.read)))]
}

const watchedFieldReads = process.env['GEA_NATIVE_FIELD_READ_DEBUG']?.split(',').filter(Boolean)
const reportedFieldReadFailures = new Set<string>()

export const nativeFieldViewReadFor = (
  receiver: IrOperand,
  key: string,
  target: Representation,
  flow: FieldFlow,
  conversions: ConversionCensus,
  at?: GetOperation,
  receiverCheckedReads = false,
  originalSources?: readonly NativeFieldStorageDomain[]
): NativeFieldViewRead | null => {
  const reportFailure = (reason: string, extra?: unknown): null => {
    if (!at || !watchedFieldReads?.some((pattern) => at.lineage.includes(pattern))) return null
    const fingerprint = `${at.lineage}:${reason}`
    if (reportedFieldReadFailures.has(fingerprint)) return null
    reportedFieldReadFailures.add(fingerprint)
    const operation = flow.nativeFieldOperationStorageValues?.get(at)
    console.error(
      '[NATIVE-FIELD-READ]',
      JSON.stringify({
        at: at.lineage,
        key,
        reason,
        receiver: representationKey(receiver.representation),
        target: representationKey(target),
        operation: operation === undefined ? null : [...operation.keys()],
        data: flow.nativeFieldStorageValues.get(receiver.value)?.has(key) ?? false,
        carried: flow.nativeFieldViewStorageValues?.get(receiver.value)?.has(key) ?? false,
        origins: [...(flow.nativeFieldViewOrigins?.get(receiver.value) ?? [])],
        extra
      })
    )
    return null
  }
  const values = originalSources ?? fieldSourcesOf(flow, receiver.value, key, at)
  if (!values?.length) return reportFailure('no-storage-routes')
  // An absent arm answers past its own allocation only to `Object.prototype`;
  // the operation's own source fact is what proves that lookup misses too.
  if (values.some((value) => value.originalAbsent === true) && at?.ordinaryObjectPrototypeKeyAbsent !== true)
    return reportFailure('unproved-prototype-absence')
  const sources = new Map<string, NativeFieldViewRead['sources'][number]>()
  const receiverReads = new Map<string, NonNullable<NativeFieldViewRead['receiverReads']>[number]>()
  // Whether some route already merged under a source carried a checked read:
  // the canonical-entry merge below must not depend on which of two routes
  // over one Document entry happens to come first.
  const checkedSources = new Set<string>()
  for (const { read: source, checkedRead, checkedReceiver, dynamicGet } of values) {
    // A `dynamic` arm's Value reads through whichever exact leaf already
    // converts that carrier (a Document entry's checked read): one source, one
    // conversion, so the arm and the entry route cannot disagree.
    if (dynamicGet === true && sources.has(representationKey(source))) continue
    // A route whose carrier can never be the narrowed target (a `number` slot
    // read where a guard on an earlier [[Get]] proved a class instance) is the
    // property-read context `fieldReadFor` already answers: that route throws.
    const node =
      abiOfCallee(source) !== null && abiOfCallee(target) !== null
        ? (conversions.nativeMethodFor(source, target) ?? conversions.nodeFor(source, target))
        : conversions.fieldReadFor(source, target)
    const unguarded =
      (checkedRead === undefined
        ? null
        : representationKey(checkedRead.source) === representationKey(source) &&
            representationKey(checkedRead.target) === representationKey(target)
          ? checkedRead
          : conversions.checkedFieldReadFor(source, target, checkedRead)) ?? node
    // A read the program's flow narrowed (`arg.headers instanceof Headers ?
    // arg.headers : ...` over `Response | ResponseInit`) selects an arm of
    // the slot's union on the strength of a guard evaluated on an EARLIER
    // read of the same member. Through a live view or a getter that read is
    // a second [[Get]], so the selection is the checked dispatch: the arm the
    // guard proved, a TypeError for any other -- never an unchecked `get<k>`.
    const selected = recipeIsMaterializableWithoutPriorSourceGuard(unguarded, conversions.nodeById)
      ? unguarded
      : (conversions.assertedUnionFor(source, target, false) ??
        conversions.checkedClassFieldReadFor(source, target) ??
        conversions.presentPayloadFor(source, target))
    if (selected === null || !recipeIsMaterializableWithoutPriorSourceGuard(selected, conversions.nodeById)) {
      if (
        !receiverCheckedReads ||
        source.kind !== 'dynamic' ||
        target.kind !== 'tagged-union' ||
        checkedRead === undefined ||
        checkedReceiver === undefined ||
        representationKey(checkedRead.source) !== representationKey(source) ||
        !recipeIsMaterializableWithoutPriorSourceGuard(checkedRead, conversions.nodeById)
      )
        return reportFailure('missing-source-conversion', representationKey(source))
      // The receiver layout selects its own dictionary check. The checked
      // field carrier then has an exact native route into the result sum.
      const lift = conversions.nodeFor(checkedRead.target, target)
      if (!recipeIsMaterializableWithoutPriorSourceGuard(lift, conversions.nodeById))
        return reportFailure('missing-checked-receiver-lift', { receiver: checkedReceiver, checked: checkedRead.id, lift: lift?.id })
      const previous = receiverReads.get(checkedReceiver)
      if (previous !== undefined && (previous.checked !== checkedRead.id || previous.lift !== lift.id))
        return reportFailure('conflicting-checked-receiver-read', { previous, checked: checkedRead.id, lift: lift.id })
      receiverReads.set(checkedReceiver, { receiver: checkedReceiver, checked: checkedRead.id, lift: lift.id })
      continue
    }
    const previous = sources.get(representationKey(source))
    const checked = checkedRead !== undefined || checkedSources.has(representationKey(source))
    if (checkedRead !== undefined) checkedSources.add(representationKey(source))
    if (previous !== undefined && previous.conversion !== selected.id) {
      const canonical = documentEntryReadOf(source, target, previous.conversion, selected, checked, conversions)
      if (canonical === null)
        return reportFailure('conflicting-source-read', {
          source: representationKey(source),
          previous: previous.conversion,
          selected: selected.id,
          checkedReceiver
        })
      sources.set(representationKey(source), { source, conversion: canonical })
      continue
    }
    sources.set(representationKey(source), { source, conversion: selected.id })
  }
  if (receiverReads.size !== 0 && [...sources.values()].some((entry) => entry.source.kind === 'dynamic'))
    return reportFailure('mixed-scoped-and-shared-dynamic-reads', {
      receiverReads: [...receiverReads.values()],
      dynamicReads: [...sources.values()].filter((entry) => entry.source.kind === 'dynamic').map((entry) => entry.conversion)
    })
  return {
    receiver: receiver.value,
    carrier: representationKey(receiver.representation),
    key,
    result: representationKey(target),
    ...(originalSources === undefined ? {} : { originalAllocationRead: true as const }),
    ...(values.some((value) => value.originalAbsent === true) ? { originalAbsent: true as const } : {}),
    ...(receiverReads.size !== 0 ? { receiverReads: [...receiverReads.values()] } : {}),
    sources: [...sources.values()]
  }
}

interface NativeOriginalFieldReadInput {
  readonly bodies: Iterable<IrBody>
  readonly graph: SemanticGraph
  readonly deriver: RepresentationDeriver
  readonly conversions: ConversionCensus
  readonly plans: readonly NativeFieldViewPlan[]
  readonly flow: FieldFlow
  readonly retiredRecordAllocations?: RetiredRecordAllocations
}

/** Replay a closed source store against the original native slot, independently
 * of other live views that happen to publish the same receiver layout. */
export const nativeOriginalFieldWriteAuthorityOf = (
  input: Pick<NativeOriginalFieldReadInput, 'bodies' | 'graph' | 'deriver' | 'conversions' | 'retiredRecordAllocations'>
) => {
  const index = () => {
    const allocations = new Map<SemanticResultId, Extract<IrOperation, { kind: 'allocate-record' }>[]>()
    const ordinary = new Set<SemanticResultId>()
    for (const body of input.bodies)
      for (const block of body.blocks.values())
        for (const operation of allOperationsOf(block)) {
          if (operation.kind === 'allocate-ordinary-object') ordinary.add(operation.lineage)
          if (operation.kind !== 'allocate-record') continue
          const held = allocations.get(operation.lineage) ?? []
          held.push(operation)
          allocations.set(operation.lineage, held)
        }
    return { allocations, ordinary }
  }
  let published: ReturnType<typeof index> | undefined
  return (operation: SetOperation, key: string, definitionOf: (value: IrValueId) => IrOperation | null): NativeFieldViewWrite | null => {
    const report = watchedFieldWrite?.some((pattern) => operation.lineage.includes(pattern))
      ? (reason: string, evidence?: unknown): null => {
          const fingerprint = `${operation.lineage}:original:${reason}`
          if (!reportedFieldWriteFailures.has(fingerprint)) {
            reportedFieldWriteFailures.add(fingerprint)
            console.error('[NATIVE-ORIGINAL-FIELD-WRITE]', JSON.stringify({ at: operation.lineage, key, reason, evidence }))
          }
          return null
        }
      : (): null => null
    const semantic = input.graph.operations.get(operationOfResult(operation.lineage))
    if (semantic?.family !== 'property' || semantic.internalMethod !== 'set') return null
    const slot = semantic.nativeOwnSlot
    if (!slot?.sealedOrdinaryWrite || slot.key !== key || slot.roots.length === 0)
      return report('no-source-slot', { semantic: semantic.id, slot })
    const receiver = semantic.operands.find(({ role }) => role === 'receiver')?.source
    if (receiver?.kind !== 'result') return report('no-source-receiver', receiver)
    let operand = operation.receiver
    const seen = new Set<IrValueId>()
    for (;;) {
      if (seen.has(operand.value)) return null
      seen.add(operand.value)
      const definition = definitionOf(operand.value)
      if (definition?.kind !== 'convert') {
        if (definition?.lineage !== receiver.result)
          return report('receiver-source-mismatch', { actual: definition?.lineage, expected: receiver.result })
        break
      }
      const conversion = input.conversions.nodeById(definition.conversionUse)
      if (
        !conversion ||
        representationKey(conversion.source) !== representationKey(definition.source.representation) ||
        representationKey(conversion.target) !== representationKey(operand.representation) ||
        !recipePreservesNativePayload(conversion, input.conversions.nodeById)
      )
        return report('receiver-conversion-does-not-preserve-payload', definition.conversionUse)
      operand = definition.source
    }
    const carrier = operation.receiver.representation
    const remaining = new Set<string>()
    const recordLayouts = (value: Representation): boolean => {
      if (value.kind === 'optional') return recordLayouts(value.payload)
      if (value.kind === 'tagged-union') return value.arms.every(({ value: arm }) => recordLayouts(arm))
      if (value.kind === 'null' || value.kind === 'undefined') return true
      const layout = nativeOwnAssignmentLayoutOf(value, input.deriver)
      if (!layout || layout.ownership !== 'shared-refcount') return false
      remaining.add(representationKey(layout))
      return true
    }
    if (!recordLayouts(carrier) || remaining.size === 0) return report('receiver-layout-unavailable', fieldWriteCarrier(carrier))
    // Both the plain receiver path and an installed record view ultimately
    // consult this original own slot. Keep runtime live-view dispatch and
    // writability checks; the receipt only limits the adapter payload domain.
    const compatible = new Set(remaining)
    const targets = new Map<string, NativeFieldViewWrite['targets'][number]>()
    const { allocations, ordinary } = (published ??= index())
    for (const root of slot.roots) {
      if (!root.writers.includes(semantic.id)) return report('writer-not-admitted', root)
      const source = input.graph.operations.get(operationOfResult(root.allocation))
      if (source?.family !== 'allocation' || !source.results.some(({ id }) => id === root.allocation)) return null
      const original = allocations.get(root.allocation)
      const retired =
        original === undefined && !ordinary.has(root.allocation) ? input.retiredRecordAllocations?.get(root.allocation) : undefined
      if (retired?.length) {
        // A final shake can retire an original while leaving its static arm
        // in a union. It cannot reach the runtime adapter and contributes no
        // write conversion. A surviving ordinary allocation blocks retirement.
        for (const allocation of retired) {
          const layout = nativeOwnAssignmentLayoutOf(allocation.result.representation, input.deriver)
          if (!layout || layout.ownership !== 'shared-refcount') return null
          remaining.delete(representationKey(layout))
        }
        continue
      }
      if (original?.length !== 1) return report('allocation-unavailable', { root: root.allocation, count: original?.length })
      const layout = nativeOwnAssignmentLayoutOf(original[0]!.result.representation, input.deriver)
      if (!layout || !compatible.has(representationKey(layout)))
        return report('allocation-layout-mismatch', {
          root: root.allocation,
          physical: fieldWriteCarrier(original[0]!.result.representation),
          layout: layout && representationKey(layout),
          compatible: [...compatible]
        })
      remaining.delete(representationKey(layout))
      const field = layout.fields.find((entry) => entry.key === key)
      if (!field?.required || field.value.kind === 'dynamic')
        return report('original-field-layout-unavailable', { root: root.allocation, field })
      const conversion = storeConversionOf(operation, key, field.value, input.conversions)
      if (conversion === null)
        return report('original-field-conversion-unavailable', {
          root: root.allocation,
          source: fieldWriteCarrier(operation.value.representation),
          target: fieldWriteCarrier(field.value)
        })
      targets.set(representationKey(field.value), { target: field.value, conversion })
    }
    return remaining.size > 0 || targets.size === 0
      ? report('receiver-layout-uncovered', [...remaining])
      : {
          receiver: operation.receiver.value,
          carrier: representationKey(carrier),
          key,
          value: operation.value.value,
          source: representationKey(operation.value.representation),
          originalAllocations: slot.roots.map(({ allocation }) => allocation),
          targets: [...targets.values()]
        }
  }
}

/** Rebuild the read domain from exact source allocations when physical flow
 * cannot recover a shared record's original storage. A structural view's
 * public field type alone supplies no original reader. */
export const nativeOriginalFieldReadAuthorityOf = (input: NativeOriginalFieldReadInput) => {
  const semanticOf = (lineage: SemanticResultId) => input.graph.operations.get(operationOfResult(lineage)) ?? null
  const sharedRecord = (value: Representation): boolean =>
    (value.kind === 'record' || (value.kind === 'native-record-ref' && value.native === null)) && value.ownership === 'shared-refcount'
  const surfacesOf = (value: Representation): readonly Representation[] => {
    if (value.kind === 'optional') return surfacesOf(value.payload)
    if (value.kind === 'tagged-union') return value.arms.flatMap((arm) => surfacesOf(arm.value))
    return value.kind === 'null' || value.kind === 'undefined' ? [] : [value]
  }
  const index = () => {
    const allocations = new Map<SemanticResultId, Extract<IrOperation, { kind: 'allocate-record' }>[]>()
    const ordinaryAllocations = new Set<SemanticResultId>()
    const copies = new Map<OperationId, Map<string, Representation[]>>()
    const openCopies = new Set<OperationId>()
    const readers = new Map<string, Set<string>>()
    for (const plan of input.plans) {
      if (!sharedRecord(plan.source) || !sharedRecord(plan.target)) continue
      const source = representationKey(plan.source)
      const destinations = readers.get(source) ?? new Set<string>()
      destinations.add(representationKey(plan.target))
      readers.set(source, destinations)
    }
    for (const body of input.bodies)
      for (const block of body.blocks.values())
        for (const operation of allOperationsOf(block)) {
          if (operation.kind === 'allocate-record') {
            const held = allocations.get(operation.lineage) ?? []
            held.push(operation)
            allocations.set(operation.lineage, held)
          } else if (operation.kind === 'allocate-ordinary-object') ordinaryAllocations.add(operation.lineage)
          if (operation.kind !== 'call' || !operation.nativeOwnAssignment) continue
          const copy = operation.nativeOwnAssignment
          const semantic = semanticOf(operation.lineage)
          if (semantic?.family !== 'invocation' || semantic.id !== copy.operation || !semantic.nativeOwnAssignment) continue
          if (copy.sources.some((source) => source.described === true)) openCopies.add(copy.allocation)
          const keys = copies.get(copy.allocation) ?? new Map<string, Representation[]>()
          copies.set(copy.allocation, keys)
          for (const source of copy.sources)
            for (const field of source.fields) {
              if (field.destination !== 'extension') continue
              const values = keys.get(field.key) ?? []
              values.push(field.held)
              keys.set(field.key, values)
            }
        }
    return { allocations, ordinaryAllocations, copies, openCopies, readers }
  }
  let published: ReturnType<typeof index> | undefined
  const readAtKey = (
    operation: GetOperation,
    key: string,
    definitionOf: (value: IrValueId) => IrOperation | null,
    onlyCopiedExtension = false
  ): NativeFieldViewRead | null => {
    const report = watchedFieldReads?.some((pattern) => operation.lineage.includes(pattern))
      ? (reason: string, extra?: unknown): null => {
          const fingerprint = `${operation.lineage}:original:${reason}`
          if (!reportedFieldReadFailures.has(fingerprint)) {
            reportedFieldReadFailures.add(fingerprint)
            console.error('[NATIVE-ORIGINAL-FIELD-READ]', JSON.stringify({ at: operation.lineage, key, reason, extra }))
          }
          return null
        }
      : undefined
    const semantic = semanticOf(operation.lineage)
    const slot =
      semantic?.family === 'property'
        ? (semantic.nativeOwnSlot ?? semantic.nativeOwnSlots?.find((candidate) => candidate.key === key))
        : undefined
    if (!slot?.sealedOrdinaryRead || !slot.roots.length || slot.key !== key)
      return onlyCopiedExtension ? null : (report?.('no-source-slot') ?? null)
    const { allocations, ordinaryAllocations, copies, openCopies, readers } = (published ??= index())
    if (onlyCopiedExtension && !slot.roots.some((root) => copies.get(operationOfResult(root.allocation))?.has(key))) return null
    if (!nativePropertyPrototypeAbsenceMatches(operation, semantic, definitionOf, input.conversions, semanticOf))
      return (
        report?.('prototype-source-mismatch', {
          get: operation.ordinaryObjectPrototypeKeyAbsent,
          semantic: semantic?.family === 'property' ? semantic.ordinaryObjectPrototypeKeyAbsent : undefined
        }) ?? null
      )
    const surfaces = surfacesOf(operation.receiver.representation)
    const exactAbsence =
      semantic?.family === 'property' &&
      operation.exactAbsentMemberArms !== undefined &&
      operation.exactAbsentMemberArms === semantic.exactAbsentMemberArms
        ? new Set(operation.exactAbsentMemberArms.map((arm) => representationKey(input.deriver.derive(arm))))
        : new Set<string>()
    // The per-arm Get handles these independently authenticated missing
    // Array descriptors. They have no record allocation or field adapter.
    const recordSurfaces = surfaces.filter(
      (surface) => surface.kind !== 'array-object' || surface.extension !== null || !exactAbsence.has(representationKey(surface))
    )
    if (recordSurfaces.length === 0 || !recordSurfaces.every(sharedRecord))
      return report?.('non-record-surface', recordSurfaces.map(representationKey)) ?? null
    // A concrete installed non-record reader at this SSA use cannot be
    // replaced by hypothetical record-to-record coverage.
    for (const id of input.flow.nativeFieldViewOrigins?.get(operation.receiver.value) ?? []) {
      const node = input.conversions.nodeById(id)
      if (!node || nativeFieldViewPlansOf([node]).some((plan) => !sharedRecord(plan.source)))
        return report?.('installed-non-record-view', { id, source: node && representationKey(node.source) }) ?? null
    }
    const allSurfaces = new Set(recordSurfaces.map(representationKey))
    const covered = new Set<string>()
    const sources: NativeFieldStorageDomain[] = []
    let hasCopiedExtension = false
    for (const root of slot.roots) {
      const originals = allocations.get(root.allocation)
      const retired =
        originals === undefined && !ordinaryAllocations.has(root.allocation)
          ? input.retiredRecordAllocations?.get(root.allocation)
          : undefined
      const variants = originals?.length === 1 ? originals : retired
      if (!variants?.length || variants.some((one) => one.lineage !== root.allocation || !sharedRecord(one.result.representation)))
        return (
          report?.('allocation-unavailable', {
            root: root.allocation,
            actual: originals?.map((row) => representationKey(row.result.representation))
          }) ?? null
        )
      for (const allocation of variants) {
        const original = allocation.result.representation
        const compatible = new Set([representationKey(original)])
        for (const source of compatible) for (const target of readers.get(source) ?? []) compatible.add(target)
        const held = [...allSurfaces].filter((surface) => compatible.has(surface))
        // The completed shake proved this original cannot reach the read.
        // If its native carrier still appears in the static sum, typecheck
        // that arm using the original slot, just as for a surviving allocation.
        if (!held.length && retired !== undefined) continue
        if (!held.length)
          return report?.('no-original-reader', { root: root.allocation, compatible: [...compatible], surfaces: [...allSurfaces] }) ?? null
        const layout = nativeOwnAssignmentLayoutOf(original, input.deriver)
        if (!layout)
          return report?.('allocation-layout-unavailable', { root: root.allocation, original: representationKey(original) }) ?? null
        held.forEach((surface) => covered.add(surface))
        const field = layout.fields.find((one) => one.key === key)
        const stored = copies.get(operationOfResult(root.allocation))?.get(key) ?? []
        if (root.values.length === 0) {
          // Optional layout fields start with a clear presence bit unless
          // initialized. The late source receipt also excludes subsequent
          // selection of an actual own descriptor on this root.
          if (field?.required || allocation.fields.some((entry) => entry.key === key) || stored.length > 0)
            return report?.('source-absence-conflicts-with-storage', root.allocation) ?? null
          sources.push({ read: { kind: 'undefined' }, write: null, originalAbsent: true })
        } else if (field) {
          // A sealed original descriptor can forward an already dynamic
          // slot unchanged. It cannot use that slot as evidence for a new
          // concrete carrier or bypass the exact original allocation.
          const readsDifferentDynamicCarrier =
            field.value.kind === 'dynamic' && representationKey(field.value) !== representationKey(operation.result.representation)
          if (readsDifferentDynamicCarrier || stored.length > 0)
            return (
              report?.('fixed-slot-storage-open', {
                root: root.allocation,
                field: representationKey(field.value),
                copies: stored.length
              }) ?? null
            )
          sources.push({ read: field.value, write: null })
        } else {
          if (
            root.writers.length > 0 ||
            stored.length === 0 ||
            stored.some((value) => value.kind === 'dynamic') ||
            (onlyCopiedExtension && openCopies.has(operationOfResult(root.allocation)))
          )
            return (
              report?.('missing-closed-extension-slot', {
                root: root.allocation,
                writers: root.writers.length,
                copies: stored.map(representationKey)
              }) ?? null
            )
          hasCopiedExtension = true
          for (const value of stored) sources.push({ read: value, write: null })
          sources.push({ read: { kind: 'undefined' }, write: null, originalAbsent: true })
        }
      }
    }
    if (onlyCopiedExtension && !hasCopiedExtension) return null
    if (covered.size !== allSurfaces.size)
      return report?.('incomplete-surface-coverage', { covered: [...covered], surfaces: [...allSurfaces] }) ?? null
    const read = nativeFieldViewReadFor(
      operation.receiver,
      key,
      operation.result.representation,
      input.flow,
      input.conversions,
      operation,
      false,
      sources
    )
    if (!read)
      return (
        report?.(
          'original-slot-conversion-unavailable',
          sources.map(({ read }) => representationKey(read))
        ) ?? null
      )
    report?.(
      'original-slot-accepted',
      read.sources.map(({ source }) => representationKey(source))
    )
    return read
  }
  return (
    operation: GetOperation,
    key: string | undefined,
    definitionOf: (value: IrValueId) => IrOperation | null,
    onlyCopiedExtension = false
  ): NativeFieldViewRead | null => {
    if (key !== undefined) return readAtKey(operation, key, definitionOf, onlyCopiedExtension)
    if (onlyCopiedExtension || operation.key.representation.kind !== 'string') return null
    const semantic = semanticOf(operation.lineage)
    const keys = semantic?.family === 'property' ? semantic.provenKeyTexts : undefined
    if (
      !keys?.length ||
      keys.length !== operation.provenKeyTexts?.length ||
      keys.some((key, index) => key !== operation.provenKeyTexts?.[index])
    )
      return null
    const reads = keys.map((key) => readAtKey(operation, key, definitionOf))
    const first = reads[0]
    if (!first || reads.some((read) => !read || read.receiverReads !== undefined)) return null
    const sources = new Map<string, NativeFieldViewRead['sources'][number]>()
    for (const read of reads)
      for (const entry of read!.sources) {
        const key = representationKey(entry.source)
        const other = sources.get(key)
        if (other !== undefined && other.conversion !== entry.conversion) return null
        sources.set(key, entry)
      }
    return {
      ...first,
      keyDomain: keys,
      ...(reads.some((read) => read?.originalAbsent === true) ? { originalAbsent: true as const } : {}),
      sources: [...sources.values()]
    }
  }
}

/**
 * Two Document routes behind one view (an image record viewed both straight
 * off the Document and through an intermediate `{ width?, ... }` view) hand
 * the adapter the same original entry `Value`. Its one exact reader is the
 * canonical checked entry read into the result; another certified reader of
 * that same `Value` into the same carrier (an intermediate's checked read
 * over its wider declared slot) checks no more than it does. Any other
 * disagreement stays refused.
 */
const documentEntryReadOf = (
  source: Representation,
  target: Representation,
  previous: ConversionNodeId,
  selected: ConversionNode,
  checked: boolean,
  conversions: ConversionCensus
): ConversionNodeId | null => {
  if (source.kind !== 'dynamic' || !checked) return null
  const canonical = conversions.dictionaryReadFor(source, target)
  if (canonical === null) return null
  const other = previous === canonical.id ? selected : selected.id === canonical.id ? conversions.nodeById(previous) : null
  return other !== null &&
    other.source.kind === 'dynamic' &&
    representationKey(other.target) === representationKey(target) &&
    recipeIsMaterializableWithoutPriorSourceGuard(other, conversions.nodeById)
    ? canonical.id
    : null
}

export const nativeFieldViewReadOf = (
  operation: GetOperation,
  key: string,
  flow: FieldFlow,
  conversions: ConversionCensus
): NativeFieldViewRead | null =>
  nativeFieldViewReadFor(operation.receiver, key, operation.result.representation, flow, conversions, operation, true)

/** Every key must have its own complete slot proof before their native leaf carriers are combined. */
export const nativeFieldViewReadSelectionOf = (
  operation: GetOperation,
  keys: readonly string[],
  flow: FieldFlow,
  conversions: ConversionCensus
): NativeFieldViewRead | null => {
  const keyDomain = [...new Set(keys)].sort()
  const reads = keyDomain.map((key) =>
    nativeFieldViewReadFor(operation.receiver, key, operation.result.representation, flow, conversions, operation)
  )
  if (reads.length === 0 || reads.some((read) => read === null || read.originalAbsent === true)) return null
  const sources = new Map<string, NativeFieldViewRead['sources'][number]>()
  for (const read of reads) for (const source of read!.sources) sources.set(representationKey(source.source), source)
  return { ...reads[0]!, keyDomain, sources: [...sources.values()] }
}

/**
 * `for ( const key in values ) values[ key ]` over a live view (a
 * `setValues` over an any-membered options bag): every
 * named key keeps its exact slot routes, and a key outside them reaches only
 * what an unnamed key can -- an expando entry, `undefined`, or an installed
 * Document's own entry -- exactly as the ordinary computed [[Get]] of a native
 * record does.
 */
export const nativeFieldViewOpenReadOf = (
  operation: GetOperation,
  flow: FieldFlow,
  conversions: ConversionCensus
): NativeFieldViewRead | null => {
  if (operation.provenKeyTexts !== undefined) return null
  const named = flow.nativeFieldViewStorageValues?.get(operation.receiver.value)
  const rest = flow.nativeFieldViewAbsentRoutesOf?.(operation.receiver.value, null)
  if (named === undefined || !rest?.length) return null
  const keyDomain = [...named.keys()].sort()
  const fixed = keyDomain.length === 0 ? null : nativeFieldViewReadSelectionOf(operation, keyDomain, flow, conversions)
  if (keyDomain.length > 0 && fixed === null) return null
  const sources = new Map<string, NativeFieldViewRead['sources'][number]>()
  for (const source of fixed?.sources ?? []) sources.set(representationKey(source.source), source)
  for (const route of rest) {
    const node = conversions.nodeFor(route.read, operation.result.representation)
    if (!recipeIsMaterializableWithoutPriorSourceGuard(node, conversions.nodeById)) return null
    const previous = sources.get(representationKey(route.read))
    if (previous !== undefined && previous.conversion !== node.id) return null
    sources.set(representationKey(route.read), { source: route.read, conversion: node.id })
  }
  return {
    receiver: operation.receiver.value,
    carrier: representationKey(operation.receiver.representation),
    key: '',
    keyDomain,
    openKeys: true,
    result: representationKey(operation.result.representation),
    sources: [...sources.values()]
  }
}

const watchedFieldWrite = process.env['GEA_NATIVE_FIELD_WRITE_DEBUG']?.split(',').filter(Boolean)
const reportedFieldWriteFailures = new Set<string>()
const fieldWriteCarrier = (carrier: Representation | null): unknown => {
  if (carrier === null) return null
  if (carrier.kind === 'optional') return [carrier.absence, fieldWriteCarrier(carrier.payload)]
  if (carrier.kind === 'tagged-union') return carrier.arms.map((arm) => fieldWriteCarrier(arm.value))
  return representationKey(carrier)
}

export const nativeFieldViewWriteOf = (
  operation: SetOperation,
  key: string,
  flow: FieldFlow,
  conversions: ConversionCensus,
  paired?: ReturnType<typeof pairedPropertyStoreRoutesOf>
): NativeFieldViewWrite | null => {
  const actual = flow.nativeFieldOperationStorageValues?.get(operation)
  const data = actual === undefined ? flow.nativeFieldStorageValues.get(operation.receiver.value)?.get(key) : undefined
  const accessor = actual === undefined ? flow.nativeAccessorStorageValues.get(operation.receiver.value)?.get(key) : undefined
  const descriptors = actual === undefined ? flow.nativeFieldViewStorageValues?.get(operation.receiver.value)?.get(key) : actual.get(key)
  const mayExtend = flow.nativeFieldViewForwardedWrites?.has(nativeFieldViewForwardedWriteKey(operation.receiver.value, key)) === true
  const trace = watchedFieldWrite?.some((pattern) => operation.lineage.includes(pattern))
  if (trace) {
    console.error(
      '[NATIVE-FIELD-WRITE]',
      JSON.stringify({
        lineage: operation.lineage,
        key,
        receiver: fieldWriteCarrier(operation.receiver.representation),
        source: fieldWriteCarrier(operation.value.representation),
        selected: actual !== undefined,
        data: data?.map(fieldWriteCarrier),
        accessor: accessor?.map((entry) => fieldWriteCarrier(entry.write)),
        descriptors: descriptors?.map(({ read: _read, write, ...route }) => ({ ...route, write: fieldWriteCarrier(write) })),
        paired: paired && [...paired.values()].map(({ target, sources }) => [fieldWriteCarrier(target), [...sources]]),
        mayExtend
      })
    )
  }
  if (data && accessor) return null
  const plainPaired = paired && flow.nativeFieldViewOrigins?.has(operation.receiver.value) !== true ? paired : null
  if (!data?.length && !accessor?.length && !descriptors?.length && !plainPaired)
    return mayExtend ? nativeFieldViewWriteWithExtension(operation, [], null, conversions) : null
  // A certified absence is a read route: storing the key on that arm creates
  // an expando property, which no setter-less descriptor route performs.
  if (
    !data &&
    !accessor &&
    descriptors?.some(
      (entry) => entry.originalAbsent === true || entry.dynamicGet === true || entry.nativeData === true || entry.arrayElement === true
    )
  )
    return null
  const targets = new Map<string, NativeFieldViewWrite['targets'][number]>()
  // A forwarded key no source declares has no setter-less descriptor to
  // refuse with: its store creates the key on that source.
  const forwarded = !data && !accessor && descriptors?.some((entry) => entry.sourceAbsent === true) === true
  let open: NativeFieldViewWrite['open']
  if (forwarded) {
    if (!mayExtend) return null
    const extension = nativeFieldViewExtensionOf(operation, conversions)
    if (extension === null) return null
    open = extension.open
    for (const target of extension.targets) targets.set(representationKey(target.target!), target)
    // A plain allocation of the receiver's own record keeps the key in its slot.
    const own = ownRecordFieldOf(operation.receiver.representation, key)
    if (own !== null) {
      const conversion = storeConversionOf(operation, key, own, conversions)
      if (conversion === null) return null
      targets.set(representationKey(own), { target: own, conversion })
    }
  }
  const slots =
    data ??
    accessor?.map((entry) => entry.write) ??
    descriptors?.map((entry) => entry.write) ??
    [...(plainPaired?.values() ?? [])].map((route) => route.target)
  for (const target of slots) {
    if (target === null) {
      targets.set('no-setter', { target, conversion: null })
      continue
    }
    if (target.kind === 'dynamic' && !nativeFieldViewDynamicValueIsNative(operation.value.representation)) {
      const entries = descriptors?.filter((entry) => entry.write !== null && representationKey(entry.write) === representationKey(target))
      if (!entries?.length || entries.some((entry) => entry.declaredAnyEntry !== true)) return null
    }
    const conversion =
      storeConversionOf(operation, key, target, conversions) ??
      pairedStoreConversionOf(operation.value.representation, target, conversions, paired?.get(representationKey(target))?.sources)
    if (trace) console.error('[NATIVE-FIELD-WRITE-CONVERSION]', JSON.stringify({ target: fieldWriteCarrier(target), conversion }))
    if (conversion === null) return null
    const previous = targets.get(representationKey(target))
    if (previous !== undefined && previous.conversion !== conversion) return null
    targets.set(representationKey(target), { target, conversion })
  }
  return {
    receiver: operation.receiver.value,
    carrier: representationKey(operation.receiver.representation),
    key,
    value: operation.value.value,
    source: representationKey(operation.value.representation),
    targets: [...targets.values()],
    ...(open === undefined ? {} : { open, forwardedKeys: [key] })
  }
}

const pairedStoreConversionOf = (
  source: Representation,
  target: Representation,
  conversions: ConversionCensus,
  reachable: ReadonlySet<string> | undefined
): ConversionNodeId | null => {
  if (!reachable?.size) return null
  const union = source.kind === 'optional' ? source.payload : source
  if (union.kind !== 'tagged-union') return null
  const values: Representation[] = union.arms.map((arm) => arm.value)
  if (source.kind === 'optional') values.push({ kind: source.absence })
  const viable = new Set(
    values
      .filter((value) => recipeIsMaterializableWithoutPriorSourceGuard(conversions.nodeFor(value, target), conversions.nodeById))
      .map(representationKey)
  )
  if ([...reachable].some((value) => !viable.has(value))) return null
  const node = conversions.assertedUnionFor(source, target, false)
  return node && isMaterializable(node.capability) ? node.id : null
}

/**
 * A store's conversion into one key's slot. A correlated copy
 * (`SetOperation.correlatedSourceFields`) holds, under `key`, only what the
 * source's own field of that key holds; when that field converts into the slot
 * without a check, so does every value the store can actually carry, and the
 * check the union-wide carrier would otherwise need never fails.
 */
const storeConversionOf = (
  operation: SetOperation,
  key: string,
  target: Representation,
  conversions: ConversionCensus
): ConversionNodeId | null => {
  const node = conversions.nodeFor(operation.value.representation, target)
  if (recipeIsMaterializableWithoutPriorSourceGuard(node, conversions.nodeById)) return node.id
  // An own class-method override is stored with its receiver erased. The
  // structural member still has the class receiver in its public frame.
  // Use the same checked, identity-preserving adapter as its inverse read.
  const sourceFrame = abiOfCallee(operation.value.representation)
  if (sourceFrame?.receiver?.kind === 'class-ref' && abiOfCallee(target)?.receiver === null) {
    const method = conversions.nativeMethodFor(operation.value.representation, target)
    if (method && recipeIsMaterializableWithoutPriorSourceGuard(method, conversions.nodeById)) return method.id
  }
  const source = operation.correlatedSourceFields?.find((field) => field.key === key)?.source
  if (source === undefined || !isMaterializable(node.capability)) return null
  return recipeIsMaterializableWithoutPriorSourceGuard(conversions.nodeFor(source, target), conversions.nodeById) ? node.id : null
}

const ownRecordFieldOf = (receiver: Representation, key: string): Representation | null => {
  if (receiver.kind === 'optional' || receiver.kind === 'borrowed-ref')
    return ownRecordFieldOf(receiver.kind === 'optional' ? receiver.payload : receiver.referent, key)
  return receiver.kind === 'record' || receiver.kind === 'record-with-index'
    ? (receiver.fields.find((field) => field.key === key)?.value ?? null)
    : null
}

export const nativeFieldViewWriteSelectionOf = (
  operation: SetOperation,
  keys: readonly string[],
  flow: FieldFlow,
  conversions: ConversionCensus
): NativeFieldViewWrite | null => {
  const keyDomain = [...new Set(keys)].sort()
  const writes = keyDomain.map((key) => nativeFieldViewWriteOf(operation, key, flow, conversions))
  if (writes.length === 0 || writes.some((write) => write === null)) return null
  const targets = new Map<string, NativeFieldViewWrite['targets'][number]>()
  for (const write of writes)
    for (const target of write!.targets) targets.set(target.target === null ? 'no-setter' : representationKey(target.target), target)
  const forwardedKeys = writes.flatMap((write) => write!.forwardedKeys ?? [])
  const open = writes.find((write) => write!.open !== undefined)?.open
  const head = writes[0]
  if (head == null) return null
  const { open: _open, forwardedKeys: _forwarded, ...first } = head
  return {
    ...first,
    keyDomain,
    targets: [...targets.values()],
    ...(open === undefined ? {} : { open, forwardedKeys })
  }
}

const dynamicValue: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }

const nativeFieldViewExtensionCarrierHasStorageIdentity = (value: Representation): boolean => {
  if (value.kind === 'dynamic') return true
  if (value.kind === 'optional') return nativeFieldViewExtensionCarrierHasStorageIdentity(value.payload)
  if (value.kind === 'tagged-union') return value.arms.every(({ value: arm }) => nativeFieldViewExtensionCarrierHasStorageIdentity(arm))
  return nativeCallableDataCarrierHasStorageIdentity(value)
}

/**
 * The carrier a store keeps on an allocation's own extension (its expando or
 * a Document entry): the value's own, with its certified Value materializer.
 * A carrier with no storage identity, or none a dynamic observer could
 * materialize, has none.
 */
const nativeFieldViewExtensionOf = (
  operation: SetOperation,
  conversions: ConversionCensus
): {
  readonly open: NonNullable<NativeFieldViewWrite['open']>
  readonly targets: readonly { readonly target: Representation; readonly conversion: ConversionNodeId }[]
} | null => {
  const carrier = operation.value.representation
  if (!nativeFieldViewExtensionCarrierHasStorageIdentity(carrier)) return null
  const materializer = conversions.nodeFor(carrier, dynamicValue)
  if (!recipeIsMaterializableWithoutPriorSourceGuard(materializer, conversions.nodeById)) return null
  const stored = conversions.nodeFor(carrier, carrier)
  if (!recipeIsMaterializableWithoutPriorSourceGuard(stored, conversions.nodeById)) return null
  return {
    open: { carrier, materializer: materializer.id },
    targets: [
      { target: carrier, conversion: stored.id },
      { target: dynamicValue, conversion: materializer.id }
    ]
  }
}

/**
 * `for (const key in parameters) data[key] = parameters[key]` over a live view
 * target (three's `BufferGeometry.toJSON`): the write counterpart of
 * `nativeFieldViewOpenReadOf`. Every named key keeps its exact slot route; a
 * key outside them is created or overwritten where JavaScript would put it
 * -- the original source's own expando behind a record view, an installed
 * Document's entry, or the plain allocation's expando or index sidecar --
 * and only where every allocation the carrier can hold has such a home
 * (`nativeFieldViewOpenWriteValues`). The value keeps its own carrier there,
 * so a carrier with no storage identity or no certified Value materializer
 * (what a dynamic observer of the key would need) is refused.
 */
export const nativeFieldViewOpenWriteOf = (
  operation: SetOperation,
  flow: FieldFlow,
  conversions: ConversionCensus,
  /** A proven finite key set (`provenKeyTexts`): only its named members keep a slot route. */
  proven?: readonly string[]
): NativeFieldViewWrite | null => {
  if (flow.nativeFieldViewOpenWriteValues?.has(operation.receiver.value) !== true) return null
  const named = flow.nativeFieldViewStorageValues?.get(operation.receiver.value)
  if (named === undefined) return null
  const keyDomain = (proven === undefined ? [...named.keys()] : [...new Set(proven)].filter((key) => named.has(key))).sort()
  const fixed = keyDomain.length === 0 ? null : nativeFieldViewWriteSelectionOf(operation, keyDomain, flow, conversions)
  if (keyDomain.length > 0 && fixed === null) return null
  return nativeFieldViewWriteWithExtension(operation, keyDomain, fixed, conversions)
}

const nativeFieldViewWriteWithExtension = (
  operation: SetOperation,
  keyDomain: readonly string[],
  fixed: NativeFieldViewWrite | null,
  conversions: ConversionCensus
): NativeFieldViewWrite | null => {
  const extension = nativeFieldViewExtensionOf(operation, conversions)
  if (extension === null) return null
  const targets = new Map<string, NativeFieldViewWrite['targets'][number]>()
  for (const target of fixed?.targets ?? []) targets.set(target.target === null ? 'no-setter' : representationKey(target.target), target)
  for (const target of extension.targets) {
    const previous = targets.get(representationKey(target.target))
    if (previous !== undefined && previous.conversion !== target.conversion) return null
    targets.set(representationKey(target.target), target)
  }
  return {
    receiver: operation.receiver.value,
    carrier: representationKey(operation.receiver.representation),
    key: '',
    keyDomain,
    value: operation.value.value,
    source: representationKey(operation.value.representation),
    targets: [...targets.values()],
    openKeys: true,
    open: extension.open,
    ...(fixed?.forwardedKeys === undefined ? {} : { forwardedKeys: fixed.forwardedKeys })
  }
}

/** Independent certification recalculates the complete slot set and each canonical leaf. */
export const nativeFieldViewReceiptMatches = (
  expected: NativeFieldViewRead | NativeFieldViewWrite | null,
  actual: NativeFieldViewRead | NativeFieldViewWrite | undefined
): boolean => {
  if (!expected || !actual || expected.receiver !== actual.receiver || expected.carrier !== actual.carrier || expected.key !== actual.key)
    return false
  if (
    (expected.keyDomain === undefined) !== (actual.keyDomain === undefined) ||
    expected.keyDomain?.length !== actual.keyDomain?.length ||
    expected.keyDomain?.some((key, index) => key !== actual.keyDomain?.[index])
  )
    return false
  if ('sources' in expected && 'sources' in actual) {
    // The same routes, compared as a set: each source carrier appears once in
    // a read, and the publication pass and certification can meet a read's
    // allocations in different orders. A receipt listing the identical
    // (source, conversion) pairs in another order is the same proof; a
    // differing pair still refuses.
    const held = new Map(actual.sources.map((entry) => [representationKey(entry.source), entry.conversion]))
    const checked = new Map(actual.receiverReads?.map((entry) => [entry.receiver, entry]))
    return (
      expected.originalAllocationRead === actual.originalAllocationRead &&
      expected.originalAbsent === actual.originalAbsent &&
      expected.openKeys === actual.openKeys &&
      expected.result === actual.result &&
      expected.sources.length === actual.sources.length &&
      held.size === actual.sources.length &&
      expected.sources.every((entry) => held.get(representationKey(entry.source)) === entry.conversion) &&
      checked.size === (actual.receiverReads?.length ?? 0) &&
      checked.size === (expected.receiverReads?.length ?? 0) &&
      (expected.receiverReads ?? []).every((entry) => {
        const found = checked.get(entry.receiver)
        return found?.checked === entry.checked && found.lift === entry.lift
      })
    )
  }
  if ('targets' in expected && 'targets' in actual) {
    // As for reads, publication and certification can visit allocations in
    // different orders. The native adapter dispatches by target, never by
    // position. Consume each exact target/conversion pair once, including
    // the no-setter route, without admitting duplicates or missing routes.
    const held = new Map(actual.targets.map((entry) => [entry.target === null ? null : representationKey(entry.target), entry.conversion]))
    return (
      expected.value === actual.value &&
      JSON.stringify(expected.originalAllocations ?? []) === JSON.stringify(actual.originalAllocations ?? []) &&
      expected.source === actual.source &&
      expected.openKeys === actual.openKeys &&
      JSON.stringify(expected.forwardedKeys ?? []) === JSON.stringify(actual.forwardedKeys ?? []) &&
      (expected.open === undefined
        ? actual.open === undefined
        : actual.open !== undefined &&
          expected.open.materializer === actual.open.materializer &&
          representationKey(expected.open.carrier) === representationKey(actual.open.carrier)) &&
      expected.targets.length === actual.targets.length &&
      held.size === actual.targets.length &&
      expected.targets.every((entry) => {
        const key = entry.target === null ? null : representationKey(entry.target)
        return held.get(key) === entry.conversion && held.delete(key)
      })
    )
  }
  return false
}
