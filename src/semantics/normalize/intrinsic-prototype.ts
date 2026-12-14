import ts from '#typescript'
import type { DeclarationId } from '../../identity/ids.js'
import { isCanonicalNumberPropertyKeyText } from '../../representation/model.js'
import { objectPrototypeMemberNames } from '../../representation/record-fields.js'
import type { ProducerContext } from './producer-context.js'
import { intrinsicObjectKeysIntact, keySetTouches, prototypeKeyQuerySignature, type PrototypeKeyQuery } from './host-mutation-keys.js'

type IntrinsicContext = Pick<ProducerContext, 'checker' | 'identities' | 'globalHostMutationTaint' | 'isStandardLibraryDeclaration'>

export type { PrototypeKeyQuery } from './host-mutation-keys.js'

/** Declared property absence also excludes the language's inherited keys,
 * including Annex B members omitted by some standard-library declarations.
 * The caller separately authenticates this prototype's identity and mutation
 * state. An indexed declaration cannot prove a named property absent.
 * @semanticCategory generic-primitive
 */
export const intrinsicPrototypeKeyIsAbsent = (checker: ts.TypeChecker, intrinsic: string, prototype: ts.Type, name: string): boolean => {
  if (intrinsic === 'Object' && objectPrototypeMemberNames.has(name)) return false
  const indexed = !checker
    .getIndexInfosOfType(prototype)
    .every(
      (index) =>
        (intrinsic === 'Array' || intrinsic === 'String') &&
        (index.keyType.flags & ts.TypeFlags.Number) !== 0 &&
        !isCanonicalNumberPropertyKeyText(name)
    )
  if (indexed) return false
  const property = checker.getPropertyOfType(prototype, name)
  if (property === undefined) return true
  // lib.es5 uses Function for both the primordial and constructible
  // functions. Only the latter have an own "prototype" property.
  return (
    intrinsic === 'Function' &&
    name === 'prototype' &&
    !!property.declarations?.length &&
    property.declarations.every(
      (declaration) =>
        declaration.getSourceFile().hasNoDefaultLib &&
        ts.isPropertySignature(declaration) &&
        ts.isInterfaceDeclaration(declaration.parent) &&
        declaration.parent.name.text === 'Function'
    )
  )
}

const prefixFamilies = new Set([
  'Object',
  'Array',
  'Function',
  'Map',
  'Set',
  'WeakMap',
  'WeakSet',
  'String',
  'Number',
  'Boolean',
  'BigInt',
  'Symbol'
])
export const supportsIntrinsicPrototypePrefix = (intrinsic: string): boolean => prefixFamilies.has(intrinsic)

export const intrinsicPrototypePrefixIsAbsent = (checker: ts.TypeChecker, intrinsic: string, prototype: ts.Type, prefix: string): boolean =>
  supportsIntrinsicPrototypePrefix(intrinsic) &&
  checker
    .getIndexInfosOfType(prototype)
    .every(
      (index) =>
        (intrinsic === 'Array' || intrinsic === 'String') &&
        (index.keyType.flags & ts.TypeFlags.Number) !== 0 &&
        !/^[0-9-]/.test(prefix) &&
        !'NaN'.startsWith(prefix) &&
        !'Infinity'.startsWith(prefix)
    ) &&
  !(intrinsic === 'Object' && [...objectPrototypeMemberNames].some((name) => name.startsWith(prefix))) &&
  !checker.getPropertiesOfType(prototype).some((property) => property.name.startsWith(prefix))

export const objectPrototypePrefixIsAbsent = (checker: ts.TypeChecker, prototype: ts.Type, prefix: string): boolean =>
  intrinsicPrototypePrefixIsAbsent(checker, 'Object', prototype, prefix)

const prototypeTypeOf = (
  context: IntrinsicContext,
  intrinsic: string,
  location: ts.Node,
  intact: (constructor: DeclarationId, prototype: DeclarationId) => boolean,
  wildcardProvenLater = false
): ts.Type | null => {
  const { checker, identities, globalHostMutationTaint: mutations, isStandardLibraryDeclaration } = context
  if ((!wildcardProvenLater && mutations.hasEntry('*')) || !isStandardLibraryDeclaration) return null
  const symbol = checker.resolveName(intrinsic, location, ts.SymbolFlags.Value, false)
  if (!symbol?.valueDeclaration || !isStandardLibraryDeclaration(symbol.valueDeclaration)) return null
  const declaration = identities.symbolValueDeclarationId(symbol, location)
  const constructor = checker.getTypeOfSymbolAtLocation(symbol, location)
  const prototype = constructor.getProperty('prototype')
  if (!prototype?.declarations?.length || !prototype.declarations.every(isStandardLibraryDeclaration)) return null
  const prototypeId = identities.symbolDeclarationId(prototype)
  return declaration !== null && prototypeId !== null && intact(declaration, prototypeId)
    ? checker.getTypeOfSymbolAtLocation(prototype, location)
    : null
}

/**
 * The WHOLE-object question: nothing at all was recorded against the
 * intrinsic's constructor binding or its prototype, and no key was written
 * through a receiver that might be any intrinsic. Prototype mutation is
 * recorded on its identity, including writes through aliases. Prefer
 * `intactIntrinsicPrototypeKeysType`: this answer fails under any single
 * key write anywhere the census could not attribute.
 */
export const intactIntrinsicPrototypeType = (context: IntrinsicContext, intrinsic: string, location: ts.Node): ts.Type | null =>
  prototypeTypeOf(
    context,
    intrinsic,
    location,
    (constructor, prototype) =>
      !context.globalHostMutationTaint.hasEntry(constructor) && intrinsicObjectKeysIntact(context.globalHostMutationTaint, prototype, 'all')
  )

/**
 * The PER-KEY question: the intrinsic's prototype is still the one the
 * standard library declares for every key in `keys` -- none of them was
 * added, replaced or deleted on it, directly, through an alias, or through a
 * receiver that might be any intrinsic -- and the constructor binding that
 * names it was neither replaced nor had its `prototype` key written.
 *
 * `keys` must list every key the caller's proof reads from the prototype:
 * a key it proves ABSENT (`{ names: ['glslVersion'] }` for "Object.prototype
 * lacks `glslVersion`"), every method a plan calls, `arrayIndices` when a
 * hole read falls through to the prototype. A key left out is a key the
 * answer says nothing about.
 */
export const intactIntrinsicPrototypeKeysType = (
  context: IntrinsicContext,
  intrinsic: string,
  keys: PrototypeKeyQuery,
  location: ts.Node,
  wildcardProvenLater = false,
  objectSiteIsLater?: (site: ts.Node, argumentOnly?: true) => boolean,
  orderNamedWrites = false
): ts.Type | null =>
  prototypeTypeOf(
    context,
    intrinsic,
    location,
    (constructor, prototype) =>
      intrinsicObjectKeysIntact(
        context.globalHostMutationTaint,
        constructor,
        { names: ['prototype'] },
        wildcardProvenLater,
        objectSiteIsLater,
        orderNamedWrites
      ) &&
      intrinsicObjectKeysIntact(context.globalHostMutationTaint, prototype, keys, wildcardProvenLater, objectSiteIsLater, orderNamedWrites),
    wildcardProvenLater
  )

/** Ordinary object creation selects %Object.prototype% without evaluating
 * the current Object binding or reading its public prototype property. */
export const intactImplicitObjectPrototypeKeysType = (
  context: IntrinsicContext,
  keys: PrototypeKeyQuery,
  location: ts.Node,
  wildcardProvenLater = false,
  objectSiteIsLater?: (site: ts.Node, argumentOnly?: true) => boolean
): ts.Type | null =>
  prototypeTypeOf(
    context,
    'Object',
    location,
    (_constructor, prototype) =>
      intrinsicObjectKeysIntact(context.globalHostMutationTaint, prototype, keys, wildcardProvenLater, objectSiteIsLater, true),
    wildcardProvenLater
  )

/**
 * `GEA_LEDGER_DEBUG=1` text only, never consulted for the compiler's own
 * answer: WHICH of the census's taint sources is the reason a whole-prototype
 * or per-key obligation fails -- `*` (some receiver the census could not
 * attribute to any object at all), a SURFACE write (a receiver that might be
 * this intrinsic but was not proved to be exactly it), or an OBJECT write
 * (recorded against this intrinsic's own constructor or prototype identity).
 * `intactIntrinsicPrototypeType`/`intactIntrinsicPrototypeKeysType` answer
 * only pass/fail; this re-walks the same resolution to name which of the
 * three the failure came from, so `[LEDGER]`'s publish-time line (WHERE a
 * requirement was raised) can be paired with WHY the final census refused it.
 */
export const explainIntrinsicProtocolFailure = (
  context: IntrinsicContext,
  intrinsic: string,
  location: ts.Node,
  keys: PrototypeKeyQuery | 'all'
): string => {
  const { checker, identities, globalHostMutationTaint: taint, isStandardLibraryDeclaration } = context
  if (taint.hasEntry('*')) return '*'
  if (!isStandardLibraryDeclaration) return 'no-standard-library-check'
  const symbol = checker.resolveName(intrinsic, location, ts.SymbolFlags.Value, false)
  if (!symbol?.valueDeclaration || !isStandardLibraryDeclaration(symbol.valueDeclaration)) return 'unresolved-intrinsic'
  const declaration = identities.symbolValueDeclarationId(symbol, location)
  const constructor = checker.getTypeOfSymbolAtLocation(symbol, location)
  const prototypeSymbol = constructor.getProperty('prototype')
  if (!prototypeSymbol?.declarations?.length || !prototypeSymbol.declarations.every(isStandardLibraryDeclaration))
    return 'unresolved-prototype'
  const prototypeId = identities.symbolDeclarationId(prototypeSymbol)
  if (declaration === null || prototypeId === null) return 'unresolved-identity'
  if (keySetTouches(taint.surfaceKeys, keys)) return `surface:${keys === 'all' ? 'whole' : prototypeKeyQuerySignature(keys)}`
  if (keySetTouches(taint.keysOf(prototypeId), keys))
    return `object:prototype:${keys === 'all' ? 'whole' : prototypeKeyQuerySignature(keys)}`
  if (keys !== 'all' && keySetTouches(taint.surfaceKeys, { names: ['prototype'] })) return 'surface:prototype-replaced'
  if (keys !== 'all' && keySetTouches(taint.keysOf(declaration), { names: ['prototype'] })) return 'object:constructor:prototype-replaced'
  // The legacy whole-object question (`intactIntrinsicPrototypeType`) also
  // fails when ANYTHING was ever recorded against the constructor's own
  // identity, independent of key -- coarser than the per-key checks above.
  if (taint.hasEntry(declaration) || taint.hasEntry(prototypeId)) return 'object:legacy-whole'
  return 'intact'
}
