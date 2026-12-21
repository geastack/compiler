import type { DeclarationId } from '../identity/ids.js'
import type { RepresentationDeriver } from '../representation/derive.js'
import type { Representation } from '../representation/model.js'
import type { ToPrimitiveHint } from '../representation/policies.js'
import type { ClassLayout } from './classes.js'
import { extendsClass } from './dispatch.js'

/**
 * ECMA-262 ToPrimitive, decided from a carrier alone.
 *
 * ApplyStringOrNumericBinaryOperator (13.15.3) and IsLessThan (7.2.13) both
 * run ToPrimitive on each operand BEFORE choosing between the string and the
 * numeric rule, and for every object this compiler carries that step has a
 * compile-time answer: an ordinary object with no own `valueOf` falls through
 * OrdinaryToPrimitive's `valueOf` attempt to `toString` whatever the hint,
 * so its primitive IS a string. A Date is one exception -- its own
 * `@@toPrimitive` prefers `valueOf` for hint "number" -- and a program class
 * that declares `valueOf` or `@@toPrimitive` is the other: the printer refuses
 * that class (`classToPrimitiveBlocker` below), so the string answer read here
 * never reaches emitted code. A primitive
 * carrier is already its own answer. The slot census reads this to decide
 * which coercion (`ToNumber` or `ToString`) a mixed-carrier operator's
 * operands take; the printer's ToNumber renderer reads the same set to know
 * which carriers reach a number only through their string.
 */
export const toStringOnlyObjectKinds: ReadonlySet<Representation['kind']> = new Set<Representation['kind']>([
  'record',
  'record-with-index',
  'native-record-ref',
  'class-ref',
  'array-object',
  'dictionary',
  'keyed-collection',
  'promise',
  'typed-array',
  'array-buffer',
  'shared-array-buffer',
  'data-view',
  'proxy-object'
])

/** Whether an operand's ToPrimitive is a String for every value the carrier can hold. */
export const provablyStringPrimitive = (representation: Representation, deriver: Pick<RepresentationDeriver, 'isDateCarrier'>): boolean =>
  representation.kind === 'string' ||
  (toStringOnlyObjectKinds.has(representation.kind) && !(deriver.isDateCarrier?.(representation) ?? false))

/**
 * The classes whose members decide ToPrimitive of a value carried as a
 * `declaration` reference: its own `extends` chain, and every class that
 * extends it, since the carrier may hold an instance of any of those. An
 * `exact` receiver is proven to be an instance of `declaration` itself, so no
 * subclass takes part. `null` when a class on the chain has no layout.
 */
export const toPrimitiveFamilyOf = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  declaration: DeclarationId,
  exact = false
): { readonly chain: readonly ClassLayout[]; readonly subclasses: readonly ClassLayout[] } | null => {
  const chain: ClassLayout[] = []
  for (let current: DeclarationId | null = declaration; current !== null && !chain.some((layout) => layout.declaration === current);) {
    const layout = classes.get(current)
    if (layout === undefined) return null
    chain.push(layout)
    current = layout.base
  }
  if (exact) return { chain, subclasses: [] }
  const subclasses = [...classes].flatMap(([candidate, layout]) => (extendsClass(classes, candidate, declaration) ? [layout] : []))
  return { chain, subclasses }
}

/**
 * Whether a class a `declaration` reference may hold keys a member by the
 * well-known `symbol`, or some write may create one as an own property
 * (`ClassLayout.ownToPrimitiveWrites`); `null` when a layout is missing. An
 * `exact` reference holds an instance of `declaration` itself.
 */
export const classFamilyDeclaresWellKnown = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  declaration: DeclarationId,
  symbol: string,
  exact = false
): boolean | null => {
  const family = toPrimitiveFamilyOf(classes, declaration, exact)
  return family === null
    ? null
    : [...family.chain, ...family.subclasses].some(
        (layout) => layout.wellKnownMembers?.includes(symbol) || layout.ownToPrimitiveWrites?.includes(symbol)
      )
}

/**
 * Why ToPrimitive of a value carried as a `declaration` reference may not be
 * the `toString` the class table resolves, or `null` when it is. The printer
 * answers a class instance's ToPrimitive at compile time from that `toString`
 * (a direct or virtual call, or `Object.prototype.toString`'s "[object Object]"),
 * so every member that could take that path over is a refusal:
 *
 * - `@@toPrimitive` replaces OrdinaryToPrimitive for every hint;
 * - for hint "number", any `valueOf` runs before `toString`;
 * - a `toString` that is a field, an accessor or an own property written over
 *   the method is not the prototype method a call is built on;
 * - an own `valueOf`, `toString`, `@@toPrimitive` or `@@toStringTag` some
 *   write may create (`ClassLayout.ownToPrimitiveWrites`) answers before any
 *   prototype member, by the same rules;
 * - when the class's own chain declares no `toString`, a subclass that does,
 *   or an `@@toStringTag` anywhere, changes what `Object.prototype.toString`
 *   answers.
 *
 * Subclasses count as well as the class's own chain (`toPrimitiveFamilyOf`),
 * unless the receiver is `exact`. A missing layout is a refusal.
 */
export const classToPrimitiveBlocker = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  declaration: DeclarationId,
  hint: ToPrimitiveHint,
  exact = false
): string | null => {
  const found = toPrimitiveFamilyOf(classes, declaration, exact)
  if (found === null) return 'has a class on its `extends` chain with no layout'
  const { chain, subclasses } = found
  const family = [...chain, ...subclasses]
  const keysOf = (layout: ClassLayout): string[] =>
    [...layout.methods, ...layout.fields, ...layout.accessors, ...(layout.methodOverrides ?? [])].map((member) => member.key)
  const writes = (key: string): boolean => family.some((layout) => layout.ownToPrimitiveWrites?.includes(key))
  if (family.some((layout) => layout.wellKnownMembers?.includes('toPrimitive'))) return 'declares `[Symbol.toPrimitive]`'
  if (writes('toPrimitive')) return 'may hold an own `[Symbol.toPrimitive]` some write creates'
  if (hint === 'number' && family.some((layout) => keysOf(layout).includes('valueOf')))
    return 'declares `valueOf`, which hint "number" calls first'
  if (hint === 'number' && writes('valueOf')) return 'may hold an own `valueOf` some write creates, which hint "number" calls first'
  const toStringIsData = (layout: ClassLayout): boolean =>
    [...layout.fields, ...layout.accessors, ...(layout.methodOverrides ?? [])].some((member) => member.key === 'toString')
  if (family.some(toStringIsData)) return 'declares a `toString` that is not a prototype method'
  if (writes('toString')) return 'may hold an own `toString` some write creates'
  if (chain.some((layout) => layout.methods.some((method) => method.key === 'toString' && method.callable !== null))) return null
  if (subclasses.some((layout) => keysOf(layout).includes('toString'))) return 'has a subclass that declares its own `toString`'
  if (family.some((layout) => layout.wellKnownMembers?.includes('toStringTag'))) return 'declares `[Symbol.toStringTag]`'
  if (writes('toStringTag')) return 'may hold an own `[Symbol.toStringTag]` some write creates'
  return null
}
