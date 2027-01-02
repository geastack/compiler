import { nativeReflectFieldTransportOf } from './native-reflect-field.js'
import { unsharedDictionaryPairOf } from './convert-carriers.js'
import { canonicalIndexLiteral } from '../representation/array-index.js'
import { objectPrototypeMemberNames, staticOwnFieldsOf } from '../representation/record-fields.js'
import { indexedRecordViewOf, spreadFieldRecordReceiverOf } from './certify/carrier-keys.js'
import type { DeclarationId, FunctionId, IrValueId, PhysicalBodyId, StructuralTypeId } from '../identity/ids.js'
import { classLayoutOfCopy, classLayoutsConstructedBy, type ClassLayout, type PhysicalClassLayout } from '../projection/classes.js'
import type { BindingPlacement } from '../projection/bindings.js'
import { classMemberOf, declaredRecordFieldOf } from '../projection/fields.js'
import { classPrototypeReadOf } from '../projection/class-prototype.js'
import type { RepresentationDeriver } from '../representation/derive.js'
import type { CallableAbi, RecordField, Representation } from '../representation/model.js'
import { isOpenDocument, representationKey } from '../representation/model.js'
import type { ConstantOperation, IrBody, IrOperand, IrOperation } from './model.js'
import { observesNativeCarrierOnly, operandsOfIrOperation, resultOfIrOperation } from './queries.js'
import { conversionNodeIdOf, type ConversionCensus } from '../conversion/nodes.js'
import { transfersNativeStorage, type ConversionNode } from '../conversion/algebra.js'
import { nativeViewOriginsOf } from '../conversion/native-view-origins.js'
import { hostObjectWalkedSourcesOf } from './host-template-conversions.js'
import { nativeFieldViewIdentityTransportOf } from '../conversion/native-field-view.js'
import { recipeClosureOf } from '../conversion/recipe-closure.js'
import { nativePayloadTransportMatches } from '../conversion/native-payload-transport.js'
import { nativeFieldViewBodyCitationsOf } from './native-field-view-facts.js'
import { nativeArrayCallbackFrameOf } from './native-array-callback-frame.js'
import { iterableTemplateReadsOf } from './native-method-frames.js'
import { hostTemplateFrameOf, nativeCallFrameOf, nativeIteratorMethodFrameOf, receivedCallArguments } from './call-entry.js'
import { censusClassStaticFieldSlots, staticFieldSlotOf } from './class-static-fields.js'
import { classConstructorBodyMatches, constructMatchesAbi } from './construct-entry.js'
import { nativeArrayTransportOf } from './native-array-transport.js'
import { nativeDictionaryTransportOf } from './native-dictionary-transport.js'
import { nativeRecordIndexHasPropertyOf, nativeRecordIndexTransportOf } from './native-record-index-transport.js'
import { nativeSequenceTransportOf } from './native-sequence-transport.js'
import { nativeCallableBindTransportOf } from './native-callable-bind.js'
import { hasNativePropertyLayout } from './native-fixed-layout.js'
import { nativeKeyQueryOf } from './native-key-query.js'
import { nativeCarrierPredicateOf } from './native-carrier-predicate.js'
import { nativeMergeTransportMatches } from './native-merge-transport.js'
import { nativeCallableFlowOf } from './callable-class-flow.js'
import { nativeGenericCallEntriesOf } from './generic-call-entry.js'
import { nativeSuperInitializationOf } from './native-class-initialization.js'
import { nativeClassAccessorEntryOf } from './native-class-accessor.js'
import { nativeClassConstructionOf } from './native-class-construction.js'
import { nativeCollectionSeedOf } from './native-collection-seed.js'
import { nativeHostConstructionOf } from './native-host-construction.js'
import { closePhysicalClassReflection } from './physical-class-reflection.js'
import { absentClassArmRead, classFamilyLacksKey } from './absent-class-arm.js'
import type { ProgramConversionRecipe } from './program-conversions.js'
import { nativeAbsentPropertyReadOf } from './native-absent-property.js'
import { isPrivateNameKey } from '../semantics/model/structural-types.js'
import { createUnobservedCallableInputs } from './unobserved-callable-inputs.js'
import { mapValues } from '../collection-lists.js'

// Not a type guard on purpose: narrowing `abi.result` by its `kind` would hand
// the later `Representation` consumers a void-less sub-union of the carrier.
const returnsVoid = (abi: CallableAbi): boolean => abi.result.kind === 'void'

/** A constructor carrier's own construct convention, seen through presence and borrowing; see its use in `closedConstructOperations`. */
const constructorCarrierOf = (
  representation: Representation
): Extract<Representation, { readonly kind: 'constructor-family' | 'constructor-value-dispatch' }> | null => {
  if (representation.kind === 'optional') return constructorCarrierOf(representation.payload)
  if (representation.kind === 'borrowed-ref') return constructorCarrierOf(representation.referent)
  return representation.kind === 'constructor-family' || representation.kind === 'constructor-value-dispatch' ? representation : null
}

/** Complete retention choices for a generated native object's protocol. */

export type ReflectionDemandLevel = 'keys-only' | 'full'

export type ReflectionFieldOperation = 'read' | 'write' | 'native-read' | 'native-write' | 'descriptor' | 'define'
export type ReflectionFieldOperations = ReadonlyMap<string, ReadonlySet<ReflectionFieldOperation>>

export interface ReflectionDemand {
  readonly level: ReflectionDemandLevel
  /** Missing means unrestricted. An explicit map is the sealed per-field operation demand. */
  readonly fieldOperations?: ReflectionFieldOperations
  readonly reasons: ReadonlySet<string>
  readonly representations: ReadonlySet<string>
}

export interface ReflectionExposure {
  readonly classes: ReadonlyMap<DeclarationId, ReflectionDemand>
  readonly records: ReadonlyMap<StructuralTypeId, ReflectionDemand>
  readonly byRepresentation: ReadonlyMap<string, ReflectionDemand>
  readonly complete: boolean
  /** Opt-in provenance of full-demand propagation; it never changes the demand decision. */
  readonly boundaries?: {
    readonly origins: readonly { readonly reason: string; readonly carrier: Representation; readonly operation: IrOperation | null }[]
    readonly affecting: ReadonlyMap<string, ReadonlySet<number>>
    /** Reverse propagation edges let diagnostics recover later causes through already-expanded surfaces. */
    readonly parents: ReadonlyMap<string, ReadonlySet<string>>
    /** Loss reasons from the callable census over these exact bodies and layouts. */
    readonly callableReads: readonly { readonly operation: Extract<IrOperation, { kind: 'get' }>; readonly reason: string }[]
  }
}

export interface ReflectionExposureOptions {
  readonly programConversions?: readonly ProgramConversionRecipe[]
  readonly wellKnownSymbols?: ReadonlyMap<DeclarationId, string>
  readonly physicalClasses?: ReadonlyMap<DeclarationId, PhysicalClassLayout>
  readonly representations: readonly Representation[]
  readonly shakeComplete: boolean
  readonly placements?: ReadonlyMap<DeclarationId, BindingPlacement>
  readonly conversions?: Pick<ConversionCensus, 'nodeById'>
  /**
   * Conversions a virtual dispatch adapter performs outside every IR body
   * (`VirtualFamilyVerdict.protocolBoundaries`): each one is a dynamic
   * boundary exactly like a `convert` operation between the same carriers.
   */
  readonly adapterBoundaries?: readonly { readonly source: Representation; readonly target: Representation }[]
  readonly trace?: boolean
}

/**
 * Remove a computed-read candidate whose receiver did not receive a sealed
 * keys-only demand.  This is deliberately a post-census operation: the
 * lowering recipe owns finite-key and conversion eligibility, while this
 * authority decides whether the receiver's emitted protocol makes that recipe
 * available.  Missing rows fail closed and leave the ordinary dynamic read.
 */
export const finalizeTypedComputedReads = (
  bodies: ReadonlyMap<PhysicalBodyId, IrBody>,
  exposure: ReflectionExposure
): ReadonlyMap<PhysicalBodyId, IrBody> => {
  const finalized = new Map<PhysicalBodyId, IrBody>()
  let changedAny = false
  for (const [bodyId, body] of bodies) {
    let changed = false
    const blocks = new Map(body.blocks)
    for (const [blockId, block] of body.blocks) {
      let blockChanged = false
      const operations = block.operations.map((operation) => {
        if (operation.kind !== 'get' || operation.typedComputedRead === undefined) return operation
        // Peeled exactly as `typedComputedReadRecipeOf` peels before storing
        // `recipe.receiver`: an optional-wrapped receiver's recipe describes
        // the payload record it will already have been unwrapped to by the
        // time `emitGet` renders it, so the match here has to compare against
        // that same peeled key, not the still-optional operation field.
        const peeledReceiver =
          operation.receiver.representation.kind === 'optional'
            ? operation.receiver.representation.payload
            : operation.receiver.representation
        const receiverKey = representationKey(peeledReceiver)
        const resultKey = representationKey(operation.result.representation)
        const shapeId = typedComputedReadShapeOf(operation.receiver.representation)
        const demand = shapeId === null ? undefined : exposure.records.get(shapeId)
        const recipe = operation.typedComputedRead
        // A numeric lookup on a dense tuple cannot name its synthetic
        // length. Observing that length introduces neither a slot nor a write,
        // even when a shared tuple retains the identity of nested records.
        const numericTuple =
          peeledReceiver.kind === 'record' &&
          (peeledReceiver.ownership === 'owned' || peeledReceiver.ownership === 'shared-refcount') &&
          operation.key.representation.kind === 'scalar' &&
          operation.key.representation.domain === 'number' &&
          peeledReceiver.fields.every((field, index) => field.required && field.key === String(index))
        // Metadata for native reads of this same layout cannot introduce
        // another key. Writes, alternate views and unrestricted exposure can.
        const readsOnly =
          demand?.fieldOperations !== undefined &&
          demand.reasons.size === 1 &&
          demand.reasons.has('named-field-operation') &&
          demand.representations.size === 1 &&
          demand.representations.has(receiverKey) &&
          [...demand.fieldOperations].every(
            ([key, uses]) => uses.size === 1 && (uses.has('native-read') || (numericTuple && key === 'length' && uses.has('read')))
          )
        if (
          exposure.complete &&
          recipe.kind === 'closed-record' &&
          recipe.receiver === receiverKey &&
          recipe.result === resultKey &&
          // A declared-member read (`declaredMembers`) and a literal-key read
          // whose arms came from the KEY's own closed type (`receiverBounded`
          // absent) are both a direct load of ONE NAMED field the recipe
          // already proved exists -- neither enumerates or bounds itself by
          // "every field this receiver has". `full` demand exists to gate the
          // OTHER variant (`receiverBounded` present, `typed-property-
          // access.ts`'s `receiverBoundedPropertyKeyOf` fallback), whose arms
          // are exactly `peeledReceiver.fields` and so is sound only when
          // nothing else can make this receiver answer a field outside that
          // list -- what `keys-only` certifies. A tuple's
          // `element[Offset.nameLength]` reads (an on-demand binary parser)
          // are the first variant: the key is an enum member, a literal `2`
          // on the KEY's type, not a receiver-field enumeration,
          // so demand elsewhere on the SAME by-value tuple shape (measured:
          // 'full', from an unrelated dynamic use of the parsed array) must
          // not strip a read that never depended on that certification.
          (demand?.level === 'keys-only' || readsOnly || (recipe.receiverBounded === undefined && shapeId !== null))
        )
          return operation
        blockChanged = true
        changed = true
        const { typedComputedRead: _typedComputedRead, ...withoutRecipe } = operation
        return withoutRecipe
      })
      if (blockChanged) blocks.set(blockId, { ...block, operations })
    }
    if (changed) changedAny = true
    finalized.set(bodyId, changed ? { ...body, blocks } : body)
  }
  return changedAny ? finalized : bodies
}

/**
 * The record layout a sealed computed read switches over: a record's own, or
 * an interface's generated layout (`typed-property-access.ts`'s
 * `declaredMemberReadRecipeOf`). Its demand row is what finalization asks.
 */
/**
 * Peels one `optional` layer before asking, the same way `typed-property-
 * access.ts`'s `typedComputedReadRecipeOf` peels it before building the
 * recipe: a bounds-unchecked array/tuple read (`this.elements[i]!`) is
 * `optional` at this compiler's own physical layer regardless of what the
 * checker's static type says, and `emitGet` unwraps it before ever
 * consulting a recipe, so the demand row this function keys on must be the
 * SAME shape id the peeled recipe was built against -- otherwise a
 * receiver reached only through such a read publishes to a shape id no
 * recipe (peeled or not) is ever compared against, and the row it should
 * share with a directly-typed sibling read never accumulates.
 */
const typedComputedReadShapeOf = (receiver: Representation): StructuralTypeId | null => {
  const peeled = receiver.kind === 'optional' ? receiver.payload : receiver
  return peeled.kind === 'record' || (peeled.kind === 'native-record-ref' && peeled.native === null)
    ? (peeled.shapeId as StructuralTypeId)
    : null
}

const objectSurfacesOf = (representation: Representation): readonly Representation[] => {
  switch (representation.kind) {
    case 'record':
    case 'record-with-index':
    case 'class-ref':
    case 'native-record-ref':
    case 'array-object':
    case 'keyed-collection':
    case 'dictionary':
    case 'native-handle':
      return [representation]
    case 'borrowed-ref':
      return objectSurfacesOf(representation.referent)
    case 'optional':
      return objectSurfacesOf(representation.payload)
    case 'tagged-union':
      return representation.arms.flatMap((arm) => objectSurfacesOf(arm.value))
    case 'proxy-object':
      return [...objectSurfacesOf(representation.target), ...objectSurfacesOf(representation.handler)]
    default:
      return []
  }
}

/** Direct representation children that may contain another native object surface. */
const directChildrenOf = (
  representation: Representation,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  deriver: RepresentationDeriver | null
): readonly Representation[] => {
  switch (representation.kind) {
    case 'optional':
      return [representation.payload]
    case 'borrowed-ref':
      return [representation.referent]
    case 'tagged-union':
      return representation.arms.map((arm) => arm.value)
    case 'function':
    case 'function-family':
    case 'constructor-family':
    case 'constructor-value-dispatch':
    case 'function-value-dispatch':
    case 'function-value-family':
      return callableChildrenOf(representation.abi)
    case 'function-and-constructor':
      return [...callableChildrenOf(representation.call), ...callableChildrenOf(representation.construct)]
    case 'iterator':
    case 'async-generator':
      return [representation.element, representation.resume, representation.completion]
    case 'promise':
      return [representation.value]
    case 'native-sequence':
      return [representation.element]
    case 'dense-buffer':
      return [representation.element]
    case 'proxy-object':
      return [representation.target, representation.handler]
    case 'record':
      return [...representation.fields.map((field) => field.value), ...representation.accessors.map((accessor) => accessor.value)]
    case 'record-with-index':
      return [...representation.fields.map((field) => field.value), ...representation.indexes.map((index) => index.value)]
    case 'class-ref': {
      const layout = classes.get(representation.declaration)
      // A boxed instance answers a dynamic read of a prototype method with the
      // method itself (the class's `gea_getPrototypeProperty` boxes it), so a
      // dynamic caller can invoke it and receive its result. The method's
      // convention is therefore one of the instance's published values; its
      // result is what `publishedChildrenOf` keeps of it. Without this a record
      // returned by such a method had no own-field protocol, the box adapter
      // could not carry it, and the boxed method was not callable at all.
      const methods = layout?.methods.flatMap((method) => (method.representation ? [method.representation] : [])) ?? []
      if (layout?.nativeStorage !== undefined) {
        const raw = deriver?.layoutOf(representation.shapeId as StructuralTypeId)
        return [
          ...methods,
          ...layout.nativeStorage.fields.map((field) => field.value),
          ...layout.staticFields.flatMap((field) => (field.representation ? [field.representation] : [])),
          ...(raw?.kind === 'record' ? raw.accessors.map((accessor) => accessor.value) : []),
          ...(raw?.kind === 'record-with-index' ? raw.indexes.map((index) => index.value) : [])
        ]
      }
      return [
        ...methods,
        ...(layout?.fields.flatMap((field) => (field.representation ? [field.representation] : [])) ?? []),
        ...(layout?.staticFields.flatMap((field) => (field.representation ? [field.representation] : [])) ?? []),
        ...(deriver ? [deriver.layoutOf(representation.shapeId as StructuralTypeId)] : [])
      ]
    }
    case 'native-record-ref':
      return deriver ? [deriver.layoutOf(representation.shapeId as StructuralTypeId)] : []
    case 'array-object':
      return [representation.element, ...(representation.extension ?? []).map((field) => field.value)]
    case 'dictionary':
      return [representation.value]
    case 'keyed-collection':
      return representation.value ? [representation.key, representation.value] : [representation.key]
    case 'native-handle':
      return [representation.call, representation.construct].flatMap((abi) => (abi ? callableChildrenOf(abi) : []))
    default:
      return []
  }
}

const callableChildrenOf = (abi: CallableAbi): readonly Representation[] => [
  abi.result,
  ...(abi.receiver ? [abi.receiver] : []),
  ...abi.parameters.map((parameter) => parameter.value)
]

/**
 * Publishing a callable publishes its possible return values, not objects
 * merely named by its input convention. Those inputs arrive from the caller;
 * the call operation accounts for their exposure. Decoding an argument into
 * a native frame does not publish that frame's fields back to dynamic code.
 * Keep the full type inventory in directChildrenOf for candidate discovery.
 *
 * A callable parameter is the exception: a dynamic caller passes its own
 * function there, and decoding it installs the adapter that boxes that
 * parameter's inputs out to it (`DynamicCarrier<CallableObject>`), so those
 * inputs are published exactly as a `convert` to the parameter's convention
 * publishes them. Sakura's untyped `dom.addEventListener('pointerdown', (e) =>
 * e.button)` reaches a typed `HostListener` slot that way, and its event
 * class had no field protocol for the listener's read.
 */
const publishedChildrenOf = (
  representation: Representation,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  deriver: RepresentationDeriver | null
): readonly Representation[] => {
  const withCallbackInputs = (abi: CallableAbi): readonly Representation[] => [
    abi.result,
    ...abi.parameters.flatMap((parameter) => {
      const callback = unwrappedCallableAbi(parameter.value)
      return callback === null ? [] : callableAdapterInputsOf(null, callback)
    })
  ]
  switch (representation.kind) {
    case 'function':
    case 'function-family':
    case 'constructor-family':
    case 'constructor-value-dispatch':
    case 'function-value-dispatch':
    case 'function-value-family':
      return withCallbackInputs(representation.abi)
    case 'function-and-constructor':
      return [...withCallbackInputs(representation.call), ...withCallbackInputs(representation.construct)]
    case 'native-handle':
      return [representation.call, representation.construct].flatMap((abi) => (abi ? withCallbackInputs(abi) : []))
    case 'class-ref': {
      // A `#private` element is reachable only from the class's own body,
      // never by dynamic code holding the instance: the reflected protocol
      // leaves it out (`records.ts`), so publishing the instance publishes
      // none of what it holds there. An HTTP framework's Context keeps the router's
      // `#matchResult` that way; walking it made every handler tuple in the
      // router fully reflected.
      const layout = classes.get(representation.declaration)
      if (layout?.nativeStorage === undefined) return directChildrenOf(representation, classes, deriver)
      const raw = deriver?.layoutOf(representation.shapeId as StructuralTypeId)
      const visible = <T extends { readonly key: string }>(members: readonly T[]): readonly T[] =>
        members.filter((member) => !isPrivateNameKey(member.key))
      return [
        ...visible(layout.methods).flatMap((method) => (method.representation ? [method.representation] : [])),
        ...visible(layout.nativeStorage.fields).map((field) => field.value),
        ...layout.staticFields.flatMap((field) => (field.representation ? [field.representation] : [])),
        ...(raw?.kind === 'record' ? visible(raw.accessors).map((accessor) => accessor.value) : []),
        ...(raw?.kind === 'record-with-index' ? raw.indexes.map((index) => index.value) : [])
      ]
    }
    default:
      return directChildrenOf(representation, classes, deriver)
  }
}

const callableAbiOf = (representation: Representation): CallableAbi | null => {
  switch (representation.kind) {
    case 'function':
    case 'function-family':
    case 'function-value-dispatch':
    case 'function-value-family':
      return representation.abi
    case 'function-and-constructor':
      return representation.call
    default:
      return null
  }
}

/** A callable value does not publish the values its signature says it could return. */
const isCallableCarrier = (representation: Representation): boolean => {
  switch (representation.kind) {
    case 'function':
    case 'function-family':
    case 'function-value-dispatch':
    case 'function-value-family':
    case 'constructor-family':
    case 'constructor-value-dispatch':
    case 'function-and-constructor':
      return true
    case 'optional':
      return isCallableCarrier(representation.payload)
    case 'borrowed-ref':
      return isCallableCarrier(representation.referent)
    case 'tagged-union':
      return representation.arms.every((arm) => arm.value.kind === 'undefined' || arm.value.kind === 'null' || isCallableCarrier(arm.value))
    default:
      return false
  }
}

/** Holding a deferred result does not inspect its payload. Actual invocation,
 * stepping, awaiting and publication operations below own that demand. */
const isDeferredCarrier = (representation: Representation): boolean => {
  if (
    isCallableCarrier(representation) ||
    representation.kind === 'iterator' ||
    representation.kind === 'async-generator' ||
    representation.kind === 'promise'
  )
    return true
  if (representation.kind === 'optional') return isDeferredCarrier(representation.payload)
  if (representation.kind === 'borrowed-ref') return isDeferredCarrier(representation.referent)
  return (
    representation.kind === 'tagged-union' &&
    representation.arms.every((arm) => arm.value.kind === 'undefined' || arm.value.kind === 'null' || isDeferredCarrier(arm.value))
  )
}

const abiMatches = (left: CallableAbi, right: CallableAbi): boolean =>
  left.restFrom === right.restFrom &&
  left.argumentsFrame === right.argumentsFrame &&
  representationKey(left.result) === representationKey(right.result) &&
  (left.receiver === null
    ? right.receiver === null
    : right.receiver !== null && representationKey(left.receiver) === representationKey(right.receiver)) &&
  left.parameters.length === right.parameters.length &&
  left.parameters.every((parameter, index) => {
    const counterpart = right.parameters[index]
    return counterpart !== undefined && representationKey(parameter.value) === representationKey(counterpart.value)
  })

const constantsOf = (operations: readonly IrOperation[]): ReadonlyMap<string, ConstantOperation> => {
  const result = new Map<string, ConstantOperation>()
  for (const operation of operations) if (operation.kind === 'constant') result.set(String(operation.result.id), operation)
  return result
}

const keyOf = (operand: IrOperand | null, constants: ReadonlyMap<string, ConstantOperation>): string | null => {
  if (!operand) return null
  const constant = constants.get(String(operand.value))
  return constant && (constant.literal === 'string' || constant.literal === 'number') ? constant.text : null
}

const receiverOf = (operation: IrOperation): IrOperand | null => {
  switch (operation.kind) {
    case 'get':
    case 'set':
    case 'delete':
    case 'has-property':
    case 'define-own-property':
    case 'own-property-keys':
    case 'get-iterator':
      return operation.receiver
    default:
      return null
  }
}

const keyOperandOf = (operation: IrOperation): IrOperand | null => {
  switch (operation.kind) {
    case 'get':
    case 'set':
    case 'delete':
    case 'has-property':
    case 'define-own-property':
      return operation.key
    default:
      return null
  }
}

interface ReflectionRelative {
  readonly declaration: DeclarationId
  readonly instance: Representation
  readonly ancestor: boolean
}

// Named operations used to scan the program's entire class table twice per
// field. Walk each inheritance chain once. A missing base can still be named
// by a receiver, and cyclic input must terminate just like an ordinary chain.
const familyIndexOf = (classes: ReadonlyMap<DeclarationId, ClassLayout>) => {
  const index = new Map<DeclarationId, Map<DeclarationId, ReflectionRelative>>()
  const order = new Map<DeclarationId, number>()
  const add = (owner: DeclarationId, declaration: DeclarationId, ancestor: boolean): void => {
    const instance = classes.get(declaration)?.instance
    if (!instance) return
    let family = index.get(owner)
    if (!family) index.set(owner, (family = new Map()))
    if (ancestor || !family.has(declaration)) family.set(declaration, { declaration, instance, ancestor })
  }
  for (const id of classes.keys()) {
    order.set(id, order.size)
    const seen = new Set<DeclarationId>()
    for (let base: DeclarationId | null = id; base !== null && !seen.has(base); base = classes.get(base)?.base ?? null) {
      seen.add(base)
      add(id, base, true)
      add(base, id, false)
    }
  }
  const families = new Map<DeclarationId, readonly ReflectionRelative[]>()
  for (const [id, family] of index)
    families.set(
      id,
      [...family.values()].sort((a, b) => order.get(a.declaration)! - order.get(b.declaration)!)
    )
  return families
}

const valueRepresentationOf = (operation: IrOperation): Representation | null => {
  switch (operation.kind) {
    case 'get':
      return operation.result.representation
    case 'set':
    case 'define-own-property':
      return operation.value.representation
    default:
      return null
  }
}

/**
 * A write the emitter lands in the declared member's own storage, converting
 * the value through the census node for exactly `value -> field` -- the
 * mirror of the read side's payload-transport allowance.
 *
 * Shader-uniform stores are the shape: `uniforms.map.value = texture`,
 * `uniforms.color.value = material.color`, and so on. The uniform record's
 * `value` is a native sum of every carrier the program writes into it, and
 * the stored class instance enters it through
 * `gea::native-sum::inject-alternative` -- `Sum::ofArm<k>(ref)`, which neither
 * allocates, nor touches a field protocol, nor changes the payload it wraps.
 * Treated as an unproven slot, each such store published the written value's
 * whole carrier graph although the emitted C++ is one typed member
 * assignment; a later dynamic use of the uniform is censused on the sum
 * carrier itself and reaches every arm from there.
 *
 * A `define-own-property` qualifies only with the default data descriptor --
 * for this allowance AND for the exact-carrier and static-slot proofs beside
 * it. That is the emitter's own condition (`emit-properties.ts`'s
 * `isDefaultDataDescriptor`) for taking the ordinary member store. Any other
 * descriptor has no native member spelling at all: `emitFieldStoreLines`
 * admits it only into a `dictionary` table or a record's index sidecar, and
 * `recordIndexSidecarTableOf` declines a key the struct declares, so a
 * declared slot's non-default definition is either refused at emission or
 * lands in a sidecar whose non-disjoint spelling
 * (`emitRecordIndexSidecarStore`) boxes the value into a
 * `gea::PropertyDescriptor` for `gea_defineOwnField`. Neither is the typed
 * member store this census would otherwise be certifying.
 */
const storesIntoDeclaredSlot = (operation: IrOperation): boolean =>
  operation.kind === 'set' ||
  (operation.kind === 'define-own-property' &&
    operation.attributes.writable &&
    operation.attributes.enumerable &&
    operation.attributes.configurable)

const callMatchesAbi = (operation: Extract<IrOperation, { readonly kind: 'call' }>, abi: CallableAbi): boolean => {
  const resultMatches = returnsVoid(abi)
    ? operation.result === null
    : operation.result !== null && representationKey(operation.result.representation) === representationKey(abi.result)
  const receiverMatches =
    abi.receiver === null
      ? operation.receiver === null
      : operation.receiver !== null && representationKey(operation.receiver.representation) === representationKey(abi.receiver)
  return (
    resultMatches &&
    receiverMatches &&
    operation.arguments.length === abi.parameters.length &&
    operation.arguments.every(
      (argument, index) => representationKey(argument.representation) === representationKey(abi.parameters[index]!.value)
    )
  )
}

const unwrappedCallableAbi = (representation: Representation): CallableAbi | null => {
  if (representation.kind === 'optional') return unwrappedCallableAbi(representation.payload)
  if (representation.kind === 'borrowed-ref') return unwrappedCallableAbi(representation.referent)
  return callableAbiOf(representation)
}

/**
 * The inputs a callable adapter from `sourceAbi` to `targetAbi` converts, and
 * so may hand a dynamic source listener: every target input the source does
 * not state in the target's own carrier.
 *
 * A source whose own convention declares no receiver is never handed the
 * target's: the adapter ignores it (`emit-narrowing.ts`'s `resultAdapterOf`,
 * `ignoresReceiver`), which is how an arrow keeps its lexical `this` in a
 * method slot. An event library's async iterator class stores exactly such
 * arrows as `this: EventEmitter` listeners, and promoting that receiver
 * published every emitter subclass and all their fields reach -- loggers and
 * connections -- to full reflection, refusing their `this.method.bind(this)`
 * calls. An input the source convention states in the target's own carrier is
 * forwarded unchanged; only a converted one can reach a dynamic listener.
 */
const callableAdapterInputsOf = (
  sourceAbi: CallableAbi | null,
  targetAbi: CallableAbi,
  // Target parameter positions the source body is proven never to observe
  // (`unobserved-callable-inputs.ts`): the adapter's conversion of such an
  // input is dropped unread, so it publishes nothing.
  ignored: ((index: number) => boolean) | null = null
): readonly Representation[] => {
  // A class input carried beside `dynamic` -- three's `renderer` slot, joined
  // from the JS declaration's unresolved JSDoc type and the typed one, is
  // `WebGLRenderer | any` -- narrowed to exactly that class for a listener that
  // states it: the class arm passes through as itself, and a dynamic arm is
  // unboxed by the class's identity test, never adopted through a view (a class
  // has no Document adoption). Neither reads a field of the instance, so the
  // listener sees a typed value and the adapter publishes nothing; whoever
  // boxed a dynamic arm published it there.
  const narrowedToOwnClassArm = (target: Representation, source: Representation | undefined): boolean =>
    source !== undefined &&
    source.kind === 'class-ref' &&
    target.kind === 'tagged-union' &&
    target.arms.some((arm) => representationKey(arm.value) === representationKey(source)) &&
    target.arms.every((arm) => arm.value.kind === 'dynamic' || representationKey(arm.value) === representationKey(source))
  const forwarded = (target: Representation, source: Representation | undefined): boolean =>
    source !== undefined && (representationKey(source) === representationKey(target) || narrowedToOwnClassArm(target, source))
  const inputs: Representation[] = []
  if (
    targetAbi.receiver !== null &&
    (sourceAbi === null || (sourceAbi.receiver !== null && !forwarded(targetAbi.receiver, sourceAbi.receiver)))
  )
    inputs.push(targetAbi.receiver)
  targetAbi.parameters.forEach((parameter, index) => {
    const source =
      sourceAbi !== null && sourceAbi.restFrom === targetAbi.restFrom && sourceAbi.argumentsFrame === targetAbi.argumentsFrame
        ? sourceAbi.parameters[index]?.value
        : undefined
    if (!forwarded(parameter.value, source) && ignored?.(index) !== true) inputs.push(parameter.value)
  })
  return inputs
}

/**
 * The inputs of the installed callable adapter a member store or read
 * performs inline between two native conventions, or `null` when the pair is
 * not two native callables joined by an installed conversion. The adapter is
 * the same one a `convert` installs, so it publishes exactly what that
 * `convert` would (`callableAdapterInputsOf`) and never the callable's own
 * result graph. A router's `this.match = match` stores a receiver-less arrow
 * into a regular-expression router's `this`-stating `match` slot; as an unproven slot value it
 * published every handler tuple the router returns.
 */
const inlineCallableAdapterInputsOf = (
  source: Representation,
  target: Representation,
  node: ConversionNode | null | undefined,
  ignored: ((index: number) => boolean) | null = null
): readonly Representation[] | null => {
  const sourceAbi = unwrappedCallableAbi(source)
  const targetAbi = unwrappedCallableAbi(target)
  if (sourceAbi === null || targetAbi === null || node === null || node === undefined) return null
  if (node.capability.kind !== 'atom' && node.capability.kind !== 'static') return null
  if (representationKey(node.source) !== representationKey(source) || representationKey(node.target) !== representationKey(target))
    return null
  return callableAdapterInputsOf(sourceAbi, targetAbi, ignored)
}

const promote = (
  rows: Map<string, { level: ReflectionDemandLevel; reasons: Set<string>; representations: Set<string> }>,
  representation: Representation,
  reason: string,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  deriver: RepresentationDeriver | null,
  families: ReadonlyMap<DeclarationId, readonly ReflectionRelative[]>,
  visited: Set<string>,
  publishedChildrenCache: Map<string, readonly Representation[]>,
  observe?: (representation: string, parent: string | null) => void
): void => {
  const work: {
    readonly value: Representation
    readonly reason: string
    readonly parent: string | null
    readonly inheritedProtocolOnly?: boolean
  }[] = []
  const enqueueNativeChildren = (value: Representation, childReason: string, parent: string | null = null): void => {
    const directSurfaces = objectSurfacesOf(value)
    if (directSurfaces.length > 0) {
      for (const surface of directSurfaces) work.push({ value: surface, reason: childReason, parent })
      return
    }
    const pending = [value]
    const pendingSeen = new Set<string>()
    while (pending.length > 0) {
      const next = pending.pop()
      if (!next) continue
      const identity = representationKey(next)
      if (pendingSeen.has(identity)) continue
      pendingSeen.add(identity)
      const surfaces = objectSurfacesOf(next)
      if (surfaces.length > 0) {
        for (const surface of surfaces) work.push({ value: surface, reason: childReason, parent })
      } else {
        const children = publishedChildrenCache.get(identity) ?? publishedChildrenOf(next, classes, deriver)
        publishedChildrenCache.set(identity, children)
        pending.push(...children)
      }
    }
  }
  enqueueNativeChildren(representation, reason)
  while (work.length > 0) {
    const item = work.pop()
    if (!item) continue
    const surfaces = objectSurfacesOf(item.value)
    for (const surface of surfaces) {
      const key = representationKey(surface)
      observe?.(key, item.parent)
      const row = rows.get(key) ?? { level: 'keys-only', reasons: new Set<string>(), representations: new Set<string>() }
      row.level = 'full'
      row.reasons.add(item.reason)
      row.representations.add(key)
      rows.set(key, row)
      // A base hook is needed to service the exposed descendant's inherited
      // fields. That support does not publish an arbitrary base instance and
      // therefore cannot expose sibling subclasses. Keep separate expansion
      // states: a later actual base escape must still visit its descendants.
      const expansion = `${item.inheritedProtocolOnly ? 'inherited' : 'instances'}:${key}`
      if (visited.has(expansion)) continue
      visited.add(expansion)
      if (surface.kind === 'class-ref') {
        for (const relative of families.get(surface.declaration) ?? []) {
          if (relative.declaration === surface.declaration) continue
          if (relative.ancestor)
            work.push({
              value: relative.instance,
              reason: `${item.reason}:inherited-protocol`,
              parent: key,
              inheritedProtocolOnly: true
            })
          else if (!item.inheritedProtocolOnly) work.push({ value: relative.instance, reason: `${item.reason}:class-family`, parent: key })
        }
      }
      const identity = representationKey(surface)
      const children = publishedChildrenCache.get(identity) ?? publishedChildrenOf(surface, classes, deriver)
      publishedChildrenCache.set(identity, children)
      for (const child of children) enqueueNativeChildren(child, `${item.reason}:nested`, key)
      if (surface.kind === 'record' || surface.kind === 'record-with-index' || surface.kind === 'native-record-ref')
        for (const child of children)
          for (const input of writableCallableFieldInputsOf(child)) enqueueNativeChildren(input, `${item.reason}:callable-field-input`, key)
    }
  }
}

/**
 * A fully reflected record's fields are writable by code the program cannot
 * see, and a function it stores into a callable field is one the typed code
 * then calls through the checked adapter over it (`DynamicCarrier<
 * CallableObject>`), which boxes every argument OUT to that function. Unlike a
 * callable this program publishes (`publishedChildrenOf`: its result only),
 * such a field publishes its inputs: `owner.state = { update(object, key,
 * value) {} }` hands the replacement every object `update` is called with,
 * and it reads their fields.
 */
const writableCallableFieldInputsOf = (field: Representation): readonly Representation[] => {
  const value = field.kind === 'optional' ? field.payload : field
  const abi = callableAbiOf(value)
  return abi === null ? [] : [...(abi.receiver ? [abi.receiver] : []), ...abi.parameters.map((parameter) => parameter.value)]
}

const lookupDeclaredField = (
  surface: Representation,
  key: string,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  deriver: RepresentationDeriver | null
): RecordField | null => {
  if (deriver) {
    const field = declaredRecordFieldOf(deriver, surface, key, classes)
    if (field !== null) return field
  }
  if (surface.kind === 'record' || surface.kind === 'record-with-index') return surface.fields.find((field) => field.key === key) ?? null
  // `declaredRecordFieldOf` (`projection/fields.ts`) answers for `record`,
  // `record-with-index`, `class-ref` and `native-record-ref` -- it has no
  // case for `array-object` at all. An interface's own fields ADDED on top
  // of the Array it extends (`NodeArray<T> extends ReadonlyArray<T>,
  // ReadonlyTextRange` puts `pos`/`end`/`hasTrailingComma` on every node
  // list -- see `representation/model.ts`'s doc on `array-object.extension`)
  // therefore came back `null` from the deriver-first branch above whenever a
  // deriver was available, which is every real compilation, and every such
  // read fell through to the fully unrestricted `unproven-native-slot-value`
  // path even though the extension sidecar is exactly as closed a field list
  // as an ordinary record's. Fall back to the array's own sidecar, which the
  // deriver never had authority over in the first place.
  if (surface.kind === 'array-object') return surface.extension?.find((field) => field.key === key) ?? null
  return null
}

/**
 * A named GET off a surface `declaredFieldOf` HAS authority over
 * (`hasDeclaredFieldAuthority`) for a key that names no declared field,
 * method or accessor there, but that the language itself guarantees is
 * present through `Object.prototype` -- `.toString`, `.hasOwnProperty`,
 * `.constructor`, and the rest of `objectPrototypeMemberNames`
 * (`representation/record-fields.ts`, the identical closed list
 * `classFamilyLacksKey` already trusts to say a key is not a real absence).
 *
 * `knownNativeMemberReadOf` cannot answer this: it is deliberately restricted
 * to surfaces WITHOUT field authority, because for an authoritative surface a
 * *found* field whose carrier disagrees is a real defect that must keep its
 * promotion. This is a different sub-case -- the authority was asked and said
 * "no such OWN field, method or accessor" -- which is precisely what is true
 * of every ordinary object's inherited `Object.prototype` members: they are
 * never own fields, so no struct member could ever have named them, and the
 * struct's silence is not evidence of anything unproven. The result carrier
 * is the same evidence `knownNativeMemberReadOf` already leans on: a `get`
 * the checker resolved to a concrete, non-`any` type proves the read already
 * settled on a value nothing here needs to invent.
 *
 * A plain assignment cannot ever reach this (guarded by `operation.kind ===
 * 'get'` at the call site): shadowing one of these names with an own
 * property is a real write this proof does not cover, and stays unproven.
 */
const objectPrototypeMemberReadOf = (surface: Representation, key: string, value: Representation): boolean =>
  hasDeclaredFieldAuthority(surface) && objectPrototypeMemberNames.has(key) && value.kind !== 'dynamic' && value.kind !== 'unresolved'

/**
 * Whether `declaredRecordFieldOf` -- the authority `declaredFieldOf` delegates
 * to -- can answer about this surface's members AT ALL.
 *
 * It reads a record's own fields, a class's layout, and the shape behind a
 * `native-record-ref`. For every other native surface it returns null, and the
 * named-slot test below could not tell that answer apart from "this object has
 * no such member" -- so a member read off `Math`, an array, a typed array or a
 * Map was filed as an unproven slot value.
 */
const hasDeclaredFieldAuthority = (surface: Representation): boolean =>
  surface.kind === 'record' || surface.kind === 'record-with-index' || surface.kind === 'class-ref' || surface.kind === 'native-record-ref'

const primitiveLeaf = (representation: Representation): boolean =>
  representation.kind === 'undefined' ||
  representation.kind === 'null' ||
  representation.kind === 'scalar' ||
  representation.kind === 'string'

/**
 * A read result that can hold no object, so it publishes none. The frame
 * census types `arguments[ 100 ]` exactly `undefined` when no closed caller
 * fills that position; the element such a read never returns owes no protocol.
 */
const holdsNoObject = (representation: Representation): boolean => {
  if (representation.kind === 'optional') return primitiveLeaf(representation.payload)
  if (representation.kind === 'tagged-union') return representation.arms.every((arm) => primitiveLeaf(arm.value))
  return primitiveLeaf(representation)
}

/**
 * A read of a declared member off a native surface no field authority covers.
 *
 * This is `knownClassMemberReadOf`'s argument, made available to the carriers
 * that have no `ClassLayout` to consult: reading a member the carrier declares
 * hands back that member's own carrier, so the read proves nothing is unproven
 * -- it publishes no field of the receiver, and the value it produces is the
 * one the declaration already stated.
 *
 * The evidence that the key names a declared member is the RESULT CARRIER. A
 * key naming nothing on a typed receiver is typed `any` by the checker and
 * arrives here as `dynamic`, and a member the representation layer could not
 * resolve arrives as `unresolved`; either one keeps the promotion. Receivers
 * that are themselves dynamic never reach this test at all, because
 * `objectSurfacesOf` yields them no surface.
 *
 * Restricted to surfaces with no field authority ON PURPOSE. Where one exists
 * and says the declared carrier differs from the value's, that is a real
 * carrier disagreement about storage the compiler owns, and it must keep its
 * promotion; this answers only the case where nothing was ever asked.
 *
 * What this cost: `Object.defineProperty` read off `ObjectConstructor` returns
 * a callable whose signature the checker instantiated with `Material`, and
 * promoting that callable walks its ABI -- so reading the member promoted the
 * class in its signature. A large program can have over a thousand such
 * reads.
 */
const knownNativeMemberReadOf = (surface: Representation, key: string, value: Representation): boolean =>
  !hasDeclaredFieldAuthority(surface) &&
  !(surface.kind === 'array-object' && canonicalIndexLiteral(key) !== null) &&
  value.kind !== 'dynamic' &&
  value.kind !== 'unresolved'

const knownClassMemberReadOf = (surface: Representation, key: string, classes: ReadonlyMap<DeclarationId, ClassLayout>): boolean => {
  if (surface.kind !== 'class-ref') return false
  const seen = new Set<DeclarationId>()
  let declaration: DeclarationId | null = surface.declaration
  while (declaration !== null && !seen.has(declaration)) {
    seen.add(declaration)
    const layout = classes.get(declaration)
    if (!layout) return false
    if (layout.methods.some((member) => member.key === key) || layout.accessors.some((member) => member.key === key)) return true
    if (layout.fields.some((member) => member.key === key)) return false
    declaration = layout.base
  }
  return false
}

/**
 * Sealed reflection exposure census. Every emitted candidate is seeded as
 * `keys-only`; only dynamic/unknown boundaries promote it to `full`.
 */
/**
 * The records a conversion from `source` to `target` reads out of a dynamic
 * value, where the two line up: `any` itself, or `any` elements of an Array,
 * a promise's payload, an optional's payload.
 */
const dynamicallyAdoptedRecords = (source: Representation, target: Representation): Representation[] => {
  if (target.kind === 'optional') return dynamicallyAdoptedRecords(source.kind === 'optional' ? source.payload : source, target.payload)
  if (source.kind === 'optional') return dynamicallyAdoptedRecords(source.payload, target)
  if (source.kind === 'promise' && target.kind === 'promise') return dynamicallyAdoptedRecords(source.value, target.value)
  if (source.kind === 'dynamic' && target.kind === 'array-object') return dynamicallyAdoptedRecords(source, target.element)
  if (source.kind === 'array-object' && target.kind === 'array-object') return dynamicallyAdoptedRecords(source.element, target.element)
  if (source.kind !== 'dynamic') return []
  const record =
    (target.kind === 'record' && target.accessors.length === 0) ||
    target.kind === 'record-with-index' ||
    (target.kind === 'native-record-ref' && target.native === null && !target.recursive)
  return record && target.ownership === 'shared-refcount' ? [target] : []
}

// The dispatcher preserves unchanged bodies by identity. Cache only facts
// local to that immutable body, never its reachability or conversion verdict.
const indexReflectionBody = (body: IrBody) => {
  const operations: IrOperation[] = []
  const typedReturnValues: string[] = []
  const superReceivers: IrValueId[] = []
  const frame = body.abi?.receiver
  for (const id of body.blockOrder) {
    const block = body.blocks.get(id)
    if (!block) continue
    for (const operation of block.operations) operations.push(operation)
    const end = block.terminator
    operations.push(end)
    if (body.abi === null || returnsVoid(body.abi) || end.kind !== 'return' || end.value === null) continue
    // An async body may return its settled payload without a conversion.
    const returned = representationKey(end.value.representation)
    const result = body.abi.result
    if (
      returned === representationKey(result) ||
      (body.async === true && result.kind === 'promise' && returned === representationKey(result.value))
    )
      typedReturnValues.push(String(end.value.value))
  }
  // A super access has a receiver at the base class rather than its frame's.
  if (frame?.kind === 'class-ref') {
    for (const block of body.blocks.values())
      for (const candidate of block.operations)
        if (
          candidate.kind === 'receiver' &&
          candidate.result.representation.kind === 'class-ref' &&
          candidate.result.representation.declaration !== frame.declaration
        )
          superReceivers.push(candidate.result.id)
  }
  return { operations, typedReturnValues, superReceivers, constants: constantsOf(operations) }
}

const reflectionCacheFor = (classes: ReadonlyMap<DeclarationId, ClassLayout>, deriver: RepresentationDeriver | null) => {
  const fields = new WeakMap<Representation, Map<string, RecordField | null>>()
  const declaredFieldOf = (surface: Representation, key: string): RecordField | null => {
    let entries = fields.get(surface)
    if (!entries) fields.set(surface, (entries = new Map()))
    const known = entries.get(key)
    if (known !== undefined) return known
    const field = lookupDeclaredField(surface, key, classes, deriver)
    entries.set(key, field)
    return field
  }
  return {
    declaredFieldOf,
    families: familyIndexOf(classes),
    directChildrenCache: new Map<string, readonly Representation[]>(),
    publishedChildrenCache: new Map<string, readonly Representation[]>(),
    propertyLayoutCache: new Map<string, boolean>(),
    bodies: new WeakMap<IrBody, ReturnType<typeof indexReflectionBody>>()
  }
}

/** One cache per sealed class/representation plan. A new compilation gets a
 * fresh cache, even if it happens to reuse declaration and shape IDs. */
export const createReflectionAnalysis = (classes: ReadonlyMap<DeclarationId, ClassLayout>, deriver: RepresentationDeriver | null) => {
  const cache = reflectionCacheFor(classes, deriver)
  return (bodies: readonly IrBody[], options: ReflectionExposureOptions): ReflectionExposure =>
    analyzeReflection(bodies, classes, deriver, options, cache)
}

export const reflectionExposureOf = (
  bodies: readonly IrBody[],
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  deriver: RepresentationDeriver | null,
  options: ReflectionExposureOptions
): ReflectionExposure => createReflectionAnalysis(classes, deriver)(bodies, options)

const analyzeReflection = (
  bodies: readonly IrBody[],
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  deriver: RepresentationDeriver | null,
  options: ReflectionExposureOptions,
  cache: ReturnType<typeof reflectionCacheFor>
): ReflectionExposure => {
  const rows = new Map<string, { level: ReflectionDemandLevel; reasons: Set<string>; representations: Set<string> }>()
  const { directChildrenCache, publishedChildrenCache, propertyLayoutCache, families, declaredFieldOf } = cache
  const indexed = (body: IrBody): ReturnType<typeof indexReflectionBody> => {
    let result = cache.bodies.get(body)
    if (!result) cache.bodies.set(body, (result = indexReflectionBody(body)))
    return result
  }
  const nativePropertyLayoutOf = (representation: Representation): boolean =>
    hasNativePropertyLayout(representation, deriver, classes, new Set<string>(), propertyLayoutCache)
  const certifiedComputedReadOf = (operation: IrOperation): boolean => {
    if (operation.kind !== 'get' || operation.typedComputedRead?.kind !== 'closed-record') return false
    // Peeled exactly as `typedComputedReadRecipeOf` peels before storing
    // `recipe.receiver` (see that function's own comment): the recipe
    // describes the payload record an optional-wrapped receiver will already
    // have been unwrapped to by the time it is rendered, so this candidacy
    // check has to compare against that same peeled key.
    const receiverRepresentation =
      operation.receiver.representation.kind === 'optional' ? operation.receiver.representation.payload : operation.receiver.representation
    return (
      typedComputedReadShapeOf(operation.receiver.representation) !== null &&
      operation.typedComputedRead.receiver === representationKey(receiverRepresentation) &&
      operation.typedComputedRead.result === representationKey(operation.result.representation)
    )
  }
  const expandedFull = new Set<string>()
  const unrestricted = new Set<string>()
  const fieldOperations = new Map<string, Map<string, Set<ReflectionFieldOperation>>>()
  const origins: { readonly reason: string; readonly carrier: Representation; readonly operation: IrOperation | null }[] = []
  const affecting = new Map<string, Set<number>>()
  const parents = new Map<string, Set<string>>()
  let currentOperation: IrOperation | null = null
  /**
   * Whether `emitSpreadIntoFieldRecord` copies this source into this receiver
   * through `gea::copyOwnPropertiesInCreationOrderWith`: a shared declared-field
   * receiver, and a source whose every arm is a statically fielded record or
   * base-less class. The runtime moves every declared field through the site's
   * static copy and learns the order from presence bits; neither reads a field
   * as a `gea::Value`, so the source needs no property protocol for them.
   * An options-heavy library may spread a ~140-field options record into
   * itself and its narrower views at every operation (`{ ...options, ...cursorOptions }`), and
   * reading those as dynamic copies published the options record, and every
   * session, client and cursor class it reaches, to full reflection.
   */
  const layoutCopiedSpread = (source: Representation, receiver: Representation): boolean => {
    if (deriver === null || indexedRecordViewOf(deriver, receiver) !== null) return false
    if (spreadFieldRecordReceiverOf(deriver, receiver)?.ownership !== 'shared-refcount') return false
    const fielded = (arm: Representation): boolean => {
      if (arm.kind === 'optional') return fielded(arm.payload)
      if (arm.kind === 'tagged-union') return arm.arms.length > 0 && arm.arms.every((entry) => fielded(entry.value))
      if (arm.kind !== 'record' && arm.kind !== 'class-ref' && (arm.kind !== 'native-record-ref' || arm.native !== null)) return false
      if (arm.ownership === 'borrowed' || (arm.kind === 'record' && arm.accessors.length > 0)) return false
      // A derived class's own-field table names only its own fields.
      if (arm.kind === 'class-ref' && classLayoutOfCopy(classes, arm.declaration)?.base !== null) return false
      return indexedRecordViewOf(deriver, arm) === null && staticOwnFieldsOf(deriver, arm) !== null
    }
    return fielded(source)
  }
  const layoutCopiedFieldsOf = (source: Representation): readonly RecordField[] => {
    if (source.kind === 'optional') return layoutCopiedFieldsOf(source.payload)
    if (source.kind === 'tagged-union') return source.arms.flatMap((arm) => layoutCopiedFieldsOf(arm.value))
    return deriver === null ? [] : (staticOwnFieldsOf(deriver, source) ?? [])
  }
  const layoutCopiedSpreads: { readonly source: Representation; readonly receiver: Representation }[] = []
  const promotedSpreadReceivers = new Set<string>()
  // Under `GEA_REFLECTION_DEBUG`, the promotion site of a watched carrier: a
  // row's nested reasons say which boundary reached it, not which operation
  // that boundary was, and only the operation is fixable.
  const promotionWatch = process.env.GEA_REFLECTION_DEBUG
  // Diagnostic only: which authority withheld a conversion's `unused` claim.
  const convertCauseOf = (convert: Extract<IrOperation, { kind: 'convert' }>): string => {
    const node = options.conversions?.nodeById(convert.conversionUse)
    if (node === null || node === undefined) return 'no-node'
    if (
      representationKey(node.source) !== representationKey(convert.source.representation) ||
      representationKey(node.target) !== representationKey(convert.result.representation)
    )
      return 'node-mismatch'
    const capability = node.capability
    return 'materializer' in capability
      ? `${capability.kind}:${capability.materializer.id}:${capability.materializer.nativeFieldProtocol ?? 'unclaimed'}`
      : capability.kind
  }
  const promoteFull = (representation: Representation, reason: string, carrier = representation): void => {
    const origin = origins.length
    const watched = promotionWatch !== undefined && currentOperation !== null && representationKey(representation).includes(promotionWatch)
    const before = watched ? new Set(unrestricted) : null
    if (options.trace) origins.push({ reason, carrier, operation: currentOperation })
    const observe = (key: string, parent: string | null): void => {
      unrestricted.add(key)
      if (!options.trace) return
      const entries = affecting.get(key) ?? new Set<number>()
      entries.add(origin)
      affecting.set(key, entries)
      if (parent !== null) {
        const sources = parents.get(key) ?? new Set<string>()
        sources.add(parent)
        parents.set(key, sources)
      }
    }
    promote(rows, representation, reason, classes, deriver, families, expandedFull, publishedChildrenCache, observe)
    // Every site is named, including one that publishes nothing new: fixing
    // the first site that publishes a type only moves it to the next one.
    if (before !== null && currentOperation !== null) {
      const added = [...unrestricted].filter((key) => !before.has(key))
      const addedWatch = process.env.GEA_REFLECTION_ADDED
      const named = addedWatch === undefined ? [] : added.filter((key) => key.includes(addedWatch))
      if (named.length > 0)
        console.error(
          `[REFLECTION-ADDED] reason=${reason} op=${currentOperation.kind} lineage=${String(currentOperation.lineage)} ` +
            `carrier=${representationKey(representation).slice(0, 160)} added=${named.map((key) => key.slice(0, 80)).join(' ; ')}`
        )
      const first = added.slice(0, 3).map((key) => key.slice(0, 80))
      console.error(
        `[REFLECTION-SITE] reason=${reason} op=${currentOperation.kind} lineage=${String(currentOperation.lineage)} new=${added.length} ` +
          `carrier=${representationKey(representation).slice(0, 160)}${first.length > 0 ? ` first=${first.join(' ; ')}` : ''}`
      )
    }
  }
  /**
   * Retain the protocol for this surface itself without claiming that its
   * fields/children are dynamically published.  A sealed Array/Map/callable
   * field can require its own hooks while the containing class is accessed
   * only through fixed native slots; propagating the layout-proof failure into
   * every child would turn that independent demand into a false escape.
   * Actual dynamic reads, calls, conversions and publications continue to use
   * `promoteFull`, which closes the entire reachable carrier graph.
   */
  const markFullOnly = (representation: Representation, reason: string): void => {
    const pending = [representation]
    const seen = new Set<string>()
    while (pending.length > 0) {
      const value = pending.pop()
      if (!value) continue
      const identity = representationKey(value)
      if (seen.has(identity)) continue
      seen.add(identity)
      const surfaces = objectSurfacesOf(value)
      if (surfaces.length > 0) {
        for (const surface of surfaces) {
          const key = representationKey(surface)
          const row = rows.get(key) ?? { level: 'keys-only', reasons: new Set<string>(), representations: new Set<string>() }
          row.level = 'full'
          row.reasons.add(reason)
          unrestricted.add(key)
          row.representations.add(key)
          rows.set(key, row)
        }
        continue
      }
      const children = publishedChildrenCache.get(identity) ?? publishedChildrenOf(value, classes, deriver)
      publishedChildrenCache.set(identity, children)
      pending.push(...children)
    }
  }
  /**
   * A `ClassName.KEY` slot the whole-program static-field census gave native
   * storage of exactly this carrier.
   *
   * `declaredFieldOf` has no answer for a `constructor-family`: a class layout
   * records the static fields a class BODY declares, and the dominant static
   * idiom in ordinary JavaScript writes them from module scope instead
   * (`Color.NAMES = _colorKeywords`, `Node.DEFAULT_UP = ...`). Reading that
   * silence as "this key names no slot" promoted the assigned VALUE to a full
   * dynamic field protocol -- 296 boxes for the colour-keyword table alone,
   * from one assignment -- while the target was already storing it in a typed
   * `gea::Ref` global with no `gea::Value` anywhere in sight.
   *
   * The census is the authority that publishes that storage, so it is what
   * gets asked, rather than a shape test invented here that could disagree
   * with the slot actually emitted. It refuses a computed key, a key no
   * `constant` accounts for, a static method or accessor, and any pair of
   * writes whose carriers disagree -- so a slot it answers for is one carrier,
   * fixed, and the equality below is the whole proof.
   */
  /**
   * `Object.defineProperty(target, 'key', { value, ... })` over a key that no
   * declared field, method or accessor of the target's carrier names: the
   * printer spells it as `gea::record::defineLiveField` on the native object
   * (`emit-host-object.ts`), which creates that one own property in the
   * object's dynamic-property sidecar. That is a named definition, not an
   * open boundary, so the target demands exactly that key and only the
   * descriptor's value crosses into a `Value`.
   *
   * Counted as an unknown call it published the whole target: a class running
   * `Object.defineProperty(this, 'id', { value: _nextId ++ })` in its
   * constructor took every record it reaches to the unrestricted protocol,
   * and with it a `dynamic-field-write` conversion for every structural field.
   * A declared key belongs to the fixed/native data-definition recipes, an
   * accessor or a live view to their own protocols, and a returned target the
   * call result does not hold in its own carrier is still a boxing; each of
   * those keeps the open boundary.
   */
  const undeclaredDataDefinitionOf = (operation: Extract<IrOperation, { kind: 'call' }>): string | null => {
    if (operation.intrinsicDataDefinition !== true || operation.argumentsAreSpread || operation.arguments.length !== 3) return null
    const [target, property, descriptor] = operation.arguments
    const key = operation.namedDataDefinitionKey
    if (!target || !property || !descriptor || property.representation.kind !== 'string' || key === undefined) return null
    const carrier = target.representation
    if (operation.result !== null && representationKey(operation.result.representation) !== representationKey(carrier)) return null
    if (descriptor.representation.kind !== 'record' || descriptor.representation.accessors.length !== 0) return null
    if (!descriptor.representation.fields.every((field) => ['value', 'writable', 'enumerable', 'configurable'].includes(field.key)))
      return null
    if (!('ownership' in carrier) || carrier.ownership !== 'shared-refcount') return null
    if (carrier.kind === 'class-ref') {
      if (!classFamilyLacksKey(classes, carrier.declaration, key)) return null
    } else if (
      carrier.kind === 'record' ||
      carrier.kind === 'record-with-index' ||
      (carrier.kind === 'native-record-ref' && carrier.native === null)
    ) {
      if (carrier.kind === 'record' && carrier.accessors.length !== 0) return null
      if (declaredFieldOf(carrier, key) !== null) return null
    } else return null
    if (viewSources.has(carrier.shapeId)) return null
    promoteNamedField(carrier, key, operation, 'define')
    for (const field of descriptor.representation.fields) if (field.key === 'value') promoteFull(field.value, 'data-definition-value')
    return key
  }
  const staticFieldSlots = censusClassStaticFieldSlots(bodies, classes)
  const nativeStaticSlotHolds = (receiver: Representation, key: string, value: Representation | null): boolean => {
    if (value === null) return false
    if (receiver.kind === 'optional') return nativeStaticSlotHolds(receiver.payload, key, value)
    if (receiver.kind === 'borrowed-ref') return nativeStaticSlotHolds(receiver.referent, key, value)
    if (receiver.kind !== 'constructor-family') return false
    const slot = staticFieldSlotOf(staticFieldSlots, classes, receiver.members, key)
    return slot !== null && representationKey(slot) === representationKey(value)
  }
  const promoteNamedField = (
    receiver: Representation,
    key: string,
    operation: IrOperation | null,
    nativeOperation?: ReflectionFieldOperation
  ): void => {
    if (operation === null && nativeOperation === undefined) return
    const origin = origins.length
    if (options.trace) origins.push({ reason: 'named-field-operation', carrier: receiver, operation })
    const surfaces = new Map(objectSurfacesOf(receiver).map((surface) => [representationKey(surface), surface]))
    for (const surface of [...surfaces.values()]) {
      if (surface.kind !== 'class-ref') continue
      for (const relative of families.get(surface.declaration) ?? []) surfaces.set(representationKey(relative.instance), relative.instance)
    }
    for (const [identity, surface] of surfaces) {
      const row = rows.get(identity) ?? { level: 'keys-only', reasons: new Set<string>(), representations: new Set<string>() }
      row.level = 'full'
      row.reasons.add('named-field-operation')
      row.representations.add(identity)
      rows.set(identity, row)
      const fields = fieldOperations.get(identity) ?? new Map<string, Set<ReflectionFieldOperation>>()
      const uses = fields.get(key) ?? new Set<ReflectionFieldOperation>()
      const nativeReflect =
        nativeOperation === undefined && operation?.kind === 'call'
          ? nativeReflectFieldTransportOf(operation, declaredFieldOf(surface, key), deriver)
          : null
      if (nativeOperation) uses.add(nativeOperation)
      else if (nativeReflect) uses.add(nativeReflect)
      else if (
        operation?.kind === 'get' ||
        (operation?.kind === 'compute' && operation.operator === 'ObjectTag') ||
        (operation?.kind === 'call' &&
          (operation.intrinsicReflection === 'get' || operation.intrinsicReflection === 'getOwnPropertyDescriptor'))
      )
        uses.add('read')
      else if (operation?.kind === 'set' || (operation?.kind === 'call' && operation.intrinsicReflection === 'set')) uses.add('write')
      else if (operation?.kind === 'define-own-property') uses.add('define')
      fields.set(key, uses)
      fieldOperations.set(identity, fields)
      if (promotionWatch !== undefined && identity.includes(promotionWatch) && key === 'current' && operation?.kind === 'set') {
        const held = declaredFieldOf(surface, key)?.value
        const stored = valueRepresentationOf(operation)
        console.error(
          `[REFLECTION-NAMED-SET] lineage=${String(operation.lineage)} receiver=${representationKey(receiver)} ` +
            `surface=${identity} held=${held ? representationKey(held) : '-'} stored=${stored ? representationKey(stored) : '-'} ` +
            `transport=${nativeOperation ?? nativeReflect ?? 'dynamic'}`
        )
      }
      if (options.trace) {
        const entries = affecting.get(identity) ?? new Set<number>()
        entries.add(origin)
        affecting.set(identity, entries)
      }
      // A named read can publish that field's object, never every sibling's.
      if (
        nativeOperation === undefined &&
        (operation?.kind === 'get' ||
          (operation?.kind === 'call' &&
            (operation.intrinsicReflection === 'get' || operation.intrinsicReflection === 'getOwnPropertyDescriptor') &&
            nativeReflect === null))
      ) {
        const field = declaredFieldOf(surface, key)
        if (field) promoteFull(field.value, 'named-field-result')
        else if (
          surface.kind === 'array-object' &&
          canonicalIndexLiteral(key) !== null &&
          operation.result !== null &&
          !holdsNoObject(operation.result.representation)
        )
          promoteFull(surface.element, 'indexed-array-field-result')
      }
    }
  }
  const carriesCallable = (representation: Representation, seen = new Set<string>()): boolean => {
    const identity = representationKey(representation)
    if (seen.has(identity)) return false
    seen.add(identity)
    if (
      callableAbiOf(representation) !== null ||
      representation.kind === 'constructor-family' ||
      representation.kind === 'constructor-value-dispatch'
    )
      return true
    if (objectSurfacesOf(representation).length > 0) return false
    const children = directChildrenCache.get(identity) ?? directChildrenOf(representation, classes, deriver)
    directChildrenCache.set(identity, children)
    return children.some((child) => carriesCallable(child, seen))
  }
  const candidates = new Map<string, Representation>()
  // A retained function value can be inspected without its body ever running.
  // Use the callable census's complete entry/escape result, recomputed for this
  // exact program, rather than treating allocation as execution or trusting a
  // stale flag attached before another caller was added. Layout and ABI lookup
  // below still retain every body; only impossible execution contributes no
  // dynamic-operation demand.
  const callableReads: { operation: Extract<IrOperation, { kind: 'get' }>; reason: string }[] = []
  const callableFlow = options.shakeComplete
    ? nativeCallableFlowOf(
        bodies,
        options.placements ?? new Map<DeclarationId, BindingPlacement>(),
        classes,
        options.conversions,
        options.trace ? (operation, reason) => callableReads.push({ operation, reason }) : undefined,
        deriver,
        options.programConversions
      )
    : null
  const enteredBodies = callableFlow?.enteredBodies ?? null
  const retainedOperations: IrOperation[] = []
  const operations: IrOperation[] = []
  const constants = new Map<string, ConstantOperation>()
  const typedReturnValues = new Set<string>()
  const superReceivers = new Set<IrValueId>()
  for (const body of bodies) {
    const facts = indexed(body)
    const entered = enteredBodies === null || enteredBodies.has(body.owner)
    for (const operation of facts.operations) {
      retainedOperations.push(operation)
      if (entered) operations.push(operation)
    }
    if (entered) for (const [id, constant] of facts.constants) constants.set(id, constant)
    for (const value of facts.typedReturnValues) typedReturnValues.add(value)
    for (const id of facts.superReceivers) superReceivers.add(id)
  }
  const enteredOperations = new Set(operations)
  // A native view's unknown-call receiver is lazily published as its original
  // object. Follow only the view recipes cited by reachable operations; a
  // compatible shape or an unrequested census node creates no origin edge.
  const viewNodes = new Set<ConversionNode>()
  for (const recipe of options.programConversions ?? [])
    if (options.conversions?.nodeById(recipe.conversion.id) === recipe.conversion) viewNodes.add(recipe.conversion)
  const viewNodeOperations = new Map<ConversionNode, IrOperation | null>()
  for (const recipe of options.programConversions ?? [])
    if (options.conversions?.nodeById(recipe.conversion.id) === recipe.conversion) viewNodeOperations.set(recipe.conversion, null)
  const citeViewNode = (id: string, source: Representation, target: Representation, operation: IrOperation): void => {
    const node = options.conversions?.nodeById(id)
    if (
      node &&
      representationKey(node.source) === representationKey(source) &&
      representationKey(node.target) === representationKey(target)
    ) {
      if (enteredOperations.has(operation)) viewNodes.add(node)
      viewNodeOperations.set(node, operation)
    }
  }
  // Retained functions are emitted even when no source call enters them.
  // Their exact native callback code must compile; boxed exposure below
  // remains restricted to bodies that can actually execute.
  for (const operation of retainedOperations) {
    // A computed read converts the selected field inline, without a
    // separate Convert operation. The emitted switch can install a live
    // record view just like an explicit conversion. Its source protocol
    // must exist even in a retained function with no observed entry.
    if (operation.kind === 'get' && operation.typedComputedRead && certifiedComputedReadOf(operation)) {
      const read = operation.typedComputedRead
      const target = operation.result.representation
      for (const arm of read.arms) {
        citeViewNode(arm.conversion, arm.source, target, operation)
        if (arm.absent !== undefined) citeViewNode(arm.absent, { kind: 'undefined' }, target, operation)
      }
      if (read.receiverBounded) citeViewNode(read.receiverBounded.missing, { kind: 'undefined' }, target, operation)
    }
    if (operation.kind === 'call' && operation.nativeCallablePrototypeDescriptor?.materialization)
      citeViewNode(
        operation.nativeCallablePrototypeDescriptor.materialization,
        operation.nativeCallablePrototypeDescriptor.receiver.representation,
        { kind: 'dynamic', reason: 'declared-any-never-narrowed' },
        operation
      )
    if (operation.kind === 'convert' && operation.nativeCallablePrototypeObservation?.materialization)
      citeViewNode(
        operation.nativeCallablePrototypeObservation.materialization,
        operation.source.representation,
        operation.result.representation,
        operation
      )
    if (operation.kind === 'get' && operation.nativeCallablePrototype?.materialization)
      citeViewNode(
        operation.nativeCallablePrototype.materialization,
        operation.nativeCallablePrototype.receiver.representation,
        { kind: 'dynamic', reason: 'declared-any-never-narrowed' },
        operation
      )
    if (operation.kind === 'set' && operation.nativeCallableReadonlySet)
      for (const id of operation.nativeCallableReadonlySet.conversions) {
        const node = options.conversions?.nodeById(id)
        if (node) citeViewNode(id, node.source, node.target, operation)
      }
    if (operation.kind === 'get' && operation.nativeCallableDataSlot?.optionalRead) {
      const receipt = operation.nativeCallableDataSlot
      citeViewNode(receipt.optionalRead!.present, receipt.storage, operation.result.representation, operation)
      citeViewNode(receipt.optionalRead!.absent, { kind: 'undefined' }, operation.result.representation, operation)
    }
    if (operation.kind === 'get' && operation.nativeCallableDataSlot?.presentRead) {
      const receipt = operation.nativeCallableDataSlot
      citeViewNode(receipt.presentRead!.conversion, receipt.value.representation, operation.result.representation, operation)
    }
    if ((operation.kind === 'get' || operation.kind === 'set') && operation.nativeObjectDataSlot) {
      for (const entry of operation.nativeObjectDataSlot.read)
        if (operation.kind === 'get') citeViewNode(entry.conversion, entry.source, operation.result.representation, operation)
      const write = operation.nativeObjectDataSlot.write
      if (write) citeViewNode(write.conversion, write.value.representation, operation.nativeObjectDataSlot.storage, operation)
      for (const entry of operation.nativeObjectDataSlot.writesByKey ?? []) {
        citeViewNode(entry.conversion, entry.value.representation, entry.storage, operation)
        if (entry.materialization !== undefined)
          citeViewNode(entry.materialization, entry.storage, { kind: 'dynamic', reason: 'declared-any-never-narrowed' }, operation)
      }
      const materialization = operation.nativeObjectDataSlot.materialization
      if (materialization !== undefined)
        citeViewNode(
          materialization,
          operation.nativeObjectDataSlot.storage,
          { kind: 'dynamic', reason: 'declared-any-never-narrowed' },
          operation
        )
    }
    if ((operation.kind === 'get' || operation.kind === 'set') && operation.nativeDocumentEntry) {
      const entry = operation.nativeDocumentEntry
      citeViewNode(
        entry.conversion,
        operation.kind === 'get' ? entry.entry : operation.value.representation,
        operation.kind === 'get' ? operation.result.representation : entry.entry,
        operation
      )
      for (const id of [...entry.views, ...(entry.arrayEntry?.readers.map((reader) => reader.array) ?? [])]) {
        const node = options.conversions?.nodeById(id)
        if (node) citeViewNode(id, node.source, node.target, operation)
      }
    }
    if (
      (operation.kind === 'get' || operation.kind === 'set' || operation.kind === 'call') &&
      operation.nativeCallableDataSlot?.materialization
    ) {
      citeViewNode(
        operation.nativeCallableDataSlot.materialization,
        operation.nativeCallableDataSlot.storage,
        { kind: 'dynamic', reason: 'declared-any-never-narrowed' },
        operation
      )
    }
    if (operation.kind === 'convert') {
      // An unshared-array rebuild names the ELEMENT conversion each copied
      // element goes through (`ConvertOperation.rebuild`), so its node pairs
      // the element carriers, not the arrays this operation converts between.
      // Matched against the arrays it never cited, and an element converted
      // into a live view (a regular-expression router maps routes to `[handler, any]`
      // tuples stored as `[handler, ParamIndexMap]`) read through a source
      // protocol nothing demanded.
      const conversions = operation.rebuild !== undefined ? options.conversions : undefined
      const node = conversions === undefined ? undefined : conversions.nodeById(operation.conversionUse)
      if (node) citeViewNode(node.id, node.source, node.target, operation)
      else citeViewNode(operation.conversionUse, operation.source.representation, operation.result.representation, operation)
    }
    if (operation.kind === 'call' && operation.nativeArrayDescriptorSnapshot) {
      const node = options.conversions?.nodeById(operation.nativeArrayDescriptorSnapshot.conversion)
      if (node) citeViewNode(node.id, node.source, node.target, operation)
    }
    if ((operation.kind === 'set' || operation.kind === 'call') && operation.nativeCallableDataWrite) {
      const write = operation.nativeCallableDataWrite
      const dynamic: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
      citeViewNode(write.storageConversion, write.storedValue.representation, write.storage, operation)
      for (const fit of write.storageFits) citeViewNode(fit.conversion, fit.source, write.storage, operation)
      if (write.materialization !== null) citeViewNode(write.materialization, write.storage, dynamic, operation)
      if (write.receiverMaterialization !== null)
        citeViewNode(write.receiverMaterialization, write.receiver.representation, dynamic, operation)
    }
    for (const recipe of operation.conversionRecipes ?? []) citeViewNode(recipe.conversion, recipe.source, recipe.target, operation)
    if (operation.kind === 'get')
      for (const recipe of operation.methodValueRecipes ?? []) citeViewNode(recipe.conversion, recipe.source, recipe.target, operation)
    if (operation.kind === 'call')
      for (const recipe of operation.objectValueConversions ?? []) citeViewNode(recipe.conversion, recipe.source, recipe.target, operation)
    if (operation.kind === 'call') {
      for (const half of operation.nativeAccessorDefinition?.halves ?? []) {
        citeViewNode(half.conversion, half.source, half.call, operation)
        if (half.observe !== null) {
          const typed = (half.half === 'get' ? half.read : half.write)!
          const dynamic: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }
          if (half.half === 'get') citeViewNode(half.observe, typed, dynamic, operation)
          else citeViewNode(half.observe, dynamic, typed, operation)
        }
      }
      for (const half of operation.nativeAccessorObservation?.halves ?? [])
        citeViewNode(half.conversion, half.source, half.target, operation)
    }
    if (operation.kind === 'get' && operation.nativeFieldViewRead) {
      for (const recipe of operation.nativeFieldViewRead.sources)
        citeViewNode(recipe.conversion, recipe.source, operation.result.representation, operation)
      for (const route of operation.nativeFieldViewRead.receiverReads ?? []) {
        const checked = options.conversions?.nodeById(route.checked)
        if (!checked) continue
        citeViewNode(route.checked, checked.source, checked.target, operation)
        citeViewNode(route.lift, checked.target, operation.result.representation, operation)
      }
    }
    if (operation.kind === 'set')
      for (const recipe of operation.nativeFieldViewWrite?.targets ?? [])
        if (recipe.target !== null && recipe.conversion !== null)
          citeViewNode(recipe.conversion, operation.value.representation, recipe.target, operation)
    // Each read cited on its own: the two receipt kinds are different records,
    // and one merged `methodRead` had no single carrier.
    if (operation.kind === 'get-iterator' && operation.nativeNextMethodRead) {
      const methodRead = operation.nativeNextMethodRead
      for (const recipe of methodRead.read.sources) citeViewNode(recipe.conversion, recipe.source, methodRead.value, operation)
    }
    if ((operation.kind === 'iterator-next' || operation.kind === 'iterator-close') && operation.nativeMethodRead) {
      const methodRead = operation.nativeMethodRead
      for (const recipe of methodRead.read.sources) citeViewNode(recipe.conversion, recipe.source, methodRead.value, operation)
    }
  }
  const closeReadSites: {
    readonly receiver: Representation
    readonly method: import('./native-iterator-field-views.js').NativeIteratorFieldRead
    readonly operation: IrOperation
  }[] = []
  for (const body of bodies)
    for (const region of body.iteratorCloseRegions ?? []) {
      if (!region.nativeMethodRead) continue
      const operation = indexed(body).operations.find(
        (operation) =>
          resultOfIrOperation(operation)?.id === region.iterator.value ||
          (operation.kind === 'iterator-next' && operation.iterator.value === region.iterator.value)
      )
      if (!operation) continue
      if (enteredBodies === null || enteredBodies.has(body.owner))
        closeReadSites.push({ receiver: region.iterator.representation, method: region.nativeMethodRead, operation })
      for (const recipe of region.nativeMethodRead.read.sources)
        citeViewNode(recipe.conversion, recipe.source, region.nativeMethodRead.value, operation)
    }
  // A native read/write receipt contributes the same demand whichever site
  // cited it. Walk shared dependencies once, retaining per-site paths for
  // provenance and debug output.
  const promoteViews = (roots: Iterable<ConversionNode>, operation: IrOperation | null): void => {
    for (const node of recipeClosureOf(roots, options.conversions?.nodeById).values()) {
      if (!nativeFieldViewIdentityTransportOf(node) || !('materializer' in node.capability)) continue
      const fieldViews = node.capability.materializer.recordView?.fieldViews
      if (fieldViews === undefined) continue
      for (const [plan, routes] of fieldViews) {
        if (plan.kind !== 'fields') continue
        for (const field of plan.fields)
          if (field.read.kind === 'held' || field.read.kind === 'view' || field.read.kind === 'record-accessor') {
            promoteNamedField(routes.source, field.field.key, operation, 'native-read')
            if (routes.fields.some((route) => route.key === field.field.key && route.write !== null))
              promoteNamedField(routes.source, field.field.key, operation, 'native-write')
          }
      }
    }
  }
  if (options.trace || promotionWatch !== undefined) {
    for (const [root, operation] of viewNodeOperations) promoteViews([root], operation)
  } else promoteViews(viewNodeOperations.keys(), null)
  for (const operation of retainedOperations) {
    if (enteredOperations.has(operation)) continue
    // One branch per receipt kind: a `?:` over the two merged carriers that
    // need not agree, each still holding its field's absent state.
    if (operation.kind === 'get' && operation.nativeFieldViewRead != null) {
      const receipt = operation.nativeFieldViewRead
      for (const key of receipt.keyDomain ?? [receipt.key])
        promoteNamedField(operation.receiver.representation, key, operation, 'native-read')
    }
    if (operation.kind === 'set' && operation.nativeFieldViewWrite != null) {
      const receipt = operation.nativeFieldViewWrite
      for (const key of receipt.keyDomain ?? [receipt.key])
        promoteNamedField(operation.receiver.representation, key, operation, 'native-write')
    }
  }
  const viewSources = new Map<string, Map<string, Representation>>()
  for (const origin of nativeViewOriginsOf(viewNodes, options.conversions?.nodeById)) {
    const sources = viewSources.get(origin.target.shapeId) ?? new Map<string, Representation>()
    sources.set(representationKey(origin.source), origin.source)
    viewSources.set(origin.target.shapeId, sources)
  }
  const promoteLogicalReceiver = (representation: Representation, reason: string): void => {
    const pending = [representation]
    const seen = new Set<string>()
    while (pending.length > 0) {
      const value = pending.pop()!
      const key = representationKey(value)
      if (seen.has(key)) continue
      seen.add(key)
      promoteFull(value, value === representation ? reason : `${reason}-origin`, representation)
      for (const surface of objectSurfacesOf(value))
        if (
          (surface.kind === 'record' || surface.kind === 'record-with-index' || surface.kind === 'native-record-ref') &&
          surface.ownership === 'shared-refcount'
        ) {
          const sources = viewSources.get(surface.shapeId)
          if (sources) for (const viewSource of sources.values()) pending.push(viewSource)
        }
    }
  }
  // A live view's own keys ARE its original's, filtered for enumerability by
  // the ORIGINAL's own-descriptor route (`ownNativeViewKeys`); the view's own
  // slots are never consulted. So enumerating a carrier that the published
  // view origins name as a view target demands the descriptor of every field
  // of each original -- through views of views -- and nothing more: the
  // view's own row and the originals' read/write protocols are untouched.
  const demandEnumeratedViewOrigins = (receiver: Representation, operation: IrOperation): void => {
    const pending = [receiver]
    const seen = new Set<string>()
    while (pending.length > 0) {
      const value = pending.pop()!
      for (const surface of objectSurfacesOf(value)) {
        if (
          !(surface.kind === 'record' || surface.kind === 'record-with-index' || surface.kind === 'native-record-ref') ||
          surface.ownership !== 'shared-refcount'
        )
          continue
        const sources = viewSources.get(surface.shapeId)
        if (sources === undefined) continue
        for (const source of sources.values()) {
          const identity = representationKey(source)
          if (seen.has(identity)) continue
          seen.add(identity)
          const fields = source.kind === 'record' ? source.fields : deriver === null ? null : staticOwnFieldsOf(deriver, source)
          if (fields === null) promoteFull(source, 'enumerated-view-origin')
          else for (const field of fields) promoteNamedField(source, field.key, operation, 'descriptor')
          pending.push(source)
        }
      }
    }
  }
  const boxedArrayViewStoragesOf = (body: IrBody): readonly Representation[] => {
    const conversions = options.conversions
    if (!conversions) return []
    const cited = nativeFieldViewBodyCitationsOf(body).flatMap((id) => conversions.nodeById(id) ?? [])
    return [...recipeClosureOf(cited, conversions.nodeById).values()].flatMap(({ capability }) => {
      const view = 'materializer' in capability ? capability.materializer.nativeArrayView : undefined
      return view !== undefined && view.target.element.kind === 'dynamic' && view.storage.element.kind !== 'dynamic' ? [view.storage] : []
    })
  }
  const promoteCitedConversion = (id: string, source: Representation, target: Representation, reason: string): void => {
    const node = options.conversions?.nodeById(id)
    if (
      node !== null &&
      node !== undefined &&
      representationKey(node.source) === representationKey(source) &&
      representationKey(node.target) === representationKey(target)
    ) {
      if (transfersNativeStorage(node.capability)) return
      if ('materializer' in node.capability && node.capability.materializer.residualReflection !== undefined) {
        for (const value of node.capability.materializer.residualReflection) promoteFull(value, reason)
        return
      }
    }
    promoteFull(source, reason)
    promoteFull(target, reason)
  }
  // `GEA_REFLECTION_DEBUG=<representation-key substring>` names, on stderr,
  // every body the callable flow left un-entered (so its operations count for
  // no demand at all) and the final row of every surface whose key contains
  // the substring. A struct emitted WITHOUT the own-field protocol while an
  // emitted body deletes or writes an expando on it is exactly this pair
  // disagreeing, and neither side says so on its own: the emitter renders the
  // body because reachability kept it, the census skipped it because the flow
  // never saw a call enter it.
  const reflectionWatch = process.env.GEA_REFLECTION_DEBUG
  if (reflectionWatch !== undefined && enteredBodies !== null)
    for (const body of bodies)
      if (!enteredBodies.has(body.owner))
        console.error(`[REFLECTION-UNENTERED] source=${String(body.sourceOwner)} owner=${String(body.owner)}`)
  // A template-backed intrinsic does not materialize its callee as a JS
  // callable. Do not infer a publication of the intrinsic ABI's return type
  // from a value used exclusively by sealed native definitions.
  // lower-invocation publishes intrinsicReflection only for an authenticated
  // template callee. Its actual field effects are handled below; its unused
  // function-value ABI cannot expose the descriptor that template constructs.
  const bodyByFunction = new Map<string, IrBody | null>()
  const bodyByOperation = new Map<IrOperation, IrBody>()
  for (const body of bodies) {
    for (const block of body.blocks.values())
      for (const operation of [...block.operations, block.terminator]) bodyByOperation.set(operation, body)
    if (body.abi === null) continue
    const key = String(body.sourceOwner)
    bodyByFunction.set(key, bodyByFunction.has(key) ? null : body)
  }
  const nativeTemplateCallee = (operation: IrOperation): boolean =>
    operation.kind === 'call' &&
    (operation.fixedDataDefinition?.nativeFieldProtocol === 'unused' ||
      operation.intrinsicReflection !== undefined ||
      operation.nativeOwnAssignment !== undefined ||
      ((operation.hostTemplate === 'array-from' || operation.hostTemplate === 'object-from-entries') &&
        iterableTemplateReadsOf(bodyByOperation.get(operation)!).has(operation.callee.value)))
  const nativeDefinitionCallees = new Set<IrValueId>()
  for (const operation of operations)
    if (operation.kind === 'call' && nativeTemplateCallee(operation)) nativeDefinitionCallees.add(operation.callee.value)
  for (const operation of operations)
    for (const operand of operandsOfIrOperation(operation))
      if (!(
        operation.kind === 'call' &&
        nativeTemplateCallee(operation) &&
        operand.value === operation.callee.value &&
        operation.receiver?.value !== operand.value &&
        !operation.arguments.some((argument) => argument.value === operand.value)
      ))
        nativeDefinitionCallees.delete(operand.value)
  // `options.representations` is the complete sealed plan, including ABI
  // entries whose callable object was shaken away.  A callable ABI is an
  // external publication boundary only when a final IR value actually
  // carries it.  Results and operands cover allocation, parameter/binding,
  // field, call, return, capture and conversion paths; a body ABI alone is
  // intentionally not evidence that its function object escaped.
  const materializedRepresentations = new Set<string>()
  const observedValues = new Set<IrValueId>()
  const definitions = new Map<IrValueId, IrOperation>()
  for (const operation of operations) {
    const result = resultOfIrOperation(operation)
    if (result) definitions.set(result.id, operation)
    if (result && !nativeDefinitionCallees.has(result.id)) materializedRepresentations.add(representationKey(result.representation))
    for (const operand of operandsOfIrOperation(operation)) {
      if (!nativeDefinitionCallees.has(operand.value)) materializedRepresentations.add(representationKey(operand.representation))
      observedValues.add(operand.value)
    }
  }
  const unobservedInputs = createUnobservedCallableInputs(bodies, (operation) => bodyByOperation.get(operation))
  const storedCallableIgnores = (
    operation: IrOperation,
    value: Representation,
    field: Representation
  ): ((index: number) => boolean) | null => {
    if (operation.kind !== 'set' && operation.kind !== 'define-own-property') return null
    const sourceAbi = unwrappedCallableAbi(value)
    const targetAbi = unwrappedCallableAbi(field)
    return sourceAbi === null || targetAbi === null
      ? null
      : unobservedInputs.ignoredParametersOf(operation, operation.value, sourceAbi, targetAbi)
  }
  const knownCallFunctionIds = (operation: Extract<IrOperation, { readonly kind: 'call' }>): readonly FunctionId[] | null => {
    if (operation.argumentsAreSpread || operation.closedCallee === undefined) return null
    return operation.closedCallee.kind === 'exact' ? [operation.closedCallee.functionId] : operation.closedCallee.functionIds
  }
  // A `union-arm` dispatch (`call-dispatch.ts`'s `resolveUnionArms`) runs each
  // arm's own capture-free method on that arm's own class: the union read
  // publishes a receiver-leading callable over the union, and each arm calls
  // its body with the arm itself as `this`. No single frame states that --
  // every arm's receiver is a different class -- so it is proved per arm: the
  // receiver's arm at `path` IS the body's receiver, every argument IS its
  // formal, and the body's result reaches the call's natively. A
  // `command.toBin()` over `QueryRequest | MessageRequest` read as an open
  // boundary and published both request classes, and the ~140-field options
  // record they hold, to full reflection.
  const unionArmAt = (representation: Representation, path: readonly number[]): Representation | null => {
    let current: Representation = representation.kind === 'optional' ? representation.payload : representation
    for (const index of path) {
      if (current.kind !== 'tagged-union') return null
      const arm = current.arms[index]
      if (arm === undefined) return null
      current = arm.value
    }
    return current
  }
  const unionArmCallClosed = (operation: Extract<IrOperation, { readonly kind: 'call' }>): boolean => {
    const target = operation.target
    const receiver = operation.receiver
    if (target === undefined || target.kind !== 'union-arm' || receiver === null || operation.argumentsAreSpread) return false
    return target.arms.every((arm) => {
      const abi = bodyByFunction.get(String(arm.functionId))?.abi
      if (abi === undefined || abi === null || abi.receiver === null || abi.restFrom !== null) return false
      const held = unionArmAt(receiver.representation, arm.path)
      if (held === null || representationKey(held) !== representationKey(abi.receiver)) return false
      if (
        operation.arguments.length !== abi.parameters.length ||
        !operation.arguments.every(
          (argument, index) => representationKey(argument.representation) === representationKey(abi.parameters[index]!.value)
        )
      )
        return false
      if (operation.result === null || returnsVoid(abi)) return true
      const into = operation.result.representation
      return (
        representationKey(abi.result) === representationKey(into) ||
        nativePayloadTransportMatches(abi.result, into, options.conversions?.nodeById(conversionNodeIdOf(abi.result, into)))
      )
    })
  }
  const closedCallOperations = new Set<IrOperation>()
  for (const operation of operations) {
    if (operation.kind !== 'call') continue
    const selectorOrigins = callableFlow?.callableIdentityOrigins.get(operation.callee.value)
    if (
      operation.callee.representation.kind === 'generic-function-set' &&
      selectorOrigins !== undefined &&
      nativeGenericCallEntriesOf(operation, [...new Set(selectorOrigins)], (id) => bodyByFunction.get(String(id)), options.conversions) !==
        null
    ) {
      closedCallOperations.add(operation)
      continue
    }
    const functionIds = knownCallFunctionIds(operation)
    const closed =
      functionIds !== null &&
      functionIds.length > 0 &&
      functionIds.every((functionId) => {
        const body = bodyByFunction.get(String(functionId))
        return (
          body !== undefined &&
          body !== null &&
          body.abi !== null &&
          (operation.closedFrame === undefined ? callMatchesAbi(operation, body.abi) : abiMatches(operation.closedFrame.abi, body.abi))
        )
      })
    if (closed || unionArmCallClosed(operation)) closedCallOperations.add(operation)
  }
  // A member read whose value is only ever the callee of a closed call is
  // that call's own dispatch, not a value: the printer calls each proven
  // function with the receiver it was read from and never materializes the
  // read. An HTTP framework's `this.router.match(method, path)` over a union of routers is
  // the shape -- a regular-expression router's `match` states its `this` in its ABI and the
  // joined read cannot, so the read looked inexact and published the
  // router's whole match result.
  // Read lazily: `closedCallOperations` is completed by later loops.
  let closedCalleeOnlyReadSet: Set<IrOperation> | null = null
  const nativeUnboundMethodReadOf = (field: Representation, value: Representation): boolean => {
    const node = options.conversions?.nodeById(`${conversionNodeIdOf(field, value)}#native-method`)
    return (
      node !== null &&
      node !== undefined &&
      node.capability.kind === 'static' &&
      node.capability.materializer.nativeMethod !== undefined &&
      node.capability.materializer.nativeFieldProtocol === 'unused'
    )
  }
  // `router.match.bind(router)` lowers to one `bind-callable` op over the
  // method value; the `bind` read it was spelled with is left unused and
  // never emitted. Reading Function.prototype's `bind`/`call`/`apply` off a
  // callable carrier publishes nothing of the callable -- its value was
  // treated as an unproven slot and every router's match tuple went full.
  const functionPrototypeKeys = new Set(['bind', 'call', 'apply'])
  const unusedFunctionPrototypeRead = (read: IrOperation, receiver: Representation, key: string): boolean => {
    if (read.kind !== 'get' || !functionPrototypeKeys.has(key)) return false
    if (
      receiver.kind !== 'function' &&
      receiver.kind !== 'function-family' &&
      receiver.kind !== 'function-value-dispatch' &&
      receiver.kind !== 'function-value-family'
    )
      return false
    closedCalleeOnlyRead(read)
    return !(operandUseCounts?.has(read.result.id) ?? true)
  }
  let operandUseCounts: Map<IrValueId, number> | null = null
  const closedCalleeOnlyRead = (read: IrOperation): boolean => {
    if (closedCalleeOnlyReadSet === null) {
      const found = new Set<IrOperation>()
      const uses = new Map<IrValueId, number>()
      const calleeUses = new Map<IrValueId, number>()
      for (const operation of operations) {
        for (const operand of operandsOfIrOperation(operation)) uses.set(operand.value, (uses.get(operand.value) ?? 0) + 1)
        if (operation.kind === 'call' && closedCallOperations.has(operation) && !operation.argumentsAreSpread)
          calleeUses.set(operation.callee.value, (calleeUses.get(operation.callee.value) ?? 0) + 1)
      }
      for (const operation of operations) {
        if (operation.kind !== 'get') continue
        const count = calleeUses.get(operation.result.id) ?? 0
        if (count > 0 && uses.get(operation.result.id) === count) found.add(operation)
      }
      closedCalleeOnlyReadSet = found
      operandUseCounts = uses
    }
    return closedCalleeOnlyReadSet.has(read)
  }
  const closedConstructOperations = new Set<IrOperation>()
  for (const operation of operations) {
    if (operation.kind !== 'construct') continue
    if (nativeClassConstructionOf(operation, classes, (id) => bodyByFunction.get(String(id)), options.conversions) !== null) {
      closedConstructOperations.add(operation)
      continue
    }
    // A host constructor has no compiler-owned body for the loop below to
    // walk, so its frame is the whole proof, exactly as for a sealed native
    // call: `new WeakMap()` in a property-cache class publishes a fresh
    // empty collection, not the per-object bags it will later hold.
    // See `nativeHostConstructionOf` for what stays open. A collection filled
    // from a source never enters that frame; `nativeCollectionSeedOf` asks for
    // the element edges its walk runs instead.
    if (nativeHostConstructionOf(operation, options.conversions) !== null || nativeCollectionSeedOf(operation, options.conversions)) {
      closedConstructOperations.add(operation)
      continue
    }
    const targets =
      operation.target.kind === 'exact'
        ? [operation.target.target]
        : operation.target.kind === 'closed-family'
          ? operation.target.targets
          : null
    if (targets === null || targets.length === 0) {
      // The call census's frame proof, for `[[Construct]]`: a constructor
      // carrier states the convention its construct pointer runs under, so a
      // site whose frame matches it exactly holds every argument and the fresh
      // result in their declared native carriers, whichever class the pointer
      // turns out to name. `mount(App)`'s `new component()` through
      // `new () => RootComponent` is the case -- no normalization proof can
      // name the class a parameter receives, and without this the result was
      // published as an open boundary, dragging App and every `Component` base
      // into full field reflection. Filling the carrier is the conversion that
      // installs it, and that conversion answers for itself above.
      const callee = constructorCarrierOf(operation.callee.representation)
      if (
        callee !== null &&
        operation.newTarget.value === operation.callee.value &&
        constructMatchesAbi(operation, callee.abi, options.conversions, 'native-transfer')
      )
        closedConstructOperations.add(operation)
      continue
    }
    let closed = true
    for (const target of targets) {
      if (target.kind === 'function') {
        const body = bodyByFunction.get(String(target.functionId))
        const classLayouts = classLayoutsConstructedBy(classes, target.functionId)
        if (body === undefined || body === null) {
          closed = false
          break
        }
        if (classLayouts.length > 0) {
          // Written class constructors use the class body ABI (`this`/
          // instance receiver, void result), while the class allocation owns
          // the receiver-less construct ABI used by this operation.
          if (
            !classLayouts.every(
              (layout) =>
                layout.construct !== null &&
                constructMatchesAbi(operation, layout.construct, options.conversions, 'native-transfer') &&
                classConstructorBodyMatches(layout, body)
            )
          ) {
            closed = false
            break
          }
          continue
        }
        // The entry census can also publish a receiver-free call convention
        // when the ordinary constructor's explicit Object return always wins.
        // Reflection must consume the same entry the printer will invoke.
        const entry = operation.entry
        const constructAbi =
          entry !== undefined && entry.functionId === target.functionId && body.abi !== null && abiMatches(entry.abi, body.abi)
            ? entry.abi
            : body.construct
        if (
          !target.constructable ||
          constructAbi === null ||
          !constructMatchesAbi(operation, constructAbi, options.conversions, 'native-transfer')
        ) {
          closed = false
          break
        }
        continue
      }
      const layout = classLayoutOfCopy(classes, target.classDeclaration)
      // An implicit-source-constructor target is emitted only for a class with
      // no written constructor.  Its class construct ABI is the complete
      // convention; accepting a layout that also names a constructor would
      // silently bypass that body and turn a closed result into a guess.
      if (
        layout === undefined ||
        layout.constructor !== null ||
        layout.construct === null ||
        !constructMatchesAbi(operation, layout.construct, options.conversions, 'native-transfer')
      ) {
        closed = false
        break
      }
    }
    if (closed) closedConstructOperations.add(operation)
  }
  // A public nil method frame may wrap an explicitly dynamic source receiver.
  // Internal next/return calls have no ordinary callee SSA operand, so follow
  // their declared storage and the certified native view origins directly.
  const iteratorMemberHasDynamicReceiver = (receiver: Representation, member: string, seen = new Set<string>()): boolean => {
    const key = representationKey(receiver)
    if (seen.has(key)) return false
    seen.add(key)
    if (receiver.kind === 'optional') return iteratorMemberHasDynamicReceiver(receiver.payload, member, seen)
    if (receiver.kind === 'tagged-union') return receiver.arms.some((arm) => iteratorMemberHasDynamicReceiver(arm.value, member, seen))
    const field = deriver
      ? (declaredRecordFieldOf(deriver, receiver, member, classes)?.value ?? null)
      : receiver.kind === 'record'
        ? (receiver.fields.find((field) => field.key === member)?.value ?? null)
        : null
    if (field !== null && unwrappedCallableAbi(field)?.receiver?.kind === 'dynamic') return true
    return (
      (receiver.kind === 'record' || receiver.kind === 'native-record-ref') &&
      [...mapValues(viewSources.get(receiver.shapeId))].some((source) => iteratorMemberHasDynamicReceiver(source, member, seen))
    )
  }
  const promoteIteratorRead = (
    receiver: Representation,
    method: import('./native-iterator-field-views.js').NativeIteratorFieldRead,
    operation: IrOperation
  ): void => {
    const pending = [receiver]
    const seen = new Set<string>()
    while (pending.length) {
      const source = pending.pop()!
      const identity = representationKey(source)
      if (seen.has(identity)) continue
      seen.add(identity)
      promoteNamedField(source, method.read.key, operation, 'native-read')
      for (const surface of objectSurfacesOf(source))
        if ('shapeId' in surface) {
          const sources = viewSources.get(surface.shapeId)
          if (sources) for (const viewSource of sources.values()) pending.push(viewSource)
        }
    }
    const dynamic = method.read.sources.some(({ source, conversion }) => {
      if (source.kind === 'dynamic' || unwrappedCallableAbi(source)?.receiver?.kind === 'dynamic') return true
      const root = options.conversions?.nodeById(conversion)
      return (
        root !== null &&
        root !== undefined &&
        [...recipeClosureOf([root], options.conversions?.nodeById).values()].some(
          (node) => 'materializer' in node.capability && node.capability.materializer.nativeMethod?.receiver.kind === 'dynamic'
        )
      )
    })
    if (dynamic || iteratorMemberHasDynamicReceiver(receiver, method.read.key))
      promoteLogicalReceiver(receiver, 'dynamic-iterator-logical-receiver')
  }
  for (const site of closeReadSites) promoteIteratorRead(site.receiver, site.method, site.operation)
  // An adapter invokes a compiler-owned source body through its own sealed
  // convention. Its FunctionId alone cannot certify the adapted call frame;
  // follow the conversion's transport proof and check the held entry instead.
  //
  // The frame is the whole proof here, and `closedValue` is deliberately not
  // required beside it. Naming a compiler-owned body is what DISPATCH needs;
  // what this census needs is whether the operands cross a dynamic boundary,
  // and an exact frame already answers that: every argument, the receiver and
  // the result agree with the callee's own stated convention, so each one is
  // held in its declared native carrier and none is published as a `Value`.
  // Requiring a FunctionId beside it asked a question a sealed native member
  // can never answer -- `CallOperation.closedCallee` names "compiler-owned
  // body identity only" -- so `[].push(n)`, `map.get(k)`, `str.split(s)`,
  // `Math.min(a, b)` and `pattern.exec(s)` each read as an open boundary and
  // promoted their receiver and every argument to an unrestricted field
  // protocol. That was well over half of one large program's
  // `unknown-call-boundary` origins, every one of them with a frame that already matched exactly.
  //
  // A callee stating no native convention still fails `abi !== null` -- a
  // `dynamic` callee has no ABI to match -- an inexact frame still fails, and
  // a compiler-owned body contributes its own operations to this same census
  // whether or not a call site names it. So nothing here trusts a body it has
  // not walked; it trusts the convention the carrier already states.
  for (const operation of operations) {
    if (operation.kind !== 'call' || operation.argumentsAreSpread || closedCallOperations.has(operation)) continue
    // A call the printer spells from a host template never enters the callee's
    // declared convention, so that convention is not its frame; the template's
    // own is (`hostTemplateFrameOf`), and where it answers it alone decides.
    const template = hostTemplateFrameOf(operation, options.conversions, deriver, classes, 'native-field-protocol')
    if (template !== undefined) {
      if (template) closedCallOperations.add(operation)
      continue
    }
    // An Array callback method is printed from a runtime template too. Where
    // its frame is not proved, the declared convention still decides.
    if (nativeArrayCallbackFrameOf(operation, (value) => definitions.get(value) ?? null, classes, deriver, options.conversions)) {
      closedCallOperations.add(operation)
      continue
    }
    const abi = unwrappedCallableAbi(operation.callee.representation)
    // `native-transfer`, not the value identity provenance and the native
    // class-initialization entry ask for: this census's question is whether an
    // operand crosses a dynamic boundary, and an argument the conversion census
    // carries into its formal in native storage crosses none, whoever's value
    // the body ends up holding.
    if (abi !== null && nativeCallFrameOf(operation, abi, observedValues, options.conversions, 'native-transfer') !== undefined)
      closedCallOperations.add(operation)
  }
  const collectCandidate = (representation: Representation): readonly Representation[] => {
    const rootKey = representationKey(representation)
    const descendants: Representation[] = []
    const descendantKeys = new Set<string>()
    const pending = [representation]
    const pendingSeen = new Set<string>()
    while (pending.length > 0) {
      const next = pending.pop()
      if (!next) continue
      const identity = representationKey(next)
      if (pendingSeen.has(identity)) continue
      pendingSeen.add(identity)
      const surfaces = objectSurfacesOf(next)
      if (surfaces.length > 0) {
        for (const surface of surfaces) {
          const key = representationKey(surface)
          if (key !== rootKey && !descendantKeys.has(key)) {
            descendantKeys.add(key)
            descendants.push(surface)
          }
          if (candidates.has(key)) continue
          candidates.set(key, surface)
          // Candidate discovery must publish a row even when this nested
          // surface never appears as a separate root in the emission inventory.
          // A missing row makes consumers retain the unrestricted protocol.
          if (!rows.has(key)) rows.set(key, { level: 'keys-only', reasons: new Set(), representations: new Set([key]) })
          if (!nativePropertyLayoutOf(surface)) markFullOnly(surface, 'unproven-layout-protocol')
          const children = directChildrenCache.get(key) ?? directChildrenOf(surface, classes, deriver)
          directChildrenCache.set(key, children)
          pending.push(...children)
        }
      } else {
        const children = directChildrenCache.get(identity) ?? directChildrenOf(next, classes, deriver)
        directChildrenCache.set(identity, children)
        pending.push(...children)
      }
    }
    return descendants
  }
  const seededRoots = new Set<string>()
  for (const representation of options.representations) {
    const identity = representationKey(representation)
    if (seededRoots.has(identity)) continue
    seededRoots.add(identity)
    const surfaces = objectSurfacesOf(representation)
    if (surfaces.length === 0) {
      if (!materializedRepresentations.has(identity)) continue
      // Inventory includes both sides of the convention. Publication follows
      // the outgoing side only; an input type is not an exposed object.
      for (const child of collectCandidate(representation)) {
        const key = representationKey(child)
        const row = rows.get(key) ?? { level: 'keys-only', reasons: new Set<string>(), representations: new Set<string>() }
        row.representations.add(key)
        if (!nativePropertyLayoutOf(child)) {
          row.level = 'full'
          row.reasons.add('unproven-layout-protocol')
          markFullOnly(child, 'unproven-layout-protocol')
        }
        rows.set(key, row)
      }
      // A signature is an inventory entry, not an outgoing object. Calls,
      // conversions and publications below own demand for callable outputs;
      // even an unknown callable can be discarded without creating its result.
      if (!isDeferredCarrier(representation)) promoteFull(representation, 'unproven-carrier-boundary')
    }
    for (const surface of surfaces) {
      collectCandidate(surface)
      const key = representationKey(surface)
      const row = rows.get(key) ?? { level: 'keys-only', reasons: new Set<string>(), representations: new Set<string>() }
      row.representations.add(key)
      if (!nativePropertyLayoutOf(surface)) {
        row.level = 'full'
        row.reasons.add('unproven-layout-protocol')
      }
      rows.set(key, row)
      if (!nativePropertyLayoutOf(surface)) markFullOnly(surface, 'unproven-layout-protocol')
    }
  }
  // An array viewed as `unknown[]` hands out its elements boxed, so a later
  // dynamic read reaches the original elements through the view.
  for (const body of bodies) for (const storage of boxedArrayViewStoragesOf(body)) promoteFull(storage, 'boxed-array-view-element')
  for (const operation of operations) {
    currentOperation = operation
    // A callback the operation hands a value of its own (`map`'s element,
    // `sort`'s pair) takes it boxed when its parameter is `any`. The box is
    // made in the printed adapter or in the runtime helper, never by a
    // `convert`, so the published recipe is the only boundary there is to see.
    for (const recipe of operation.conversionRecipes ?? [])
      if (recipe.role === 'prototype-callback' && recipe.target.kind === 'dynamic')
        promoteLogicalReceiver(recipe.source, 'prototype-callback-to-dynamic')
    if (operation.kind === 'get-iterator' && operation.nativeNextMethodRead)
      promoteIteratorRead(operation.result.representation, operation.nativeNextMethodRead, operation)
    if ((operation.kind === 'iterator-next' || operation.kind === 'iterator-close') && operation.nativeMethodRead)
      promoteIteratorRead(operation.iterator.representation, operation.nativeMethodRead, operation)
    if (
      (operation.kind === 'iterator-next' || operation.kind === 'iterator-close') &&
      iteratorMemberHasDynamicReceiver(operation.iterator.representation, operation.kind === 'iterator-next' ? 'next' : 'return')
    )
      promoteLogicalReceiver(operation.iterator.representation, 'dynamic-iterator-logical-receiver')
    if (operation.kind === 'compute' && operation.form === 'unary' && operation.operator === 'ObjectTag') {
      // The authenticated algorithm reads one well-known symbol. It neither
      // reads ordinary toString nor publishes unrelated fields or tag objects.
      const tagDeclaration = [...(options.wellKnownSymbols == null ? [] : [...options.wellKnownSymbols])].find(
        ([, name]) => name === 'toStringTag'
      )?.[0]
      const receiver = operation.operands[0]
      if (tagDeclaration !== undefined && receiver !== undefined) {
        if (deriver && nativeRecordIndexHasPropertyOf(deriver, receiver.representation, { kind: 'symbol' })) continue
        promoteNamedField(receiver.representation, `sym(${tagDeclaration})`, operation)
        continue
      }
      // Without the symbol census, retain the ordinary unknown-operation
      // demand below: an absent authority is not proof of an absent property.
    }
    if (operation.kind === 'set' && operation.nativeCallableReadonlySet) {
      collectCandidate(operation.receiver.representation)
      continue
    }
    if (operation.kind === 'get' && nativeDefinitionCallees.has(operation.result.id)) continue
    if ((operation.kind === 'get' || operation.kind === 'set') && operation.nativeObjectDataSlot) {
      // Native extension payloads stay in their source-owned descriptor table.
      // A public alias's fixed field is not that storage and needs no dynamic
      // field protocol merely to observe the certified native slot.
      collectCandidate(operation.nativeObjectDataSlot.owner.representation)
      continue
    }
    if ((operation.kind === 'get' || operation.kind === 'set') && operation.nativeDocumentEntry) {
      if (operation.nativeDocumentEntry.arrayEntry !== undefined) promoteFull(operation.receiver.representation, 'declared-any-array-entry')
      collectCandidate(operation.receiver.representation)
      continue
    }
    if (operation.kind === 'call' && operation.nativeOwnAssignment) {
      const recipe = operation.nativeOwnAssignment
      collectCandidate(recipe.owner.representation)
      for (const source of recipe.sources) {
        // A described source's run-time keys outside its typed fields cross
        // both objects' dynamic [[Get]]/[[Set]] dispatch.
        if (source.described === true) {
          promoteFull(recipe.owner.representation, 'native-own-assignment-described-target')
          for (const key of source.dynamicKeys ?? []) promoteNamedField(source.receiver.representation, key, operation, 'read')
        }
        for (const field of source.fields) promoteNamedField(source.receiver.representation, field.key, operation, 'native-read')
        for (const root of source.roots) {
          collectCandidate(root.carrier)
          for (const field of source.fields) promoteNamedField(root.carrier, field.key, operation, 'native-read')
        }
        for (const field of source.fields) {
          if (field.destination === 'held') promoteNamedField(recipe.owner.representation, field.key, operation, 'native-write')
          promoteCitedConversion(field.conversion, field.storage, field.held, 'native-own-assignment-field-conversion')
          for (const donor of field.donorReads ?? [])
            promoteCitedConversion(donor.conversion, donor.source, field.held, 'native-own-assignment-field-conversion')
        }
      }
      continue
    }
    if (operation.kind === 'call' && operation.nativeArrayDescriptorSnapshot) {
      const node = options.conversions?.nodeById(operation.nativeArrayDescriptorSnapshot.conversion)
      if (node && 'materializer' in node.capability && node.capability.materializer.nativeDescriptorSnapshot) {
        collectCandidate(operation.nativeArrayDescriptorSnapshot.receiver.representation)
        for (const child of node.capability.materializer.nativeDescriptorSnapshot.dependencies)
          promoteCitedConversion(child.id, child.source, child.target, 'native-descriptor-snapshot-reader')
        continue
      }
    }
    if (operation.kind === 'call' && operation.nativeArrayDescriptorReinstallation) {
      collectCandidate(operation.nativeArrayDescriptorReinstallation.receiver.representation)
      continue
    }
    if (operation.kind === 'call' && operation.nativeDataDefinition?.delegatesView) {
      const recipe = operation.nativeDataDefinition
      const pending = operation.arguments[0] ? [operation.arguments[0].representation] : []
      const destinations = new Set(recipe.destinations.map((destination) => destination.carrier))
      const seen = new Set<string>()
      while (pending.length > 0) {
        const receiver = pending.pop()!
        for (const surface of objectSurfacesOf(receiver)) {
          const identity = representationKey(surface)
          if (seen.has(identity)) continue
          seen.add(identity)
          if (destinations.has(identity)) promoteNamedField(surface, recipe.keyText, operation, 'define')
          if ('shapeId' in surface) {
            const sources = viewSources.get(surface.shapeId)
            if (sources) for (const viewSource of sources.values()) pending.push(viewSource)
          }
        }
      }
      continue
    }
    if (nativeAbsentPropertyReadOf(operation) !== null) continue
    if ((operation.kind === 'get' && operation.nativeFieldViewRead) || (operation.kind === 'set' && operation.nativeFieldViewWrite)) {
      const receiver = operation.receiver.representation
      // Read per receipt kind: a `?:` over the two receipts merged carriers that
      // need not agree, each still holding its field's absent state.
      let keys: readonly string[] = []
      if (operation.kind === 'get' && operation.nativeFieldViewRead != null)
        keys = operation.nativeFieldViewRead.keyDomain ?? [operation.nativeFieldViewRead.key]
      if (operation.kind === 'set' && operation.nativeFieldViewWrite != null)
        keys = operation.nativeFieldViewWrite.keyDomain ?? [operation.nativeFieldViewWrite.key]
      const pending: Representation[] = [receiver]
      const seen = new Set<string>()
      while (pending.length) {
        const source = pending.pop()!
        const identity = representationKey(source)
        if (seen.has(identity)) continue
        seen.add(identity)
        for (const key of keys) promoteNamedField(source, key, operation, operation.kind === 'get' ? 'native-read' : 'native-write')
        if ('shapeId' in source) {
          const sources = viewSources.get(source.shapeId)
          if (sources) for (const viewSource of sources.values()) pending.push(viewSource)
        }
      }
      if (operation.kind === 'get' && operation.result.representation.kind === 'dynamic')
        for (const source of operation.nativeFieldViewRead!.sources) promoteLogicalReceiver(source.source, 'native-view-dynamic-result')
      // An open write's plain allocation still stores an unnamed key through
      // its ordinary route, whose demand follows below.
      if (operation.kind !== 'set' || operation.nativeFieldViewWrite?.openKeys !== true) continue
    }
    if (operation.kind === 'own-property-keys' || (operation.kind === 'get-iterator' && operation.protocol === 'enumerate'))
      demandEnumeratedViewOrigins(operation.receiver.representation, operation)
    else if (operation.kind === 'call' && operation.intrinsicOwnKeys && !operation.argumentsAreSpread && operation.arguments[0])
      demandEnumeratedViewOrigins(operation.arguments[0].representation, operation)
    else if (operation.kind === 'call' && operation.hostObjectWalkPlan && !operation.argumentsAreSpread)
      // A walked source's values are read through the same original
      // descriptors its keys come from (`readNativeViewValue`), so the walk
      // demands exactly what an enumeration does.
      for (const walked of hostObjectWalkedSourcesOf(operation)) demandEnumeratedViewOrigins(walked.representation, operation)
    if (nativeKeyQueryOf(operation, nativePropertyLayoutOf)) continue
    if (nativeArrayTransportOf(operation, keyOf(keyOperandOf(operation), constants))) continue
    // A spread the lowering admitted with a per-element conversion
    // (`IrArrayElement.element`) copies each element through the ordinary
    // `array-element` recipe (`internal-operation-conversions.ts`), so its
    // demand is that recipe's, exactly as a `convert` citing the same node.
    // A router's `routes.push(...(ownRoute as [string, H[]][]))` is the case: the
    // elements are read by index and converted, never through a field protocol.
    if (operation.kind === 'allocate-array-object' && operation.result.representation.kind === 'array-object') {
      const element = operation.result.representation.element
      const elementKey = representationKey(element)
      const converting: Representation[] = []
      const native = operation.elements.every((slot) => {
        if (slot.kind === 'hole') return true
        if (slot.kind === 'element') return representationKey(slot.value.representation) === elementKey
        if (slot.kind !== 'spread' || slot.value.representation.kind !== 'array-object') return false
        if (slot.element === undefined) return representationKey(slot.value.representation.element) === elementKey
        if (representationKey(slot.element) !== elementKey) return false
        converting.push(slot.value.representation.element)
        return true
      })
      // Boxing an element publishes the whole of it, and a conversion the
      // program never certified is no recipe to cite: both stay on the
      // ordinary demand path below.
      const certified = converting.every((source) => options.conversions?.nodeById(conversionNodeIdOf(source, element)) != null)
      if (native && certified && element.kind !== 'dynamic' && operation.result.representation.ownership === 'shared-refcount') {
        for (const source of converting) {
          const id = conversionNodeIdOf(source, element)
          const node = options.conversions?.nodeById(id)
          if (
            (node?.capability.kind === 'atom' || node?.capability.kind === 'static' || node?.capability.kind === 'class-family') &&
            node.capability.materializer.nativeFieldProtocol === 'unused'
          )
            continue
          promoteCitedConversion(id, source, element, 'array-element-conversion')
        }
        continue
      }
    }
    if (nativeDictionaryTransportOf(operation)) continue
    if (nativeRecordIndexTransportOf(operation, deriver, options.conversions, keyOf(keyOperandOf(operation), constants))) continue
    if (nativeSequenceTransportOf(operation)) continue
    if (
      operation.kind === 'bind-callable' &&
      (operation.source.representation.kind === 'dynamic' || callableFlow?.dynamicReceiverValues.has(operation.source.value))
    ) {
      const receiver = operation.thisArgument ?? operation.receiver
      if (receiver) promoteLogicalReceiver(receiver.representation, 'dynamic-logical-bind-receiver')
    }
    if (
      operation.kind === 'bind-callable' &&
      (operation.builtinShadowGuard === 'bind' || (operation.unboxedMethod && operation.unboxedMethodConfirmed !== true))
    ) {
      for (const argument of operation.shadowArguments ?? []) promoteLogicalReceiver(argument.representation, 'bind-shadow-argument')
    }
    if (nativeCallableBindTransportOf(operation)) continue
    if (
      nativeClassAccessorEntryOf(
        operation,
        keyOf(keyOperandOf(operation), constants),
        classes,
        (id) => bodyByFunction.get(String(id)),
        options.conversions,
        (operation.kind === 'get' || operation.kind === 'set') && superReceivers.has(operation.receiver.value)
      )
    )
      continue
    if ((operation.kind === 'get' || operation.kind === 'set') && operation.receiver.representation.kind === 'class-ref') {
      const key = keyOf(operation.key, constants)
      const member = key === null ? null : classMemberOf(classes, operation.receiver.representation.declaration, key)
      if (member?.kind === 'accessor') {
        // The native entry proof above owns safe accessor transport. An
        // adapting/unknown half must retain both its receiver and its actual
        // payload convention, even if the get result itself is erased.
        promoteFull(operation.receiver.representation, 'unproven-accessor-entry')
        const id = operation.kind === 'get' ? member.accessor.getter : member.accessor.setter
        const frame = id === null ? null : bodyByFunction.get(String(id))?.abi
        if (operation.kind === 'get') {
          if (frame) promoteFull(frame.result, 'unproven-accessor-result')
          promoteFull(operation.result.representation, 'unproven-accessor-result')
        } else {
          promoteFull(operation.value.representation, 'unproven-accessor-argument')
          for (const parameter of frame?.parameters ?? []) promoteFull(parameter.value, 'unproven-accessor-argument')
        }
        continue
      }
    }
    if (operation.kind === 'merge-live-arm-rebuild' && options.conversions && nativeMergeTransportMatches(operation, options.conversions))
      continue
    const receiver = receiverOf(operation)
    if (receiver) {
      const key = keyOf(keyOperandOf(operation), constants)
      // A computed key a generic `setValues( values )` loop shape
      // hands the census a finite, closed-forward name set for
      // (`PropertyOperation.provenKeyTexts`'s own comment has the full
      // contract) is an UPPER bound on the key, proven from every closed
      // caller and checked against the sealed host-mutation census's own
      // obligations -- never license to assume more than that proof. `null`
      // here (no hook, a refused proof, or a surviving-obligation check that
      // failed) means exactly what it meant before this field existed:
      // publish the whole reachable carrier graph.
      // A sealed closed-record write (`emit-properties.ts`'s
      // `emitTypedComputedWrite`) renders one constant-key store per literal
      // key, so it is native exactly when every one of those stores lands in a
      // declared field of the value's own carrier.
      const sealedWriteIsNative =
        (operation.kind === 'set' || operation.kind === 'define-own-property') &&
        operation.typedComputedWrite !== undefined &&
        operation.typedComputedWrite.keys.length > 0 &&
        operation.typedComputedWrite.receiver === representationKey(receiver.representation) &&
        (operation.kind === 'set' || storesIntoDeclaredSlot(operation)) &&
        objectSurfacesOf(receiver.representation).length > 0 &&
        operation.typedComputedWrite.keys.every((name) =>
          objectSurfacesOf(receiver.representation).every((surface) => {
            const field = declaredFieldOf(surface, name)
            const value = valueRepresentationOf(operation)
            return field !== null && value !== null && representationKey(field.value) === representationKey(value)
          })
        )
      if (sealedWriteIsNative) continue
      const provenKeyTexts =
        (operation.kind === 'get' || operation.kind === 'set') && operation.provenKeyTexts && operation.provenKeyTexts.length > 0
          ? operation.provenKeyTexts
          : null
      if (
        key === null &&
        operation.kind !== 'own-property-keys' &&
        !(operation.kind === 'get-iterator' && operation.protocol === 'enumerate') &&
        !(operation.kind === 'get-iterator' && nativeIteratorMethodFrameOf(operation, options.conversions)) &&
        !certifiedComputedReadOf(operation)
      ) {
        if (provenKeyTexts) {
          // `promoteNamedField` already fans a `class-ref` receiver out across
          // its whole family (bases and subclasses) -- exactly what a key
          // that can name a member declared on ANY of them needs: `this` is
          // typed as the base class but `color`/`shininess` are declared only
          // on a subclass.
          for (const name of provenKeyTexts) promoteNamedField(receiver.representation, name, operation)
        } else promoteFull(receiver.representation, 'runtime-computed-property-key')
        // A computed store boxes its value into the receiver's dynamic
        // protocol (`nativeDynamicSet`), which lands it in whichever member
        // the key names -- through a Document view when that member's layout
        // is not the value's own. The view answers `for-in`/reads from the
        // value's property protocol, so the value is published exactly as an
        // object converted to `dynamic` is.
        if (operation.kind === 'set' || operation.kind === 'define-own-property')
          promoteLogicalReceiver(operation.value.representation, 'computed-store-value')
      } else if (key !== null && operation.kind !== 'get' && operation.kind !== 'set' && operation.kind !== 'define-own-property')
        promoteNamedField(receiver.representation, key, operation)
      else if (key !== null) {
        const value = valueRepresentationOf(operation)
        const surfaces = objectSurfacesOf(receiver.representation)
        // A `constructor-family` has no object SURFACE at all -- no struct, so
        // nothing for a field protocol to be published on -- which is why the
        // surface walk below cannot reach it and why its slot proof is asked of
        // the receiver itself.
        // A non-default descriptor is never a native slot write, whatever the
        // carriers say -- see `storesIntoDeclaredSlot` -- so the exact-carrier
        // and static-slot proofs below are asked only of a write that takes the
        // ordinary member store.
        // Inputs of an inline callable adapter an exact store or read
        // performs; published only when the access is otherwise exact.
        const adapterInputs: Representation[] = []
        const exact =
          value !== null &&
          !(operation.kind === 'define-own-property' && !storesIntoDeclaredSlot(operation)) &&
          ((operation.kind === 'get' && closedCalleeOnlyRead(operation)) ||
            unusedFunctionPrototypeRead(operation, receiver.representation, key) ||
            nativeStaticSlotHolds(receiver.representation, key, value) ||
            (operation.kind === 'get' && classPrototypeReadOf(classes, receiver.representation, key, value) !== null) ||
            (surfaces.length > 0 &&
              surfaces.every((surface) => {
                const field = declaredFieldOf(surface, key)
                return (
                  (field !== null &&
                    (representationKey(field.value) === representationKey(value) ||
                      // A `this`-stating callable field read as a plain
                      // function value -- SmartRouter's `router.match` off a
                      // RegExpRouter whose `match` field holds `function
                      // match(this: R, ...)` -- is the native unbound-method
                      // view `fieldReadFor` mints (`#native-method`): the
                      // receiver is resolved later by native type tests.
                      (operation.kind === 'get' && nativeUnboundMethodReadOf(field.value, value)) ||
                      (operation.kind === 'get' &&
                        nativePayloadTransportMatches(
                          field.value,
                          value,
                          options.conversions?.nodeById(conversionNodeIdOf(field.value, value))
                        )) ||
                      (storesIntoDeclaredSlot(operation) &&
                        nativePayloadTransportMatches(
                          value,
                          field.value,
                          options.conversions?.nodeById(conversionNodeIdOf(value, field.value))
                        )) ||
                      (() => {
                        const inputs =
                          operation.kind === 'get'
                            ? inlineCallableAdapterInputsOf(
                                field.value,
                                value,
                                options.conversions?.nodeById(conversionNodeIdOf(field.value, value))
                              )
                            : storesIntoDeclaredSlot(operation)
                              ? inlineCallableAdapterInputsOf(
                                  value,
                                  field.value,
                                  options.conversions?.nodeById(conversionNodeIdOf(value, field.value)),
                                  storedCallableIgnores(operation, value, field.value)
                                )
                              : null
                        if (inputs === null) return false
                        adapterInputs.push(...inputs)
                        return true
                      })())) ||
                  (operation.kind === 'get' &&
                    // An index read of one arm that is an Array -- a tuple
                    // carried as an Array beside a sibling tuple carried as
                    // a record -- is that Array's own element storage, as
                    // closed as a declared field.
                    ((surface.kind === 'array-object' &&
                      canonicalIndexLiteral(key) !== null &&
                      (representationKey(surface.element) === representationKey(value) ||
                        nativePayloadTransportMatches(
                          surface.element,
                          value,
                          options.conversions?.nodeById(conversionNodeIdOf(surface.element, value))
                        ))) ||
                      knownClassMemberReadOf(surface, key, classes) ||
                      knownNativeMemberReadOf(surface, key, value) ||
                      absentClassArmRead(receiver.representation, surface, key, value, classes) ||
                      objectPrototypeMemberReadOf(surface, key, value)))
                )
              })))
        if (!exact) {
          promoteNamedField(receiver.representation, key, operation)
          if (value) promoteFull(value, 'unproven-native-slot-value')
        } else for (const input of adapterInputs) promoteFull(input, 'callable-adapter-input')
      }
      continue
    }
    if (operation.kind === 'convert' && operation.result.representation.kind === 'dynamic') {
      promoteLogicalReceiver(operation.source.representation, 'object-to-dynamic-conversion')
      continue
    }
    if (operation.kind === 'convert' && isOpenDocument(operation.source.representation)) {
      // An open Document read as a record is checked INTO that record through
      // the record's own property protocol and then views it
      // (`gea::dictionary::adopt`), so the target answers dynamically too.
      const target =
        operation.result.representation.kind === 'optional' ? operation.result.representation.payload : operation.result.representation
      if (target.kind === 'record' || target.kind === 'record-with-index' || target.kind === 'native-record-ref')
        promoteFull(target, 'document-adoption')
    }
    if (operation.kind === 'convert') {
      // A record read out of a dynamic value adopts the open Document it may
      // be (`gea::dictionary::adoptProduct`), which then views the record
      // through its property protocol -- at the top, or per element of a
      // rebuilt Array.
      for (const record of dynamicallyAdoptedRecords(operation.source.representation, operation.result.representation))
        promoteFull(record, 'dynamic-document-adoption')
    }
    // An unshared array rebuilt at another element carrier
    // (`ConvertOperation.rebuild`) cites the ELEMENT conversion each copied
    // element goes through, so its demand is that conversion's -- the copy
    // itself is `appendRangeConverted` over native storage. A router's static
    // route table (`[handlers.map(([h]) => [h, Object.create(null)]),
    // emptyParam]`) is the case: the `[T, any]` tuples are rebuilt as `[T,
    // ParamIndexMap]`, and only the unboxed dictionary is read dynamically.
    if (operation.kind === 'convert' && operation.rebuild === 'unshared-dictionary') {
      const pair = unsharedDictionaryPairOf(operation.source.representation, operation.result.representation)
      const node = options.conversions?.nodeById(operation.conversionUse)
      if (
        pair !== null &&
        node !== null &&
        node !== undefined &&
        representationKey(node.source) === representationKey(pair.source.value) &&
        representationKey(node.target) === representationKey(pair.target.value)
      ) {
        const capability = node.capability
        if (
          capability.kind === 'identity' ||
          ((capability.kind === 'atom' || capability.kind === 'static' || capability.kind === 'class-family') &&
            capability.materializer.nativeFieldProtocol === 'unused')
        )
          continue
        promoteCitedConversion(operation.conversionUse, pair.source.value, pair.target.value, 'unshared-dictionary-entry-conversion')
        continue
      }
    }
    if (operation.kind === 'convert' && operation.rebuild === 'unshared-array') {
      const unwrap = (value: Representation): Representation => (value.kind === 'promise' ? value.value : value)
      const source = unwrap(operation.source.representation)
      const target = unwrap(operation.result.representation)
      const node = options.conversions?.nodeById(operation.conversionUse)
      if (
        source.kind === 'array-object' &&
        target.kind === 'array-object' &&
        node !== null &&
        node !== undefined &&
        representationKey(node.source) === representationKey(source.element) &&
        representationKey(node.target) === representationKey(target.element)
      ) {
        const capability = node.capability
        if (
          capability.kind === 'identity' ||
          ((capability.kind === 'atom' || capability.kind === 'static' || capability.kind === 'class-family') &&
            capability.materializer.nativeFieldProtocol === 'unused')
        )
          continue
        promoteCitedConversion(operation.conversionUse, source.element, target.element, 'unshared-array-element-conversion')
        continue
      }
    }
    if (operation.kind === 'convert') {
      const node = options.conversions?.nodeById(operation.conversionUse)
      if (
        node?.capability.kind === 'static' &&
        node.capability.materializer.nativeObjectSample !== undefined &&
        representationKey(node.source) === representationKey(operation.source.representation) &&
        representationKey(node.target) === representationKey(operation.result.representation)
      ) {
        // The allocation receipt authenticates typed descriptor storage.
        // Reflection is needed for each native field route and each child
        // conversion, rather than an unrestricted publication of the object.
        for (const entry of node.capability.materializer.nativeObjectSample.fields) {
          if (entry.from === 'extension') promoteNamedField(node.source, entry.field.key, operation, 'native-read')
          for (const child of [entry.present, ...(entry.absent === null ? [] : [entry.absent])])
            promoteCitedConversion(child.id, child.source, child.target, 'native-object-sample-field-conversion')
        }
        continue
      }
      if (
        node !== null &&
        node !== undefined &&
        representationKey(node.source) === representationKey(operation.source.representation) &&
        representationKey(node.target) === representationKey(operation.result.representation) &&
        (node.capability.kind === 'identity' ||
          ((node.capability.kind === 'atom' || node.capability.kind === 'static' || node.capability.kind === 'class-family') &&
            node.capability.materializer.nativeFieldProtocol === 'unused'))
      )
        continue
      // A rebuilt view reads its operand's own C++ members, never its field
      // protocol; what it still converts per field is its whole demand
      // (`recordViewResidualReflection`).
      if (
        node !== null &&
        node !== undefined &&
        (node.capability.kind === 'atom' || node.capability.kind === 'static' || node.capability.kind === 'class-family') &&
        node.capability.materializer.residualReflection !== undefined &&
        representationKey(node.source) === representationKey(operation.source.representation) &&
        representationKey(node.target) === representationKey(operation.result.representation)
      ) {
        for (const residual of node.capability.materializer.residualReflection) promoteFull(residual, 'view-field-conversion')
        continue
      }
      // A converted callable receives the target convention's inputs. Unless
      // the conversion proved native-only transport above, its adapter may
      // publish those inputs to a dynamic source listener. That publication
      // happens inside generated adapter code, not in a separate IR call.
      const targetAbi = unwrappedCallableAbi(operation.result.representation)
      // Under `GEA_REFLECTION_DEBUG`, the site too: a row's reasons say WHAT
      // was promoted, and an adapter's cost is only removable at the
      // conversion that installs it.
      if (reflectionWatch !== undefined && targetAbi !== null)
        console.error(
          `[REFLECTION-ADAPTER] lineage=${String(operation.lineage)} node=${operation.conversionUse} capability=${node?.capability.kind ?? 'none'}`
        )
      if (targetAbi !== null) {
        const sourceAbi = unwrappedCallableAbi(operation.source.representation)
        const ignored = sourceAbi === null ? null : unobservedInputs.ignoredParametersOf(operation, operation.source, sourceAbi, targetAbi)
        for (const input of callableAdapterInputsOf(sourceAbi, targetAbi, ignored)) promoteFull(input, 'callable-adapter-input')
      }
    }
    if (observesNativeCarrierOnly(operation)) continue
    if (
      operation.kind === 'phi' &&
      operation.incoming.every(
        (incoming) => representationKey(incoming.value.representation) === representationKey(operation.result.representation)
      )
    )
      continue
    // A representation-preserving conversion is a typed identity transfer.
    // It does not invoke a native dynamic protocol, even when the source and
    // destination are borrowed/optional wrappers around the same carrier.
    // Other conversions stay at the generic boundary below until their
    // conversion authority publishes a stronger closed proof.
    if (
      operation.kind === 'convert' &&
      representationKey(operation.source.representation) === representationKey(operation.result.representation)
    )
      continue
    if (operation.kind === 'spread-copy') {
      if (layoutCopiedSpread(operation.source.representation, operation.receiver.representation)) {
        layoutCopiedSpreads.push({ source: operation.source.representation, receiver: operation.receiver.representation })
        // The static copy's own stores are not IR operations, so what they box
        // is stated here: a key the receiver does not declare is stored in its
        // expando as a `gea::Value`, and a field held in another carrier is
        // converted, which may box it.
        const receiverFields = (deriver && spreadFieldRecordReceiverOf(deriver, operation.receiver.representation)?.fields) || []
        for (const field of layoutCopiedFieldsOf(operation.source.representation)) {
          if (operation.keys !== undefined && !operation.keys.includes(field.key)) continue
          const into = receiverFields.find((candidate) => candidate.key === field.key)
          if (into === undefined) {
            promoteFull(field.value, 'spread-expando-value')
            promoteFull(operation.receiver.representation, 'spread-expando-key')
          } else if (representationKey(into.value) !== representationKey(field.value)) promoteFull(field.value, 'spread-converted-field')
        }
        // A live view's slots are inert: the runtime copies a view source by
        // walking its original's own keys (`copiesThroughNativeView`), never
        // through the static copy, so that original must list them.
        demandEnumeratedViewOrigins(operation.source.representation, operation)
        continue
      }
      promoteFull(operation.source.representation, 'dynamic-spread-source')
      demandEnumeratedViewOrigins(operation.source.representation, operation)
      promoteFull(operation.receiver.representation, 'dynamic-spread-target')
      continue
    }
    if (operation.kind === 'call') {
      // A nil public frame can still be an adapter to an explicitly unknown
      // source. Its separately transported logical receiver crosses that
      // boundary even though all positional arguments match natively.
      if (operation.thisArgument && callableFlow?.dynamicReceiverValues.has(operation.callee.value))
        promoteLogicalReceiver(operation.thisArgument.representation, 'dynamic-logical-call-receiver')
      if (operation.intrinsicReflection && !operation.argumentsAreSpread) {
        const target = operation.arguments[0]
        const property = operation.arguments[1]
        if (target && property) {
          // Native ABI transport does not erase Reflect's actual field access.
          const key = keyOf(property, constants)
          if (key === null) promoteFull(target.representation, 'reflect-runtime-key')
          else promoteNamedField(target.representation, key, operation)
          promoteFull(property.representation, 'reflect-key-coercion')
          if (operation.intrinsicReflection === 'set' && operation.arguments[2]) {
            const surfaces = objectSurfacesOf(target.representation)
            const native =
              key !== null &&
              surfaces.length > 0 &&
              surfaces.every((surface) => nativeReflectFieldTransportOf(operation, declaredFieldOf(surface, key)) === 'native-write')
            if (!native) promoteFull(operation.arguments[2].representation, 'reflect-written-value')
          }
          continue
        }
      }
      if (operation.fixedDataDefinition !== undefined) {
        if (operation.fixedDataDefinition.nativeFieldProtocol === 'unused') continue
        // The recipe explicitly records missing authentication or a conversion
        // that needs native field reflection. A matching ABI cannot cancel it.
        for (const value of operandsOfIrOperation(operation)) promoteFull(value.representation, 'unproven-fixed-data-definition')
        if (operation.result) promoteFull(operation.result.representation, 'unproven-fixed-data-definition-result')
        continue
      }
      if (undeclaredDataDefinitionOf(operation) !== null) continue
      // A call that reads only its argument's carrier exposes nothing inside
      // it. `Array.isArray` is the whole family so far; its ambient parameter
      // is `any`, which is why it otherwise reads here as the most open
      // boundary a program can have.
      if (nativeCarrierPredicateOf(operation)) continue
      // CallOperation has no authenticated host-path fact. Unknown calls may
      // inspect or mutate every native receiver/argument they receive.
      // A matching call elsewhere cannot certify this operation's ABI.
      if (closedCallOperations.has(operation)) continue
      const logicalReceiver = operation.thisArgument ?? operation.receiver
      if (logicalReceiver) promoteLogicalReceiver(logicalReceiver.representation, 'unknown-logical-call-receiver')
      // A native fixed frame cannot inspect trailing arguments it does not
      // receive. Their evaluation is already represented by preceding IR;
      // retaining its effects does not publish the resulting values here.
      for (const value of [operation.callee, operation.receiver, ...receivedCallArguments(operation)])
        if (value) promoteFull(value.representation, 'unknown-call-boundary')
      if (operation.result) promoteFull(operation.result.representation, 'unknown-call-result')
      continue
    }
    if (operation.kind === 'construct' && closedConstructOperations.has(operation)) continue
    if (
      operation.kind === 'super-initialize' &&
      nativeSuperInitializationOf(
        operation,
        bodyByOperation.get(operation),
        classes,
        (id) => bodyByFunction.get(String(id)),
        options.conversions
      ) !== null
    )
      continue
    if (operation.kind === 'construct') {
      // The fresh object is an output boundary just like an unknown call's
      // result.  It is not listed by operandsOfIrOperation because construct
      // operands intentionally exclude the result value.
      promoteFull(operation.result.representation, 'unknown-operation-boundary:construct-result')
    }
    if (operation.kind === 'binding-write') {
      const placement = options.placements?.get(operation.declaration)
      const local = placement?.storage.kind === 'local' || placement?.storage.kind === 'region'
      if (
        !local ||
        placement?.representation === null ||
        placement === undefined ||
        representationKey(placement.representation) !== representationKey(operation.value.representation)
      )
        promoteFull(operation.value.representation, 'unproven-binding-publication')
      continue
    }
    if (operation.kind === 'return' && operation.value !== null && typedReturnValues.has(String(operation.value.value))) continue
    // An initializer already held in its declared field's carrier is a plain
    // member store (`emit-allocation.ts`'s `emitFieldInits`); only a boxed
    // `dynamic` result or a converting initializer crosses a Value boundary.
    const nativeFieldInits = new Set<IrValueId>()
    if (operation.kind === 'allocate-record' && operation.result.representation.kind !== 'dynamic') {
      const converting = new Set<IrValueId>()
      for (const field of operation.fields) {
        const declared = declaredFieldOf(operation.result.representation, field.key)
        if (declared !== null && representationKey(declared.value) === representationKey(field.value.representation))
          nativeFieldInits.add(field.value.value)
        else converting.add(field.value.value)
      }
      for (const value of converting) nativeFieldInits.delete(value)
    }
    for (const operand of operandsOfIrOperation(operation))
      if (nativeFieldInits.has(operand.value)) continue
      else if (
        objectSurfacesOf(operand.representation).length > 0 ||
        carriesCallable(operand.representation) ||
        isDeferredCarrier(operand.representation)
      )
        // A live view published past the boundary answers its dynamic
        // protocol from its ORIGINAL (`gea::dictionary::aliasOf` reads through
        // `record::nativeViewRoute`'s owner), so every original behind it
        // crosses too: a merged options record viewed as `DbOptions` and
        // handed on as `Record<string, any>` otherwise enumerated its keys and
        // read every value as `undefined`.
        promoteLogicalReceiver(
          operand.representation,
          `unknown-operation-boundary:${operation.kind}${operation.kind === 'compute' ? `:${operation.form}:${operation.operator}` : ''}${
            operation.kind === 'convert' && promotionWatch !== undefined ? `:${convertCauseOf(operation)}` : ''
          }`
        )
    // An unknown iterator/await can produce an object independently from its
    // input's representation. Inventory is not a substitute for this edge.
    if ((operation.kind === 'iterator-next' || operation.kind === 'await') && operation.result !== null)
      promoteFull(operation.result.representation, `unknown-operation-result:${operation.kind}`)
  }
  currentOperation = null
  for (const boundary of options.adapterBoundaries ?? []) {
    promoteFull(boundary.source, 'virtual-adapter-conversion')
    promoteFull(boundary.target, 'virtual-adapter-conversion')
  }
  if (!options.shakeComplete) {
    for (const representation of options.representations) promoteFull(representation, 'missing-shake-facts')
    for (const representation of candidates.values()) promoteFull(representation, 'missing-shake-facts')
  }
  // A layout-copied spread routes a key by name into its receiver only for a
  // source expando, which only a source with the property protocol can hold
  // (`refuseUncopyableExpando` aborts on one without it). So its receiver is
  // published exactly when some source ended at full -- a fixpoint, since
  // publishing a receiver can publish a later spread's source.
  for (let changed = true; changed;) {
    changed = false
    for (const spread of layoutCopiedSpreads) {
      const expandoSource = objectSurfacesOf(spread.source).some((surface) => rows.get(representationKey(surface))?.level === 'full')
      const receiverKey = representationKey(spread.receiver)
      if (!expandoSource || promotedSpreadReceivers.has(receiverKey)) continue
      promotedSpreadReceivers.add(receiverKey)
      promoteFull(spread.receiver, 'dynamic-spread-target')
      changed = true
    }
  }
  if (reflectionWatch !== undefined)
    for (const [key, row] of rows)
      if (key.includes(reflectionWatch)) console.error(`[REFLECTION-ROW] ${key} level=${row.level} reasons=${[...row.reasons].join(',')}`)
  const byRepresentation = new Map<string, ReflectionDemand>()
  for (const [key, row] of rows)
    byRepresentation.set(
      key,
      Object.freeze({
        level: row.level,
        ...(unrestricted.has(key) ? {} : { fieldOperations: fieldOperations.get(key) ?? new Map<string, Set<ReflectionFieldOperation>>() }),
        reasons: new Set(row.reasons),
        representations: new Set(row.representations)
      })
    )
  const classesOut = new Map<DeclarationId, ReflectionDemand>()
  const recordsOut = new Map<StructuralTypeId, ReflectionDemand>()
  const joinFields = (left: ReflectionDemand, right: ReflectionDemand): ReflectionFieldOperations | undefined => {
    if (left.fieldOperations === undefined || right.fieldOperations === undefined) return undefined
    const fields = new Map<string, Set<ReflectionFieldOperation>>()
    for (const demand of [left, right])
      for (const [key, uses] of demand.fieldOperations!) {
        const joined = fields.get(key) ?? new Set<ReflectionFieldOperation>()
        for (const use of uses) joined.add(use)
        fields.set(key, joined)
      }
    return fields
  }
  const join = (left: ReflectionDemand | undefined, right: ReflectionDemand): ReflectionDemand =>
    left === undefined
      ? right
      : {
          level: left.level === 'full' || right.level === 'full' ? 'full' : 'keys-only',
          ...(joinFields(left, right) === undefined ? {} : { fieldOperations: joinFields(left, right)! }),
          reasons: new Set([...left.reasons, ...right.reasons]),
          representations: new Set([...left.representations, ...right.representations])
        }
  for (const representation of candidates.values()) {
    const demand = byRepresentation.get(representationKey(representation))
    if (!demand) continue
    if (representation.kind === 'class-ref')
      classesOut.set(representation.declaration, join(classesOut.get(representation.declaration), demand))
    else if (representation.kind === 'record' || representation.kind === 'record-with-index' || representation.kind === 'native-record-ref')
      recordsOut.set(representation.shapeId as StructuralTypeId, join(recordsOut.get(representation.shapeId as StructuralTypeId), demand))
  }
  const exposure: ReflectionExposure = {
    classes: classesOut,
    records: recordsOut,
    byRepresentation,
    complete: options.shakeComplete,
    ...(options.trace ? { boundaries: { origins, affecting, parents, callableReads } } : {})
  }
  return options.physicalClasses ? closePhysicalClassReflection(exposure, options.physicalClasses) : exposure
}
