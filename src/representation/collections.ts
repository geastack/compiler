import type { StructuralTypeId } from '../identity/ids.js'
import type { StructuralShape } from '../semantics/model/structural-types.js'
import type { CallableAbi, Representation } from './model.js'
import { passingOf, representationKey } from './model.js'
import { unresolved } from './primitives.js'
import type { KeyedCollectionFamily, OwnershipPolicy } from './policies.js'

/**
 * The carrier for the language's four keyed collections.
 *
 * Its own module rather than a case inside `derive.ts` for the architecture
 * gate's 800-line ceiling, and it stays one function: `derive.ts`'s
 * `'declared'` case hands it the already-resolved family plus the two things
 * it cannot compute for itself -- the deriver's stored-position carrier (which
 * is recursive, and belongs to the deriver's own memo/cycle bookkeeping) and
 * the ownership policy.
 */

/**
 * Whether a carrier is physically a POINTER, so two values of it can be
 * compared by reference identity.
 *
 * The question a weak collection asks of its key, and the only honest way to
 * ask it here: `targets/cpp/types.ts`'s `cppOwnershipWrap` spells exactly
 * these kinds as `std::shared_ptr<...>` when their own ownership is
 * `shared-refcount`, and spells them as a bare value otherwise -- so the
 * ownership is as load-bearing as the kind. A `record` held `owned` is a
 * struct by value, and two copies of it are two objects with two addresses;
 * using one as a weak key would look up a different entry every time.
 * A tagged union qualifies only when every arm qualifies: its discriminant
 * selects one arm's pointer without changing that object's identity.
 *
 * Stated here rather than in `model.ts` beside `alwaysTruthyKinds` because it
 * is a fact about one BACKEND's spelling, and a target that carried these
 * kinds differently would need a different answer. It is enforced at
 * derivation rather than at emission for the ordinary fail-closed reason: a
 * `WeakMap<number, T>` has no correct lowering at all, so it must never reach
 * a certificate.
 */
export const hasReferenceIdentity = (representation: Representation): boolean => {
  if (representation.kind === 'tagged-union') return representation.arms.every((arm) => hasReferenceIdentity(arm.value))
  switch (representation.kind) {
    case 'native-handle':
      return representation.native !== null && representation.referenceIdentity === true
    case 'class-ref':
    case 'record':
    case 'record-with-index':
    case 'native-record-ref':
    case 'array-object':
    case 'dictionary':
    case 'typed-array':
    case 'array-buffer':
    case 'shared-array-buffer':
    case 'data-view':
    case 'keyed-collection':
      return representation.ownership === 'shared-refcount'
    // A `dynamic` key is admitted, and `gea::Value::identity()` is why: it is
    // the address of the held payload, which for an object-tagged box is
    // exactly the reference identity ECMA-262 asks for, shared by every box
    // of that same object. `weakKeySame<Value>` in `runtime/gea_runtime.h`
    // reads it. The divergence, stated rather than hidden: a box holding a
    // PRIMITIVE has a per-box address, so `weakMap.has(1)` answers `false`
    // where ECMA-262 24.3.3.3 throws a TypeError -- a wrong answer only for a
    // program that is already illegal, and the alternative was to refuse
    // `WeakMap<object, T>` outright, since `object` carries dynamically.
    case 'dynamic':
      return true
    // A function is an object: ECMA-262 admits it as a weak key, and its
    // carrier (`gea::CallableObject`) holds the function object's shared
    // identity (`functionObjectIdentity()`), which every copy of it agrees on
    // once the callable-identity census has identified the allocation -- a
    // collection key is one of the observations that census counts.
    // `weakCollectionIdentity` in `runtime/gea_runtime.h` reads it.
    case 'function':
    case 'function-value-dispatch':
      return true
    default:
      return false
  }
}

/** Set and Map weak-key operations retain object identity and, where the
 * backend provides it, the identity of an unregistered symbol. */
export const hasWeakKeyIdentity = (value: Representation, symbols = true): boolean =>
  value.kind === 'tagged-union'
    ? value.arms.every((arm) => hasWeakKeyIdentity(arm.value, symbols))
    : (symbols && value.kind === 'symbol') || hasReferenceIdentity(value)

/** A native Map construction walks an Array of entry tuples in its own
 * storage. The ambient Iterable parameter describes the language protocol,
 * but no iterable wrapper crosses this frame. Specialize only a selected
 * constructor with two direct reads and no payload conversion. WeakMap
 * accepts the original key by identity, including a union of weak keys. */
export const nativeMapSeedFrameOf = (
  callee: Representation,
  frame: CallableAbi | null,
  source: Representation | undefined
): CallableAbi | null => {
  if (
    !frame ||
    frame.receiver !== null ||
    frame.restFrom !== null ||
    frame.parameters.length !== 1 ||
    callee.kind !== 'native-handle' ||
    callee.version !== 1 ||
    callee.native !== null ||
    source?.kind !== 'array-object' ||
    source.ownership !== 'shared-refcount' ||
    source.extension !== null ||
    source.recursive
  )
    return frame
  const { result } = frame
  if (
    result.kind !== 'keyed-collection' ||
    result.ownership !== 'shared-refcount' ||
    result.recursive ||
    result.value === null ||
    !(
      (result.family === 'map' && callee.protocol === 'MapConstructor') ||
      (result.family === 'weak-map' && callee.protocol === 'WeakMapConstructor')
    )
  )
    return frame
  const pair = source.element
  if (pair.kind !== 'record' || pair.fields.length !== 2 || pair.accessors.length !== 0) return frame
  const [key, value] = pair.fields
  if (
    key?.key !== '0' ||
    !key.required ||
    value?.key !== '1' ||
    !value.required ||
    representationKey(value.value) !== representationKey(result.value) ||
    !(result.family === 'weak-map' ? hasWeakKeyIdentity(key.value) : representationKey(key.value) === representationKey(result.key))
  )
    return frame
  return { ...frame, parameters: [{ value: source, ownership: source.ownership, passing: passingOf(source, source.ownership) }] }
}

/**
 * `Map<K, V>` / `Set<T>` / `WeakMap<K, V>` / `WeakSet<T>` over the concrete
 * key and value carriers, or a NAMED refusal.
 *
 * This is the port of v1's `typedJsCollectionCarrierRule`
 * (`compiler/packages/geatsc/src/targets/cpp/driver/type-carriers/typed-js-collections.ts`),
 * and it keeps that rule's three real decisions:
 *
 * - all-or-nothing over the type arguments, exactly like `records.ts` /
 *   `unions.ts` / `arrays.ts` there and `deriveTuple` here: one argument
 *   that proves no carrier refuses the whole collection rather than
 *   half-sealing it;
 * - the key is the strict position. It participates in the collection's own
 *   SameValueZero comparison, so a key with no proven equality has no
 *   proven lookup;
 * - a Set/WeakSet's element is a key, not a payload, and is held to the
 *   same standard.
 *
 * A `dynamic` key or value RESOLVES here, and that is deliberate. `dynamic`
 * is not a box over a static type -- `deriveStored` reaches it only for a
 * position the program itself declared `any`/`unknown` and never narrowed,
 * which is a genuine dynamic boundary and gets the real dynamic carrier. The
 * one thing that must never happen is the reverse: a key or value the program
 * DID give a type to must stay that type, and it does, because nothing here
 * widens. Refusing the declared-`any` case instead was measurably wrong --
 * `unresolved` is lattice bottom ("normalization could not name the shape"),
 * so stating it for a shape that is perfectly well named made every consumer
 * downstream fail closed on a carrier that had an answer; it accounted for
 * 107 of 133 unmet obligations in the reactive runtime on its own. The C++
 * side of admitting it is three explicit specializations in
 * `runtime/gea_runtime.h` -- `sameValueZero<Value>`, `canonicalKey<Value>`
 * and `weakKeySame<Value>` -- so a dynamic key is compared by the SAME
 * ECMA-262 rules a static one is, not by a looser stand-in.
 *
 * The type-argument COUNT is checked against the family rather than assumed:
 * a `Map` reached in its open generic form (the library's own declaration,
 * which has type PARAMETERS and no arguments) has nothing concrete to
 * specialize over, and mistaking that for a zero-argument instantiation is
 * how a carrier for "some Map" would get minted. Same guard as v1's
 * `checkerArguments.length !== TYPE_ARGUMENT_COUNT[family]`.
 */
export const deriveKeyedCollection = (
  family: KeyedCollectionFamily,
  shape: Extract<StructuralShape, { kind: 'declared' }>,
  /** The interned identity of `shape`, which the ownership policy is keyed by. */
  id: StructuralTypeId,
  /** The deriver's own stored-position carrier for one type id -- see `derive.ts`'s `deriveStored`. */
  deriveStored: (id: StructuralTypeId) => Representation,
  ownership: OwnershipPolicy,
  /** `ReadonlyMap`: the family's own storage, marked so only a view -- never a copy -- fills it from a narrower collection. */
  readOnlyView = false,
  symbolReferenceIdentity = false
): Representation => {
  const pair = family === 'map' || family === 'weak-map'
  const expected = pair ? 2 : 1
  if (shape.typeArguments.length !== expected) {
    return unresolved(`${family} reached representation with ${shape.typeArguments.length} type argument(s) and needs exactly ${expected}`)
  }
  // `deriveStored`, not `derive`: both positions are STORED inside the
  // collection, so they take the same storage promotion every record field
  // and array element takes. v1 spelled this as its own
  // `typedJsCollectionMapValueCarrier`/`typedJsCollectionSetElementCarrier`
  // promotion for the identical reason (a record or callable held in a
  // collection has exactly one legal physical storage form).
  const key = deriveStored(shape.typeArguments[0]!)
  const value = pair ? deriveStored(shape.typeArguments[1]!) : null
  if (key.kind === 'unresolved') return unresolved(`a ${family} key carries no representation: ${key.reason}`)
  if (value?.kind === 'unresolved') return unresolved(`a ${family} value carries no representation: ${value.reason}`)
  // A weak collection's key must be a REFERENCE. ECMA-262 24.3/24.4 admit
  // only objects (and, since ES2023, unregistered symbols) as weak keys, and
  // this runtime's weak families compare keys by pointer identity -- so a
  // key carried by value (a `double`, a `std::string`) has no pointer to
  // compare and would silently become an ordinary equality map wearing the
  // weak name. See `gea::WeakMap` in `runtime/gea_runtime.h`.
  if ((family === 'weak-map' || family === 'weak-set' || family === 'weak-ref') && !hasWeakKeyIdentity(key, symbolReferenceIdentity)) {
    return unresolved(
      `a ${family} key carried as "${representationKey(key)}" has no reference identity; ` +
        'weak keys require objects or unregistered symbols with a supported identity carrier'
    )
  }
  // Each return is its own literal of the carrier arm: a conditional between
  // a literal and its spread is a two-shape union a native build cannot
  // recast into the carrier.
  const stored = ownership.forShape(shape, id)
  if (readOnlyView) return { kind: 'keyed-collection', family, key, value, ownership: stored, readOnlyView: true }
  return { kind: 'keyed-collection', family, key, value, ownership: stored }
}

/**
 * Whether `pair` is a carrier a `Map`'s own `[K, V]` step can be minted into
 * (ECMA-262 24.1.5.1 CreateArrayFromList of the entry's key and value).
 *
 * Two layouts exist because `derive.ts`'s `deriveTuple` gives a closed tuple
 * two: a positional RECORD of fields "0" and "1" when the halves differ (or a
 * value-record proof cleared it), and the shared Array of the one carrier both
 * halves share otherwise -- `Map<string, string>`'s `[string, string]` is a
 * real two-element Array, as is `Map<unknown, unknown>`'s. The runtime's
 * `makeMapEntry` builds either, so the cursor (`publish.ts`), the spread
 * (`emit-arrays.ts`) and `Array.from` all ask this one question.
 */
export const isMapEntryPairCarrier = (pair: Representation, key: Representation, value: Representation): boolean => {
  if (pair.kind === 'array-object') {
    const element = representationKey(pair.element)
    return (
      pair.extension === null &&
      pair.ownership === 'shared-refcount' &&
      element === representationKey(key) &&
      element === representationKey(value)
    )
  }
  if (pair.kind !== 'record' || pair.fields.length !== 2) return false
  const [first, second] = pair.fields
  return (
    first !== undefined &&
    second !== undefined &&
    first.key === '0' &&
    second.key === '1' &&
    representationKey(first.value) === representationKey(key) &&
    representationKey(second.value) === representationKey(value)
  )
}
