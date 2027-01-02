import type { DeclarationId } from '../identity/ids.js'
import type { Representation, TypedArrayElementDomain } from '../representation/model.js'
import { isOpenDocument, representationKey } from '../representation/model.js'
import { runtimeClassLayoutsOf, type ClassLayout } from './classes.js'
import { extendsClass } from './dispatch.js'

/** Authenticated constructor protocols map to native payload identities here. */
export const typedArrayConstructorDomains: ReadonlyMap<string, TypedArrayElementDomain> = new Map([
  ['Int8ArrayConstructor', 'int8'],
  ['Uint8ArrayConstructor', 'uint8'],
  ['Uint8ClampedArrayConstructor', 'uint8-clamped'],
  ['Int16ArrayConstructor', 'int16'],
  ['Uint16ArrayConstructor', 'uint16'],
  ['Int32ArrayConstructor', 'int32'],
  ['Uint32ArrayConstructor', 'uint32'],
  ['Float32ArrayConstructor', 'float32'],
  ['Float64ArrayConstructor', 'float64']
])

/** The `typeof` names of right-hand sides that are not Objects. */
export type NonObjectInstanceTarget = 'undefined' | 'null' | 'boolean' | 'number' | 'bigint' | 'string' | 'symbol'

/** Projection owns native and program-class membership; the target only spells these tests. */
export type ClassInstanceTest =
  | { readonly kind: 'constant'; readonly value: boolean }
  /**
   * ECMA-262 13.10.2 InstanceofOperator step 1: a right-hand side that is not
   * an Object throws a TypeError before anything about the left operand is
   * read. Not `false`: a guard that makes the test dead is control flow's
   * fact, and this recipe is the operator's own answer where it does run.
   */
  | { readonly kind: 'throws-non-object'; readonly target: NonObjectInstanceTarget }
  | { readonly kind: 'present' }
  | { readonly kind: 'boxed-typed-array'; readonly domain: TypedArrayElementDomain }
  /**
   * An open `any` Document is a typed array exactly when the object it views
   * is one (`gea::dictionary::aliasOf`); one holding its own entries is not.
   */
  | { readonly kind: 'viewed-typed-array'; readonly domain: TypedArrayElementDomain }
  | { readonly kind: 'class-family'; readonly members: readonly DeclarationId[]; readonly boxed: boolean }
  | {
      readonly kind: 'constructor-dispatch'
      readonly arms: readonly { readonly declaration: DeclarationId; readonly test: ClassInstanceTest }[]
    }
  /**
   * A shared structural view tested through the class instance it was built
   * from, which the view remembers boxed (`gea::record::viewOrigin`). A view
   * built from anything but a class instance remembers nothing and is not an
   * instance.
   */
  | { readonly kind: 'view-origin'; readonly members: readonly DeclarationId[] }
  | { readonly kind: 'optional'; readonly payload: ClassInstanceTest }
  | { readonly kind: 'union'; readonly arms: readonly { readonly index: number; readonly test: ClassInstanceTest }[] }

export interface ClassInstanceTestRecipe {
  readonly test: ClassInstanceTest
  readonly nativeFieldProtocol?: 'unused'
}

/**
 * What the program knows about class prototype OBJECTS reaching a left
 * operand. A class's prototype object is native storage of that class's own
 * layout (`gea_native_class_prototype.h`) without being its instance: its
 * [[Prototype]] is its base's prototype, so `D.prototype instanceof m` holds
 * exactly when D strictly extends m (ECMA-262 7.3.22 OrdinaryHasInstance).
 */
export interface ClassPrototypeFacts {
  /** Literal origins survive a type assertion to any on either operand. */
  readonly leftLiteral?: boolean
  readonly rightLiteral?: NonObjectInstanceTarget
  readonly ordinaryLiteral?: boolean
  /** The class whose prototype object this left operand is, when its producer says so. */
  readonly prototypeOf: DeclarationId | null
  /** Every class whose native prototype object the program can materialize. */
  readonly materialized: ReadonlySet<DeclarationId>
  /**
   * Every class whose instances the program converts into a structural view
   * (`classViewCarrierKinds`). A view is a different allocation that no
   * longer carries its class, so an `instanceof` over a view carrier can
   * answer `false` only when no class of the tested family is ever viewed.
   */
  readonly viewed?: ReadonlySet<DeclarationId>
  /**
   * `viewed`, per view carrier: the classes whose views each carrier (by
   * `representationKey`) can hold (`ir/call-dispatch.ts`'s `viewHoldersOf`).
   * Absent where no census ran; then `viewed` alone answers.
   */
  readonly viewHolders?: ReadonlyMap<string, ReadonlySet<DeclarationId>>
  /**
   * Every data-only class whose layout an object literal is allocated with
   * (`lower-allocation.ts`). Such an object travels as the class's own
   * `class-ref` without being its instance, exactly as a prototype object does.
   */
  readonly plainObjects?: ReadonlySet<DeclarationId>
}

/** The object carriers a class instance can be converted into while losing its class (`targets/cpp/conversions.ts`'s record view). */
export const classViewCarrierKinds: ReadonlySet<Representation['kind']> = new Set([
  'record',
  'record-with-index',
  'native-record-ref',
  'dictionary'
])

export const noClassPrototypes: ClassPrototypeFacts = { prototypeOf: null, materialized: new Set(), viewed: new Set() }

/** A carrier that can hold only a primitive, never an Object. */
const nonObjectTargetOf = (right: Representation): NonObjectInstanceTarget | null => {
  switch (right.kind) {
    case 'undefined':
    case 'null':
    case 'string':
    case 'symbol':
      return right.kind
    case 'scalar':
      return right.domain === 'boolean' || right.domain === 'bigint' ? right.domain : 'number'
    default:
      return null
  }
}

/** The key of the native carrier a class's chain derives from in place, or null. */
const nativeBaseKeyOf = (classes: ReadonlyMap<DeclarationId, ClassLayout>, declaration: DeclarationId): string | null => {
  const seen = new Set<DeclarationId>()
  for (let layout = classes.get(declaration); layout !== undefined && !seen.has(layout.declaration);) {
    if (layout.nativeBase !== null) return representationKey(layout.nativeBase.instance)
    seen.add(layout.declaration)
    layout = layout.base === null ? undefined : classes.get(layout.base)
  }
  return null
}

export const classInstanceTestOf = (
  left: Representation,
  right: Representation,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  prototypes: ClassPrototypeFacts
): ClassInstanceTestRecipe | undefined => {
  // The throw precedes every read of the left operand, whatever it carries.
  const nonObject = prototypes.rightLiteral ?? nonObjectTargetOf(right)
  if (nonObject !== null) return { test: { kind: 'throws-non-object', target: nonObject }, nativeFieldProtocol: 'unused' }
  if (right.kind === 'native-handle') {
    if (right.protocol === 'ObjectConstructor') {
      if (prototypes.leftLiteral || nonObjectTargetOf(left) !== null)
        return { test: { kind: 'constant', value: false }, nativeFieldProtocol: 'unused' }
      if (prototypes.ordinaryLiteral || left.kind === 'function-value-dispatch' || left.kind === 'array-object')
        return { test: { kind: 'constant', value: true }, nativeFieldProtocol: 'unused' }
    }
    const domain = typedArrayConstructorDomains.get(right.protocol)
    if (domain !== undefined) return typedArrayInstanceTestOf(left, domain)
  }
  if (right.kind === 'constructor-value-dispatch') {
    const instance = right.abi.result
    if (instance.kind !== 'class-ref') return undefined
    const candidates = new Set<DeclarationId>()
    const collect = (value: Representation): boolean => {
      if (value.kind === 'optional') return collect(value.payload)
      if (value.kind === 'tagged-union') return value.arms.every((arm) => collect(arm.value))
      // An Array arm (T | T[]) cannot be an instance of a program class
      // without a native base. Its discriminant selects the false branch.
      if (value.kind === 'array-object' && !instance.nativeBase) return true
      if (value.kind === 'class-ref') candidates.add(value.declaration)
      else if (nonObjectTargetOf(value) === null) return false
      return true
    }
    if (!collect(left)) return undefined
    // The result type alone cannot distinguish sibling constructors. Select
    // by the evaluated constructor and reuse each class's prototype census.
    const arms: { declaration: DeclarationId; test: ClassInstanceTest }[] = []
    for (const layout of runtimeClassLayoutsOf(classes)) {
      const declaration = layout.declaration
      if (layout.construct === null) continue
      if (
        ![...candidates].some(
          (candidate) =>
            declaration === candidate || extendsClass(classes, declaration, candidate) || extendsClass(classes, candidate, declaration)
        )
      )
        continue
      const family: Representation = { kind: 'constructor-family', members: [declaration], abi: layout.construct }
      const recipe = classInstanceTestOf(left, family, classes, prototypes)
      if (!recipe) return undefined
      arms.push({ declaration, test: recipe.test })
    }
    if (!arms.length) return undefined
    return { test: { kind: 'constructor-dispatch', arms } }
  }
  if (right.kind !== 'constructor-family') return undefined
  const belongs = (declaration: DeclarationId, members: readonly DeclarationId[]): boolean =>
    members.some((member) => declaration === member || extendsClass(classes, declaration, member))
  const extension = [...classes.keys()].filter((declaration) => belongs(declaration, right.members))
  const strictlyBelow = (declaration: DeclarationId): boolean => right.members.some((member) => extendsClass(classes, declaration, member))
  if (prototypes.prototypeOf !== null)
    return { test: { kind: 'constant', value: strictlyBelow(prototypes.prototypeOf) }, nativeFieldProtocol: 'unused' }
  // A layout test answers `belongs` for D's prototype object and the language
  // answers `strictlyBelow`: they disagree exactly for the prototype of a
  // member that extends no other member.
  const misanswered = [
    ...[...prototypes.materialized].filter((declaration) => right.members.includes(declaration) && !strictlyBelow(declaration)),
    // A plain object is never an instance of anything, whatever the family.
    ...(prototypes.plainObjects == null ? [] : [...prototypes.plainObjects])
  ]
  const mayHoldMisanswered = (declaration: DeclarationId): boolean =>
    misanswered.some((prototype) => prototype === declaration || extendsClass(classes, prototype, declaration))
  // A view carrier holds a family member only if some instance of it exists
  // and was converted into a view -- through its own class-ref or through an
  // ancestor's, which may hold it. A prototype object may be viewed as well.
  const mayBeViewed = (carrier: Representation): boolean => {
    const viewed =
      prototypes.viewHolders === undefined ? prototypes.viewed : (prototypes.viewHolders.get(representationKey(carrier)) ?? new Set())
    if (viewed === undefined) return true
    // A materialized prototype travels as its class's own class-ref, so a
    // view of it is a view the census already counted for that class.
    return extension.some(
      (member) =>
        (prototypes.materialized.has(member) || !classes.get(member)?.uninstantiable) &&
        (viewed.has(member) || [...viewed].some((holder) => extendsClass(classes, member, holder)))
    )
  }
  let refused = false
  const plan = (value: Representation): ClassInstanceTest => {
    if (value.kind === 'class-ref') {
      if (belongs(value.declaration, right.members)) {
        if (!mayHoldMisanswered(value.declaration))
          return value.ownership === 'shared-refcount' ? { kind: 'present' } : { kind: 'constant', value: true }
        // `instanceOfClassFamilyRef` tells a prototype object from an instance
        // by its method state and walks the prototype's own chain, over the
        // whole family: the prototype's ancestors may be members themselves.
        if (value.ownership === 'shared-refcount') return { kind: 'class-family', members: extension, boxed: false }
        refused = true
        return { kind: 'constant', value: false }
      }
      // No ancestor of a class outside the family is in it, so the runtime
      // chain walk over these descendants answers prototypes exactly too.
      const members = extension.filter((candidate) => belongs(candidate, [value.declaration]))
      return members.length === 0 ? { kind: 'constant', value: false } : { kind: 'class-family', members, boxed: false }
    }
    if (value.kind === 'dynamic') {
      // `instanceOfClassFamily` re-reads a boxed member at its own class and
      // tells its prototype object from an instance, as the handle test does.
      return { kind: 'class-family', members: extension, boxed: true }
    }
    if (value.kind === 'optional') return { kind: 'optional', payload: plan(value.payload) }
    // The intrinsic Error carrier may hold an instance of a class extending
    // Error: that struct derives from the native one in place, so the handle's
    // block header names the allocated class and the layout test reads it.
    if (value.kind === 'native-record-ref' && value.native !== null && value.ownership === 'shared-refcount') {
      const key = representationKey(value)
      const members = extension.filter((member) => nativeBaseKeyOf(classes, member) === key)
      if (members.length > 0) return { kind: 'class-family', members, boxed: false }
    }
    // A view of a family member would answer `false` for a `true` value. An
    // unknown view census proves nothing, so it refuses too.
    if (classViewCarrierKinds.has(value.kind) && mayBeViewed(value)) {
      // Only a shared view has an identity to remember its origin under; the
      // origin is tested as a box, which tells a prototype object apart. An
      // open `any` document is the one dictionary that can view an instance
      // (`gea::dictionary::aliasOf`), and its origin is the object it views.
      const shared = isOpenDocument(value) || ('ownership' in value && value.ownership === 'shared-refcount' && value.kind !== 'dictionary')
      if (!shared) {
        refused = true
        return { kind: 'constant', value: false }
      }
      return { kind: 'view-origin', members: extension }
    }
    if (value.kind === 'tagged-union') {
      const arms = value.arms.flatMap((arm, index) => {
        if (
          arm.value.kind === 'class-ref' ||
          arm.value.kind === 'optional' ||
          arm.value.kind === 'tagged-union' ||
          arm.value.kind === 'dynamic'
        )
          return [{ index, test: plan(arm.value) }]
        if (classViewCarrierKinds.has(arm.value.kind)) {
          const test = plan(arm.value)
          return test.kind === 'view-origin' ? [{ index, test }] : []
        }
        return []
      })
      return { kind: 'union', arms }
    }
    return { kind: 'constant', value: false }
  }
  const test = plan(left)
  if (refused) return undefined
  // Every recipe reads a block header or the remembered origin of a view
  // (`instanceOfClassFamily`, `gea::record::viewOrigin`), never a field: an
  // instance reaches a boxed or viewed operand only through a conversion that
  // publishes it where it happens. Withholding the claim for those operands
  // published the tested family, through the right-hand constructor, to full
  // reflection (`value instanceof Concern`).
  return { test, nativeFieldProtocol: 'unused' }
}

/** Nested sums retain their discriminant path; an enclosing sum is not an incompatible leaf. */
const typedArrayInstanceTestOf = (left: Representation, domain: TypedArrayElementDomain): ClassInstanceTestRecipe => {
  let native = true
  const plan = (value: Representation): ClassInstanceTest => {
    if (value.kind === 'typed-array') return value.element === domain ? { kind: 'present' } : { kind: 'constant', value: false }
    if (isOpenDocument(value)) return { kind: 'viewed-typed-array', domain }
    if (value.kind === 'dynamic') {
      native = false
      return { kind: 'boxed-typed-array', domain }
    }
    if (value.kind === 'optional') return { kind: 'optional', payload: plan(value.payload) }
    if (value.kind === 'tagged-union') {
      const arms = value.arms.flatMap((arm, index) => {
        const test = plan(arm.value)
        return test.kind === 'constant' && !test.value ? [] : [{ index, test }]
      })
      return { kind: 'union', arms }
    }
    return { kind: 'constant', value: false }
  }
  const test = plan(left)
  return { test, ...(native ? { nativeFieldProtocol: 'unused' as const } : {}) }
}
