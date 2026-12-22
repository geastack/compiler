import type { DeclarationId, FunctionId } from '../identity/ids.js'
import type { ClassAccessor, ClassField, ClassLayout, ClassMethod } from './classes.js'
import type { ConversionCensus } from '../conversion/nodes.js'
import type { CallableAbi, Representation } from '../representation/model.js'
import { absenceCarrier, abiKey, representationKey } from '../representation/model.js'
import { classMemberOf } from './fields.js'

/** Exact allocation identities and the method each prototype lookup selects.
 * Selection happens when the property is read, before a later call supplies
 * its receiver. A virtual call adapter would select at the wrong time.
 */
/** What a run-time lookup finds: an `abstract` declaration installs nothing, so it continues to the base. */
const runtimeClassMemberOf = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  allocation: DeclarationId,
  key: string
): ReturnType<typeof classMemberOf> => {
  const walked = new Set<DeclarationId>()
  let site = classMemberOf(classes, allocation, key)
  while (site?.kind === 'method' && site.method.abstract === true && !walked.has(site.owner)) {
    walked.add(site.owner)
    const base = classes.get(site.owner)?.base ?? null
    site = base === null ? null : classMemberOf(classes, base, key)
  }
  return site
}

export const classPrototypeMethodValueArmsOf = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  receiver: DeclarationId,
  key: string
):
  | readonly {
      readonly allocation: DeclarationId
      readonly method: (ClassMethod & { readonly callable: FunctionId }) | null
      /** The class that declares `method`; `null` exactly when `method` is. */
      readonly owner: DeclarationId | null
    }[]
  | null => {
  const arms: { allocation: DeclarationId; method: (ClassMethod & { callable: FunctionId }) | null; owner: DeclarationId | null }[] = []
  for (const [allocation, layout] of classes) {
    if (allocation !== receiver && !extendsClass(classes, allocation, receiver)) continue
    if (layout.uninstantiable === true || layout.allocationAbsent === true) continue
    if (layout.nativeBase !== null) return null
    const site = runtimeClassMemberOf(classes, allocation, key)
    // Absence belongs to the language's undefined result. An accessor is an
    // invocation, not a method value, and must keep its separate proof path.
    if (site === null) arms.push({ allocation, method: null, owner: null })
    else if (site.kind === 'method' && site.method.callable !== null)
      arms.push({ allocation, method: { ...site.method, callable: site.method.callable }, owner: site.owner })
    else return null
  }
  return arms.length === 0 ? null : arms
}

/**
 * The first class at or below `receiver` whose own field shadows the method
 * `receiver` finds under `key`, or `null`. A method VALUE read selects a
 * prototype implementation by allocation, and such an instance answers with
 * whatever its field holds, so `classPrototypeMethodValueArmsOf` has no arm
 * for it; the read is refused by this name.
 */
/**
 * The class whose own field `key` resolves to on `declaration`, when that
 * field shadows a method or accessor it inherits -- a family's field
 * implementor (`VirtualMethodFamily.fieldImplementors`) -- or `null`.
 *
 * Until the field's initializer runs the instance has no such property, and a
 * read finds the inherited member: a base constructor, or an earlier
 * initializer, reaching the key through a receiver typed as the subclass. The
 * slot is empty then, so such a read goes through the family's member, which
 * answers with the inherited implementation until the field is defined.
 */
export const classFieldImplementorAt = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  declaration: DeclarationId,
  key: string
): DeclarationId | null => {
  const site = classMemberOf(classes, declaration, key)
  if (site?.kind !== 'field') return null
  const owner = classes.get(site.owner)
  if (!owner?.fields.some((field) => field.key === key && definesOwnProperty(field))) return null
  const inherited = owner.base === null ? null : classMemberOf(classes, owner.base, key)
  return inherited?.kind === 'method' || inherited?.kind === 'accessor' ? site.owner : null
}

export const classMethodFieldShadowerOf = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  receiver: DeclarationId,
  key: string
): DeclarationId | null => {
  // Asked at every call on an optional receiver: a key no class declares as a
  // field cannot be one at any allocation, and skips the walk of every class.
  if (!declarerIndexOf(classes).anyFieldKeys.has(key)) return null
  for (const [allocation, layout] of classes) {
    if (allocation !== receiver && !extendsClass(classes, allocation, receiver)) continue
    if (layout.uninstantiable === true || layout.allocationAbsent === true) continue
    if (runtimeClassMemberOf(classes, allocation, key)?.kind === 'field') return allocation
  }
  return null
}

/** The exact allocations below `receiver` whose lookup of `key` reaches a
 * descendant's accessor although `receiver` itself finds a data field: three's
 * `Material.clearcoat`, a field its `fromJSON` assigns, which
 * `MeshPhysicalMaterial` redeclares as a getter/setter pair. An instance of
 * such an allocation has no own data property under the key -- every base
 * write reaches the setter -- so a base-typed read must call the getter.
 * Empty when `receiver` does not find a field or nothing below redeclares it.
 */
export const classFieldAccessorArmsOf = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  receiver: DeclarationId,
  key: string
): readonly { readonly allocation: DeclarationId; readonly owner: DeclarationId; readonly accessor: ClassAccessor }[] => {
  if (classMemberOf(classes, receiver, key)?.kind !== 'field') return []
  const arms: { allocation: DeclarationId; owner: DeclarationId; accessor: ClassAccessor }[] = []
  for (const [allocation, layout] of classes) {
    if (!extendsClass(classes, allocation, receiver)) continue
    if (layout.uninstantiable === true || layout.allocationAbsent === true) continue
    const site = classMemberOf(classes, allocation, key)
    if (site?.kind === 'accessor') arms.push({ allocation, owner: site.owner, accessor: site.accessor })
  }
  return arms
}

/** The keys `declaration`'s own accessors redeclare over a data field its
 * bases find -- the reflected half of `classFieldAccessorArmsOf`, asked by
 * the class whose own-property hooks must stop answering from the base slot.
 */
export const classAccessorShadowedFieldKeysOf = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  declaration: DeclarationId
): readonly string[] => {
  const layout = classes.get(declaration)
  const base = layout?.base ?? null
  if (!layout || base === null) return []
  return layout.accessors.filter((accessor) => classMemberOf(classes, base, accessor.key)?.kind === 'field').map((accessor) => accessor.key)
}

/** All prototype keys reachable through this native family, including keys
 * introduced below the static receiver and inherited above it.
 */
export const classPrototypeMethodKeysOf = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  receiver: DeclarationId
): readonly string[] => {
  const keys = new Set<string>()
  const visited = new Set<DeclarationId>()
  for (const allocation of classes.keys()) {
    if (allocation !== receiver && !extendsClass(classes, allocation, receiver)) continue
    for (let current: DeclarationId | null = allocation; current !== null && !visited.has(current);) {
      visited.add(current)
      const layout = classes.get(current)
      if (!layout) break
      for (const method of layout.methods) keys.add(method.key)
      current = layout.base
    }
  }
  return [...keys]
}

/** A statically callable family still requires a method on every allocation. */
export const classMethodValueArmsOf = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  receiver: DeclarationId,
  key: string
):
  | readonly {
      readonly allocation: DeclarationId
      readonly method: ClassMethod & { readonly callable: FunctionId }
      /** The class that declares `method`, whose struct holds its method state. */
      readonly owner: DeclarationId
    }[]
  | null => {
  const arms = classPrototypeMethodValueArmsOf(classes, receiver, key)
  if (arms === null || arms.some((arm) => arm.method === null || arm.owner === null)) return null
  return arms.map((arm) => ({ allocation: arm.allocation, method: arm.method!, owner: arm.owner! }))
}

/** The method-bearing arms of a family whose every other allocation misses
 * `key` on an abstract declaration (`classAbstractMemberMissesAt`). Those
 * allocations read the empty callable, so only these arms publish a method
 * frame; any other absence keeps the family incomplete (`null`).
 */
export const classPresentMethodArmsOf = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  receiver: DeclarationId,
  key: string
): ReturnType<typeof classMethodValueArmsOf> => {
  const arms = classPrototypeMethodValueArmsOf(classes, receiver, key)
  if (arms === null) return null
  const present: { allocation: DeclarationId; method: ClassMethod & { readonly callable: FunctionId }; owner: DeclarationId }[] = []
  for (const arm of arms) {
    if (arm.method !== null && arm.owner !== null) present.push({ allocation: arm.allocation, method: arm.method, owner: arm.owner })
    else if (!classAbstractMemberMissesAt(classes, arm.allocation, key)) return null
  }
  return present.length === 0 ? null : present
}

/** A declared method frame does not supply an executable body. A bodyless
 * method read needs the existing complete allocation/prototype selection,
 * including a callable on every normal allocation. One unused override does
 * not provide a method for an instance of its base.
 */
export const classMethodFamilyHasNativeBody = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  receiver: DeclarationId,
  key: string
): boolean => {
  const site = classMemberOf(classes, receiver, key)
  if (site?.kind !== 'method' || site.method.callable !== null) return true
  // An instance of the abstract class itself (constructed by reflection) has
  // no such method: calling it is the TypeError the abstract root's dispatch
  // member raises, exactly as calling `undefined` does.
  const arms = classPrototypeMethodValueArmsOf(classes, receiver, key)
  return arms !== null && arms.every((arm) => arm.method !== null || classAbstractMemberMissesAt(classes, arm.allocation, key))
}

/** An allocation whose own class declares `key` abstract and inherits no
 * body for it: its lookup misses, so the read is `undefined` and a call of it
 * is JS's TypeError for calling `undefined` -- not an unproved family.
 */
export const classAbstractMemberMissesAt = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  allocation: DeclarationId,
  key: string
): boolean => {
  const declared = classMemberOf(classes, allocation, key)
  return declared?.kind === 'method' && declared.method.abstract === true && runtimeClassMemberOf(classes, allocation, key) === null
}

/** Whether some allocation a read of `key` on `receiver` may meet misses it on
 * an abstract declaration (`classAbstractMemberMissesAt`): the read is then
 * `undefined` there, which only a carrier with an empty callable can hold.
 */
export const classMethodReadMayMissAbstractly = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  receiver: DeclarationId,
  key: string
): boolean =>
  classPrototypeMethodValueArmsOf(classes, receiver, key)?.some(
    (arm) => arm.method === null && classAbstractMemberMissesAt(classes, arm.allocation, key)
  ) === true

/**
 * The class-hierarchy topology behind method dispatch: which key belongs to
 * which override family, and who redeclares what.
 *
 * Both questions are pure functions of `ClassLayout` -- no lowered IR, no
 * capture analysis, no render-time ABI comparison enters them -- so they
 * belong here rather than in the C++ target, and `targets/cpp/virtual-methods.
 * ts`/`targets/cpp/class-layout.ts` re-export them rather than defining their
 * own copies. `virtual-methods.ts` previously carried its own `extendsClass`,
 * byte-identical to `class-layout.ts`'s: two definitions of one graph walk is
 * the exact two-authorities shape a single import now forecloses.
 *
 * The DISPATCHABILITY verdict -- whether a family is actually dispatchable
 * (every override's ABI is compatible, and none of them captures an
 * environment a C++ member function has no formal to carry) -- lives here
 * too now, as `virtualDispatchVerdictOf` below. It used to live in
 * `targets/cpp/virtual-methods.ts`, decided from the LOWERED bodies' ABIs and
 * `targets/cpp/captures.ts`'s whole-unit capture index, both of which existed
 * only after every body in the unit had lowered (`translation-unit.ts`'s
 * `renderTranslationUnit`) -- a fact this module, which runs before any body
 * lowers, could not see. What moved it here is `ir/captures.ts`'s
 * `publishCaptureFacts`, sealed onto every body as `IrBody.facts` right after
 * `shakeProgram`, which is where `ir/captures.ts` fills the allocation op:
 * `IrBodyFacts.capturedDeclarations`/
 * `.capturedReceiver` name capture-freedom with no C++ in the answer, so a
 * caller can hand `virtualDispatchVerdictOf` a plain predicate over those
 * published facts instead of a render-time capture index. The one thing that
 * still cannot move is ABI-compatibility TEXT (the exact conversion an
 * implementor's parameter or receiver needs) -- that stays a C++ spelling in
 * `virtual-methods.ts`, which renders it having already been TOLD by this
 * verdict that every implementor converts; see that file's `virtualMethodAdapterOf`.
 */

/** Whether `candidate`'s base chain reaches `ancestor`. A class reached twice would be a class extending itself, which no well-formed program has, so the walk stops there rather than looping. */
export const extendsClass = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  candidate: DeclarationId,
  ancestor: DeclarationId
): boolean => {
  const walked = new Set<DeclarationId>()
  let current: DeclarationId | null = classes.get(candidate)?.base ?? null
  while (current !== null && !walked.has(current)) {
    if (current === ancestor) return true
    walked.add(current)
    current = classes.get(current)?.base ?? null
  }
  return false
}

/** Whether any class in `receiver`'s family can have an instance: the
 * allocation census (`allocationAbsent`) and the uninstantiable-class proof
 * both say no for every member, a read through the family's class-ref has no
 * normal execution. Certification and the emitter's trap for a bodyless
 * method read ask this one question so they cannot disagree.
 */
export const classFamilyMayAllocate = (classes: ReadonlyMap<DeclarationId, ClassLayout>, receiver: DeclarationId): boolean =>
  [...classes].some(
    ([allocation, layout]) =>
      (allocation === receiver || extendsClass(classes, allocation, receiver)) &&
      layout.uninstantiable !== true &&
      layout.allocationAbsent !== true
  )

/**
 * Every class BELOW `declaration` that redeclares `key`, nearest first.
 *
 * `classMemberOf` (`projection/fields.ts`) walks UP, which is the language's
 * lookup for a receiver whose class is known exactly. It is not the whole
 * answer for a CALL. A receiver annotated as a base can hold an instance of
 * anything derived from it, and the language dispatches on the object; so a
 * member found up the chain is only safe to bind directly when nothing below
 * redeclares it. An empty result is the proof that the family is closed at
 * this key -- the assumption every direct bind of a method or accessor body
 * already makes, now asked rather than assumed.
 *
 * The search is over the whole class map because inheritance is stated
 * upward: a layout names its base and never its derivations, so the derived
 * side exists only as the set of classes whose own chain leads here.
 */
// Which classes declare a member at all, by key, in the class map's own
// iteration order. Every dispatch decision of every emitted body asks about one
// key, and the answer is nearly always "a handful of classes declare it" -- but
// the walk above visited the whole class map (and scanned each layout's member
// lists) to find them. The size guard is the invalidation: a class map only
// ever grows while it is being built.
const declarersByKey = new WeakMap<
  ReadonlyMap<DeclarationId, ClassLayout>,
  {
    readonly size: number
    readonly byKey: Map<string, DeclarationId[]>
    readonly fieldsByKey: Map<string, DeclarationId[]>
    readonly anyFieldKeys: Set<string>
  }
>()

// A field that defines an own property at construction. A subclass-member
// overlay was never declared by the program, and a `declare` field only
// restates the key's type: under either, the inherited member keeps answering.
const definesOwnProperty = (field: ClassField): boolean => !field.syntheticSubclassMemberOverlay && field.ambient !== true

const declarerIndexOf = (classes: ReadonlyMap<DeclarationId, ClassLayout>) => {
  let held = declarersByKey.get(classes)
  if (!held || held.size !== classes.size) {
    const byKey = new Map<string, DeclarationId[]>()
    const fieldsByKey = new Map<string, DeclarationId[]>()
    const anyFieldKeys = new Set<string>()
    const add = (index: Map<string, DeclarationId[]>, member: string, candidate: DeclarationId): void => {
      const declarers = index.get(member)
      if (declarers) declarers.push(candidate)
      else index.set(member, [candidate])
    }
    for (const [candidate, layout] of classes) {
      const keys = new Set<string>()
      for (const entry of layout.accessors) keys.add(entry.key)
      for (const entry of layout.methods) keys.add(entry.key)
      for (const member of keys) add(byKey, member, candidate)
      const fieldKeys = new Set(layout.fields.filter(definesOwnProperty).map((field) => field.key))
      for (const member of fieldKeys) add(fieldsByKey, member, candidate)
      for (const field of layout.fields) anyFieldKeys.add(field.key)
    }
    held = { size: classes.size, byKey, fieldsByKey, anyFieldKeys }
    declarersByKey.set(classes, held)
  }
  return held
}

export const classFamilyOverridesOf = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  declaration: DeclarationId,
  key: string
): readonly DeclarationId[] => {
  const index = declarerIndexOf(classes)
  const overriding: DeclarationId[] = []
  for (const candidate of index.byKey.get(key) ?? []) {
    if (candidate === declaration) continue
    if (extendsClass(classes, candidate, declaration)) overriding.push(candidate)
  }
  // A derived class's own field is an own data property of each of its
  // instances, defined when its initializer runs, so it shadows a method or
  // accessor the receiver's class finds up the chain exactly as a redeclared
  // method would: binding the prototype member for a base-typed receiver ran
  // the base's method or getter for the derived instance. A field under a
  // receiver that itself finds a field is not this question
  // (`classFieldAccessorArmsOf` answers the accessor-below-a-field one).
  const fieldShadowers = index.fieldsByKey.get(key) ?? []
  if (fieldShadowers.length === 0) return overriding
  const found = classMemberOf(classes, declaration, key)?.kind
  if (found !== 'method' && found !== 'accessor') return overriding
  for (const candidate of fieldShadowers) {
    if (candidate === declaration || overriding.includes(candidate)) continue
    if (extendsClass(classes, candidate, declaration)) overriding.push(candidate)
  }
  return overriding
}

/**
 * The classes strictly below `declaration` whose own accessor under `key`
 * declares no setter. Such a redeclaration hides every inherited setter
 * (OrdinarySet finds the derived accessor first and stops there), so a write
 * through `declaration` that reaches one of those instances fails rather than
 * running an ancestor's setter.
 */
export const classAccessorSetterHiddenBelow = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  declaration: DeclarationId,
  key: string
): readonly DeclarationId[] =>
  classFamilyOverridesOf(classes, declaration, key)
    .filter((candidate) => classes.get(candidate)?.accessors.some((accessor) => accessor.key === key && accessor.setter === null))
    .sort()

/**
 * Which of a member's three dispatchable halves a family is.
 *
 * A key is a method OR an accessor, never both, so `call` never coexists with
 * the other two on one key -- but a getter and a setter are two bodies with
 * two conventions, and each needs its own slot.
 */
export type VirtualMemberRole = 'call' | 'get' | 'set'

/** One key, and every class in its family that implements it. */
export interface VirtualMethodFamily {
  readonly key: string
  /** Which half of the member this family dispatches. */
  readonly role: VirtualMemberRole
  /** The topmost class declaring the key: the struct that gets the `virtual` member. */
  readonly root: DeclarationId
  readonly implementors: readonly VirtualMethodImplementor[]
  /**
   * Whether the root's own declaration is BODYLESS -- `abstract check(value:
   * number): boolean`, or an overload signature with no implementation.
   *
   * The root is what gives the family its dispatch slot, and a slot is a
   * declaration, not a body: an abstract root states the convention every
   * override is checked against and supplies nothing to run. Dropping the
   * family for want of a root body is what sent `rules.map(r => r.describe())`
   * over `Rule[]` through a boxed dynamic property read, which then aborted at
   * runtime -- the program was statically dispatchable the whole time.
   */
  readonly abstractRoot: boolean
  /**
   * The receiverless convention of the generic-method COPY this family
   * dispatches, or absent for a method with one body per class. See
   * `virtualCopyFamiliesOf`.
   */
  readonly copy?: string
  /**
   * The classes that redeclare the key but carry no body at this copy's
   * convention. Such a copy has no member to dispatch a subclass instance to,
   * so the family is refused rather than run the base's body for it.
   */
  readonly copyAbsentFrom?: readonly DeclarationId[]
  /**
   * The derived classes whose own DATA FIELD implements an accessor family:
   * `abstract get clearTimeout(): boolean` on a base context class, answered
   * by a `clearTimeout: boolean` data field in each concrete subclass. The field is an own property
   * of every such instance and shadows the prototype accessor, so a read (or
   * write) through the root must reach it -- without an override here the
   * slot fell through to the abstract root's stub and aborted.
   */
  readonly fieldImplementors?: readonly VirtualFieldImplementor[]
  /**
   * For a `set` family: the derived classes that redeclare the accessor with
   * only a getter (`classAccessorSetterHiddenBelow`). Each answers the set
   * member itself, as the failed [[Set]] it is; inheriting the root's slot ran
   * the base setter on an instance whose own class hides it.
   */
  readonly setterHiddenIn?: readonly DeclarationId[]
}

export interface VirtualMethodImplementor {
  readonly declaration: DeclarationId
  readonly callable: FunctionId
}

export interface VirtualFieldImplementor {
  readonly declaration: DeclarationId
  readonly field: ClassField
}

/**
 * `{ ...family, implementors, copy, abstractRoot }`, field by field: a native
 * build has no spread of a record with optional members into a declared type.
 */
const copyFamilyOf = (
  family: VirtualMethodFamily,
  implementors: readonly VirtualMethodImplementor[],
  copy: string,
  abstractRoot: boolean
): VirtualMethodFamily => {
  const { key, role, root, copyAbsentFrom, fieldImplementors } = family
  if (copyAbsentFrom !== undefined && fieldImplementors !== undefined)
    return { key, role, root, implementors, abstractRoot, copy, copyAbsentFrom, fieldImplementors }
  if (copyAbsentFrom !== undefined) return { key, role, root, implementors, abstractRoot, copy, copyAbsentFrom }
  if (fieldImplementors !== undefined) return { key, role, root, implementors, abstractRoot, copy, fieldImplementors }
  return { key, role, root, implementors, abstractRoot, copy }
}

/** The topmost class along `declaration`'s chain that declares `key` as a method. */
const rootDeclaring = (classes: ReadonlyMap<DeclarationId, ClassLayout>, declaration: DeclarationId, key: string): DeclarationId => {
  const walked = new Set<DeclarationId>()
  let root = declaration
  let current: DeclarationId | null = declaration
  while (current !== null && !walked.has(current)) {
    walked.add(current)
    const layout = classes.get(current)
    if (!layout) return root
    // Accessors alongside methods: `get label()` overridden by `get label()`
    // is the identical family question, and asking only about methods rooted
    // every override at its own class, which is no family at all.
    if (layout.methods.some((method: ClassMethod) => method.key === key) || layout.accessors.some((entry) => entry.key === key))
      root = current
    current = layout.base
  }
  return root
}

/**
 * Every method key the program actually overrides, grouped by the class that
 * roots the family.
 *
 * A key declared only by unrelated classes is not a family: no receiver can be
 * typed as a common base that has it, so nothing dispatches. Only a key whose
 * ROOT declares it, and which something derived from that root redeclares,
 * needs a vtable slot.
 */
export const virtualMethodFamiliesOf = (classes: ReadonlyMap<DeclarationId, ClassLayout>): readonly VirtualMethodFamily[] => {
  const byRoot = new Map<
    string,
    { key: string; role: VirtualMemberRole; root: DeclarationId; rootDeclares: boolean; implementors: VirtualMethodImplementor[] }
  >()
  const record = (declaration: DeclarationId, key: string, role: VirtualMemberRole, callable: FunctionId | null): void => {
    const root = rootDeclaring(classes, declaration, key)
    const id = `${root} ${key} ${role}`
    const entry = byRoot.get(id) ?? { key, role, root, rootDeclares: false, implementors: [] }
    if (declaration === root) entry.rootDeclares = true
    if (callable !== null) entry.implementors.push({ declaration, callable })
    byRoot.set(id, entry)
  }
  for (const [declaration, layout] of classes) {
    for (const method of layout.methods) record(declaration, method.key, 'call', method.callable)
    for (const accessor of layout.accessors) {
      record(declaration, accessor.key, 'get', accessor.getter)
      record(declaration, accessor.key, 'set', accessor.setter)
    }
  }
  // A data field a class below an accessor's root declares under the same
  // key implements both halves of it for that class's instances, and under a
  // method's root it answers that class's calls of the key.
  // Only the classes declaring such a field under the key are candidates:
  // walking every class for every member entry made this pass quadratic in
  // the class count for a program with no fields at all.
  const declarers = declarerIndexOf(classes)
  const fieldImplementorsOf = (entry: { key: string; role: VirtualMemberRole; root: DeclarationId }): VirtualFieldImplementor[] => {
    const found: VirtualFieldImplementor[] = []
    for (const declaration of declarers.fieldsByKey.get(entry.key) ?? []) {
      if (declaration === entry.root || !extendsClass(classes, declaration, entry.root)) continue
      const field = classes.get(declaration)?.fields.find((candidate) => candidate.key === entry.key && definesOwnProperty(candidate))
      if (field !== undefined) found.push({ declaration, field })
    }
    return found.sort((left, right) => (left.declaration < right.declaration ? -1 : 1))
  }
  // A getter-only redeclaration matters only where some class in the family
  // has a setter body it would otherwise inherit.
  const setterHiddenInOf = (entry: { key: string; role: VirtualMemberRole; root: DeclarationId; implementors: readonly unknown[] }) =>
    entry.role === 'set' && entry.implementors.length > 0 ? classAccessorSetterHiddenBelow(classes, entry.root, entry.key) : []
  return (
    [...byRoot.values()]
      .map((entry) => ({ entry, fieldImplementors: fieldImplementorsOf(entry), setterHiddenIn: setterHiddenInOf(entry) }))
      .filter(
        ({ entry, fieldImplementors, setterHiddenIn }) =>
          fieldImplementors.length > 0 ||
          setterHiddenIn.length > 0 ||
          entry.implementors.some((implementor) => implementor.declaration !== entry.root)
      )
      .filter(({ entry }) => entry.rootDeclares)
      // Each family spelled whole, with and without each optional list: a
      // conditional spread has no native layout to land in `VirtualMethodFamily`.
      .map(({ entry, fieldImplementors, setterHiddenIn }): VirtualMethodFamily => {
        const abstractRoot = !entry.implementors.some((implementor) => implementor.declaration === entry.root)
        const implementors = [...entry.implementors].sort((left, right) => (left.declaration < right.declaration ? -1 : 1))
        const { key, role, root } = entry
        if (fieldImplementors.length > 0 && setterHiddenIn.length > 0)
          return { key, role, root, abstractRoot, implementors, fieldImplementors, setterHiddenIn }
        if (setterHiddenIn.length > 0) return { key, role, root, abstractRoot, implementors, setterHiddenIn }
        return fieldImplementors.length > 0
          ? { key, role, root, abstractRoot, implementors, fieldImplementors }
          : { key, role, root, abstractRoot, implementors }
      })
      .sort((left, right) => (`${left.root} ${left.key} ${left.role}` < `${right.root} ${right.key} ${right.role}` ? -1 : 1))
  )
}

/** The key a call site looks up: the class it resolved the member ON, plus the member. Moved here from `targets/cpp/virtual-methods.ts` (which still re-exports it) so `ir/call-dispatch.ts` can ask the identical question without importing a target module. */
export const virtualDispatchKey = (owner: DeclarationId, key: string, role: VirtualMemberRole = 'call'): string => `${owner} ${key} ${role}`

/** The convention that tells one copy of a generic method from another: its ABI without the receiver, which is each class's own. */
export const virtualCopyKeyOf = (abi: CallableAbi): string => abiKey({ ...abi, receiver: null })

/** The key a call site reading one COPY of a generic method looks up, beside `virtualDispatchKey`. */
export const virtualCopyDispatchKey = (owner: DeclarationId, key: string, copy: string): string => `${owner} ${key} call ${copy}`

/** A dispatch a member read resolves to, with the generic-method copy it names when it names one. */
export interface VirtualDispatchEntry<T> {
  readonly entry: T
  readonly copy?: string
}

/**
 * The dispatch a method read resolves to: the family of the whole key, else
 * the family of the ONE copy whose convention the read holds.
 *
 * A read's held convention is the checker's view of the call, which can widen
 * the result past the body's -- `doc.get('cursor', 'object')?.get(...)`
 * publishes the optional chain's `undefined` in it. So a copy is taken when its
 * parameters are the read's exactly and its result's arms are the read's, less
 * at most that `undefined`, and only when exactly one copy fits.
 */
export const virtualDispatchFor = <T>(
  dispatched: ReadonlyMap<string, T>,
  owner: DeclarationId,
  key: string,
  role: VirtualMemberRole,
  held: CallableAbi | null,
  abiOfEntry: (entry: T) => CallableAbi
): VirtualDispatchEntry<T> | undefined => {
  const whole = dispatched.get(virtualDispatchKey(owner, key, role))
  if (whole !== undefined) return { entry: whole }
  if (role !== 'call' || held === null) return undefined
  const exactCopy = virtualCopyKeyOf(held)
  const exact = dispatched.get(virtualCopyDispatchKey(owner, key, exactCopy))
  if (exact !== undefined) return { entry: exact, copy: exactCopy }
  const prefix = virtualCopyDispatchKey(owner, key, '')
  const fitting: VirtualDispatchEntry<T>[] = []
  for (const [dispatchKey, entry] of dispatched) {
    if (!dispatchKey.startsWith(prefix)) continue
    if (conventionFits(abiOfEntry(entry), held)) fitting.push({ entry, copy: dispatchKey.slice(prefix.length) })
  }
  return fitting.length === 1 ? fitting[0] : undefined
}

/**
 * The one copy among a class's same-key methods whose convention a read holds
 * -- the rule `virtualDispatchFor` applies to dispatch members, applied to the
 * bodies themselves: an exact receiverless match, else the one copy whose
 * parameters agree and whose result's values the read's result admits.
 * `null` when no copy, or more than one, fits.
 */
export const methodCopyHeldBy = <M extends { readonly callable: FunctionId | null }>(
  copies: readonly M[],
  held: CallableAbi,
  abiOf: (callable: FunctionId) => CallableAbi | null
): M | null => {
  const wanted = virtualCopyKeyOf(held)
  const conventions = copies.map((copy) => ({ copy, abi: copy.callable === null ? null : abiOf(copy.callable) }))
  const exact = conventions.find(({ abi }) => abi !== null && virtualCopyKeyOf(abi) === wanted)
  if (exact !== undefined) return exact.copy
  const fitting = conventions.filter(({ abi }) => abi !== null && conventionFits(abi, held))
  return fitting.length === 1 ? fitting[0]!.copy : null
}

const conventionFits = (body: CallableAbi, held: CallableAbi): boolean =>
  body.restFrom === held.restFrom &&
  body.argumentsFrame === held.argumentsFrame &&
  body.parameters.length === held.parameters.length &&
  body.parameters.every((parameter, index) => representationKey(parameter.value) === representationKey(held.parameters[index]!.value)) &&
  resultArmsFit(body.result, held.result)

/** The values a result carrier can hold, as the carriers of its arms. */
const resultArmsOf = (value: Representation): readonly Representation[] =>
  value.kind === 'tagged-union'
    ? value.arms.flatMap((arm) => resultArmsOf(arm.value))
    : value.kind === 'optional'
      ? [...resultArmsOf(value.payload), absenceCarrier(value.absence)]
      : [value]

// The read may add only the optional chain's `undefined`: any other extra arm
// could be a different copy's result, and a copy the verdict refused is not in
// the table to lose a tie against.
const resultArmsFit = (body: Representation, held: Representation): boolean => {
  const bodyArms = new Set(resultArmsOf(body).map(representationKey))
  const heldArms = new Set(resultArmsOf(held).map(representationKey))
  const undefinedArm = representationKey({ kind: 'undefined' })
  return [...bodyArms].every((arm) => heldArms.has(arm)) && [...heldArms].every((arm) => bodyArms.has(arm) || arm === undefinedArm)
}

/**
 * A generic method's family split into one family per copy.
 *
 * `specialization.ts` compiles `get<const T>(name, as: T): JSTypeOf[T]` once
 * per instantiation, and every class in the family publishes its copies under
 * the one key -- a document class's `get<T>` overridden by a subclass's
 * `get<T>`, read at `'object'` and at `'timestamp'`. Treated as
 * one family, the `timestamp` copy's `Timestamp | null` result had to convert
 * into the `object` copy's slot, and the whole key was refused. Each copy is
 * its own overridable member: the base's `T = 'object'` body is overridden by
 * the subclass's `T = 'object'` body and by nothing else. So the copies are
 * partitioned by their receiverless convention, and each partition is a
 * family of its own with its own member; a class with two copies of one
 * convention (two instantiations the types erase to the same ABI) contributes
 * its first, as both run the same JavaScript.
 *
 * A family with at most one implementor per class is returned unchanged.
 */
const virtualCopyFamiliesOf = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  family: VirtualMethodFamily,
  abiOf: (callable: FunctionId) => CallableAbi | null
): readonly VirtualMethodFamily[] => {
  if (family.role !== 'call') return [family]
  const lineage = classCopyFamiliesOf(classes, family, abiOf)
  if (lineage !== null) return lineage
  const declarations = new Set(family.implementors.map((implementor) => implementor.declaration))
  if (declarations.size === family.implementors.length) return [family]
  const partitions = new Map<string, VirtualMethodImplementor[]>()
  for (const implementor of family.implementors) {
    const abi = abiOf(implementor.callable)
    // A copy with no convention cannot be told apart; keeping the family whole
    // lets the ordinary verdict name it.
    if (abi === null) return [family]
    const copy = virtualCopyKeyOf(abi)
    const members = partitions.get(copy) ?? []
    if (!members.some((member) => member.declaration === implementor.declaration)) members.push(implementor)
    partitions.set(copy, members)
  }
  return [...partitions]
    .sort(([left], [right]) => (left < right ? -1 : 1))
    .map(([copy, implementors]) => {
      const present = new Set(implementors.map((implementor) => implementor.declaration))
      const absent = [...declarations].filter((declaration) => !present.has(declaration)).sort()
      return { ...family, implementors, copy, ...(absent.length > 0 ? { copyAbsentFrom: absent } : {}) }
    })
}

/**
 * A family rooted at a GENERIC class split into one family per copy of the
 * root's method that some implementor overrides, by heritage rather than by
 * convention -- or `null` when the root is not a generic's copies, or some
 * implementor's lineage cannot be followed, and `virtualCopyFamiliesOf`
 * partitions by convention as before.
 *
 * `Operation<TResult>.handleOk` is one body per class copy, and `Count extends
 * Command<number>` overrides the `number` copy only: it states `(reply) =>
 * number`, and a `CursorCommand` under `Command<Document>` states
 * `(reply) => CursorReply` for the `Document` copy. Taken as one family, every
 * override had to convert into ONE root convention -- a number into a document
 * -- and the whole key was refused. An override's convention need not
 * equal its copy's, only convert to it, which the verdict checks as for any
 * family. A copy of the root whose body is dead (`dead-method-copies.ts`) is
 * the family's bodyless root, exactly as an abstract one is; copies whose
 * conventions coincide are one member, as in `virtualCopyFamiliesOf`.
 */
const classCopyFamiliesOf = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  family: VirtualMethodFamily,
  abiOf: (callable: FunctionId) => CallableAbi | null
): readonly VirtualMethodFamily[] | null => {
  const rootLayout = classes.get(family.root)
  const rootCopies = new Set(rootLayout?.copies ?? [])
  if (rootCopies.size < 2) return null
  const methodOf = (declaration: DeclarationId, callable: FunctionId): ClassMethod | undefined =>
    classes.get(declaration)?.methods.find((method) => method.key === family.key && method.callable === callable)
  const layoutHolding = (id: DeclarationId): ClassLayout | undefined =>
    classes.get(id) ?? [...classes.values()].find((layout) => layout.copies?.includes(id) === true)
  // The root copy an implementor's body replaces: its own copy of the class,
  // then each heritage link up to a copy of the root.
  const rootCopyOf = (implementor: VirtualMethodImplementor): DeclarationId | null => {
    const published = methodOf(implementor.declaration, implementor.callable)?.publishedBy
    if (implementor.declaration === family.root) return published !== undefined && rootCopies.has(published) ? published : null
    let current: DeclarationId = published ?? implementor.declaration
    for (let depth = 0; depth < 32; depth += 1) {
      const layout = layoutHolding(current)
      if (layout === undefined) return null
      const next = layout.baseCopies?.get(current) ?? layout.base
      if (next === null) return null
      if (rootCopies.has(next)) return next
      if (next === family.root) return null
      current = next
    }
    return null
  }
  const byCopy = new Map<DeclarationId, VirtualMethodImplementor[]>()
  for (const implementor of family.implementors) {
    const copy = rootCopyOf(implementor)
    if (copy === null) return null
    const members = byCopy.get(copy) ?? []
    members.push(implementor)
    byCopy.set(copy, members)
  }
  if (byCopy.size < 2) return null
  // One member per convention: the root copy's own body states it, else the
  // widest override (the rule `virtualDispatchVerdictOf` borrows by).
  const byConvention = new Map<string, VirtualMethodImplementor[]>()
  const statedBy = new Map<string, { readonly abi: CallableAbi; readonly borrowed: boolean }>()
  for (const implementors of byCopy.values()) {
    const own = implementors.find((implementor) => implementor.declaration === family.root)
    const stating =
      own ??
      implementors.reduce((widest, implementor) =>
        (abiOf(implementor.callable)?.parameters.length ?? -1) > (abiOf(widest.callable)?.parameters.length ?? -1) ? implementor : widest
      )
    const abi = abiOf(stating.callable)
    if (abi === null) return null
    const convention = virtualCopyKeyOf(abi)
    const members = byConvention.get(convention) ?? []
    for (const implementor of implementors)
      if (!members.some((member) => member.declaration === implementor.declaration)) members.push(implementor)
    byConvention.set(convention, members)
    const previous = statedBy.get(convention)
    statedBy.set(convention, { abi, borrowed: own === undefined && (previous?.borrowed ?? true) })
  }
  // A bodyless root copy whose every override leaves out trailing parameters
  // (a `buildCommand()` override against the abstract
  // `(connection, session?)`) borrowed a convention NO call site holds: a
  // read's held convention is the checker's signature of the DECLARATION, so
  // `this.buildCommand(connection, session)` looks up the wider one --
  // the sibling copy's, with the same result -- and dispatched every override
  // of the narrow copy to that copy's abstract stub. Such a borrowed
  // convention is folded into the one wider convention it is a parameter
  // prefix of with the same result: the members of both copies are then one
  // slot, and an override with fewer parameters ignores the rest, as the
  // language does (the adapter passes only the formals it declares).
  // `narrow` is a parameter prefix of `wide`, with the same rest and result.
  const extendsConvention = (narrow: CallableAbi, wide: CallableAbi): boolean =>
    wide.restFrom === narrow.restFrom &&
    wide.argumentsFrame === narrow.argumentsFrame &&
    wide.parameters.length > narrow.parameters.length &&
    narrow.parameters.every(
      (parameter, index) => representationKey(parameter.value) === representationKey(wide.parameters[index]!.value)
    ) &&
    representationKey(wide.result) === representationKey(narrow.result)
  // Narrowest first, so a chain of borrowed prefixes folds into its widest
  // end; the widest candidate is taken only when every other candidate is
  // itself a prefix of it (one declaration, not two diverging ones).
  const byWidth = [...statedBy].sort(([, left], [, right]) => left.abi.parameters.length - right.abi.parameters.length)
  for (const [convention, stated] of byWidth) {
    if (!stated.borrowed || !statedBy.has(convention)) continue
    const wider = [...statedBy].filter(([other, candidate]) => other !== convention && extendsConvention(stated.abi, candidate.abi))
    if (wider.length === 0) continue
    const widest = wider.reduce((best, entry) => (entry[1].abi.parameters.length > best[1].abi.parameters.length ? entry : best))
    if (!wider.every((entry) => entry === widest || extendsConvention(entry[1].abi, widest[1].abi))) continue
    const [target] = widest
    const members = byConvention.get(target)!
    for (const implementor of byConvention.get(convention) ?? [])
      if (!members.some((member) => member.declaration === implementor.declaration)) members.push(implementor)
    byConvention.delete(convention)
    statedBy.delete(convention)
  }
  return [...byConvention]
    .sort(([left], [right]) => (left < right ? -1 : 1))
    .map(([copy, implementors]) =>
      copyFamilyOf(family, implementors, copy, !implementors.some((implementor) => implementor.declaration === family.root))
    )
}

/** One family `virtualDispatchVerdictOf` proved dispatchable: the topology (`virtualMethodFamiliesOf`'s answer) plus the ABI every implementor was proven to convert to. */
export interface VirtualFamilyVerdict {
  readonly family: VirtualMethodFamily
  readonly rootAbi: CallableAbi
  /** Every selected receiver, parameter and result adapter avoids native field protocols. */
  readonly nativeFieldProtocol?: 'unused'
  /**
   * The adapter conversions that DO reach a native field protocol -- a class
   * instance an override answers, viewed as the root's open `Document`, say.
   * Adapters are generated code, not IR operations, so the reflection census
   * (`ir/reflection-demand.ts`) never meets them in a body; it reads them here
   * instead, or the view would be asked of an object that has no protocol.
   */
  readonly protocolBoundaries?: readonly { readonly source: Representation; readonly target: Representation }[]
}

/** One family `virtualDispatchVerdictOf` refused, and why. */
export interface VirtualFamilyRefusal {
  readonly key: string
  readonly role: VirtualMemberRole
  readonly owner: DeclarationId
  readonly reason: string
}

export interface VirtualDispatchVerdict {
  readonly families: readonly VirtualFamilyVerdict[]
  readonly refused: readonly VirtualFamilyRefusal[]
  /**
   * Every class-key-role a receiver ANYWHERE in a dispatchable family's
   * subtree resolves to, expanded from `families` the way a call site looks
   * a member up: a class between the root and an implementor inherits the
   * member, so the whole subtree -- not only the implementors -- is
   * dispatchable through it. Keyed by `virtualDispatchKey`.
   */
  readonly dispatched: ReadonlyMap<string, VirtualFamilyVerdict>
}

/**
 * Whether `source`'s class-ref carrier can reach `target`'s -- an upcast to
 * an ancestor (or itself), or a runtime-checked downcast to a descendant
 * with at least one other concrete class in the program to distinguish it
 * from. Mirrors `targets/cpp/virtual-methods.ts`'s old `classRefConversionText`'s
 * null-vs-text branching, minus the text: virtual dispatch's receiver/
 * argument adaptation is a C++ mechanism with no ECMAScript-level conversion
 * behind it, so this stays a standalone structural test rather than a
 * `ConversionCensus` entry.
 */
const classRefConvertible = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  source: Extract<Representation, { kind: 'class-ref' }>,
  target: Extract<Representation, { kind: 'class-ref' }>
): boolean => {
  if (source.ownership !== 'shared-refcount' || target.ownership !== 'shared-refcount') return false
  if (source.declaration === target.declaration || extendsClass(classes, source.declaration, target.declaration)) return true
  if (!extendsClass(classes, target.declaration, source.declaration)) return false
  return [...classes.keys()].some(
    (declaration) => declaration === target.declaration || extendsClass(classes, declaration, target.declaration)
  )
}

/**
 * Whether an OMITTED argument -- an implementor with more formals than the
 * family's root convention supplies -- can be represented at all.
 *
 * Mirrors `targets/cpp/types.ts`'s `cppUndefinedIn` EXISTENCE check (which
 * kinds admit an `undefined` value) without any of its C++ text: the verdict
 * only needs to know an omitted value CAN be carried, never what its spelling
 * is, so duplicating the shape test here -- rather than threading a text
 * builder into a projection-level module -- is the one part of that function
 * safe to restate.
 */
const admitsUndefined = (representation: Representation): boolean => {
  if (representation.kind === 'undefined' || representation.kind === 'dynamic') return true
  if (representation.kind === 'optional' && representation.absence === 'undefined') return true
  if (representation.kind === 'tagged-union') return representation.arms.some((arm) => arm.value.kind === 'undefined')
  return false
}

/**
 * One parameter/receiver/result conversion a virtual member adapter needs,
 * decided generically: class-ref pairs by the structural rule above,
 * everything else by asking the SAME conversion census the printer's own
 * `alignedValueText` consults (`emit-narrowing.ts`), so this can never
 * approve a pair the printer would refuse.
 */
const virtualValueConvertible = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  conversions: ConversionCensus,
  source: Representation,
  target: Representation
): boolean => {
  if (source.kind === 'class-ref' && target.kind === 'class-ref') return classRefConvertible(classes, source, target)
  return conversions.nodeFor(source, target).capability.kind !== 'never'
}

const virtualValueUsesNoFields = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  conversions: ConversionCensus,
  source: Representation,
  target: Representation
): boolean => {
  if (source.kind === 'class-ref' && target.kind === 'class-ref') return classRefConvertible(classes, source, target)
  const capability = conversions.nodeFor(source, target).capability
  return (
    capability.kind === 'identity' ||
    ((capability.kind === 'atom' || capability.kind === 'static' || capability.kind === 'class-family') &&
      capability.materializer.nativeFieldProtocol === 'unused')
  )
}

/**
 * The nearest class every implementor's `class-ref` result upcasts to, as that
 * class's own instance carrier -- or `null` when some result is not a
 * shared class-ref, or the results share no ancestor in the program.
 */
const joinedClassResultOf = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  implementors: readonly VirtualMethodImplementor[],
  abiOf: (callable: FunctionId) => CallableAbi | null
): Representation | null => {
  const declarations: DeclarationId[] = []
  for (const implementor of implementors) {
    const result = abiOf(implementor.callable)?.result
    if (result === undefined || result.kind !== 'class-ref' || result.ownership !== 'shared-refcount') return null
    declarations.push(result.declaration)
  }
  const [first, ...rest] = declarations
  if (first === undefined) return null
  const walked = new Set<DeclarationId>()
  for (
    let candidate: DeclarationId | null = first;
    candidate !== null && !walked.has(candidate);
    candidate = classes.get(candidate)?.base ?? null
  ) {
    walked.add(candidate)
    const joined = candidate
    if (!rest.every((declaration) => declaration === joined || extendsClass(classes, declaration, joined))) continue
    const instance = classes.get(joined)?.instance ?? null
    return instance !== null && instance.kind === 'class-ref' && instance.ownership === 'shared-refcount' ? instance : null
  }
  return null
}

/**
 * The dispatchability verdict for every override family: whether it can be
 * dispatched through a C++ virtual member at all, and the exact convention
 * (`rootAbi`) every call site converts to when it can.
 *
 * `abiOf` answers with the convention a body was compiled under, which is the
 * one authority on its formals -- deriving them here a second way is the
 * two-authorities shape that produces a member the definition cannot match. A
 * family whose implementors disagree on that convention, or one whose body
 * captures an environment (a capturing body carries a formal no member can
 * supply), is REFUSED rather than approximated: a call site then declines the
 * direct bind too, so the program never silently runs the base's body.
 *
 * `capturesNothing` is asked directly of `IrBody.facts` by the caller (see
 * `ir/captures.ts`'s `IrBodyFacts.capturedDeclarations`/`.capturedReceiver`)
 * -- not of a render-time `CaptureIndex` admission, which only ever answers
 * for a body some `allocate-callable` operation names, and a plain instance
 * method almost never is one.
 */
/** The first class strictly below a family's root that declares its key as the other kind of member, or `null`. */
const otherKindRedeclarerOf = (classes: ReadonlyMap<DeclarationId, ClassLayout>, family: VirtualMethodFamily): DeclarationId | null => {
  const found: DeclarationId[] = []
  for (const declaration of declarerIndexOf(classes).byKey.get(family.key) ?? []) {
    const layout = classes.get(declaration)
    if (layout === undefined || declaration === family.root || !extendsClass(classes, declaration, family.root)) continue
    const other =
      family.role === 'call'
        ? layout.accessors.some((accessor) => accessor.key === family.key)
        : layout.methods.some((method) => method.key === family.key)
    if (other) found.push(declaration)
  }
  return found.sort()[0] ?? null
}

/**
 * The first class strictly below a family's root that redeclares its key as a
 * method or accessor under a class whose own field already defines it, with
 * that field's class, or `null`. The field is an own data property on every
 * instance once it is initialized, so it shadows the lower prototype member,
 * while that member's override would answer the family's slot for its class.
 */
const prototypeMemberBelowFieldOf = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  family: VirtualMethodFamily
): { readonly declaration: DeclarationId; readonly field: DeclarationId } | null => {
  const found: { readonly declaration: DeclarationId; readonly field: DeclarationId }[] = []
  for (const declaration of declarerIndexOf(classes).byKey.get(family.key) ?? []) {
    const layout = classes.get(declaration)
    if (layout === undefined || declaration === family.root || !extendsClass(classes, declaration, family.root)) continue
    const redeclares =
      layout.methods.some((method) => method.key === family.key) || layout.accessors.some((accessor) => accessor.key === family.key)
    if (!redeclares) continue
    const walked = new Set<DeclarationId>()
    for (
      let current: DeclarationId | null = layout.base;
      current !== null && current !== family.root && !walked.has(current);
      current = classes.get(current)?.base ?? null
    ) {
      walked.add(current)
      const fields = classes.get(current)?.fields ?? []
      if (fields.some((field) => field.key === family.key && definesOwnProperty(field))) {
        found.push({ declaration, field: current })
        break
      }
    }
  }
  return found.sort((left, right) => (left.declaration < right.declaration ? -1 : 1))[0] ?? null
}

export const virtualDispatchVerdictOf = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  abiOf: (callable: FunctionId) => CallableAbi | null,
  capturesNothing: (callable: FunctionId) => boolean,
  conversions: ConversionCensus
): VirtualDispatchVerdict => {
  const families: VirtualFamilyVerdict[] = []
  const refused: VirtualFamilyRefusal[] = []

  const pending = virtualMethodFamiliesOf(classes).flatMap((whole) =>
    virtualCopyFamiliesOf(classes, whole, abiOf).map((family) => ({ whole, family }))
  )
  for (const { whole, family } of pending) {
    const rootImplementor = family.implementors.find((implementor) => implementor.declaration === family.root)
    // An ABSTRACT root has no body, and therefore no ABI of its own to state
    // the slot's convention with. Every override is checked against the same
    // declared signature, so any implementor's convention IS that slot's --
    // taking the first in the family's own deterministic order keeps the
    // choice reproducible; the per-implementor loop below still proves every
    // other implementor converts to it rather than assuming they agree.
    //
    // The WIDEST implementor, though: an override may leave out trailing
    // parameters it does not read (a `buildCommand()` override against the
    // abstract `(connection, session?)`),
    // and borrowing that one's empty list made every sibling that does read
    // `connection` look like it was called without it. An implementor with
    // fewer parameters simply ignores the rest, as the language does.
    const borrowed =
      family.implementors
        .map((implementor) => abiOf(implementor.callable))
        .reduce<CallableAbi | null>(
          (widest, abi) => (abi !== null && (widest === null || abi.parameters.length > widest.parameters.length) ? abi : widest),
          null
        ) ?? null
    // The borrowed convention states the PARAMETERS and RESULT of the slot,
    // never its receiver: an implementor's receiver is its own concrete class,
    // and a call site converting `Ref<Rule>` to it downcast every element of
    // `Rule[]` to whichever subclass happened to be borrowed. The slot's
    // receiver is the root's.
    const rootInstance = classes.get(family.root)?.instance ?? null
    // Nor its result, when that is a class the borrowed implementor narrowed to
    // itself: `abstract addOperation(...): this` and
    // `abstract refreshed(): Context` both come back from each
    // override as the override's OWN class, so borrowing one sibling's result
    // made every other sibling's "convert" to it a cast between unrelated
    // classes, and the whole family was refused. The slot answers the classes'
    // join -- every implementor's result upcasts to it.
    const borrowedResult = borrowed === null ? null : joinedClassResultOf(classes, family.implementors, abiOf)
    // Typed as `CallableAbi`: see `constructAbi` in `representation/derive.ts`.
    const inheritedAbi: CallableAbi | null =
      borrowed === null || rootInstance === null
        ? null
        : { ...borrowed, receiver: rootInstance, ...(borrowedResult ? { result: borrowedResult } : {}) }
    const rootOwnAbi = rootImplementor ? abiOf(rootImplementor.callable) : null
    // A concrete root may declare fewer parameters than an override reads: the
    // overload pattern `isGlobal(builder: NodeBuilder): boolean; isGlobal():
    // boolean { ... }` gives the root body none, while every call passes the
    // builder its overrides use. The slot keeps the root's own convention and
    // takes the trailing parameters it lacks from the widest implementor; the
    // root's adapter ignores them, as the language does. Without them the
    // overrides' extra parameter had to be filled with an undefined it cannot
    // hold, and the whole family was refused.
    const rootSlotAbi =
      rootOwnAbi !== null &&
      borrowed !== null &&
      borrowed.parameters.length > rootOwnAbi.parameters.length &&
      rootOwnAbi.restFrom === null &&
      borrowed.restFrom === null
        ? { ...rootOwnAbi, parameters: [...rootOwnAbi.parameters, ...borrowed.parameters.slice(rootOwnAbi.parameters.length)] }
        : rootOwnAbi
    const rootAbi = rootSlotAbi ?? (family.abstractRoot ? inheritedAbi : null)
    if (family.copyAbsentFrom !== undefined) {
      refused.push({
        key: family.key,
        role: family.role,
        owner: family.root,
        reason: `the copy of this generic method at ${family.copy} has no body in ${family.copyAbsentFrom.join(', ')}, which redeclare it`
      })
      continue
    }
    const capturing = family.implementors.filter((implementor) => !capturesNothing(implementor.callable))
    if (rootAbi === null || capturing.length > 0) {
      refused.push({
        key: family.key,
        role: family.role,
        owner: family.root,
        reason:
          rootAbi === null
            ? 'the class that roots the family names no body to dispatch to'
            : `these implementations capture an environment, which a member function has no formal to carry: ${capturing.map((implementor) => implementor.declaration).join(', ')}`
      })
      continue
    }

    let incompatible: string | null = null
    let nativeFieldProtocolUnused = true
    const protocolBoundaries: { readonly source: Representation; readonly target: Representation }[] = []
    const observeProtocol = (source: Representation, target: Representation): void => {
      if (virtualValueUsesNoFields(classes, conversions, source, target)) return
      nativeFieldProtocolUnused = false
      protocolBoundaries.push({ source, target })
    }
    // A class below the root that redeclares the key as the OTHER kind of
    // member -- an accessor under a method, a method under an accessor -- is
    // in neither the family's implementors nor its field implementors, so its
    // instances would inherit the root's member and answer with it. Such a
    // family is refused rather than dispatched to the wrong body.
    const otherKind = otherKindRedeclarerOf(classes, family)
    if (otherKind !== null)
      incompatible = `${otherKind} redeclares ${family.key} as ${family.role === 'call' ? 'an accessor' : 'a method'}, which this family's member cannot answer for`
    // The same holds for a method or accessor under a subclass's own field:
    // the field answers on every instance once initialized, so the lower
    // class's override of the slot would answer where JavaScript reads the
    // field (and a getter-only one would throw on a write the field accepts).
    const belowField = incompatible === null ? prototypeMemberBelowFieldOf(classes, family) : null
    if (belowField !== null)
      incompatible = `${belowField.declaration} redeclares ${family.key} below ${belowField.field}'s own field, which shadows it on every instance`
    for (const implementor of incompatible === null ? family.implementors : []) {
      const actualAbi = abiOf(implementor.callable)
      if (actualAbi === null) {
        incompatible = `implementation ${implementor.declaration} names no callable convention`
        break
      }
      if (actualAbi.receiver === null) {
        incompatible = `implementation ${implementor.declaration} declares no receiver`
        break
      }
      if (rootAbi.restFrom !== actualAbi.restFrom || rootAbi.argumentsFrame !== actualAbi.argumentsFrame) {
        // The root still cannot dispatch. A receiver below its first override
        // cannot reach a sibling or the original rest convention, though.
        // Recheck each disjoint subtree with every override still present.
        if (family.role === 'call' && family.implementors.length >= 3) {
          const descendants = family.implementors.filter((entry) => entry.declaration !== family.root)
          for (const { declaration: root } of descendants) {
            if (descendants.some((other) => extendsClass(classes, root, other.declaration))) continue
            const implementors = descendants.filter((entry) => entry.declaration === root || extendsClass(classes, entry.declaration, root))
            if (implementors.length < 2) continue
            // A generic ancestor can separate copies. Only a complete branch
            // with one concrete body per declaration has an unambiguous slot.
            const complete = whole.implementors.filter(
              (entry) => entry.declaration === root || extendsClass(classes, entry.declaration, root)
            )
            if (complete.length !== implementors.length || new Set(complete.map((entry) => entry.declaration)).size !== complete.length)
              continue
            const branch: VirtualMethodFamily = { key: family.key, role: family.role, root, implementors, abstractRoot: false }
            pending.push({ whole: branch, family: branch })
          }
        }
        incompatible =
          `implementation ${implementor.declaration} uses rest slot ${String(actualAbi.restFrom)}, while the family root uses ` +
          `${String(rootAbi.restFrom)}; repartitioning an already-packed rest array is not installed`
        break
      }
      const instance = classes.get(implementor.declaration)?.instance
      if (instance === null || instance === undefined || instance.kind !== 'class-ref') {
        incompatible = `implementation ${implementor.declaration}'s class publishes no class-ref instance carrier`
        break
      }
      if (!virtualValueConvertible(classes, conversions, instance, actualAbi.receiver)) {
        incompatible = `implementation ${implementor.declaration}'s receiver cannot be converted to "${representationKey(actualAbi.receiver)}"`
        break
      }
      observeProtocol(instance, actualAbi.receiver)
      let parameterIncompatible: string | null = null
      for (const [position, parameter] of actualAbi.parameters.entries()) {
        const source = rootAbi.parameters[position]
        if (source !== undefined) {
          observeProtocol(source.value, parameter.value)
          if (!virtualValueConvertible(classes, conversions, source.value, parameter.value)) {
            parameterIncompatible =
              `implementation ${implementor.declaration}'s parameter ${position} expects "${representationKey(parameter.value)}", while the ` +
              `family member carries "${representationKey(source.value)}"`
          }
          continue
        }
        if (actualAbi.restFrom === position && parameter.value.kind === 'array-object') continue
        if (!admitsUndefined(parameter.value)) {
          parameterIncompatible =
            `implementation ${implementor.declaration}'s extra parameter ${position} is carried as "${representationKey(parameter.value)}", ` +
            'which cannot hold the undefined supplied by an omitted argument'
        }
      }
      if (parameterIncompatible !== null) {
        incompatible = parameterIncompatible
        break
      }
      if (!virtualValueConvertible(classes, conversions, actualAbi.result, rootAbi.result)) {
        incompatible =
          `implementation ${implementor.declaration} returns "${representationKey(actualAbi.result)}", while family ${family.root}.${family.key} ` +
          `returns "${representationKey(rootAbi.result)}"`
        break
      }
      observeProtocol(actualAbi.result, rootAbi.result)
    }
    for (const { declaration, field } of incompatible === null ? (family.fieldImplementors ?? []) : []) {
      // A method's dispatch member calls what the field holds, so the field
      // must hold a function value of a convention the member's arguments and
      // result convert through. Only a receiverless one: the arrow a field is
      // almost always initialized with closes over its own `this`, and a
      // function value that takes one would need the instance threaded through
      // the field's call, which is not installed.
      if (family.role === 'call') {
        const held = field.representation
        if (held === null || held.kind !== 'function-value-dispatch' || held.recursive !== undefined) {
          incompatible = `${declaration}'s own field ${family.key} shadows the method with a value that is not a callable carrier`
          break
        }
        const fieldAbi = held.abi
        if (fieldAbi.receiver !== null) {
          incompatible = `${declaration}'s own field ${family.key} shadows the method with a function that takes its own receiver`
          break
        }
        if (fieldAbi.restFrom !== rootAbi.restFrom || fieldAbi.argumentsFrame !== rootAbi.argumentsFrame) {
          incompatible = `${declaration}'s own field ${family.key} packs its arguments differently from the method it shadows`
          break
        }
        for (const [position, parameter] of fieldAbi.parameters.entries()) {
          const source = rootAbi.parameters[position]
          if (source === undefined) {
            if (!admitsUndefined(parameter.value)) {
              incompatible = `${declaration}'s own field ${family.key} takes parameter ${position}, which the method's call never supplies`
              break
            }
            continue
          }
          if (!virtualValueConvertible(classes, conversions, source.value, parameter.value)) {
            incompatible = `${declaration}'s own field ${family.key} expects "${representationKey(parameter.value)}" at parameter ${position}`
            break
          }
          observeProtocol(source.value, parameter.value)
        }
        if (incompatible !== null) break
        if (!virtualValueConvertible(classes, conversions, fieldAbi.result, rootAbi.result)) {
          incompatible = `${declaration}'s own field ${family.key} returns "${representationKey(fieldAbi.result)}"`
          break
        }
        observeProtocol(fieldAbi.result, rootAbi.result)
        continue
      }
      const stored = field.representation
      const written = rootAbi.parameters[0]?.value
      if (stored === null) incompatible = `field implementation ${declaration}.${family.key} publishes no carrier`
      else if (family.role === 'get') {
        if (!virtualValueConvertible(classes, conversions, stored, rootAbi.result))
          incompatible = `field implementation ${declaration}.${family.key} holds "${representationKey(stored)}", while the family returns "${representationKey(rootAbi.result)}"`
        else observeProtocol(stored, rootAbi.result)
      } else if (written === undefined || !virtualValueConvertible(classes, conversions, written, stored))
        incompatible = `field implementation ${declaration}.${family.key} holds "${representationKey(stored)}", which the family's written value cannot convert to`
      else observeProtocol(written, stored)
      if (incompatible !== null) break
    }
    if (incompatible !== null) {
      refused.push({
        key: family.key,
        role: family.role,
        owner: family.root,
        reason: `the implementations need incompatible virtual member conventions: ${incompatible}`
      })
      continue
    }
    families.push({
      family,
      rootAbi,
      ...(nativeFieldProtocolUnused ? { nativeFieldProtocol: 'unused' as const } : { protocolBoundaries })
    })
  }

  const dispatched = new Map<string, VirtualFamilyVerdict>()
  for (const verdict of families) {
    const { root, key, role, copy } = verdict.family
    const keyOf = (owner: DeclarationId): string =>
      copy === undefined ? virtualDispatchKey(owner, key, role) : virtualCopyDispatchKey(owner, key, copy)
    dispatched.set(keyOf(root), verdict)
    for (const [declaration] of classes) {
      if (extendsClass(classes, declaration, root)) dispatched.set(keyOf(declaration), verdict)
    }
  }

  return { families, refused, dispatched }
}

/**
 * Whether an instance carried as `declaration` may hold an own `key` that a
 * write through a dynamic receiver installed over a method
 * (`ClassLayout.dynamicMethodShadows`): on its own chain, or on a subclass it
 * may really be. Such a shadow lives in the instance's native expando table,
 * so a call checks that table before it dispatches.
 */
export const classDynamicMethodShadowOf = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  declaration: DeclarationId,
  key: string
): boolean => {
  const seen = new Set<DeclarationId>()
  for (let current: DeclarationId | null = declaration; current !== null && !seen.has(current);) {
    seen.add(current)
    const layout = classes.get(current)
    if (!layout) break
    if (layout.dynamicMethodShadows?.includes(key)) return true
    current = layout.base
  }
  for (const [candidate, layout] of classes)
    if (layout.dynamicMethodShadows?.includes(key) && extendsClass(classes, candidate, declaration)) return true
  return false
}
