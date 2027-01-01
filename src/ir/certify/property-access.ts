import type { DeclarationId, OperationId, SemanticResultId, StructuralTypeId } from '../../identity/ids.js'
import { domSidecarReceiverCarriersOf } from '../../representation/native-data-properties.js'
import { physicalCarrierKey } from '../../representation/physical-carrier.js'
import { disjointNativeRecordIndexOf } from '../native-record-index.js'
import { nativeAbsentPropertyReadOf } from '../native-absent-property.js'
import { hostComputedCallbackGettersOf, hostUnionGettersOf } from '../host-template-conversions.js'
import { hostReceiverProtocolOf } from '../../representation/host-templates.js'
import { checkedHostMethodArgumentCarrier, hostMemberOf, hostNumericIndexReadOf } from '../../targets/cpp/host/host-members.js'
import type { RepresentationDeriver } from '../../representation/derive.js'
import { recordIndexForKeyCarrier, representationKey, type RecordField, type Representation } from '../../representation/model.js'
import { hasNativeNumericIndexArms, isNullableStringIndexRead } from '../../representation/numeric-index.js'
import { nativeIntrinsicMemberOf, unsupportedTypedArrayMethod } from '../../representation/prototype-domains.js'
import { objectPrototypeMemberNames } from '../../representation/record-fields.js'
import type { RepresentationEvidence, SealedRepresentationPlan } from '../../representation/plan.js'
import { classPrototypeMemberIsPresent, symbolKeyedMemberIsDeclared } from '../../projection/class-property-presence.js'
import { objectShapePrototypeMethods } from '../../projection/callee.js'
import type { SemanticGraph } from '../../semantics/model/graph.js'
import type { SemanticOperation } from '../../semantics/model/operations.js'
import { callableOwnPrototypeAt } from '../../semantics/callable-origins.js'
import { isDirectFunctionSourceRead } from './function-source.js'
import {
  callableBuiltinRecipeKey,
  classDeclarationsWithLifecycleEvents,
  functionValueOwnPropertyWrite,
  nativeRecordRefHasIndexSidecar,
  nonExpandoFunctionMemberNames,
  receiverIsUnreachable,
  recordIndexesOf,
  taggedUnionArmsAreAllArrayObjects,
  taggedUnionArmsAreAllDictionaries,
  taggedUnionArmsAreAllTypedArrays,
  taggedUnionArmsAreDictionariesOrNativeSidecar,
  taggedUnionArmsHaveNativeSidecar
} from './property-access-keys.js'
import {
  generatedObjectCarrier,
  generatedSharedObjectCarrier,
  generatedSharedRecordCarrier,
  layoutAnswerSuffix,
  recordAnswerFor,
  resolvedLayoutOf
} from './has-property-key.js'
import { mapTestable } from './instanceof-key.js'
import { definitelyPrimitive } from '../../representation/model.js'
import { atomicsCallSupport } from '../../targets/cpp/host/atomics.js'
import { regexpRoleOf } from '../../targets/cpp/prototype/emit-prototype-regexp.js'
import { isNativeError } from '../../targets/cpp/error-types.js'
import { nativeRecordIndexHasPropertyOf } from '../native-record-index-transport.js'
import { constantPropertyKeyTextOf } from '../native-property-key-texts.js'
import { instanceReparentVerdictOf, isObjectSetPrototypeOfCall, reparentReadsOfDefinitions } from '../instance-reparenting.js'
import type { CapabilityDemand, CertifyContext } from '../certify.js'
import { bodyOperationIndexOf } from '../body-operation-index.js'
import type {
  CallOperation,
  DefineOwnPropertyOperation,
  DeleteOperation,
  GetOperation,
  HasPropertyOperation,
  IrOperand,
  IrOperation,
  OwnPropertyKeysOperation,
  SetOperation
} from '../model.js'

/**
 * The `property-access`, `host-member-call` and (for `has-property`/
 * `instanceof`) `runtime-helper` families of `ir/certify.ts`, ported from
 * `preflight/property-access.ts`, `preflight/has-property-key.ts`,
 * `preflight/instanceof-key.ts` and `preflight/invocation-arguments.ts`'s
 * Atomics builder.
 *
 * The manifest's tables (`targets/cpp/manifest/capabilities.ts`) spell a
 * receiver's recipe with the SAME refinements the old builders computed from
 * the semantic graph and plan -- `record-with-index(unmatched-key)`,
 * `iterator(next)`, `function-value-dispatch(bind-direct)`, and the rest.
 * Dropping any one of those parenthetical refinements here would certify a
 * program the printer still refuses, because the manifest never claims the
 * unrefined, flatter key. So this module re-derives every refinement the old
 * builders derived, using the IR's own already-resolved fields wherever one
 * is available (`IrOperand.representation` needs no plan lookup: lowering
 * already narrowed a receiver's view and left a key's carrier raw, exactly
 * the two facts the old builders read off the plan) and falling back to the
 * semantic operation via `ctx.semanticOperationOf(operation.lineage)` only
 * for the handful of genuinely whole-program facts the IR does not carry
 * (a callable's `.call`/`.apply`/`.bind` mutation census, a class's
 * lifecycle census) -- exactly the two `CertifyContext`'s own doc comment
 * names as still graph-derived pending Phase 3.
 *
 * `property-value.ts` and `array-literal-elements.ts` need no port: both
 * obligations existed only to check that a `dynamic`-sourced value converts
 * into its receiver's declared field/element type, and on the IR that
 * conversion is an explicit `convert` op lowering already emits before the
 * store (`ir/lower-property.ts`'s `enterRequiredOperand` on both `set` and
 * `define-own-property`'s value operand, `ir/lower-allocation.ts`'s
 * `enterRequiredOperand` in both the array-object and tuple-record branches)
 * -- the spine's own conversion census in `ir/certify.ts` already certifies
 * it, so restating it here would be a second, redundant obligation.
 */

// ---------------------------------------------------------------------------
// Shared IR-level key helpers
// ---------------------------------------------------------------------------

/** The canonical property key a key operand's constant states, or `null` for a genuinely computed one. */
const constantKeyTextOf = (ctx: CertifyContext, key: IrOperand): string | null => constantPropertyKeyTextOf(ctx.definitionOf(key.value))

/** Property-access keys are always constant-folded to a `literal: 'string'` text at normalize time (`producers/properties.ts`'s `keyOf`), so "computed" is exactly "not a constant". */
const isComputedKey = (ctx: CertifyContext, key: IrOperand): boolean => ctx.definitionOf(key.value)?.kind !== 'constant'

interface Access {
  readonly receiver: string
  readonly method: string
  readonly computed: boolean
}

type AccessOperation = GetOperation | SetOperation | DeleteOperation | DefineOwnPropertyOperation | OwnPropertyKeysOperation

/** The six object internal methods' own key/receiver shape, uniform across the five that carry a key. `own-property-keys` has none, and is never actually reached (see below) but is handled the same trivial way. */
const receiverAndKeyOf = (operation: AccessOperation): { readonly receiver: IrOperand; readonly key: IrOperand | null } => {
  if (operation.kind === 'own-property-keys') return { receiver: operation.receiver, key: null }
  return { receiver: operation.receiver, key: operation.key }
}

// ---------------------------------------------------------------------------
// Per-site refinements the old builders derived from a semantic operand;
// restated here against the IR's own key text/representation instead of an
// `operandOf(operation, 'key')` lookup, since the operand model itself
// differs (no `SemanticOperand.source` tri-state to switch on).
// ---------------------------------------------------------------------------

const constructorFamilyIsCensused = (representation: Representation, censusedClasses: ReadonlySet<DeclarationId>): boolean =>
  representation.kind === 'constructor-family' && representation.members.some((member) => censusedClasses.has(member))

const recordWithIndexKeyNamesAField = (representation: Representation, keyText: string | null): boolean => {
  if (representation.kind !== 'record-with-index' || keyText === null) return false
  return representation.fields.some((field) => field.key === keyText)
}

/** The declared fields of a generated record layout, or `null` for a carrier that has none. */
const generatedFieldsOf = (representation: Representation, deriver: RepresentationDeriver): readonly RecordField[] | null => {
  if (representation.kind === 'record' || representation.kind === 'record-with-index') return representation.fields
  if (representation.kind === 'class-ref' || (representation.kind === 'native-record-ref' && representation.native === null)) {
    const layout = deriver.layoutOf(representation.shapeId as StructuralTypeId)
    return layout.kind === 'record' || layout.kind === 'record-with-index' ? layout.fields : null
  }
  return null
}

const deleteNamesOptionalGeneratedField = (
  representation: Representation,
  keyText: string | null,
  deriver: RepresentationDeriver
): boolean => {
  if (keyText === null) return false
  return generatedFieldsOf(representation, deriver)?.some((field) => field.key === keyText && !field.required) === true
}

/**
 * A constant delete key naming NO declared field of a plain record: the key
 * lives in the record's expando sidecar (one `Object.defineProperty` added
 * after the fact), the one table `emitNativeSidecarDelete` can actually erase
 * from. Refined by name so that the plain `record:delete:false` -- a constant
 * key naming a REQUIRED field -- stays unclaimed: a required field has no
 * presence its typed reads consult, so its deletion cannot be honoured, and
 * the manifest must not say otherwise.
 */
const deleteNamesRecordExpandoKey = (representation: Representation, keyText: string | null, deriver: RepresentationDeriver): boolean => {
  if (keyText === null) return false
  // A generated native record (`native-record-ref` with no host layout) keeps
  // the same identity-keyed expando table a plain record does
  // (`nativeSidecarReceiver`), and its layout is equally closed: a key none of
  // its fields names can only live there. A subclass narrowing an inherited
  // option to `concern?: never`, which leaves no field, and then running
  // `delete this.options.concern` is the case.
  if (representation.kind !== 'record' && (representation.kind !== 'native-record-ref' || representation.native !== null)) return false
  if (representation.kind === 'native-record-ref' && representation.ownership !== 'shared-refcount') return false
  const fields = generatedFieldsOf(representation, deriver)
  return fields !== null && !fields.some((field) => field.key === keyText)
}

const deleteNamesNativeIndexEntry = (representation: Representation, keyText: string | null, deriver: RepresentationDeriver): boolean => {
  // A narrowing test, not an `as Extract<...>` cast: the cast reads a live view with no slot receipt natively.
  if (representation.kind !== 'native-record-ref' || !nativeRecordRefHasIndexSidecar(representation, deriver) || keyText === null)
    return false
  const layout = deriver.layoutOf(representation.shapeId as StructuralTypeId)
  if (layout.kind !== 'record-with-index') return false
  return !layout.fields.some((field) => field.key === keyText)
}

const callableMemberIs = (keyText: string | null, member: string): boolean => keyText === member

const iteratorMemberNameOf = (keyText: string | null): string => keyText ?? 'non-constant-key'

const callableComputedOwnSymbolRead = (access: Access, keyRepresentation: Representation | null): boolean =>
  access.method === 'get' && access.computed && keyRepresentation?.kind === 'symbol'

const callableComputedOwnSymbolWrite = (access: Access, keyRepresentation: Representation | null): boolean =>
  access.method === 'set' && access.computed && keyRepresentation?.kind === 'symbol'

const callableOwnPropertyRead = (receiver: string, access: Access, keyText: string | null): boolean => {
  if (access.method !== 'get' || access.computed || keyText === null) return false
  if (keyText === 'name' || keyText === 'length') return true
  if (receiver === 'function-and-constructor' && keyText === 'prototype') return true
  return !nonExpandoFunctionMemberNames.has(keyText) && keyText !== 'prototype'
}

// ---------------------------------------------------------------------------
// The callable `.call`/`.apply`/`.bind` builtin ladder needs a whole-program
// own-property-mutation census (`semantics/callable-origins.ts`), which is
// keyed by a `SealedRepresentationPlan` -- a fact `CertifyContext` does not
// carry (its own doc comment names this as one of two facts still read off
// the graph pending Phase 3). `canCarryCallableObject`, the plan's only use
// inside that census, asks nothing the plan narrows: it distinguishes a
// callable-shaped result from everything else by KIND, which a value's own
// declared type already settles before any per-site narrowing runs. So a
// plan built once here, from each published result's own raw derivation
// (`deriver.derive`, never the census's per-use narrowing), answers the
// identical question the real plan would -- and lets `callableBuiltinRecipeKey`
// run completely unmodified.
// ---------------------------------------------------------------------------

const syntheticPlans = new WeakMap<SemanticGraph, SealedRepresentationPlan>()

const syntheticPlanFor = (graph: SemanticGraph, deriver: RepresentationDeriver): SealedRepresentationPlan => {
  const cached = syntheticPlans.get(graph)
  if (cached) return cached
  const selected = new Map<SemanticResultId, Representation>()
  for (const producer of graph.operations.values()) {
    for (const result of producer.results) {
      if (!selected.has(result.id)) selected.set(result.id, deriver.derive(result.type))
    }
  }
  const plan: SealedRepresentationPlan = {
    selected,
    evidence: new Map<SemanticResultId, readonly RepresentationEvidence[]>(),
    conflicts: []
  }
  syntheticPlans.set(graph, plan)
  return plan
}

const censusedClassesByGraph = new WeakMap<SemanticGraph, ReadonlySet<DeclarationId>>()

const censusedClassesFor = (graph: SemanticGraph): ReadonlySet<DeclarationId> => {
  const cached = censusedClassesByGraph.get(graph)
  if (cached) return cached
  const censused = classDeclarationsWithLifecycleEvents(graph)
  censusedClassesByGraph.set(graph, censused)
  return censused
}

// ---------------------------------------------------------------------------
// `get`/`set`/`delete`/`own-property-keys`/`define-own-property`
// ---------------------------------------------------------------------------

/**
 * The receiver key the manifest's `propertyRecipes` set claims, exactly
 * mirroring `preflight/property-access.ts`'s `buildPropertyAccessObligation`
 * ternary ladder in the same precedence order -- first match wins, so the
 * order below is load-bearing and copied line for line.
 */
const receiverKeyOf = (
  ctx: CertifyContext,
  access: Access,
  representation: Representation,
  key: IrOperand | null,
  keyText: string | null,
  semanticOp: SemanticOperation | null
): string => {
  const recordIndexes = recordIndexesOf(representation, ctx.deriver)
  const indexCarrier = key ? key.representation : null
  const indexDomainMatches = indexCarrier !== null && recordIndexForKeyCarrier(recordIndexes, indexCarrier, keyText ?? undefined) !== null
  if (
    access.computed &&
    recordIndexes.length > 0 &&
    (access.method === 'get' || access.method === 'set' || access.method === 'define-own-property') &&
    !indexDomainMatches
  ) {
    return `${access.receiver}(no-index-domain)`
  }
  if (
    access.method === 'delete' &&
    key &&
    disjointNativeRecordIndexOf(ctx.deriver, representation, key.representation, keyText ?? undefined)
  )
    return 'record(disjoint-index)'
  if (access.method === 'delete' && deleteNamesOptionalGeneratedField(representation, keyText, ctx.deriver)) return 'record(optional-field)'
  if (access.method === 'delete' && deleteNamesRecordExpandoKey(representation, keyText, ctx.deriver)) return 'record(expando-key)'
  if (access.method === 'delete' && deleteNamesNativeIndexEntry(representation, keyText, ctx.deriver))
    return 'native-record-ref(index-sidecar)'
  const nativeNumericUnion =
    indexCarrier?.kind === 'scalar' && indexCarrier.domain === 'number' && hasNativeNumericIndexArms(representation, ctx.deriver.derive)
  if (access.receiver === 'tagged-union' && access.computed && nativeNumericUnion && (access.method === 'get' || access.method === 'set')) {
    return 'tagged-union(numeric-index-arms)'
  }
  if (access.receiver === 'constructor-family' && !constructorFamilyIsCensused(representation, censusedClassesFor(ctx.graph))) {
    return 'constructor-family(uncensused)'
  }
  if (
    access.receiver === 'native-record-ref' &&
    access.method === 'get' &&
    access.computed &&
    !nativeRecordRefHasIndexSidecar(representation, ctx.deriver)
  ) {
    return 'native-record-ref(no-index-sidecar)'
  }
  if (
    access.receiver === 'record-with-index' &&
    access.method === 'get' &&
    !access.computed &&
    !recordWithIndexKeyNamesAField(representation, keyText)
  ) {
    return 'record-with-index(unmatched-key)'
  }
  if (access.receiver === 'tagged-union' && access.computed && taggedUnionArmsAreAllTypedArrays(representation))
    return 'tagged-union(typed-array-arms)'
  if (
    access.receiver === 'tagged-union' &&
    access.method === 'get' &&
    access.computed &&
    taggedUnionArmsAreAllDictionaries(representation)
  ) {
    return 'tagged-union(dictionary-arms)'
  }
  if (
    access.receiver === 'tagged-union' &&
    access.method === 'get' &&
    access.computed &&
    taggedUnionArmsAreAllArrayObjects(representation)
  ) {
    return 'tagged-union(array-arms)'
  }
  if (
    access.receiver === 'tagged-union' &&
    (access.method === 'get' || access.method === 'set') &&
    access.computed &&
    taggedUnionArmsHaveNativeSidecar(representation)
  ) {
    return 'tagged-union(native-sidecar-arms)'
  }
  if (
    access.receiver === 'tagged-union' &&
    access.method === 'get' &&
    access.computed &&
    taggedUnionArmsAreDictionariesOrNativeSidecar(representation)
  ) {
    return 'tagged-union(dictionary-or-sidecar-arms)'
  }
  if (access.receiver === 'iterator' && access.method === 'get' && !access.computed) return `iterator(${iteratorMemberNameOf(keyText)})`
  if (access.receiver === 'async-generator' && access.method === 'get' && !access.computed)
    return `async-generator(${iteratorMemberNameOf(keyText)})`
  const callableBuiltinRecipe = semanticOp
    ? callableBuiltinRecipeKey(ctx.graph, syntheticPlanFor(ctx.graph, ctx.deriver), semanticOp, access)
    : null
  if (callableBuiltinRecipe !== null) return callableBuiltinRecipe
  const directFunctionSourceRead = semanticOp !== null && isDirectFunctionSourceRead(ctx.graph, semanticOp)
  if (access.receiver === 'function-value-dispatch' && directFunctionSourceRead) return 'function-value-dispatch(toString-direct)'
  // The same two facts off a callable that has NO calling convention. A
  // `callable-identity` is the whole answer for `Array.from`, whose four
  // overloads disagree at parameter 0 (`representation/derive.ts`): the
  // program reads its `name` and `length` and never calls it, and the facts
  // live in the identity's own property table exactly as a dispatching
  // callable's do. Refined per-site by the same `callableMemberIs`, so every
  // other member off this carrier stays correctly unclaimed -- there is no
  // `.call`, `.bind` or expando arm for it, and a call is refused by name.
  if (access.receiver === 'callable-identity' && access.method === 'get' && !access.computed && callableMemberIs(keyText, 'name')) {
    return 'callable-identity(name)'
  }
  if (access.receiver === 'callable-identity' && access.method === 'get' && !access.computed && callableMemberIs(keyText, 'length')) {
    return 'callable-identity(length)'
  }
  if (access.receiver === 'function-value-dispatch' && access.method === 'get' && !access.computed && callableMemberIs(keyText, 'name')) {
    return 'function-value-dispatch(name)'
  }
  if (access.receiver === 'function-value-dispatch' && access.method === 'get' && !access.computed && callableMemberIs(keyText, 'length')) {
    return 'function-value-dispatch(length)'
  }
  // A `prototype` read through a call-only carrier. One recipe for both of the
  // census's answers, because both are the SAME read: a function that ran
  // `MakeConstructor` finds an own `prototype`, and an arrow, a method or an
  // `async function` misses and walks `Function.prototype`, which has none --
  // `undefined`, which is what Node prints. What is refused is the third
  // answer: a generator states nothing and a value with no proven origin
  // proves nothing, and both fall through to the bare receiver key, which the
  // manifest registers nowhere.
  if (
    access.receiver === 'function-value-dispatch' &&
    access.method === 'get' &&
    !access.computed &&
    callableMemberIs(keyText, 'prototype') &&
    semanticOp !== null &&
    callableOwnPrototypeAt(ctx.graph, semanticOp) !== null
  ) {
    return 'function-value-dispatch(prototype)'
  }
  const keyRepresentation = key ? key.representation : null
  if (access.receiver === 'function-value-dispatch' && callableComputedOwnSymbolWrite(access, keyRepresentation))
    return 'function-value-dispatch(own-symbol)'
  if (access.receiver === 'function-value-dispatch' && functionValueOwnPropertyWrite(access)) return 'function-value-dispatch'
  if (access.receiver === 'function-and-constructor' && callableComputedOwnSymbolWrite(access, keyRepresentation))
    return 'function-and-constructor(own-symbol)'
  if (access.receiver === 'function-and-constructor' && functionValueOwnPropertyWrite(access)) return 'function-and-constructor'
  if (access.receiver === 'function-value-dispatch' && callableOwnPropertyRead(access.receiver, access, keyText))
    return 'function-value-dispatch(expando)'
  if (access.receiver === 'function-value-dispatch' && callableComputedOwnSymbolRead(access, keyRepresentation))
    return 'function-value-dispatch(own-symbol)'
  if (access.receiver === 'function-and-constructor' && directFunctionSourceRead) return 'function-and-constructor(toString-direct)'
  if (access.receiver === 'function-and-constructor' && access.method === 'get' && !access.computed && callableMemberIs(keyText, 'name')) {
    return 'function-and-constructor(name)'
  }
  if (
    access.receiver === 'function-and-constructor' &&
    access.method === 'get' &&
    !access.computed &&
    callableMemberIs(keyText, 'length')
  ) {
    return 'function-and-constructor(length)'
  }
  if (
    access.receiver === 'function-and-constructor' &&
    access.method === 'get' &&
    !access.computed &&
    callableMemberIs(keyText, 'prototype')
  ) {
    return 'function-and-constructor(prototype)'
  }
  if (access.receiver === 'function-and-constructor' && callableOwnPropertyRead(access.receiver, access, keyText))
    return 'function-and-constructor(expando)'
  if (access.receiver === 'function-and-constructor' && callableComputedOwnSymbolRead(access, keyRepresentation))
    return 'function-and-constructor(own-symbol)'
  return access.receiver
}

const domSidecarStoresByProgram = new WeakMap<object, ReadonlyMap<OperationId, readonly SetOperation[]>>()
const nativeSidecarLeavesOf = (value: Representation): readonly Representation[] => {
  if (value.kind === 'tagged-union') return value.arms.flatMap(({ value: arm }) => nativeSidecarLeavesOf(arm))
  if (value.kind === 'optional') return [...nativeSidecarLeavesOf(value.payload), { kind: value.absence }]
  return [value]
}
const nativeSidecarLeafKeysOf = (value: Representation): ReadonlySet<string> | null => {
  const physical = new Set<string>()
  const logical = new Set<string>()
  for (const leaf of nativeSidecarLeavesOf(value)) {
    const key = physicalCarrierKey(leaf)
    // The native data table stores an existing Value arm by its own
    // payload token. It is not a conversion from any of the typed arms.
    if (
      key === null ||
      physical.has(key) ||
      leaf.kind === 'borrowed-ref' ||
      (leaf.kind === 'dynamic' && leaf.reason !== 'declared-any-never-narrowed')
    )
      return null
    physical.add(key)
    logical.add(representationKey(leaf))
  }
  return logical
}
const domSidecarReadIsAuthenticated = (operation: GetOperation, ctx: CertifyContext): boolean => {
  const receipt = operation.nativeDomExtensionRead
  const source = ctx.semanticOperationOf(operation.lineage)
  const proof = source?.family === 'property' && source.internalMethod === 'get' ? source.nativeDomExtensionRead : undefined
  const exact = proof?.exactKey
  const exactKeyOf = (candidate: SemanticOperation | undefined) => {
    const key = candidate?.operands.find(({ role }) => role === 'key')?.source
    return key?.kind === 'constant' && key.literal === 'string' ? key.text : null
  }
  const hasNamedHostMember = (carrier: Representation, key: string): boolean =>
    nativeSidecarLeavesOf(carrier).some((leaf) => {
      const protocol = hostReceiverProtocolOf(leaf)?.protocol
      return protocol !== undefined && (ctx.hosts === undefined || hostMemberOf(ctx.hosts.members, protocol, key) !== undefined)
    })
  const receiver = operation.receiver.representation
  const result = operation.result.representation
  const receiverType = source?.operands.find((operand) => operand.role === 'receiver')?.type
  const expectedReceiver = receiverType === undefined ? null : ctx.deriver.derive(receiverType)
  const absent = new Set(proof?.absentReceiverTypes?.map((type) => representationKey(ctx.deriver.derive(type))))
  const absentAllocations = new Set(proof?.absentAllocationTypes?.map((type) => representationKey(ctx.deriver.derive(type))))
  const readCarriersOf = (carrier: Representation): ReadonlySet<string> | null => {
    if (absent.size === 0 && absentAllocations.size === 0) return domSidecarReceiverCarriersOf(carrier)
    const owners = new Set<string>()
    const seenAbsent = new Set<string>()
    for (const leaf of nativeSidecarLeavesOf(carrier)) {
      if (leaf.kind === 'undefined' || leaf.kind === 'null') continue
      const key = representationKey(leaf)
      const native = domSidecarReceiverCarriersOf(leaf)
      if (absent.has(key)) {
        if (native !== null || (leaf.kind !== 'native-handle' && (leaf.kind !== 'native-record-ref' || leaf.native === null))) return null
        seenAbsent.add(key)
      } else if (absentAllocations.has(key)) {
        if (
          exact !== undefined ||
          native !== null ||
          (leaf.kind !== 'record' && leaf.kind !== 'class-ref' && (leaf.kind !== 'native-record-ref' || leaf.native !== null))
        )
          return null
        seenAbsent.add(key)
      } else {
        if (native === null) return null
        for (const owner of native) owners.add(owner)
      }
    }
    return owners.size !== 0 && seenAbsent.size === absent.size + absentAllocations.size ? owners : null
  }
  const carriers = readCarriersOf(receiver)
  const expectedCarriers = expectedReceiver === null ? null : readCarriersOf(expectedReceiver)
  const debugSidecar = process.env['GEA_DEBUG_NATIVE_DOM_EXTENSION']
  const decline = (reason: string): false => {
    if (debugSidecar && (debugSidecar === proof?.prefix || debugSidecar === source?.id)) {
      console.error('[NATIVE-DOM-EXTENSION]', source?.id, reason, {
        receiver: nativeSidecarLeavesOf(receiver).map(representationKey),
        expected: expectedReceiver && nativeSidecarLeavesOf(expectedReceiver).map(representationKey),
        absent: [...absent, ...absentAllocations],
        result: nativeSidecarLeavesOf(result).map(representationKey),
        writers: proof?.writers,
        abruptWriters: proof?.abruptWriters
      })
    }
    return false
  }
  if (
    !receipt ||
    !proof ||
    receipt.exactKey !== exact ||
    (exact === undefined
      ? source?.family !== 'property' || !source.keyIsComputed
      : source?.family !== 'property' ||
        source.keyIsComputed ||
        exact !== proof.prefix ||
        exactKeyOf(source) !== exact ||
        constantKeyTextOf(ctx, operation.key) !== exact ||
        hasNamedHostMember(receiver, exact)) ||
    receipt.prefix !== proof.prefix ||
    receipt.payload !== proof.payload ||
    receipt.writers.length !== proof.writers.length ||
    proof.writers.some((writer, index) => writer !== receipt.writers[index]) ||
    receipt.mixedWriterTypes !== proof.mixedWriterTypes ||
    receipt.absentReceiverTypes !== proof.absentReceiverTypes ||
    receipt.absentAllocationTypes !== proof.absentAllocationTypes ||
    receipt.abruptWriters !== proof.abruptWriters ||
    carriers === null ||
    expectedCarriers === null ||
    carriers.size !== expectedCarriers.size ||
    [...carriers].some((carrier) => !expectedCarriers.has(carrier))
  )
    return decline('receiver or receipt mismatch')
  const mixed = proof.mixedWriterTypes
  const resultType = source?.results.find(({ role }) => role === 'value')?.type
  const resultKeys = mixed && nativeSidecarLeafKeysOf(result)
  if (proof.writers.length === 0) {
    if (
      exact === undefined ||
      mixed !== undefined ||
      !proof.abruptWriters?.length ||
      result.kind !== 'undefined' ||
      resultType === undefined ||
      ctx.deriver.derive(resultType).kind !== 'undefined' ||
      ctx.deriver.derive(proof.payload).kind !== 'undefined'
    )
      return decline('empty read result mismatch')
  } else if (mixed) {
    if (
      mixed.length !== proof.writers.length ||
      !resultKeys?.has('undefined') ||
      resultType === undefined ||
      representationKey(result) !== representationKey(ctx.deriver.derive(resultType))
    )
      return decline('mixed write payload mismatch')
  } else if (
    result.kind !== 'optional' ||
    result.absence !== 'undefined' ||
    representationKey(result.payload) !== representationKey(ctx.deriver.derive(proof.payload))
  )
    return decline('single write payload mismatch')
  const programOperations = bodyOperationIndexOf(ctx.bodies)
  let writers = domSidecarStoresByProgram.get(ctx.bodies)
  if (!writers) {
    const inventory = new Map<OperationId, SetOperation[]>()
    for (const operation of programOperations.operations) {
      if (operation.kind !== 'set') continue
      const id = ctx.graph.results.get(operation.lineage)
      if (!id) continue
      const operations = inventory.get(id)
      if (operations) operations.push(operation)
      else inventory.set(id, [operation])
    }
    domSidecarStoresByProgram.set(ctx.bodies, (writers = inventory))
  }
  if (proof.abruptWriters?.some((id) => writers.get(id)?.some((store) => !ctx.isDead(store.lineage)))) {
    return decline('abrupt write survives')
  }
  const payload = representationKey(ctx.deriver.derive(proof.payload))
  const authenticated = proof.writers.every((id, index) => {
    const writer = ctx.graph.operations.get(id)
    const writeDomain = exact === undefined ? proof.prefix : true
    if (
      writer?.family !== 'property' ||
      writer.internalMethod !== 'set' ||
      writer.nativeDomExtensionWrite !== writeDomain ||
      (exact !== undefined && (writer.keyIsComputed || exactKeyOf(writer) !== exact))
    )
      return false
    const stores = writers.get(id)
    const writerType = mixed?.[index]
    const expected = writerType === undefined ? null : nativeSidecarLeafKeysOf(ctx.deriver.derive(writerType))
    return (
      !!stores?.length &&
      stores.every((store) => {
        const owner = domSidecarReceiverCarriersOf(store.receiver.representation)
        // A writer may live in another body. Resolve its key in the program
        // index instead of looking in the reader's SSA definitions.
        const key = constantPropertyKeyTextOf(programOperations.definitions.get(store.key.value))
        if (
          store.nativeDomExtensionWrite !== writeDomain ||
          (exact !== undefined && (key !== exact || hasNamedHostMember(store.receiver.representation, exact))) ||
          store.ordinaryObjectDataWriteAbsent !== true ||
          owner === null ||
          ![...owner].every((carrier) => carriers.has(carrier))
        )
          return false
        if (!mixed) return representationKey(store.value.representation) === payload
        const actual = nativeSidecarLeafKeysOf(store.value.representation)
        return expected !== null && actual !== null && [...actual].every((key) => expected.has(key) && resultKeys?.has(key))
      })
    )
  })
  return authenticated || decline('live writer mismatch')
}

const accessDemandOf = (operation: AccessOperation, ctx: CertifyContext): readonly CapabilityDemand[] => {
  // A receiver inside a proven-dead `typeof` guard's consequent, or one whose
  // semantic type is `never`, is never actually accessed on this host --
  // `preflight/property-access.ts`'s own two skip conditions, restated
  // against the IR's `lineage` citation instead of the semantic operation id.
  if (ctx.isDead(operation.lineage)) return []
  const semanticOp = ctx.semanticOperationOf(operation.lineage)
  if (semanticOp && receiverIsUnreachable(ctx.graph, semanticOp, ctx.deriver)) return []
  const { receiver, key } = receiverAndKeyOf(operation)
  const representation = receiver.representation
  if (
    operation.kind === 'get' &&
    (operation.nativeCallbackComputedKeys !== undefined ||
      (semanticOp?.family === 'property' && semanticOp.nativeCallbackComputedKeys !== undefined))
  ) {
    const key = 'property-access:native-handle:get:true' as const
    const getters = ctx.hosts && hostComputedCallbackGettersOf(ctx.hosts, operation)
    if (!getters || semanticOp?.family !== 'property' || operation.nativeCallbackComputedKeys !== semanticOp.nativeCallbackComputedKeys)
      return [{ key, verdict: 'missing', detail: 'computed native callback access lost its exact source keys or provider getter carriers' }]
    return [
      { key },
      ...getters.flatMap((getter): CapabilityDemand[] =>
        getter.emit === null ? [] : [{ key: `host-invocation:${getter.protocol}.${getter.key}` }]
      )
    ]
  }
  if (
    operation.kind === 'get' &&
    (operation.nativeReflectedStringRead || (semanticOp?.family === 'property' && semanticOp.nativeReflectedStringRead))
  ) {
    const carried = operation.nativeReflectedStringRead
    const result = operation.result.representation
    const liveReceivers = nativeSidecarLeavesOf(representation).filter(({ kind }) => kind !== 'null' && kind !== 'undefined')
    return carried &&
      semanticOp?.family === 'property' &&
      semanticOp.nativeReflectedStringRead === carried &&
      liveReceivers.length > 0 &&
      liveReceivers.every((receiver) => receiver.kind === 'native-handle' && receiver.native === carried.property.native) &&
      (carried.optional
        ? result.kind === 'optional' && result.absence === 'undefined' && result.payload.kind === 'string'
        : result.kind === 'string')
      ? [{ key: 'property-access:native-handle:get:false' }]
      : [
          {
            key: 'property-access:native-handle:get:reflected-string',
            verdict: 'missing',
            detail: 'the reflected property read lost its exact native receiver or string carrier'
          }
        ]
  }
  // A definition sealed with a closed literal key set renders as one
  // constant-key definition per key (`emitTypedComputedWrite`), so it claims
  // what a constant-key definition claims; certify.ts validates the recipe.
  const sealedDefinition = operation.kind === 'define-own-property' && operation.typedComputedWrite !== undefined
  const computed = key !== null && isComputedKey(ctx, key) && !sealedDefinition
  if (
    operation.kind === 'get' &&
    (operation.exactAbsentMemberArms || (semanticOp?.family === 'property' && semanticOp.exactAbsentMemberArms))
  ) {
    const arms = operation.exactAbsentMemberArms
    const name = key !== null ? constantKeyTextOf(ctx, key) : null
    let dispatch = representation
    while (dispatch.kind === 'optional') dispatch = dispatch.payload
    const leaves = nativeSidecarLeavesOf(dispatch).filter((leaf) => leaf.kind !== 'null' && leaf.kind !== 'undefined')
    const carriers = new Set(leaves.map(representationKey))
    const absent = new Set(arms?.map((arm) => representationKey(ctx.deriver.derive(arm))))
    if (
      computed ||
      name === null ||
      dispatch.kind !== 'tagged-union' ||
      semanticOp?.family !== 'property' ||
      semanticOp.exactAbsentMemberArms !== arms ||
      absent.size === 0 ||
      absent.size >= carriers.size ||
      carriers.size !== leaves.length ||
      ![...absent].every((arm) =>
        leaves.some((leaf) => {
          if (representationKey(leaf) !== arm) return false
          if (leaf.kind === 'native-handle' || (leaf.kind === 'native-record-ref' && leaf.native !== null)) return true
          // The producer names this arm only after the own descriptor
          // and the relevant intrinsic prototypes pass source replay.
          if (leaf.kind === 'scalar' || leaf.kind === 'string' || leaf.kind === 'symbol') return true
          if (leaf.kind === 'array-object')
            return leaf.extension === null && !nativeIntrinsicMemberOf(leaf, name) && !objectPrototypeMemberNames.has(name)
          if (leaf.kind !== 'record' && leaf.kind !== 'native-record-ref') return false
          const { layout } = resolvedLayoutOf(leaf, ctx.deriver)
          return (
            layout.kind === 'record' &&
            !layout.fields.some((field) => field.key === name) &&
            !layout.accessors?.some((accessor) => accessor.key === name)
          )
        })
      ) ||
      (!nativeSidecarLeavesOf(operation.result.representation).some((leaf) => leaf.kind === 'undefined') &&
        !(
          operation.result.representation.kind === 'dynamic' &&
          (semanticOp.nativeOwnSlot?.sealedOrdinaryRead === true ||
            leaves.every(
              (leaf) => !absent.has(representationKey(leaf)) || leaf.kind === 'scalar' || leaf.kind === 'string' || leaf.kind === 'symbol'
            ))
        ))
    )
      return [
        {
          key: 'property-access:tagged-union:get:false',
          verdict: 'missing',
          detail: 'member absence lost its exact receiver arm or result carrier'
        }
      ]
  }
  if (
    operation.kind === 'get' &&
    (operation.nativeDomExtensionRead || (semanticOp?.family === 'property' && semanticOp.nativeDomExtensionRead))
  ) {
    const demand: CapabilityDemand = { key: `property-access:native-handle(dom-sidecar):get:${String(computed)}` }
    return domSidecarReadIsAuthenticated(operation, ctx)
      ? [demand]
      : [{ ...demand, verdict: 'missing', detail: 'computed DOM sidecar read lacks its exact typed native writer inventory' }]
  }
  if (operation.kind === 'set' && typeof operation.nativeDomExtensionWrite === 'string') {
    const demand: CapabilityDemand = { key: 'property-access:native-handle(dom-sidecar):set:true' }
    return computed &&
      operation.ordinaryObjectDataWriteAbsent === true &&
      domSidecarReceiverCarriersOf(representation) !== null &&
      semanticOp?.family === 'property' &&
      semanticOp.internalMethod === 'set' &&
      semanticOp.nativeDomExtensionWrite === operation.nativeDomExtensionWrite
      ? [demand]
      : [{ ...demand, verdict: 'missing', detail: 'computed DOM sidecar store lacks its exact key or native owner receipt' }]
  }
  if (
    operation.kind === 'delete' &&
    (operation.nativeDomExtensionDelete !== undefined ||
      (semanticOp?.family === 'property' && semanticOp.nativeDomExtensionDelete !== undefined))
  ) {
    const demand: CapabilityDemand = { key: 'property-access:native-handle(dom-sidecar):delete:true' }
    return computed &&
      operation.nativeDomExtensionDelete !== undefined &&
      domSidecarReceiverCarriersOf(representation) !== null &&
      semanticOp?.family === 'property' &&
      semanticOp.internalMethod === 'delete' &&
      semanticOp.nativeDomExtensionDelete === operation.nativeDomExtensionDelete
      ? [demand]
      : [{ ...demand, verdict: 'missing', detail: 'computed DOM sidecar deletion lacks its exact key or native owner receipt' }]
  }
  if (
    operation.kind === 'set' &&
    operation.nativeDomExtensionWrite === true &&
    (representation.kind === 'optional' || representation.kind === 'tagged-union')
  ) {
    const name = key !== null ? constantKeyTextOf(ctx, key) : null
    const semanticName = semanticOp?.operands.find(({ role }) => role === 'key')?.source
    const demand: CapabilityDemand = { key: 'property-access:native-handle(dom-sidecar):set:false' }
    return !computed &&
      name !== null &&
      semanticName?.kind === 'constant' &&
      semanticName.literal === 'string' &&
      semanticName.text === name &&
      operation.ordinaryObjectDataWriteAbsent === true &&
      domSidecarReceiverCarriersOf(representation) !== null &&
      semanticOp?.family === 'property' &&
      semanticOp.internalMethod === 'set' &&
      semanticOp.nativeDomExtensionWrite === true
      ? [demand]
      : [{ ...demand, verdict: 'missing', detail: 'named DOM sidecar store lacks its exact key or native owner receipt' }]
  }
  const keyText = key !== null ? constantKeyTextOf(ctx, key) : null
  if (
    operation.kind === 'get' &&
    (operation.nativeHostNumericIndexRead || (semanticOp?.family === 'property' && semanticOp.nativeHostNumericIndexRead))
  ) {
    const demand: CapabilityDemand = { key: `property-access:native-handle:get:${computed}` }
    const index =
      operation.nativeHostNumericIndexRead &&
      semanticOp?.family === 'property' &&
      semanticOp.internalMethod === 'get' &&
      semanticOp.nativeHostNumericIndexRead &&
      ctx.hosts &&
      hostNumericIndexReadOf(ctx.hosts.members, representation, operation.key.representation, operation.result.representation, keyText)
    return index
      ? [demand, { key: `host-invocation:${index.member}` }]
      : [{ ...demand, verdict: 'missing', detail: 'host numeric index read lost its exact source receipt or native optional carrier' }]
  }
  if (
    operation.kind === 'get' &&
    computed &&
    isNullableStringIndexRead(representation, operation.key.representation, operation.result.representation)
  )
    return [
      {
        key:
          representation.kind === 'optional'
            ? 'property-access:optional:get:true'
            : 'property-access:tagged-union(numeric-index-arms):get:true'
      }
    ]
  // A genuinely dynamic read with a runtime string can name either
  // a declared field or a numeric index. Its native field dispatcher
  // consults both tables. This is not a typed subscript into the index
  // alone, which still owes the domain proof in receiverKeyOf.
  if (
    operation.kind === 'get' &&
    computed &&
    keyText === null &&
    operation.key.representation.kind === 'string' &&
    operation.result.representation.kind === 'dynamic' &&
    operation.result.representation.reason === 'declared-any-never-narrowed' &&
    representation.kind === 'native-record-ref' &&
    representation.native === null &&
    representation.ownership === 'shared-refcount' &&
    semanticOp?.family === 'property' &&
    semanticOp.internalMethod === 'get'
  ) {
    const indexes = recordIndexesOf(representation, ctx.deriver)
    if (indexes.length === 1 && indexes[0]?.key === 'number') return [{ key: 'property-access:native-record-ref(dynamic-string):get:true' }]
  }
  const access: Access = { receiver: representation.kind, method: operation.kind, computed }
  const receiverKey = receiverKeyOf(ctx, access, representation, key, keyText, semanticOp)
  const normalAbsence =
    nativeAbsentPropertyReadOf(operation) === 'host-singleton' &&
    semanticOp?.family === 'property' &&
    semanticOp.internalMethod === 'get' &&
    semanticOp.normalResult === 'undefined' &&
    semanticOp.operands.some((operand) => operand.role === 'key' && operand.source.kind === 'constant' && operand.source.text === keyText)
  const demand: CapabilityDemand = { key: `property-access:${receiverKey}:${access.method}:${access.computed}` }
  // The generic property capability cannot implement an inherited method
  // with an expando lookup. Refuse before minting the certificate, even if
  // every arm admits the same generic Get capability.
  if (
    operation.kind === 'get' &&
    keyText !== null &&
    !normalAbsence &&
    (representation.kind === 'typed-array' || taggedUnionArmsAreAllTypedArrays(representation)) &&
    unsupportedTypedArrayMethod(keyText)
  )
    return [{ ...demand, verdict: 'unsupported', detail: `a "get" of "${keyText}" requires a native TypedArray method recipe` }]
  if (operation.kind !== 'get' || computed || keyText === null || normalAbsence) return [demand]
  const unionGetters: CapabilityDemand[] =
    ctx.hosts === undefined
      ? []
      : hostUnionGettersOf(ctx.hosts, operation, keyText).map(({ protocol }) => ({ key: `host-invocation:${protocol}.${keyText}` }))
  return [demand, ...hostMemberReadDemandOf(representation, keyText), ...unionGetters]
}

/**
 * A constant-keyed read off a `native-handle` receiver names one host member,
 * and the printer (`host/emit-host-properties.ts`'s `nativeHostMemberText`)
 * renders it only when a host member table claims `${protocol}.${member}` --
 * every other such read is refused there by name. The manifest publishes
 * exactly those keys (`hostMembers`), so the demand is the same lookup made
 * before a certificate is minted rather than after.
 *
 * Two reads the printer answers without a table row are left undemanded, on
 * purpose: `hasOwnProperty`/`propertyIsEnumerable` off a classified intrinsic
 * (`Math.hasOwnProperty(...)`) are `Object.prototype`'s own and answered from
 * the intrinsic's reflection sidecar, and a `<X>.prototype` protocol's method
 * read as a value is spelled from the checker's own member list. Both are
 * decided by facts (`intrinsicMembers`) this walk does not carry, and a
 * demand that cannot be decided here would refuse programs the printer
 * renders -- the opposite drift from the one this demand closes.
 */
const hostMemberReadDemandOf = (receiver: Representation, member: string): readonly CapabilityDemand[] => {
  if (receiver.kind !== 'native-handle') return []
  const protocol = receiver.native ?? receiver.protocol
  if (protocol.endsWith('.prototype') || objectShapePrototypeMethods.has(member)) return []
  return [{ key: `host-invocation:${protocol}.${member}` }]
}

/**
 * `Object.setPrototypeOf(o, p)` that survives to the lowered IR.
 *
 * The class-prototype form, `Object.setPrototypeOf(C.prototype,
 * B.prototype)` at the top level of `C`'s module (`semantics/prototype-
 * reparenting.ts`), is consumed before lowering: it becomes `C`'s base. What
 * reaches here re-classes an object that already exists, and the one form
 * with a sound native answer is a live class instance moved onto a FIELD-LESS
 * subclass's prototype (`ir/instance-reparenting.ts`, the verdict this demand
 * states). Anything else refuses by that verdict's own reason: rendering the
 * call as a no-op would silently keep the old methods.
 */
const reprototypeDemandOf = (operation: CallOperation, ctx: CertifyContext): readonly CapabilityDemand[] => {
  if (!isObjectSetPrototypeOfCall(operation, ctx.definitionOf)) return []
  const verdict = instanceReparentVerdictOf(ctx.classes, reparentReadsOfDefinitions(ctx.definitionOf), operation.arguments)
  const key = 'host-member-call:ObjectConstructor.setPrototypeOf' as const
  return [verdict.kind === 'plan' ? { key, verdict: 'installed' } : { key, verdict: 'unsupported', detail: verdict.reason }]
}

// ---------------------------------------------------------------------------
// `has-property` (`k in o`) -- `preflight/has-property-key.ts`'s
// `hasPropertyHelperKey`, restated against the IR's own key/receiver
// representations. Unlike the five methods above, `has-property` never
// raises a `property-access` demand: `family: 'property', internalMethod:
// 'has-property'` is declared in the semantic model but no producer ever
// builds one (only the `in` computation reaches this IR op), so the old
// `buildPropertyAccessObligation` -- gated on `operation.family ===
// 'property'` -- never actually saw one either.
// ---------------------------------------------------------------------------

/** A property key's constant is always `literal: 'string'`; the `in` operator's left operand is an ordinary expression, so it keeps whichever literal kind it was written with. */
const staticInKeyOf = (ctx: CertifyContext, key: IrOperand): { readonly text: string; readonly form: string } | null => {
  const definition = ctx.definitionOf(key.value)
  if (definition?.kind !== 'constant') return null
  if (definition.literal === 'string') return { text: definition.text, form: 'static-string' }
  return definition.literal === 'number' ? { text: definition.text, form: 'static-number' } : null
}

const dynamicInKeyFormOf = (key: IrOperand): string => {
  const representation = key.representation
  if (representation.kind !== 'scalar') return representation.kind
  return representation.domain === 'boolean' || representation.domain === 'bigint' ? `scalar(${representation.domain})` : 'number'
}

const hasPropertyRuntimeHelperKey = (operation: HasPropertyOperation, ctx: CertifyContext): string => {
  if (definitelyPrimitive(operation.receiver.representation)) return 'computation:in:primitive-receiver'
  const key = staticInKeyOf(ctx, operation.key)
  const keyForm = key?.form ?? dynamicInKeyFormOf(operation.key)
  const carrier = operation.receiver.representation
  const payload = carrier.kind === 'optional' ? carrier.payload : carrier
  const optionalPrefix = (suffix: string): string => (carrier.kind === 'optional' ? `optional(${suffix})` : suffix)
  const hostStringKey = operation.key.representation.kind === 'string' && (keyForm === 'string' || keyForm === 'static-string')
  const namedHostOwnOf = (value: Representation): string | null =>
    operation.ordinaryObjectPrototypeKeyAbsent === true &&
    key?.form === 'static-string' &&
    (value.kind === 'native-handle' || value.kind === 'native-record-ref') &&
    value.native !== null
      ? `host-own(${JSON.stringify([value.native, key.text])})`
      : null
  if (
    key?.form === 'static-string' &&
    (carrier.kind === 'native-handle' || carrier.kind === 'native-record-ref') &&
    carrier.native !== null
  ) {
    const hostPresence = `computation:in:static-string:host(${JSON.stringify([carrier.native, key.text])})`
    // A host name does not say whether the plugin owns this key's presence.
    // The emitter also falls through to the carrier when no entry exists.
    if (ctx.manifest.runtimeHelpers.has(hostPresence)) return hostPresence
  }
  if (hostStringKey && (payload.kind === 'native-handle' || payload.kind === 'native-record-ref') && payload.native !== null) {
    const own = namedHostOwnOf(payload)
    if (own !== null) {
      const helper = `computation:in:${keyForm}:${optionalPrefix(own)}`
      if (ctx.manifest.runtimeHelpers.has(helper)) return helper
    }
    const helper = `computation:in:${keyForm}:${optionalPrefix(`host-string(${payload.native})`)}`
    if (ctx.manifest.runtimeHelpers.has(helper)) return helper
  }
  if (
    hostStringKey &&
    payload.kind === 'tagged-union' &&
    payload.arms.some(({ value }) => {
      const own = namedHostOwnOf(value)
      return (
        (own !== null && ctx.manifest.runtimeHelpers.has(`computation:in:${keyForm}:${own}`)) ||
        ((value.kind === 'native-handle' || value.kind === 'native-record-ref') &&
          value.native !== null &&
          ctx.manifest.runtimeHelpers.has(`computation:in:${keyForm}:host-string(${value.native})`))
      )
    })
  ) {
    const allArmsAdmitted = payload.arms.every(({ value }) =>
      ctx.manifest.runtimeHelpers.has(
        hasPropertyRuntimeHelperKey({ ...operation, receiver: { ...operation.receiver, representation: value } }, ctx)
      )
    )
    return `computation:in:${keyForm}:${optionalPrefix(allArmsAdmitted ? 'tagged-union(host)' : 'tagged-union(unproven-host-arm)')}`
  }
  // Pattern is a `native-record-ref` whose own name is not `null`
  // (`generatedSharedObjectCarrier`/`generatedSharedRecordCarrier` both
  // exclude that on purpose: an arbitrary host struct's C++ members are not
  // thereby its own JS keys), so neither of the two carrier checks below ever
  // answers for it -- every key, static or dynamic, fell through to the
  // generic layout suffix, which named the unclaimed `record(unproven)` this
  // file's own manifest (`emit-in.ts`'s `hasPropertyHelperClaims`) has no row
  // for. `emit-in.ts`'s `layoutAnswerFor` already renders `in` over Pattern
  // unconditionally through its native dynamic-property sidecar
  // (`gea::runtime::regex::dynamicHas`, checked ahead of every other rule
  // there for exactly this reason) -- this claim states the identical answer
  // for the identical receiver, checked at the identical priority, so the
  // two authorities cannot drift back apart.
  if (regexpRoleOf(payload) === 'pattern') return `computation:in:${keyForm}:${optionalPrefix('record(pattern)')}`
  if (key && isNativeError(payload)) return `computation:in:${keyForm}:${optionalPrefix('record(error)')}`
  if (key === null && nativeRecordIndexHasPropertyOf(ctx.deriver, payload, operation.key.representation))
    return `computation:in:${keyForm}:${optionalPrefix('record(disjoint-index)')}`
  if (key && payload.kind === 'class-ref' && classPrototypeMemberIsPresent(ctx.classes, payload.declaration, key.text)) {
    return `computation:in:${keyForm}:${optionalPrefix('class(prototype-member)')}`
  }
  if (key && generatedObjectCarrier(payload) && objectPrototypeMemberNames.has(key.text)) {
    return `computation:in:${keyForm}:${optionalPrefix('record(object-prototype-member)')}`
  }
  if (key && generatedSharedObjectCarrier(payload)) {
    const layout = resolvedLayoutOf(payload, ctx.deriver).layout
    if (recordAnswerFor(layout, key.text) === 'record(unproven)') return `computation:in:${keyForm}:${optionalPrefix('record(sidecar)')}`
  }
  if (key === null && keyForm === 'string' && generatedSharedRecordCarrier(payload)) {
    return `computation:in:${keyForm}:${optionalPrefix('record(sidecar)')}`
  }
  // A SYMBOL key, which is never a name the program spelled -- `staticInKeyOf`
  // recognizes string and number literals only, because a symbol has no
  // literal form at all; `cacheKey in res` reads a `unique symbol` binding.
  // The receiver's own dynamic-property sidecar answers a runtime key of any
  // kind, and for a symbol it answers COMPLETELY whenever the layout declares
  // no symbol-keyed slot of its own -- see `symbolKeyedMemberIsDeclared` for
  // why the two key spaces make that a proof rather than a guess. Without this
  // row a library's symbol-keyed `in` tests fell through to
  // `record(unproven)`, whose whole meaning is "absence is not provable", even
  // though presence AND absence are both provable here.
  if (key === null && keyForm === 'symbol' && generatedSharedObjectCarrier(payload)) {
    const layout = resolvedLayoutOf(payload, ctx.deriver).layout
    // Keys only, copied: a RecordField array does not flow into the narrower `{ key }` element type natively.
    const fields =
      layout.kind === 'record' || layout.kind === 'record-with-index'
        ? layout.fields.map((field): { readonly key: string } => ({ key: field.key }))
        : null
    const declaration = payload.kind === 'class-ref' ? payload.declaration : null
    if (!symbolKeyedMemberIsDeclared(ctx.classes, fields, declaration)) {
      return `computation:in:${keyForm}:${optionalPrefix('record(symbol-sidecar)')}`
    }
  }
  const layout = resolvedLayoutOf(carrier, ctx.deriver).layout
  return `computation:in:${keyForm}:${layoutAnswerSuffix(layout, key?.text ?? null, ctx.deriver)}`
}

// ---------------------------------------------------------------------------
// `instanceof` -- `preflight/instanceof-key.ts`'s `instanceofHelperKey`,
// restated against the two compute operands' own representations.
// ---------------------------------------------------------------------------

const instanceofSideKey = (
  ctx: CertifyContext,
  role: 'left' | 'right',
  operand: IrOperand | undefined,
  mapTestableAgainst: IrOperand | undefined
): string => {
  if (!operand) return 'absent'
  if (ctx.definitionOf(operand.value)?.kind === 'constant') return 'constant'
  const representation = operand.representation
  if (representation.kind === 'tagged-union' && representation.arms.every((arm) => definitelyPrimitive(arm.value))) {
    return 'tagged-union(primitive-only)'
  }
  // Only the LEFT side is refined against the RIGHT: `instanceofHelperKey`'s
  // `mapTestable` special case is keyed on `role === 'left'`, so the right
  // operand's own call passes no counterpart to test against.
  const right = mapTestableAgainst?.representation
  if (
    representation.kind === 'tagged-union' &&
    right?.kind === 'native-handle' &&
    right.protocol === 'MapConstructor' &&
    mapTestable(representation)
  ) {
    return 'tagged-union(map-testable)'
  }
  if (representation.kind === 'native-handle') return `native-handle(${representation.protocol})`
  // A RIGHT-hand `native-record-ref` names WHICH host layout, for the same
  // reason the native-handle row above names which protocol: a host's own
  // `[[HasInstance]]` is declared per layout
  // (`PluginCapabilities.hostInstanceTests`), so one flat `native-record-ref`
  // claim would certify `instanceof` against every host struct in the program
  // on the strength of a row written for one of them. Right side only: the LEFT
  // spelling is already claimed bare (`computation:instanceof:native-record-ref:
  // native-handle(ErrorConstructor)`), and there it says how the OPERAND is
  // carried rather than which `[[HasInstance]]` is being asked for.
  if (role === 'right' && representation.kind === 'native-record-ref' && representation.native !== null) {
    return `native-record-ref(${representation.native})`
  }
  return representation.kind
}

const instanceofRuntimeHelperKey = (operands: readonly IrOperand[], ctx: CertifyContext): string => {
  const left = operands[0]
  const right = operands[1]
  return `computation:instanceof:${instanceofSideKey(ctx, 'left', left, right)}:${instanceofSideKey(ctx, 'right', right, undefined)}`
}

// ---------------------------------------------------------------------------
// Atomics -- `preflight/invocation-arguments.ts`'s `buildAtomicsInvocationObligation`.
// `host-member-call` states its own verdict (`ir/certify.ts`'s own doc: an
// `Atomics` member's admissible argument shapes are a target RULE, not a
// finite manifest set), so this is the one property-access-module demand
// that never goes through `verdictOf`'s manifest lookup.
// ---------------------------------------------------------------------------

/**
 * The `${protocol}.${member}` a call's callee reads, when that callee is a
 * `get` off a host-bound receiver. Preferring the `get` operation's own
 * `hostMethod` binding (set only when a plugin's `HostMethodBindingTable`
 * explicitly claimed the member) and falling back to reconstructing it from
 * the `get`'s own already-narrowed receiver and its key's defining constant
 * -- the same two facts `preflight/invocation-arguments.ts`'s
 * `hostMemberOfCallee` read off the plan, available here directly off the
 * IR with no plan lookup at all, since `Atomics.*` is a namespace member
 * read this compiler has never routed through a `HostMethodBinding`.
 */
const hostMemberOfCall = (ctx: CertifyContext, operation: CallOperation): string | null => {
  const calleeDefinition = ctx.definitionOf(operation.callee.value)
  if (calleeDefinition?.kind !== 'get') return null
  if (calleeDefinition.hostMethod) return `${calleeDefinition.hostMethod.protocol}.${calleeDefinition.hostMethod.member}`
  const receiver = calleeDefinition.receiver.representation
  const host =
    receiver.kind === 'native-handle'
      ? (receiver.native ?? receiver.protocol)
      : receiver.kind === 'native-record-ref'
        ? receiver.native
        : null
  if (host === null) return null
  const keyText = constantKeyTextOf(ctx, calleeDefinition.key)
  return keyText === null ? null : `${host}.${keyText}`
}

const atomicsDemandOf = (operation: CallOperation, ctx: CertifyContext): readonly CapabilityDemand[] => {
  const member = hostMemberOfCall(ctx, operation)
  if (!member?.startsWith('Atomics.')) return []
  const name = member.slice('Atomics.'.length)
  const support = atomicsCallSupport(
    name,
    operation.arguments.map((argument) => argument.representation)
  )
  return [
    support.supported
      ? { key: `host-member-call:${member}`, verdict: 'installed' }
      : { key: `host-member-call:${member}`, verdict: 'unsupported', detail: support.reason }
  ]
}

/**
 * The one intercepted host argument whose declared type is broader than its
 * renderer: `Object.defineProperty`'s descriptor. The declaration says
 * `PropertyDescriptor & ThisType<any>`, so a `dynamic` operand reaches the
 * call's slot unconverted -- there is no conversion to demand -- but the
 * printer materializes a descriptor only from a carrier that states which
 * fields and attributes are present (an object literal record, or the record
 * `getOwnPropertyDescriptor` hands back), and refuses a box by name. The old
 * `preflight/invocation-arguments.ts` stated this rule for the plan; it is
 * restated here for the IR so the refusal is a certification verdict rather
 * than a print-time surprise on a certified program.
 *
 * `dynamicArgumentHostParameters` is the waiver: a member/position listed
 * there takes the box through unconditionally (`defineProperty`'s KEY is
 * listed, its descriptor deliberately is not -- `host/dynamic-argument-
 * members.ts` states why per row), so a waived position is never refused.
 */
const hostArgumentDemandOf = (operation: CallOperation, ctx: CertifyContext): readonly CapabilityDemand[] => {
  const member = hostMemberOfCall(ctx, operation)
  const row = member === null ? undefined : ctx.hosts?.members.get(member)
  if (row?.kind === 'method' && typeof row.arity === 'number' && row.checkedNativeArguments) {
    return operation.arguments.flatMap((argument, ordinal) => {
      const native = row.checkedNativeArguments?.[ordinal]
      const brandCheckClasses = row.nativeArgumentBrandChecks?.includes(ordinal) ? ctx.classes : undefined
      return native === undefined || checkedHostMethodArgumentCarrier(argument.representation, native, brandCheckClasses)
        ? []
        : [
            {
              key: `host-member-call:${member}`,
              verdict: 'unsupported',
              detail: `argument ${ordinal + 1} has no checked native ${native} carrier`
            } satisfies CapabilityDemand
          ]
    })
  }
  if (member !== 'ObjectConstructor.defineProperty') return []
  const waivers = ctx.manifest.dynamicArgumentHostParameters
  return operation.arguments.flatMap((argument, ordinal) => {
    if (argument.representation.kind !== 'dynamic' || ordinal !== 2) return []
    if (waivers?.has(`${member}:argument:${ordinal}`) || waivers?.has(`${member}:argument:*`)) return []
    return [
      {
        key: `host-member-call:${member}`,
        verdict: 'unsupported',
        detail:
          `"${member}" was passed a "${representationKey(argument.representation)}" descriptor; a descriptor is either one this ` +
          'program received from Object.getOwnPropertyDescriptor or an object literal whose fields the checker knows, and a box ' +
          'states neither which attributes it means to set nor with what'
      } satisfies CapabilityDemand
    ]
  })
}

// ---------------------------------------------------------------------------

export const propertyAccessKeysOf = (operation: IrOperation, ctx: CertifyContext): readonly CapabilityDemand[] => {
  switch (operation.kind) {
    case 'get':
    case 'set':
    case 'delete':
    case 'define-own-property':
    case 'own-property-keys':
      return accessDemandOf(operation, ctx)
    case 'has-property':
      return [{ key: `runtime-helper:${hasPropertyRuntimeHelperKey(operation, ctx)}` }]
    case 'compute':
      if (
        operation.form === 'instanceof' &&
        operation.classInstanceTest?.test.kind === 'constructor-dispatch' &&
        operation.operands[1]?.representation.kind === 'constructor-value-dispatch'
      )
        return [{ key: 'runtime-helper:computation:instanceof:class-constructor-dispatch' }]
      return operation.form === 'instanceof' ? [{ key: `runtime-helper:${instanceofRuntimeHelperKey(operation.operands, ctx)}` }] : []
    case 'call':
      return [...atomicsDemandOf(operation, ctx), ...hostArgumentDemandOf(operation, ctx), ...reprototypeDemandOf(operation, ctx)]
    default:
      return []
  }
}
