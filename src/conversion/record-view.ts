import type { CallableAbi, RecordField, RecordIndexSidecar, Representation } from '../representation/model.js'
import { representationKey, standInRefuses } from '../representation/model.js'
import { nullableHandle } from '../representation/optional.js'
import type { RecordLayoutPolicy } from '../representation/policies.js'
import type { DeclarationId, FunctionId } from '../identity/ids.js'

/**
 * One record viewed as another whose declared shape it satisfies -- the
 * decision, without any spelling.
 *
 * `type A = Named & { age: number }` and `({ ...base, ...extra })` describe
 * one shape and intern as two, so they derive two record carriers under two
 * shape ids; a class instance handed to a parameter typed by an interface it
 * implements is the same pair one level up. The C++ backend spells each as a
 * struct, and a value of one is not a value of the other, so the view REBUILDS
 * the target from the source's members: field by field, a class method viewed
 * through the callable member's native convention, an optional peeled on
 * both sides, a sum entered at the one arm the source can become.
 *
 * This used to be decided where it was spelled (`targets/cpp/emit-callable.ts`'s
 * `structuralRecordViewText`), which left the conversion census unable to
 * answer the pair: lowering recorded drift for every initializer that viewed
 * a record, and the printer converted on its own path. The plan below is
 * what the registry's `staticRecipe` answers (`targets/cpp/conversions.ts`)
 * and what the printer renders from, so the two cannot disagree about which
 * pairs are views.
 *
 * `convertible(from, to)` is the registry's own answer for a field or arm
 * pair that is NOT a view -- a widening, a narrowing, an identity -- and is
 * the one thing this module does not decide itself: it belongs to the chain
 * the backend installs, and the plan only asks it.
 */

export type OwnedRecordPlan =
  | { readonly kind: 'identity'; readonly target: Representation }
  | { readonly kind: 'arm'; readonly target: Representation; readonly index: number; readonly payload: OwnedRecordPlan }
  | {
      readonly kind: 'record'
      readonly source: Extract<Representation, { kind: 'record' }>
      readonly target: Extract<Representation, { kind: 'record' | 'native-record-ref' }>
      readonly fields: readonly { readonly key: string; readonly value: OwnedRecordPlan }[]
    }

/**
 * An OWNED record (a value, not a handle) materialized as a refcounted or
 * owned record of another shape, or as the one arm of a sum that shape fits:
 * every field required on both sides and itself materializable.
 */
export const ownedRecordMaterializationPlan = (
  source: Representation,
  target: Representation,
  layouts: RecordLayoutPolicy
): OwnedRecordPlan | null => {
  if (representationKey(source) === representationKey(target)) return { kind: 'identity', target }
  if (
    source.kind === 'record' &&
    target.kind === 'native-record-ref' &&
    target.native === null &&
    source.shapeId === target.shapeId &&
    source.ownership === target.ownership
  )
    return { kind: 'identity', target }
  if (source.kind !== 'record') return null
  if (standInRefuses(source, target)) return null
  if (target.kind === 'tagged-union') {
    const everyArm = target.arms.map((_, index) => ({ index, payload: null }))
    if (iteratorResultHomes(layouts, source, target, everyArm) !== null) return null
    const arms = target.arms.flatMap((arm, index) => {
      const payload = ownedRecordMaterializationPlan(source, arm.value, layouts)
      return payload === null ? [] : [{ kind: 'arm' as const, target, index, payload }]
    })
    return arms.length === 1 ? (arms[0] ?? null) : null
  }
  if (source.ownership !== 'owned' || source.accessors.length !== 0) return null
  if (target.kind !== 'record' && target.kind !== 'native-record-ref') return null
  if (target.ownership === 'borrowed') return null
  if (target.kind === 'native-record-ref' && target.native !== null) return null
  if (target.kind === 'record' && target.accessors.length !== 0) return null
  const fields = target.kind === 'record' ? target.fields : (layouts.plainFieldsForShape?.(target.shapeId) ?? null)
  if (fields === null || fields.length !== source.fields.length) return null
  const planned: { key: string; value: OwnedRecordPlan }[] = []
  for (const field of fields) {
    const held = source.fields.find((candidate) => candidate.key === field.key)
    if (!held || !held.required || !field.required) return null
    const value = ownedRecordMaterializationPlan(held.value, field.value, layouts)
    if (value === null) return null
    planned.push({ key: field.key, value })
  }
  return { kind: 'record', source, target, fields: planned }
}

export type RecordViewSource = Extract<Representation, { kind: 'record' | 'record-with-index' | 'native-record-ref' | 'class-ref' }>
export type RecordViewTarget = Extract<Representation, { kind: 'record' | 'native-record-ref' }>
type TaggedUnion = Extract<Representation, { kind: 'tagged-union' }>

/** Where one target field's value comes from. */
export type RecordFieldRead =
  /** A class method stored in a receiverless member frame; each call supplies its logical receiver. */
  | { readonly kind: 'bound-method' }
  /**
   * A class method the target stores with its receiver still a formal: the
   * prototype's own function object, unbound. `{ write: Stream['write'] }`
   * declares the member by the METHOD's type, whose convention leads with the
   * class receiver. Each invocation supplies its logical receiver; the native
   * receiver protocol authenticates that handle or its view origin for the
   * physical frame. An extracted function still receives the later call's
   * receiver, including `undefined` on an ordinary unbound call.
   */
  | { readonly kind: 'method-value' }
  /**
   * A class ACCESSOR the target stores as a plain field: read by calling the
   * getter. `value` is the carrier the getter publishes, which the field is
   * built from.
   */
  | { readonly kind: 'class-accessor'; readonly value: Representation }
  /** A native record getter produces its physical result at Get time. */
  | {
      readonly kind: 'record-accessor'
      readonly getter: FunctionId
      readonly setter: FunctionId | null
      readonly value: Representation
      readonly write: Representation | null
    }
  /** An optional field the source does not carry: default-constructed, presence false. */
  | { readonly kind: 'absent' }
  /**
   * An optional field a class instance's STATIC class does not declare but
   * some class extending it does: read from the class the instance was
   * allocated as, absent for every other. A value typed by its base class --
   * a syntax tree node read as `Declaration & { typeParameters?: ... }` --
   * is routinely an instance of a subclass that holds the member, and a view
   * that started it absent answered `undefined` where every JavaScript read
   * of the object answers the subclass's field.
   */
  | { readonly kind: 'subclass-field'; readonly arms: readonly SubclassFieldArm[] }
  /** A shared alias forwards an undeclared key's native descriptor. Its
   * actual source allocation/writer receipt selects storage at Get/Set time;
   * allocating this view neither samples a value nor licenses a dynamic box.
   */
  | { readonly kind: 'native-descriptor' }
  /**
   * A field the source's layout does not declare, read from the
   * source's identity-keyed dynamic-property sidecar and converted checked
   * into the field's carrier: present exactly when the sidecar holds a
   * defined value under the key (a required field reads value-initialized otherwise).
   */
  | {
      readonly kind: 'sidecar'
      /**
       * `index`: an open source's own string index, not the identity-keyed
       * table -- the key a closed target names that the open document keeps
       * among its dynamic members. A class sidecar is a named write to
       * a key outside the physical class layout, proved by projection.
       */
      readonly from?: 'index' | 'class'
    }
  /** The source's own field, converted by the registry's pair answer. */
  | {
      readonly kind: 'held'
      readonly held: RecordField
      /** A recursive field is transported through an original-slot callback, never sampled at view creation. */
      readonly nativeRecursive?: true
    }
  /**
   * The source's own field, built as the target field's shape by a nested
   * view -- a field the registry has no pair answer for, but which is itself
   * a record the target's field shape views (a class's private-state field
   * `s: Private`, read through an interface declaring `s: { namespace }`).
   */
  | { readonly kind: 'view'; readonly held: RecordField; readonly plan: RecordViewPlan }

/** One allocated class a `subclass-field` read can find: the class, its field under the key, and its whole layout (for a tail-held field). */
export interface SubclassFieldArm {
  readonly declaration: DeclarationId
  readonly held: RecordField
  readonly fields: readonly RecordField[]
}

/**
 * The instantiable classes extending `declaration` whose layout holds `key`,
 * one arm per allocated class (the runtime's class test is exact, not
 * `instanceof`). A held `undefined` is the absence a view already answers.
 */
const subclassFieldArmsOf = (layouts: RecordLayoutPolicy, declaration: DeclarationId, key: string): readonly SubclassFieldArm[] => {
  const arms: SubclassFieldArm[] = []
  for (const entry of layouts.classSubtreeOf?.(declaration) ?? []) {
    if (entry.declaration === declaration || entry.instance?.kind !== 'class-ref') continue
    const fields = layouts.forShape(entry.instance.shapeId)
    const held = fields?.find((candidate) => candidate.key === key)
    if (fields && held && held.value.kind !== 'undefined') arms.push({ declaration: entry.instance.declaration, held, fields })
  }
  return arms
}

export interface RecordFieldPlan {
  readonly field: RecordField
  readonly read: RecordFieldRead
}

/** One source arm's home in the target sum: the same carrier, a pair the registry converts, or a nested view. */
export interface RecastArmPlan {
  readonly index: number
  readonly via: 'exact' | 'convert' | RecordViewPlan
}

/** One source arm of a `dispatch` plan, in the source's own arm order. */
export interface DispatchArmPlan {
  readonly via: 'exact' | 'convert' | 'absent' | RecordViewPlan
}

/**
 * The record kinds a view can target. Only the kind: whether this compiler lays
 * the record out itself is `laysOutItself`, a separate test, so a false answer
 * here never tells the checker a host-declared record is something else.
 */
export const isRecordViewTarget = (value: Representation): value is RecordViewTarget =>
  value.kind === 'record' || value.kind === 'native-record-ref'

/** A view target this compiler lays out itself, not one a host declared (`native` names its struct). */
export const laysOutItself = (value: RecordViewTarget): boolean => value.kind === 'record' || value.native === null

/** Whether this view dispatches on a sum's live arm somewhere along its spine (`dispatch`, possibly under an optional or an assert). */
export const recordViewDispatchesArms = (plan: RecordViewPlan): boolean =>
  plan.kind === 'dispatch' ||
  plan.kind === 'iterator-result' ||
  plan.kind === 'present-field' ||
  ((plan.kind === 'optional' || plan.kind === 'assert') && recordViewDispatchesArms(plan.payload))

export type RecordViewPlan =
  | { readonly kind: 'owned'; readonly plan: OwnedRecordPlan }
  /** The one arm of a sum the source can become; `payload` null when the registry converts the pair without a view. */
  | {
      readonly kind: 'arm'
      readonly source: Representation
      readonly target: TaggedUnion
      readonly index: number
      readonly payload: RecordViewPlan | null
      /**
       * The operand is `optional(source)` and the target sum names its
       * absence as arm `absentIndex`: an empty operand enters that arm, a
       * present one enters arm `index` through `payload`. `source` is the
       * optional's payload, so every walker reads the present pair as is.
       */
      readonly absentIndex?: number
      /** An unpacked Ref can itself carry either sentinel, independently of the outer optional. */
      readonly nullIndex?: number
      readonly undefinedIndex?: number
    }
  | {
      readonly kind: 'optional'
      readonly target: Extract<Representation, { kind: 'optional' }>
      readonly sourceOptional: boolean
      /**
       * The source is a bare `gea::Ref<C>` that `optional.ts` collapsed `C |
       * null` onto, entering a slot whose own absence is `null`: its empty
       * handle IS that null, so it is tested before the payload views it.
       */
      readonly sourceNullableReference?: true
      readonly payload: RecordViewPlan
    }
  /**
   * A `!`-asserted optional payload viewed onto a non-optional record-shaped
   * target: the source carrier is still `optional(...)` (the checker's
   * declared return type, e.g. `PropertyDescriptor | undefined`), but the
   * language-level `!` erased it, so the target the binding actually needs is
   * bare. `payload` is the view from the optional's payload onto `target`.
   */
  | {
      readonly kind: 'assert'
      readonly target: Extract<Representation, { kind: 'record' | 'native-record-ref' }>
      readonly payload: RecordViewPlan
    }
  | { readonly kind: 'recast-union'; readonly source: TaggedUnion; readonly target: TaggedUnion; readonly arms: readonly RecastArmPlan[] }
  /**
   * A sum every arm of which reaches ONE record-shaped target: dispatched on
   * the live arm, never selected. `const ctx: AudioContextLike | null = Ctor ?
   * new Ctor() : createNativeAudioContext()` stores a `record | class` into
   * the interface's slot; the class arm is a structural view of the record
   * and the record arm is itself. Selecting the exact arm (`get<k>()`) read
   * the class instance's bytes as the record whenever the native host was the
   * live one. An `absent` arm is the target optional's own absence.
   */
  | {
      readonly kind: 'dispatch'
      readonly source: TaggedUnion
      readonly target: RecordViewTarget | Extract<Representation, { kind: 'optional' }>
      readonly arms: readonly DispatchArmPlan[]
    }
  /**
   * A record whose `done` is a plain `boolean` entering `IteratorResult<T>`:
   * built at the return arm when `done` holds `true` and at the yield arm
   * otherwise, because that is the one thing the value's own `done` says and
   * no carrier does. The checker admits `{ value, done: false }` by its
   * literal, and structural normalization keeps no boolean literal, so both
   * arms of an `IteratorResult<any>` -- whose `value`s are both `any` -- take
   * the record equally well by layout (a hand-written iterator's `next()`).
   */
  | {
      readonly kind: 'iterator-result'
      readonly source: RecordViewSource
      readonly target: TaggedUnion
      readonly yieldHome: IteratorResultHome
      readonly returnHome: IteratorResultHome
    }
  /**
   * A record two arms of a sum both take, told apart by whether ONE of its
   * fields holds a value at run time: `{ serverSelectionTimeoutMS, waitQueueTimeoutMS,
   * timeoutMS }` with `timeoutMS: number | undefined` entering `(Legacy |
   * Timed) & { session? }`, where only `Timed` requires `timeoutMS`. The arm
   * that requires the field is built when it holds a value and the other when
   * it does not, because that is what the program's own `typeof v.timeoutMS ===
   * 'number'` asks of the object and no carrier answers it statically. Either
   * arm keeps every key the record holds, so nothing but the arm is decided.
   */
  | {
      readonly kind: 'present-field'
      readonly source: Extract<Representation, { kind: 'record' }>
      readonly target: TaggedUnion
      readonly key: string
      readonly presentHome: IteratorResultHome
      readonly absentHome: IteratorResultHome
    }
  | {
      readonly kind: 'fields'
      readonly source: RecordViewSource
      readonly target: RecordViewTarget
      readonly fields: readonly RecordFieldPlan[]
      /** Index sidecars carried over, in the target's order. */
      readonly indexes: readonly { readonly target: RecordIndexSidecar; readonly source: RecordIndexSidecar }[]
      /**
       * A string-keyed dynamic sidecar the source carries and the target's
       * shape does not declare: re-attached to the view's expando, less the
       * keys the target names (those were read into its fields), not dropped.
       */
      readonly expando: boolean
      /** Named source fields a closed target does not declare, re-attached to the view's expando. */
      readonly expandoSpilled?: readonly RecordField[]
      /**
       * Named source fields the target does not declare, written into the
       * target's string index -- an own property of the source is one of the
       * view's too, and the index is where the target keeps keys it does not
       * name. Absent when there are none.
       */
      readonly spilled?: readonly { readonly held: RecordField; readonly index: RecordIndexSidecar }[]
    }

/** One arm of an `iterator-result` or `present-field` plan; `payload` null when the registry converts the pair without a view. */
export interface IteratorResultHome {
  readonly index: number
  readonly payload: RecordViewPlan | null
}

export type PairConvertible = (source: Representation, target: Representation, role?: 'sum-home' | 'field-read') => boolean

/**
 * The keys the family members a conversion SITE named declare, per family
 * layout (`native-record-ref` shape id): the `declared` shape's
 * `familyMemberKeys`, joined over every member of one family the site's type
 * names (two members of one family are one arm of one layout, and a value of
 * either may hold what either declares).
 *
 * The layout is the union of every member's fields, so a target read by its
 * layout alone may demand a field the named member never declares, from a
 * source whose same-named field is unrelated: one options type carries
 * `metadata: Promise<Metadata>`, while another member's layout holds its
 * family-mate's `metadata?: Document`. Where the site says
 * which member it named, a field that member does not declare and the source
 * cannot fill is ABSENT -- the answer a lone layout of that member gives,
 * since it has no such field at all -- and every field the member does
 * declare is read exactly as without this fact. Only the plan the site asked
 * for sees it: a nested field view is a field's own declared type, which no
 * site named.
 */
export type FamilyMemberKeys = ReadonlyMap<string, ReadonlySet<string>>

type CarrierPair = readonly [from: Representation, to: Representation]

/** What only the backend's registry and the program's layouts can say about a view's cost. Unanswered, a read or an arm keeps its boundary. */
export interface RecordViewCosts {
  /** The conventions of the class members a view reads. */
  readonly layouts?: RecordLayoutPolicy
  /**
   * What the registry's own conversion of a pair still needs from reflection:
   * nothing (`[]`), the carriers it names, or `null` for an open boundary.
   */
  readonly pairResidual?: (source: Representation, target: Representation) => readonly Representation[] | null
}

/** The cost of a sum's arm the registry converts without a view (`via: 'convert'`, or a home with no payload). */
const convertedArmResidual = (
  source: Representation | undefined,
  target: Representation | undefined,
  costs: RecordViewCosts | undefined
): readonly Representation[] | null => {
  if (source === undefined || target === undefined) return null
  if (representationKey(source) === representationKey(target)) return []
  return costs?.pairResidual?.(source, target) ?? null
}

const dispatchTargetOf = (plan: Extract<RecordViewPlan, { kind: 'dispatch' }>): Representation =>
  plan.target.kind === 'optional' ? plan.target.payload : plan.target

/**
 * The carriers a finite method adapter converts when a call written against
 * `member` runs a method whose own frame is `own` (`callableViewPlan`): each
 * argument into its formal, each argument a rest Array packs, and the result
 * unless a `void` member drops it. An argument the method has no formal for is
 * dropped unread, and a formal the member has no argument for is `undefined`,
 * so neither converts anything.
 *
 * `null` where the adapter is not that finite list, or where a receiver that
 * is not a class handle would itself be converted.
 */
const methodFrameConversions = (member: CallableAbi, own: CallableAbi): CarrierPair[] | null => {
  if (own.receiver !== null && own.receiver.kind !== 'class-ref') return null
  if (member.argumentsFrame !== own.argumentsFrame) return null
  if (member.argumentsFrame !== undefined && member.parameters.length !== own.parameters.length) return null
  const out: CarrierPair[] = []
  if (member.restFrom === own.restFrom) {
    if (own.restFrom !== null && member.parameters.length !== own.parameters.length) return null
    member.parameters.forEach((parameter, index) => {
      const formal = own.parameters[index]
      if (formal !== undefined) out.push([parameter.value, formal.value])
    })
  } else {
    if (member.restFrom !== null || own.restFrom === null) return null
    const from = own.restFrom
    const rest = own.parameters[from]?.value
    if (rest === undefined || rest.kind !== 'array-object') return null
    member.parameters.forEach((parameter, index) => {
      const formal = index < from ? own.parameters[index]?.value : rest.element
      if (formal !== undefined) out.push([parameter.value, formal])
    })
  }
  const result = member.result
  if (result.kind !== 'void' && own.result.kind !== 'void') out.push([own.result, result])
  return out
}

/**
 * Every pair of carriers a class member read converts between, or `null` where
 * that is not a closed list this module can state: a method entering a dynamic
 * slot, a member some class of the family publishes in another convention this
 * cannot follow, or a policy that does not answer.
 *
 * A method read selects the live allocation's own method and brings it to the
 * static class's convention before the member's, so an override's frame is
 * converted too. A getter's body runs against the instance itself, and only
 * its answer is converted; a store through the view hands the setter the
 * member's carrier.
 */
const classMemberConversions = (
  layouts: RecordLayoutPolicy | undefined,
  source: RecordViewSource,
  field: RecordField,
  read: Extract<RecordFieldRead, { kind: 'bound-method' | 'method-value' | 'class-accessor' }>
): readonly CarrierPair[] | null => {
  if (layouts === undefined || source.kind !== 'class-ref') return null
  if (read.kind === 'class-accessor') {
    const family = layouts.classSubtreeOf?.(source.declaration)
    const setterOf = layouts.classAccessorSetterFor
    if (family === undefined || family === null || setterOf === undefined) return null
    const published = representationKey(read.value)
    for (const entry of family) {
      const answer = layouts.classAccessorFor?.(entry.declaration, field.key) ?? null
      if (answer === null || representationKey(answer) !== published) return null
    }
    const written = setterOf(source.declaration, field.key)
    return [[read.value, field.value], ...(written === null ? [] : [[field.value, written] as const])]
  }
  const member = abiOf(optionalMethodPayloadOf(field.value))
  const own = layouts.classMethodAbiFor?.(source.declaration, field.key) ?? null
  if (member === null || own === null) return null
  const adapted = methodFrameConversions(member, own)
  if (adapted === null) return null
  const selected =
    layouts.classMethodValueSourcesFor?.(source.declaration, field.key, { kind: 'function-value-dispatch', abi: own }) ?? null
  if (selected === null) return null
  const out = [...adapted]
  for (const candidate of selected) {
    const held = abiOf(candidate)
    const converted = held === null ? null : methodFrameConversions(own, held)
    if (converted === null) return null
    out.push(...converted)
  }
  return out
}

/** The pairs of `conversions` that need the field protocol: neither one carrier nor a conversion the registry claims native. */
const unprovenPairs = (conversions: readonly CarrierPair[], heldPairUnused: PairConvertible | undefined): readonly CarrierPair[] =>
  conversions.filter(
    ([from, to]) => representationKey(from) !== representationKey(to) && (heldPairUnused === undefined || !heldPairUnused(from, to))
  )

/**
 * `heldPairUnused(from, to)`: the conversion registry's claim that converting a
 * held field between two different carriers reads no field protocol. Without
 * it only an identical carrier counts as direct.
 */
const fieldReadIsDirect = (
  field: RecordField,
  read: RecordFieldRead,
  direct: (plan: RecordViewPlan) => boolean,
  heldPairUnused: PairConvertible | undefined,
  source: RecordViewSource,
  layouts: RecordLayoutPolicy | undefined
): boolean => {
  if (read.kind === 'bound-method' || read.kind === 'method-value' || read.kind === 'class-accessor') {
    const conversions = classMemberConversions(layouts, source, field, read)
    return conversions !== null && unprovenPairs(conversions, heldPairUnused).length === 0
  }
  return (
    read.kind === 'absent' ||
    // Installing a descriptor forwarder performs no Get. Actual observations
    // need their own source/all-writer receipt and conversion citations.
    read.kind === 'native-descriptor' ||
    (read.kind === 'held' && read.nativeRecursive === true) ||
    (read.kind === 'held' &&
      (representationKey(read.held.value) === representationKey(field.value) ||
        (heldPairUnused !== undefined && heldPairUnused(read.held.value, field.value)))) ||
    (read.kind === 'view' && direct(read.plan)) ||
    (read.kind === 'subclass-field' &&
      read.arms.every(
        (arm) =>
          representationKey(arm.held.value) === representationKey(field.value) ||
          (heldPairUnused !== undefined && heldPairUnused(arm.held.value, field.value))
      ))
  )
}

/**
 * Effects of an already-admitted view, not another conversion predicate.
 * Copying a held carrier (including an already-dynamic cell) reads native
 * storage directly. A converted field, bound method or expando needs its own
 * transport contract before this view can dispense with dynamic field hooks.
 */
export const recordViewUsesOnlyDirectFields = (
  plan: RecordViewPlan,
  heldPairUnused?: PairConvertible,
  costs?: RecordViewCosts
): boolean => {
  const direct = (inner: RecordViewPlan): boolean => recordViewUsesOnlyDirectFields(inner, heldPairUnused, costs)
  const converts = (from: Representation | undefined, to: Representation | undefined): boolean =>
    convertedArmResidual(from, to, costs)?.length === 0
  switch (plan.kind) {
    case 'owned':
      return true
    case 'optional':
    case 'assert':
      return direct(plan.payload)
    case 'arm': {
      const arm = plan.target.arms[plan.index]
      return plan.payload !== null ? direct(plan.payload) : converts(plan.source, arm?.value)
    }
    case 'recast-union':
      return plan.arms.every(
        (arm, index) =>
          arm.via === 'exact' ||
          (arm.via === 'convert' ? converts(plan.source.arms[index]?.value, plan.target.arms[arm.index]?.value) : direct(arm.via))
      )
    case 'iterator-result':
    case 'present-field':
      return dispatchedHomesOf(plan).every((home) => {
        const arm = plan.target.arms[home.index]
        return home.payload !== null ? direct(home.payload) : converts(plan.source, arm?.value)
      })
    case 'dispatch':
      return plan.arms.every(
        (arm, index) =>
          arm.via === 'exact' ||
          arm.via === 'absent' ||
          (arm.via === 'convert' ? converts(plan.source.arms[index]?.value, dispatchTargetOf(plan)) : direct(arm.via))
      )
    case 'fields':
      return (
        !plan.expando &&
        plan.indexes.length === 0 &&
        plan.fields.every(({ field, read }) => fieldReadIsDirect(field, read, direct, heldPairUnused, plan.source, costs?.layouts))
      )
  }
}

/**
 * What an INDIRECT view still needs from reflection. `emit-record-view.ts`
 * builds every `fields` view from the source's own C++ members and its
 * identity-keyed sidecar -- never through the source's field protocol -- so a
 * read that is not direct costs only its own per-field conversion: a sidecar
 * read adopts the dynamic value into the view's field (`field.value`), a held
 * read converts `held.value` into `field.value`, a class method converts the
 * arguments and result its frame does not share with the member's, and a class
 * accessor converts its getter's answer. Those carriers are the
 * residual; the source record itself stays out of it. A
 * `conn.command(ns, cmd, options)` call views an options record into a shared
 * options record, and treating that view as an unknown boundary published the
 * options' `session` -- and every object graph behind it -- to full
 * reflection.
 *
 * A class kept behind an interface it does not name with `implements` is the
 * same case: one method leaving out an argument the interface passes published
 * the class and everything reachable from it.
 *
 * `null` where a read's cost is not a per-field conversion this function
 * knows (an expando or index sidecar copy, a method entering a dynamic slot,
 * a class member without a closed list of conversions, a union arm whose
 * conversion the registry leaves open): the caller keeps the whole-operand boundary.
 */
export const recordViewResidualReflection = (
  plan: RecordViewPlan,
  heldPairUnused?: PairConvertible,
  costs?: RecordViewCosts
): Representation[] | null => {
  const out: Representation[] = []
  const converts = (from: Representation | undefined, to: Representation | undefined): boolean => {
    const residual = convertedArmResidual(from, to, costs)
    if (residual === null) return false
    out.push(...residual)
    return true
  }
  const walk = (inner: RecordViewPlan): boolean => {
    switch (inner.kind) {
      case 'owned':
        return true
      case 'optional':
      case 'assert':
        return walk(inner.payload)
      case 'arm': {
        if (inner.payload !== null) return walk(inner.payload)
        const arm = inner.target.arms[inner.index]
        return converts(inner.source, arm?.value)
      }
      case 'recast-union':
        return inner.arms.every(
          (arm, index) =>
            arm.via === 'exact' ||
            (arm.via === 'convert' ? converts(inner.source.arms[index]?.value, inner.target.arms[arm.index]?.value) : walk(arm.via))
        )
      case 'dispatch':
        return inner.arms.every(
          (arm, index) =>
            arm.via === 'exact' ||
            arm.via === 'absent' ||
            (arm.via === 'convert' ? converts(inner.source.arms[index]?.value, dispatchTargetOf(inner)) : walk(arm.via))
        )
      case 'iterator-result':
      case 'present-field':
        return dispatchedHomesOf(inner).every((home) => {
          if (home.payload !== null) return walk(home.payload)
          const arm = inner.target.arms[home.index]
          return converts(inner.source, arm?.value)
        })
      case 'fields':
        if (inner.expando || inner.indexes.length > 0) return false
        for (const { field, read } of inner.fields) {
          if (fieldReadIsDirect(field, read, () => false, heldPairUnused, inner.source, costs?.layouts)) continue
          if (read.kind === 'view') {
            if (!walk(read.plan)) return false
          } else if (read.kind === 'sidecar') {
            // The existing dynamic entry may be an accessor. Its declared
            // dynamic receiver observes the original native object's fields,
            // even when the accessor returns only a primitive.
            out.push(inner.source, field.value)
          } else if (read.kind === 'held') out.push(read.held.value, field.value)
          else if (read.kind === 'subclass-field') for (const arm of read.arms) out.push(arm.held.value, field.value)
          else if (read.kind === 'bound-method' || read.kind === 'method-value' || read.kind === 'class-accessor') {
            const conversions = classMemberConversions(costs?.layouts, inner.source, field, read)
            if (conversions === null) return false
            for (const pair of unprovenPairs(conversions, heldPairUnused)) out.push(...pair)
          } else return false
        }
        return true
    }
  }
  return walk(plan) ? out : null
}

/** Diagnostic twin of `recordViewUsesOnlyDirectFields`: `key:readKind` for each read keeping a plan indirect. */
export const recordViewIndirectReads = (plan: RecordViewPlan, heldPairUnused?: PairConvertible, costs?: RecordViewCosts): string[] => {
  switch (plan.kind) {
    case 'optional':
    case 'assert':
      return recordViewIndirectReads(plan.payload, heldPairUnused, costs)
    case 'fields': {
      const out: string[] = []
      if (plan.expando) out.push('<expando>')
      if (plan.indexes.length > 0) out.push('<indexes>')
      for (const { field, read } of plan.fields) {
        if (read.kind === 'view')
          out.push(...recordViewIndirectReads(read.plan, heldPairUnused, costs).map((inner) => `${field.key}.${inner}`))
        else if (!fieldReadIsDirect(field, read, () => true, heldPairUnused, plan.source, costs?.layouts))
          out.push(
            read.kind === 'held'
              ? `${field.key}:held[${representationKey(read.held.value).slice(0, 90)} => ${representationKey(field.value).slice(0, 90)}]`
              : `${field.key}:${read.kind}`
          )
      }
      return out
    }
    default:
      return recordViewUsesOnlyDirectFields(plan, heldPairUnused, costs) ? [] : [`<${plan.kind}>`]
  }
}

/**
 * Whether a native class method can receive an interface member's arguments
 * as they arrive: always without a rest parameter, and with one only where the
 * method packs the SAME rest at the same position -- `EventEmitter.emit(name,
 * ...args)` behind a `{ emit(name: string, ...args: unknown[]): boolean }`
 * member. The packed array is forwarded, never re-spread, so its carrier must
 * be the method's own.
 */
export const restForwards = (member: CallableAbi, own: CallableAbi | null, convertible?: PairConvertible): boolean => {
  if (own !== null && member.argumentsFrame !== own.argumentsFrame) return false
  if (member.restFrom === null) return own === null || own.restFrom === null || restPacks(member, own, convertible)
  if (own === null || own.restFrom !== member.restFrom || own.parameters.length !== member.parameters.length) return false
  const rest = member.parameters[member.restFrom]
  const ownRest = own.parameters[member.restFrom]
  return rest !== undefined && ownRest !== undefined && representationKey(rest.value) === representationKey(ownRest.value)
}

/**
 * A member of FIXED parameters viewed as a method whose frame ends in a rest
 * Array: a subclass's `emit(event, state, newState)` backed by
 * `EventEmitter.emit(event, ...args)`. The member's arguments from the rest
 * position on are exactly what the method's Array binds, so the finite
 * callable adapter must pack them;
 * forwarding them one by one would call a body whose frame has no such
 * formals. Each packed argument must enter the Array's element carrier.
 */
export const restPacks = (member: CallableAbi, own: CallableAbi, convertible?: PairConvertible): boolean => {
  if (member.argumentsFrame === 'actual' || own.argumentsFrame === 'actual') return false
  if (member.restFrom !== null || own.restFrom === null || own.parameters.length !== own.restFrom + 1) return false
  if (member.parameters.length < own.restFrom) return false
  const rest = own.parameters[own.restFrom]?.value
  if (rest === undefined || rest.kind !== 'array-object' || rest.ownership !== 'shared-refcount' || rest.recursive !== undefined)
    return false
  const enters = (from: Representation, to: Representation): boolean =>
    convertible === undefined || representationKey(from) === representationKey(to) || convertible(from, to)
  return (
    member.parameters.slice(0, own.restFrom).every((parameter, ordinal) => {
      const formal = own.parameters[ordinal]
      return formal !== undefined && enters(parameter.value, formal.value)
    }) && member.parameters.slice(own.restFrom).every((parameter) => enters(parameter.value, rest.element))
  )
}

/** An optional member's callable payload, or the member itself: the frame that holds a present method. */
export const optionalMethodPayloadOf = (member: Representation): Representation =>
  member.kind === 'optional' && member.absence === 'undefined' && abiOf(member.payload) !== null ? member.payload : member

// Every carrier that holds an `abi` field, named: an `'abi' in member` probe
// reads an erased field a native build cannot type.
const abiOf = (member: Representation): CallableAbi | null => {
  switch (member.kind) {
    case 'function':
    case 'function-family':
    case 'constructor-family':
    case 'constructor-value-dispatch':
    case 'function-value-family':
    case 'function-value-dispatch':
      return member.abi
    default:
      return null
  }
}

/**
 * The two homes of a record that ties between `IteratorResult`'s arms, told
 * apart the way `prototype/emit-prototype-iterator.ts` tells them apart: the
 * return arm declares `done: true` (REQUIRED) and the yield arm `done?: false`
 * (optional). Stream reads instead require both flags and publish opposite
 * literal discriminators. Only for a source whose own `done` is a required `boolean`,
 * which is the field the runtime choice is read from.
 */
const iteratorResultHomes = (
  layouts: RecordLayoutPolicy,
  source: Representation,
  target: TaggedUnion,
  homes: readonly IteratorResultHome[]
): { readonly yieldHome: IteratorResultHome; readonly returnHome: IteratorResultHome } | null => {
  if (target.arms.length !== 2 || homes.length !== 2) return null
  const fieldsOf = (carrier: Representation): readonly RecordField[] | null =>
    carrier.kind === 'record' || carrier.kind === 'record-with-index'
      ? carrier.fields
      : carrier.kind === 'native-record-ref' && carrier.native === null
        ? layouts.forShape(carrier.shapeId)
        : null
  const sourceDone = fieldsOf(source)?.find((field) => field.key === 'done')
  if (sourceDone === undefined || !sourceDone.required || sourceDone.value.kind !== 'scalar' || sourceDone.value.domain !== 'boolean')
    return null
  const doneOf = (home: IteratorResultHome): RecordField | null => {
    const fields = target.arms[home.index] === undefined ? null : fieldsOf(target.arms[home.index]!.value)
    if (fields === null || !fields.some((field) => field.key === 'value')) return null
    return fields.find((field) => field.key === 'done') ?? null
  }
  const [first, second] = homes as [IteratorResultHome, IteratorResultHome]
  const firstDone = doneOf(first)
  const secondDone = doneOf(second)
  if (firstDone === null || secondDone === null) return null
  if (firstDone.required === secondDone.required) {
    if (!firstDone.required) return null
    // A boolean carrier alone loses the literal. Only a complementary pair
    // on the exact field the dispatch reads can distinguish the two layouts.
    const flag = (home: IteratorResultHome): string | null => {
      const discriminator = target.arms[home.index]?.runtimeDiscriminator
      return discriminator?.kind === 'record-literal' && discriminator.primitive === 'boolean' && discriminator.key === sourceDone.key
        ? discriminator.text
        : null
    }
    const left = flag(first)
    const right = flag(second)
    if (left === 'true' && right === 'false') return { returnHome: first, yieldHome: second }
    if (left === 'false' && right === 'true') return { returnHome: second, yieldHome: first }
    return null
  }
  return firstDone.required ? { returnHome: first, yieldHome: second } : { returnHome: second, yieldHome: first }
}

/** The homes a dispatching plan builds, in no particular order. */
export const dispatchedHomesOf = (
  plan: Extract<RecordViewPlan, { kind: 'iterator-result' | 'present-field' }>
): readonly IteratorResultHome[] =>
  plan.kind === 'iterator-result' ? [plan.yieldHome, plan.returnHome] : [plan.presentHome, plan.absentHome]

/**
 * Two homes a record ties between, decided by one field the record holds as
 * `T | undefined`: exactly one of them requires that field as a present value
 * and NOTHING else the record may lack, and the other requires nothing the
 * record may lack. Every other required field of either arm is held as a
 * present value, so each home is total on its side of the test.
 */
const presentFieldHomes = (
  layouts: RecordLayoutPolicy,
  source: Representation,
  target: TaggedUnion,
  homes: readonly IteratorResultHome[]
): { readonly key: string; readonly presentHome: IteratorResultHome; readonly absentHome: IteratorResultHome } | null => {
  if (homes.length !== 2 || source.kind !== 'record') return null
  const held = new Map(source.fields.map((field) => [field.key, field]))
  const mayBeAbsent = (key: string): boolean => {
    const field = held.get(key)
    return field === undefined || !field.required || holdsAbsence(field.value)
  }
  // The fields an arm needs present that the record may not hold, or null
  // when the arm needs one the record never holds at all.
  const needs = (home: IteratorResultHome): readonly string[] | null => {
    const arm = target.arms[home.index]?.value
    const fields =
      arm?.kind === 'record' ? arm.fields : arm?.kind === 'native-record-ref' && arm.native === null ? layouts.forShape(arm.shapeId) : null
    if (fields === null || fields === undefined) return null
    const keys: string[] = []
    for (const field of fields) {
      if (!field.required || holdsAbsence(field.value) || !mayBeAbsent(field.key)) continue
      if (!held.has(field.key)) return null
      keys.push(field.key)
    }
    return keys
  }
  const [first, second] = homes as [IteratorResultHome, IteratorResultHome]
  const firstNeeds = needs(first)
  const secondNeeds = needs(second)
  if (firstNeeds === null || secondNeeds === null) return null
  // Chosen branch by branch, not destructured out of a conditional of tuples:
  // each arm of such a union would answer a position with its own carrier.
  let presentHome: IteratorResultHome
  let absentHome: IteratorResultHome
  let key: string
  if (firstNeeds.length === 1 && secondNeeds.length === 0) {
    presentHome = first
    absentHome = second
    key = firstNeeds[0]!
  } else if (secondNeeds.length === 1 && firstNeeds.length === 0) {
    presentHome = second
    absentHome = first
    key = secondNeeds[0]!
  } else return null
  // The test reads the held value's presence flag: an `undefined`-absent
  // optional, the one carrier whose empty state is exactly "holds no value".
  const field = held.get(key)!
  if (field.value.kind !== 'optional' || field.value.absence !== 'undefined') return null
  return { key, presentHome, absentHome }
}

/** Whether a carrier has a state for an absent value -- what an `undefined` a record really holds can be stored as. */
export const holdsAbsence = (carrier: Representation): boolean =>
  carrier.kind === 'optional' ||
  carrier.kind === 'dynamic' ||
  carrier.kind === 'undefined' ||
  carrier.kind === 'null' ||
  carrier.kind === 'void' ||
  (carrier.kind === 'tagged-union' && carrier.arms.some((arm) => holdsAbsence(arm.value)))

/** A record-reference carrier, whose value-initialized state is the null reference rather than a constructed value. */
const isNullableReferenceField = (value: Representation): boolean => value.kind === 'native-record-ref' && value.native === null

/** Whether a member convention's receiver is the viewed class itself or one of its bases: an instance of `source` is a value of it. */
const receivesInstanceOf = (carrier: Representation | null, source: Extract<Representation, { kind: 'class-ref' }>): boolean => {
  if (carrier === null) return false
  return (
    carrier.kind === 'class-ref' &&
    carrier.ownership === source.ownership &&
    (carrier.declaration === source.declaration || source.ancestors.includes(carrier.declaration))
  )
}

/** Whether viewing `source` as `arm` puts a non-dynamic source field into a `dynamic` (or `dynamic | undefined`) target field. */
const widensFieldIntoDynamic = (layouts: RecordLayoutPolicy, source: Representation, arm: Representation): boolean => {
  const sourceFields =
    source.kind === 'record' || source.kind === 'record-with-index'
      ? source.fields
      : source.kind === 'native-record-ref'
        ? layouts.forShape(source.shapeId)
        : null
  const armFields = arm.kind === 'record' ? arm.fields : arm.kind === 'native-record-ref' ? layouts.forShape(arm.shapeId) : null
  if (sourceFields === null || armFields === null) return false
  const isDynamic = (value: Representation): boolean =>
    value.kind === 'dynamic' || (value.kind === 'optional' && value.payload.kind === 'dynamic')
  return sourceFields.some((held) => {
    const field = armFields.find((candidate) => candidate.key === held.key)
    return field !== undefined && isDynamic(field.value) && !isDynamic(held.value)
  })
}

/**
 * A table whose every entry is `undefined` (`Record<string, never>`, the
 * "fetch these credentials for me" marker) is no home for a record holding a
 * required present field: reaching it reads that field as `undefined`, the
 * chain's discard. `{ ...providers, azure }` storing an `AccessToken` into
 * `{ accessToken: string } | Record<string, never> | ...` tied the empty
 * table with the token's real arm and refused the pair.
 */
const emptyTableArmCannotHold = (layouts: RecordLayoutPolicy, source: Representation, arm: Representation): boolean => {
  if (arm.kind !== 'dictionary' || arm.value.kind !== 'undefined') return false
  const sourceFields =
    source.kind === 'record' || source.kind === 'record-with-index'
      ? source.fields
      : source.kind === 'native-record-ref'
        ? layouts.forShape(source.shapeId)
        : null
  const absent = (value: Representation): boolean =>
    value.kind === 'undefined' || value.kind === 'void' || (value.kind === 'optional' && value.absence === 'undefined')
  return sourceFields !== null && sourceFields.some((field) => field.required && !absent(field.value))
}

// The chosen object arm is the home of a live reference. Its null and
// undefined sentinels must enter the matching explicit absence arms before
// projection, just as when widening the reference without changing layout.
const recordArmPlan = (
  source: Representation,
  target: TaggedUnion,
  home: { readonly index: number; readonly payload: RecordViewPlan | null },
  absentIndex?: number
): RecordViewPlan => {
  const nullable = nullableHandle(source)
  const nullIndex = nullable ? target.arms.findIndex((arm) => arm.value.kind === 'null') : -1
  const undefinedIndex = nullable ? target.arms.findIndex((arm) => arm.value.kind === 'undefined') : -1
  return {
    kind: 'arm',
    source,
    target,
    index: home.index,
    payload: home.payload,
    ...(absentIndex === undefined ? {} : { absentIndex }),
    ...(nullIndex < 0 ? {} : { nullIndex }),
    ...(undefinedIndex < 0 ? {} : { undefinedIndex })
  }
}

export const structuralRecordViewPlan = (
  layouts: RecordLayoutPolicy,
  source: Representation,
  target: Representation,
  convertible: PairConvertible,
  members?: FamilyMemberKeys
): RecordViewPlan | null => {
  if (standInRefuses(source, target)) return null
  // A record's own handle under its plain native-ref spelling is the same
  // native object (`ownedRecordMaterializationPlan`'s identity): a store
  // field `Card[]` filled by `items.map(() => ({ ... }))` holds the literal's
  // record when the two unify, and a live view of a record over itself had no
  // cell owner, so the first template subscription to an element threw.
  if (
    source.kind === 'record' &&
    target.kind === 'native-record-ref' &&
    target.native === null &&
    source.shapeId === target.shapeId &&
    source.ownership === target.ownership
  )
    return { kind: 'owned', plan: { kind: 'identity', target } }
  if (source.kind === 'record' && target.kind === 'tagged-union') {
    const plan = ownedRecordMaterializationPlan(source, target, layouts)
    if (plan !== null) return { kind: 'owned', plan }
  }
  const sourceCanViewRecord =
    source.kind === 'record' ||
    source.kind === 'record-with-index' ||
    source.kind === 'native-record-ref' ||
    (source.kind === 'class-ref' && source.ownership === 'shared-refcount')
  // A shared record can be narrower than the record arm selected for a
  // field's physical union; the ordinary sum widener preserves identity and
  // cannot re-layout it. Exactly one arm the source can become is the answer.
  if (sourceCanViewRecord && target.kind === 'tagged-union') {
    const homes: { readonly index: number; readonly payload: RecordViewPlan | null }[] = []
    for (const [index, arm] of target.arms.entries()) {
      // A record is a present value, so a sum's absence arm is never its
      // home. The chain still answers record -> `undefined`: its
      // `unreachable-value` step DISCARDS a value flow analysis proved a read
      // yields as `undefined`. Counted as a home, that discard tied with the
      // record's real arm in every `Options | null = null` formal (`new
      // Description(..., options)`), and the tie refused the pair;
      // where it was the ONLY home it certified a discard, and a library's
      // `callback(error)` into `(err?: Error | null)` passed `undefined`.
      if (arm.value.kind === 'undefined' || arm.value.kind === 'null' || arm.value.kind === 'void') continue
      if (emptyTableArmCannotHold(layouts, source, arm.value)) continue
      if (convertible(source, arm.value, 'sum-home')) {
        homes.push({ index, payload: null })
        continue
      }
      const payload = structuralRecordViewPlan(layouts, source, arm.value, convertible, members)
      if (payload !== null) homes.push({ index, payload })
    }
    // Two arms can both accept the record and still not be equal answers:
    // `IteratorResult<number>` is `IteratorYieldResult<number> |
    // IteratorReturnResult<any>`, and `{ value: i++, done: false }` fits the
    // yield arm as written and the return arm only by BOXING `value` into its
    // `any`. Boxing is a widening the program never asked for -- the record
    // is already a value of the arm that holds its fields as they are -- so
    // when exactly one home takes the record without widening a field into
    // `dynamic`, that home is the answer, and the ambiguity guard below is
    // reserved for arms that genuinely tie.
    // `IteratorResult`'s two arms are told apart by `done` at RUNTIME whenever
    // both can take the record: boolean literals do not survive structural
    // normalization, so `{ value, done: false }` and `{ value, done:
    // finished }` are one source carrier, and picking an arm statically -- the
    // yield arm because it holds `value` unboxed, or the return arm because
    // its `value: any` takes anything -- answers wrongly for one of them.
    const byDone = iteratorResultHomes(layouts, source, target, homes)
    if (byDone !== null) return { kind: 'iterator-result', source, target, ...byDone }
    const byPresence = presentFieldHomes(layouts, source, target, homes)
    if (byPresence !== null)
      return { kind: 'present-field', source: source as Extract<Representation, { kind: 'record' }>, target, ...byPresence }
    const exact =
      homes.length > 1 ? homes.filter((candidate) => !widensFieldIntoDynamic(layouts, source, target.arms[candidate.index]!.value)) : homes
    const home =
      exact.length === 1 ? exact[0] : (widestHome(layouts, target, exact) ?? heldRequiredKeysHome(layouts, source, target, exact))
    if (home !== undefined) return recordArmPlan(source, target, home)
    return null
  }
  // `requireImageRecord(image)` passes `optional(A | B)` into `undefined
  // | null | (B | B[])`: the target sum carries the optional's absence as its
  // own arm, so the optional is not peeled into one arm -- its empty state is
  // the absence arm and only its payload looks for a present home. The sum
  // widener cannot answer it: `ofArm` takes a payload equal to the arm.
  if (source.kind === 'optional' && target.kind === 'tagged-union') {
    const absentIndex = target.arms.findIndex((arm) => arm.value.kind === source.absence)
    if (absentIndex >= 0) {
      const homes: { readonly index: number; readonly payload: RecordViewPlan | null }[] = []
      for (const [index, arm] of target.arms.entries()) {
        if (arm.value.kind === 'undefined' || arm.value.kind === 'null' || arm.value.kind === 'void') continue
        if (convertible(source.payload, arm.value, 'sum-home')) {
          homes.push({ index, payload: null })
          continue
        }
        const payload = structuralRecordViewPlan(layouts, source.payload, arm.value, convertible, members)
        if (payload !== null) homes.push({ index, payload })
      }
      const home = homes.length === 1 ? homes[0] : undefined
      if (home !== undefined) return recordArmPlan(source.payload, target, home, absentIndex)
    }
  }
  // A bare sum carrying the target optional's absence as an ARM: the absent
  // arm is the optional's empty state and every other arm dispatches into
  // the payload, so the optional cannot be peeled first here.
  if (target.kind === 'optional' && source.kind === 'tagged-union' && isRecordViewTarget(target.payload) && laysOutItself(target.payload)) {
    const dispatched = dispatchUnionPlan(layouts, source, target, convertible, members)
    if (dispatched !== null) return dispatched
  }
  // The optional wrapper is peeled on both sides first: the question is about
  // the two RECORD carriers, and an absence is answered by the optional's own
  // presence flag either way.
  if (target.kind === 'optional') {
    const inner = source.kind === 'optional' ? source.payload : source
    const payload = structuralRecordViewPlan(layouts, inner, target.payload, convertible, members)
    if (payload === null) return null
    const nullableReference = source.kind === 'class-ref' && source.ownership === 'shared-refcount' && target.absence === 'null'
    return {
      kind: 'optional',
      target,
      sourceOptional: source.kind === 'optional',
      ...(nullableReference ? { sourceNullableReference: true as const } : {}),
      payload
    }
  }
  // The mirror case: the TARGET has already had its optional erased by a `!`
  // assertion (a declared return like `PropertyDescriptor | undefined`, read
  // past a non-null assertion into a bare-record slot), but the source is
  // still `optional(...)`. `narrowing`'s present-optional unwrap
  // (`targets/cpp/conversions.ts`) only installs when the payload's own
  // shape already equals the target's -- exactly the case that does NOT need
  // a view. When the payload is a differently-interned shape (a per-overload
  // host record vs. the canonical layout the binding declares) the unwrap has
  // nothing to chain to, so the view has to reach past the optional itself.
  if (source.kind === 'optional' && (target.kind === 'record' || target.kind === 'native-record-ref')) {
    const payload = structuralRecordViewPlan(layouts, source.payload, target, convertible, members)
    return payload === null ? null : { kind: 'assert', target, payload }
  }
  if (source.kind === 'tagged-union' && target.kind === 'tagged-union')
    return recastUnionPlan(layouts, source, target, convertible, members)
  if (source.kind === 'tagged-union' && isRecordViewTarget(target) && laysOutItself(target))
    return dispatchUnionPlan(layouts, source, target, convertible, members)
  const sourceIsRecord = source.kind === 'record' || source.kind === 'record-with-index' || source.kind === 'native-record-ref'
  if (!sourceIsRecord && (source.kind !== 'class-ref' || source.ownership !== 'shared-refcount')) return null
  if (source.kind === 'native-record-ref' && source.native !== null) return null
  if (target.kind !== 'native-record-ref' && target.kind !== 'record') return null
  if (target.kind === 'native-record-ref' && target.native !== null) return null
  const targetIndexes = target.kind === 'record' ? [] : layouts.indexesForShape(target.shapeId)
  if (targetIndexes.length > 0) {
    if (
      source.kind !== 'record-with-index' ||
      source.indexes.length !== targetIndexes.length ||
      !targetIndexes.every((targetIndex, index) => {
        const sourceIndex = source.indexes[index]
        return (
          sourceIndex !== undefined &&
          sourceIndex.key === targetIndex.key &&
          representationKey(sourceIndex.value) === representationKey(targetIndex.value)
        )
      })
    )
      return null
  } else if (source.kind === 'record-with-index' && !(openDocumentSource(source) && target.ownership === 'shared-refcount')) return null
  // An open document entering a CLOSED shape: `build(key, doc, { ...options,
  // multi: true })` hands the spread of a
  // `Document` to `Options & { multi?: boolean }`. The target's members
  // the source does not name live in the source's string index, so each is
  // read from there, checked; every other own key re-attaches to the view's
  // identity-keyed expando rather than being dropped. An owned target is a
  // value with no identity to hold those keys, so it keeps refusing.
  const closedFromOpen = source.kind === 'record-with-index' && targetIndexes.length === 0
  if (target.kind === 'native-record-ref' && (layouts.accessorsForShape(target.shapeId) ?? []).length > 0) return null
  const targetFields = target.kind === 'record' ? target.fields : layouts.forShape(target.shapeId)
  const sourceFields = source.kind === 'record' || source.kind === 'record-with-index' ? source.fields : layouts.forShape(source.shapeId)
  if (targetFields === null || sourceFields === null) return null
  // A record asserted to a wider shape that only adds members (`m[method] as
  // HandlerSet<T> & { params }`, whose program writes `params` next) holds
  // nothing a required added member could be read from: the language leaves
  // it undefined until the write, and the view starts it value-initialized.
  const onlyAdds =
    (source.kind === 'record' || source.kind === 'native-record-ref') &&
    sourceFields.length < targetFields.length &&
    sourceFields.every((held) => targetFields.some((field) => field.key === held.key))
  const memberKeys = target.kind === 'native-record-ref' ? members?.get(target.shapeId) : undefined
  const fields: RecordFieldPlan[] = []
  for (const field of targetFields) {
    // A layout field the named member does not declare (`FamilyMemberKeys`)
    // is optional in the layout -- some member lacks it -- and a source that
    // cannot fill it holds an unrelated property of that name.
    const undeclaredByMember = memberKeys !== undefined && !memberKeys.has(field.key) && !field.required
    // A class method appears in the checker's structural field list, but it
    // is not physical storage in the emitted class: the projected class
    // member is the authority. Its physical receiver enters the native
    // receiver protocol of the callable member the interface stores; the
    // source instance is never captured by that function. An OPTIONAL method (`end?():
    // unknown`) is the same member, present: the class has the method, so
    // `typeof view.end === 'function'` must answer yes -- taking it as absent
    // made a stream library's `pipe` skip every destination's `end()`.
    const abi = abiOf(optionalMethodPayloadOf(field.value))
    if (
      source.kind === 'class-ref' &&
      abi !== null &&
      abi.receiver === null &&
      layouts.classMethodFor?.(source.declaration, field.key) === true &&
      restForwards(abi, layouts.classMethodAbiFor?.(source.declaration, field.key) ?? null, convertible)
    ) {
      fields.push({ field, read: { kind: 'bound-method' } })
      continue
    }
    if (
      source.kind === 'class-ref' &&
      abi !== null &&
      abi.restFrom === null &&
      receivesInstanceOf(abi.receiver, source) &&
      layouts.classMethodFor?.(source.declaration, field.key) === true
    ) {
      fields.push({ field, read: { kind: 'method-value' } })
      continue
    }
    // A member the target declares `unknown`/`any` (`Buffer.prototype?.describe`) still reads the class's method: the Function object itself,
    // crossing into the declared dynamic slot. Without this the method fell to
    // the "no such field" arm below and the view read `undefined`.
    if (
      source.kind === 'class-ref' &&
      optionalMethodPayloadOf(field.value).kind === 'dynamic' &&
      layouts.classMethodFor?.(source.declaration, field.key) === true
    ) {
      fields.push({ field, read: { kind: 'method-value' } })
      continue
    }
    // Same fact one member kind over: `layouts.forShape` names a class's
    // PHYSICAL storage, so a member backed by a getter is absent from it
    // although every read of the class answers. Calling the getter is the
    // read -- and asking before the field lookup is safe because a class
    // never declares a key as both storage and an accessor.
    if (source.kind === 'class-ref') {
      const accessor = layouts.classAccessorFor?.(source.declaration, field.key) ?? null
      if (accessor !== null) {
        if (!convertible(accessor, field.value, 'field-read')) return null
        fields.push({ field, read: { kind: 'class-accessor', value: accessor } })
        continue
      }
    }
    if (source.kind === 'record' || (source.kind === 'native-record-ref' && source.native === null)) {
      const accessor = (source.kind === 'record' ? source.accessors : layouts.accessorsForShape(source.shapeId))?.find(
        (entry) => entry.key === field.key
      )
      if (accessor) {
        const getter = accessor.getter === null ? null : layouts.accessorAbiFor?.(accessor.getter)
        const setter = accessor.setter === null ? null : layouts.accessorAbiFor?.(accessor.setter)
        if (
          !getter ||
          getter.parameters.length !== 0 ||
          getter.restFrom !== null ||
          (accessor.setter !== null && (!setter || setter.parameters.length !== 1 || setter.restFrom !== null))
        )
          return null
        if (!convertible(getter.result, field.value, 'field-read')) return null
        fields.push({
          field,
          read: {
            kind: 'record-accessor',
            getter: accessor.getter!,
            setter: accessor.setter,
            value: getter.result,
            write: setter?.parameters[0]?.value ?? null
          }
        })
        continue
      }
    }
    const held = sourceFields.find((candidate) => candidate.key === field.key)
    if (!held && closedFromOpen) {
      if (field.required || !convertible(SIDECAR_VALUE, field.value)) return null
      fields.push({ field, read: { kind: 'sidecar', from: 'index' } })
      continue
    }
    if (!held && source.kind === 'class-ref' && !field.required && !undeclaredByMember) {
      const arms = subclassFieldArmsOf(layouts, source.declaration, field.key)
      if (arms.length > 0) {
        if (!arms.every((arm) => convertible(arm.held.value, field.value, 'field-read'))) return null
        fields.push({ field, read: { kind: 'subclass-field', arms } })
        continue
      }
    }
    if (!held) {
      if (field.required && !onlyAdds) return null
      // An intersection may add a property to a class without adding a
      // physical slot. A separate structural projection of that instance
      // must use the expando's checked reader, even when its optional field
      // has a different layout from the value the writer supplied.
      if (source.kind === 'class-ref' && !undeclaredByMember && layouts.classExpandoFor?.(source.declaration, field.key)) {
        if (field.key.startsWith('sym(') || !convertible(SIDECAR_VALUE, field.value)) return null
        fields.push({ field, read: { kind: 'sidecar', from: 'class' } })
        continue
      }
      if (
        !undeclaredByMember &&
        carriesDynamicSidecar(source) &&
        source.ownership === 'shared-refcount' &&
        target.ownership === 'shared-refcount'
      ) {
        fields.push({ field, read: { kind: 'native-descriptor' } })
        continue
      }
      // A shared record keeps every key its layout lacks in its identity-keyed
      // sidecar: `Object.assign({ first: 1 }, options)` leaves `options.limit`
      // there, and a view that starts `limit` absent drops it. An optional
      // member is read from that sidecar. So is a REQUIRED one:
      // `Object.assign({ relaxed, legacy }, options, { seenObjects })` hands
      // `seenObjects` on only through the sidecar, and a view that started it
      // value-initialized passed a null array on. A key the sidecar lacks
      // still reads back value-initialized (`onlyAdds`: the program writes it
      // next), and a carrier no dynamic value converts into keeps that start.
      if (!undeclaredByMember && carriesDynamicSidecar(source)) {
        // An owned copy needs a contextual sampling/presence proof. A public
        // typed field does not declare the source's unknown entries as any.
        return null
      }
      fields.push({ field, read: { kind: 'absent' } })
      continue
    }
    // A field holding `undefined` is a value the record really carries. The
    // chain admits `undefined` into a carrier with no absence only as `never`'s
    // dead branch (its `unreachable-value` step), and a view that took that
    // answer would build the arm over a throw: `{ value: undefined, done: true
    // }` fits `IteratorYieldResult<string>`'s `value: string` that way, and
    // chosen over the return arm it aborted every `closeHandler()` in
    // a hand-written async iterator.
    if (held.value.kind === 'undefined' && !holdsAbsence(field.value)) {
      if (!undeclaredByMember) return null
      fields.push({ field, read: { kind: 'absent' } })
      continue
    }
    if (convertible(held.value, field.value, 'field-read')) {
      fields.push({ field, read: { kind: 'held', held } })
      continue
    }
    if (
      (source.kind === 'record' || source.kind === 'native-record-ref') &&
      source.ownership === 'shared-refcount' &&
      target.ownership === 'shared-refcount' &&
      held.required === field.required &&
      held.value.kind === 'optional' &&
      field.value.kind === 'optional' &&
      held.value.absence === field.value.absence &&
      held.value.payload.kind === 'native-record-ref' &&
      field.value.payload.kind === 'native-record-ref' &&
      held.value.payload.ownership === 'shared-refcount' &&
      field.value.payload.ownership === 'shared-refcount' &&
      held.value.payload.native === null &&
      field.value.payload.native === null &&
      held.value.payload.shapeId === source.shapeId &&
      field.value.payload.shapeId === target.shapeId
    ) {
      // Following this slot while constructing the view revisits the very
      // same adapter pair. A live adapter returns the original slot carrier;
      // any later Get or Set must prove its conversion separately.
      fields.push({ field, read: { kind: 'held', held, nativeRecursive: true } })
      continue
    }
    // A fresh literal's `null` placeholder asserted into a record-reference
    // field. A linked list builds its circular head as
    // `{ next: null, prev: null, value: null } as unknown as EmptyNode` and
    // links `next`/`prev` to itself on the next two lines; strict TypeScript
    // admits that literal only through the assertion. The reference starts
    // value-initialized -- the null reference -- until the write, exactly the
    // `onlyAdds` rule above for a member the source leaves undefined.
    if (source.kind === 'record' && source.ownership === 'owned' && held.value.kind === 'null' && isNullableReferenceField(field.value)) {
      fields.push({ field, read: { kind: 'absent' } })
      continue
    }
    const nested = nestedFieldViewPlan(layouts, held.value, field.value, convertible)
    if (nested === null) {
      if (!undeclaredByMember) return null
      fields.push({ field, read: { kind: 'absent' } })
      continue
    }
    fields.push({ field, read: { kind: 'view', held, plan: nested } })
  }
  const indexes: { target: RecordIndexSidecar; source: RecordIndexSidecar }[] = []
  if (targetIndexes.length > 0 && source.kind === 'record-with-index') {
    for (const targetIndex of targetIndexes) {
      const sourceIndex = source.indexes.find((index) => index.key === targetIndex.key)
      if (!sourceIndex) return null
      indexes.push({ target: targetIndex, source: sourceIndex })
    }
  }
  const expando = closedFromOpen
  const expandoSpilled: RecordField[] = []
  if (closedFromOpen) {
    for (const held of sourceFields) {
      if (targetFields.some((field) => field.key === held.key)) continue
      if (held.key.startsWith('sym(') || !convertible(held.value, SIDECAR_VALUE)) return null
      expandoSpilled.push(held)
    }
  }
  // An indexed source names fields an indexed target may not: `{ ...doc,
  // extra }` returned as an indexed document type. The target keeps such a key in its
  // string index, so the view writes it there rather than dropping an own
  // property. A symbol key has no string index to land in, and a value the
  // index cannot hold has no store: both refuse.
  const spilled: { held: RecordField; index: RecordIndexSidecar }[] = []
  if (targetIndexes.length > 0) {
    for (const held of sourceFields) {
      if (targetFields.some((field) => field.key === held.key)) continue
      const home = targetIndexes.find((index) => index.key === 'string')
      if (home === undefined || held.key.startsWith('sym(') || !convertible(held.value, home.value)) return null
      spilled.push({ held, index: home })
    }
  }
  return {
    kind: 'fields',
    source,
    target,
    fields,
    indexes,
    expando,
    ...(spilled.length > 0 ? { spilled } : {}),
    ...(expandoSpilled.length > 0 ? { expandoSpilled } : {})
  }
}

/** An open document: a record whose one index is a string-keyed dynamic sidecar. */
const openDocumentSource = (source: Extract<Representation, { kind: 'record-with-index' }>): boolean =>
  source.indexes.length === 1 && source.indexes[0]?.key === 'string' && source.indexes[0]?.value.kind === 'dynamic'

/** What a sidecar read answers before the field's checked conversion. */
const SIDECAR_VALUE: Representation = { kind: 'dynamic', reason: 'declared-any-never-narrowed' }

/**
 * A source whose identity carries the runtime's dynamic-property sidecar
 * (`gea::nativeDynamicGet`): a shared data record. An owned record is a value
 * with no identity to key a sidecar by, and a class's extra keys are the
 * class's own concern.
 */
const carriesDynamicSidecar = (source: RecordViewSource): boolean =>
  (source.kind === 'record' && source.ownership === 'shared-refcount') || source.kind === 'native-record-ref'

/**
 * Of several arms a record fits, the one whose keys include every other
 * candidate's, or `undefined` when none does.
 *
 * The record keeps all its keys at runtime, and whichever arm holds it drops
 * the ones that arm does not declare. A "failed" event record may fit both a
 * `StartedEvent` and a `FailedEvent` arm; the started arm would drop
 * `duration` and `failure`, so a later `'duration' in event` answers wrongly.
 * The arm that declares the most of them is the least lossy, and it is only
 * well defined when one arm's keys contain the rest -- two arms that each
 * keep a key the other drops are a genuine tie, still refused.
 */
/**
 * Among arms that tie on width, the one arm whose every REQUIRED key the
 * source record itself holds. TypeScript normalizes a union of object
 * literals by giving each the others' keys as optional `undefined` -- a
 * serializer that returns `{ data, width, height, type }` or `{}`, and the
 * `{}` arm becomes `{ data?: undefined, ... }` -- so both arms spell the same
 * key set and width cannot tell them apart. A plain record with no index
 * signature holds exactly its own fields; an arm demanding a key it lacks is
 * a view of data the value never carried.
 */
const heldRequiredKeysHome = <Home extends { readonly index: number }>(
  layouts: RecordLayoutPolicy,
  source: Representation,
  target: TaggedUnion,
  homes: readonly Home[]
): Home | undefined => {
  if (homes.length < 2 || source.kind !== 'record') return undefined
  const held = new Set(source.fields.filter((field) => field.required).map((field) => field.key))
  const satisfied = homes.filter((home) => {
    const arm = target.arms[home.index]?.value
    const fields =
      arm?.kind === 'record' ? arm.fields : arm?.kind === 'native-record-ref' && arm.native === null ? layouts.forShape(arm.shapeId) : null
    return fields !== null && fields !== undefined && fields.every((field) => !field.required || held.has(field.key))
  })
  return satisfied.length === 1 ? satisfied[0] : undefined
}

const widestHome = <Home extends { readonly index: number }>(
  layouts: RecordLayoutPolicy,
  target: TaggedUnion,
  homes: readonly Home[]
): Home | undefined => {
  if (homes.length < 2) return undefined
  const keysOf = (index: number): ReadonlySet<string> | null => {
    const arm = target.arms[index]?.value
    const fields =
      arm?.kind === 'record' ? arm.fields : arm?.kind === 'native-record-ref' && arm.native === null ? layouts.forShape(arm.shapeId) : null
    return fields === null || fields === undefined ? null : new Set(fields.map((field) => field.key))
  }
  const keyed = homes.map((home) => ({ home, keys: keysOf(home.index) }))
  if (keyed.some((entry) => entry.keys === null)) return undefined
  const widest = keyed.filter((entry) => keyed.every((other) => [...other.keys!].every((key) => entry.keys!.has(key))))
  return widest.length === 1 ? widest[0]!.home : undefined
}

/**
 * A held field viewed as the target's field shape, one record level down.
 *
 * Only a DATA record is viewed here. A field that holds a class instance
 * keeps its identity, and a snapshot of it is not the object: a field holding
 * an `AudioParam` whose `value` setter drives the audio graph, viewed as a
 * `ParamLike` copy, would swallow every write
 * (`class-arm-without-view-into-interface-slot-refused.ts` states the
 * refusal that case keeps).
 *
 * A pair already under construction answers `null`: a record that reaches
 * itself through its fields would
 * otherwise recurse without end.
 */
const holdsClassInstance = (representation: Representation): boolean =>
  representation.kind === 'class-ref' ||
  (representation.kind === 'optional' && holdsClassInstance(representation.payload)) ||
  (representation.kind === 'tagged-union' && representation.arms.some((arm) => holdsClassInstance(arm.value)))

const nestedViewsInProgress = new Set<string>()
const nestedFieldViewPlan = (
  layouts: RecordLayoutPolicy,
  held: Representation,
  target: Representation,
  convertible: PairConvertible
): RecordViewPlan | null => {
  const inner = target.kind === 'optional' ? target.payload : target
  // A sum field is a record target too when one of its arms is: a
  // `preference` option typed `Preference | PreferenceMode | { mode?, tags?,
  // ... }`, where the option table stores a fresh
  // `{ ...options.preference, ...value }` there.
  // `structuralRecordViewPlan` enters the one arm the record can become, and
  // refuses a tie, exactly as it does for a top-level sum target.
  const reachesRecord =
    (isRecordViewTarget(inner) && laysOutItself(inner)) ||
    (inner.kind === 'tagged-union' && inner.arms.some((arm) => isRecordViewTarget(arm.value) && laysOutItself(arm.value)))
  if (!reachesRecord || holdsClassInstance(held)) return null
  const key = `${representationKey(held)}->${representationKey(target)}`
  if (nestedViewsInProgress.has(key)) return null
  nestedViewsInProgress.add(key)
  try {
    return structuralRecordViewPlan(layouts, held, target, convertible)
  } finally {
    nestedViewsInProgress.delete(key)
  }
}

/**
 * Every arm of `source` reaching the one record-shaped `target` (or the
 * payload of an optional one), in the source's own arm order.
 *
 * Answered only when some arm reaches the target through a VIEW: a sum whose
 * arms are all exact or chain-convertible is the printer chain's own dispatch
 * (`emit-narrowing.ts`'s `taggedUnionArmText`), and repeating that answer
 * here would move every such program for nothing. An arm with no way to the
 * target refuses the whole plan: a dispatch that skipped an arm would be the
 * unchecked selection this plan exists to replace.
 */
const dispatchUnionPlan = (
  layouts: RecordLayoutPolicy,
  source: TaggedUnion,
  target: RecordViewTarget | Extract<Representation, { kind: 'optional' }>,
  convertible: PairConvertible,
  members?: FamilyMemberKeys
): RecordViewPlan | null => {
  const payload = target.kind === 'optional' ? target.payload : target
  if (!isRecordViewTarget(payload) || !laysOutItself(payload)) return null
  const key = representationKey(payload)
  const arms: DispatchArmPlan[] = []
  let viewed = false
  for (const arm of source.arms) {
    if (representationKey(arm.value) === key) {
      arms.push({ via: 'exact' })
      continue
    }
    if (target.kind === 'optional' && arm.value.kind === target.absence) {
      arms.push({ via: 'absent' })
      continue
    }
    if (convertible(arm.value, payload, 'sum-home')) {
      arms.push({ via: 'convert' })
      continue
    }
    const view = structuralRecordViewPlan(layouts, arm.value, payload, convertible, members)
    if (view === null) return null
    viewed = true
    arms.push({ via: view })
  }
  // A non-exact arm that converts is still a live value, even when another
  // arm already has the target's carrier. Selecting that exact arm would
  // discard the converted record. Every arm above has its own accepted
  // transport, so dispatch through those transports rather than selecting.
  const convertsAnArm = arms.some((arm) => arm.via === 'convert')
  return viewed || convertsAnArm ? { kind: 'dispatch', source, target, arms } : null
}

const recastUnionPlan = (
  layouts: RecordLayoutPolicy,
  source: TaggedUnion,
  target: TaggedUnion,
  convertible: PairConvertible,
  members?: FamilyMemberKeys
): RecordViewPlan | null => {
  const arms: RecastArmPlan[] = []
  for (const arm of source.arms) {
    const key = representationKey(arm.value)
    const exact = target.arms.findIndex((candidate) => representationKey(candidate.value) === key)
    if (exact >= 0) {
      arms.push({ index: exact, via: 'exact' })
      continue
    }
    // A nested union arm holds values of several target arms at once, so only
    // a target arm that is itself a sum can be its single home. Viewing it into
    // a record arm turned every inner arm into that record: `{ kind, bottom? }`
    // (`void`) is reachable from any record with a `kind`, and a `class-ref`
    // came out as a view on the `void` arm.
    const nested = arm.value.kind === 'tagged-union' || arm.value.kind === 'optional'
    let home: RecastArmPlan | null = null
    const viewHomes: RecastArmPlan[] = []
    for (const [index, candidate] of target.arms.entries()) {
      if (nested && candidate.value.kind !== 'tagged-union' && candidate.value.kind !== 'optional') continue
      if (literalDisagrees(arm, candidate)) continue
      if (convertible(arm.value, candidate.value, 'sum-home')) {
        home = { index, via: 'convert' }
        break
      }
      const viewed = structuralRecordViewPlan(layouts, arm.value, candidate.value, convertible, members)
      if (viewed !== null) viewHomes.push({ index, via: viewed })
    }
    // A field subset views into every arm whose fields it covers, and only the
    // run-time discriminator says which one holds. One plan home cannot carry
    // that dispatch, so an ambiguous arm refuses the plan and the printer's
    // `recastedUnionText` decides it per value (`literalDiscriminatorChoice`).
    if (home === null && viewHomes.length === 1) home = viewHomes[0]!
    if (home === null) return null
    arms.push(home)
  }
  return { kind: 'recast-union', source, target, arms }
}

const literalDisagrees = (from: TaggedUnion['arms'][number], into: TaggedUnion['arms'][number]): boolean => {
  const own = from.runtimeDiscriminator
  const theirs = into.runtimeDiscriminator
  return (
    own.kind === 'record-literal' &&
    theirs.kind === 'record-literal' &&
    own.key === theirs.key &&
    (own.primitive !== theirs.primitive || own.text !== theirs.text)
  )
}
