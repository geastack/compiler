import type { DeclarationId } from '../../identity/ids.js'
import type ts from '#typescript'

/**
 * The property keys a whole-program write may have created, replaced or
 * deleted, and the per-key obligations that ask about them.
 *
 * The host-mutation census used to answer one question per object -- "was it
 * touched at all" -- plus one wildcard, `*`, for any write it could not pin to
 * an object. A single `o.needsUpdate = true` through a receiver it could not
 * prove non-global therefore failed every proof about every intrinsic
 * prototype, including "Object.prototype lacks `version`". The write's KEY
 * was always known; only its receiver was not. This module keeps the key.
 *
 * Soundness is carried by three rules, and nothing here may weaken them:
 *
 * 1. A key is recorded exactly only when it is statically known. A key the
 *    census cannot name is `every`, which is the old wildcard.
 * 2. A number-typed key is not an array index: `o[n]` with `n: number` can
 *    write "-1", "1.5", "NaN" or "Infinity". It is recorded as the NUMERIC
 *    domain -- every `ToString(Number)` string -- and an obligation on a key
 *    is touched by it exactly when that key is such a string.
 * 3. An object's taint never masks the surface taint: a query asks both the
 *    object's own keys and the keys written on "any surface that might be an
 *    intrinsic or the global object".
 *
 * Symbol-keyed obligations are named `@@name` (`@@iterator`), after the
 * WELL-KNOWN symbols. No write ever records a symbol key by name, so such an
 * obligation is touched only by `every`.
 *
 * Proven program-created symbol keys have their own domain. They can name no
 * string or well-known member, but they can intercept a later write using a
 * program-created symbol. That absence obligation must observe these writes.
 */

/** @semanticCategory generic-primitive */
export type MutationKey =
  | { readonly kind: 'name'; readonly name: string }
  | { readonly kind: 'prefix'; readonly prefix: string }
  | { readonly kind: 'numeric' }
  | { readonly kind: 'program-symbol' }
  | { readonly kind: 'every' }

export const everyKey: MutationKey = { kind: 'every' }
export const numericKeys: MutationKey = { kind: 'numeric' }
export const programSymbolKeys: MutationKey = { kind: 'program-symbol' }
export const namedKey = (name: string): MutationKey => ({ kind: 'name', name })

/** @semanticCategory generic-primitive */
export interface MutationKeySet {
  readonly names: ReadonlySet<string>
  readonly prefixes?: ReadonlySet<string>
  /** Some `ToString(Number)` key: canonical numeric strings, "NaN" and "Infinity" included. */
  readonly numeric: boolean
  /** A symbol created by the stock Symbol factory or registry, never a well-known symbol. */
  readonly programSymbols?: boolean
  /** A key nobody can name: every key, prototype replacement included. */
  readonly every: boolean
}

/** Exactly the strings `ToPropertyKey` produces from some Number. "-0" is not one: `String(-0)` is "0". */
export const isCanonicalNumericKey = (key: string): boolean => String(Number(key)) === key

/** 7.1.21 CanonicalNumericIndexString restricted to array indices: "0" .. "4294967294", no other spelling. */
export const isArrayIndexKey = (key: string): boolean => {
  if (!isCanonicalNumericKey(key)) return false
  const value = Number(key)
  return Number.isInteger(value) && value >= 0 && value < 4294967295
}

/** The key a numeric LITERAL writes: `o[1.50]` writes "1.5", `o[0x10]` writes "16". */
export const numericLiteralKey = (text: string): string | null => {
  const value = Number(text.replace(/_/g, ''))
  return Number.isNaN(value) ? null : String(value)
}

/**
 * What a proof depends on. `names` are exact keys (methods it calls, keys it
 * proves absent); `arrayIndices` asks for every canonical array index at once
 * (a hole read consults the prototype chain for that index).
 * @semanticCategory generic-primitive
 */
export interface PrototypeKeyQuery {
  readonly names?: readonly string[]
  readonly prefix?: string
  readonly arrayIndices?: boolean
  /** Every ToString(Number) key, including fractions, infinities and NaN. */
  readonly numeric?: boolean
  /** Every program-created symbol, for inherited write-interception obligations. */
  readonly programSymbols?: boolean
}

/** A stable spelling of a query, for ledgers that deduplicate obligations. */
export const prototypeKeyQuerySignature = (query: PrototypeKeyQuery): string =>
  `${[...new Set(query.names ?? [])].sort().join(',')}${query.arrayIndices ? '|indices' : ''}${query.numeric ? '|numeric' : ''}${query.programSymbols ? '|program-symbols' : ''}${query.prefix === undefined ? '' : `|prefix:${JSON.stringify(query.prefix)}`}`

/** Does a write set reach any key the query depends on? `'all'` is the whole-object query. */
export const keySetTouches = (keys: MutationKeySet | undefined, query: PrototypeKeyQuery | 'all'): boolean => {
  if (!keys) return false
  if (keys.every) return true
  const prefixes = keys.prefixes?.size ? [...keys.prefixes] : null
  if (query === 'all') return keys.numeric || keys.programSymbols === true || keys.names.size > 0 || !!keys.prefixes?.size
  for (const name of query.names ?? []) {
    if (keys.names.has(name) || (keys.numeric && isCanonicalNumericKey(name)) || prefixes?.some((prefix) => name.startsWith(prefix)))
      return true
  }
  const prefix = query.prefix
  if (
    prefix !== undefined &&
    ([...keys.names].some((name) => name.startsWith(prefix)) ||
      prefixes?.some((written) => written.startsWith(prefix) || prefix.startsWith(written)) ||
      (keys.numeric && /^[-+.\deINafinty]*$/.test(prefix)))
  )
    return true
  if (query.arrayIndices && (keys.numeric || [...keys.names].some(isArrayIndexKey) || prefixes?.some((prefix) => /^\d*$/.test(prefix))))
    return true
  if (
    query.numeric &&
    (keys.numeric || [...keys.names].some(isCanonicalNumericKey) || prefixes?.some((prefix) => /^[-+.\deINafinty]*$/.test(prefix)))
  )
    return true
  if (query.programSymbols && keys.programSymbols) return true
  return false
}

/**
 * The sealed census. As a set it is the legacy view, kept so every consumer
 * that asks about a declaration identity keeps working unchanged:
 *
 * - `'*'` is present exactly when some surface may have been written under
 *   an unknown key (`surfaceKeys.every`);
 * - a declaration is present when anything at all was recorded against it --
 *   a host binding replaced, a member overwritten, a key added to an
 *   intrinsic prototype.
 *
 * Keys written through a receiver that might be ANY intrinsic surface are
 * NOT in the legacy view (they would be `'*'` there), which is why every
 * consumer that asks about an intrinsic object's contents must ask per key:
 * `intrinsicObjectKeysIntact`, or `intactIntrinsicPrototypeType` for the
 * whole-object question.
 * @semanticCategory generic-primitive
 */
// Production code queries it through `hasEntry`, not the inherited Set view:
// the native build dispatches a Set method only off a Set carrier, and this
// census is a Set subclass held through its interface.
export interface GlobalHostMutationTaint extends ReadonlySet<DeclarationId | '*'> {
  /** Whether this object identity, or `'*'` for the global surface, is tainted. */
  hasEntry(entry: DeclarationId | '*'): boolean
  /** Keys written on some receiver that may be the global object or any intrinsic object. */
  readonly surfaceKeys: MutationKeySet
  /** Source locations of the realm wildcard, or null when any origin escaped the census. */
  readonly surfaceWildcardSites?: ReadonlySet<ts.Node> | null
  /**
   * Whether an unknown-key write may have landed on the GLOBAL OBJECT itself. `'*'` is wider: it
   * also holds for a write whose receiver can only be some intrinsic object, never the global one.
   */
  readonly hasGlobalSurfaceWildcard?: () => boolean
  readonly surfaceNamedSitesOf?: (key: string) => ReadonlySet<ts.Node> | null | undefined
  readonly objectWildcardSitesOf?: (object: DeclarationId) => ReadonlySet<ts.Node> | null | undefined
  readonly objectWildcardIsArgumentOnlyAt?: (object: DeclarationId, site: ts.Node) => boolean
  readonly objectNamedSitesOf?: (object: DeclarationId, key: string) => ReadonlySet<ts.Node> | null | undefined
  /** Global slots the program might replace, independently of writes to the values they hold. */
  readonly reboundBindings: ReadonlySet<DeclarationId>
  readonly writtenGlobalNames: ReadonlySet<string>
  /** Named writes for which the checker could not identify a member. */
  readonly unresolvedMemberWrites?: ReadonlySet<string>
  /** Source sites behind each unresolved name. Null means an untracked source. */
  readonly unresolvedMemberWriteSites?: ReadonlyMap<string, ReadonlySet<ts.Node> | null>
  /** Located plain assignments whose receiver independently has no normal value. */
  readonly absentReceiverWriteSites?: ReadonlySet<ts.Node>
  /** Keys written on this specific object identity; `undefined` when nothing was. */
  readonly keysOf: (object: DeclarationId) => MutationKeySet | undefined
  /** Every object identity some key was written on: the set's entries other than `'*'`. */
  readonly taintedObjects: () => readonly DeclarationId[]
}

/**
 * TEMPORARY INSTRUMENT -- not for landing. `GEA_KEY_BLOCK_DEBUG=1` names, per
 * distinct outcome, WHICH of the three disjuncts refused and which key matched.
 * Suppressing the wildcard alone can leave the census diagnostics unchanged,
 * so the question this answers is whether the NAMED surface keys (a library's
 * own property names written through opaque receivers) are doing the
 * blocking on their own.
 */
const keyBlockDebug = process.env['GEA_KEY_BLOCK_DEBUG'] === '1'
const reportedKeyBlocks = new Set<string>()
const matchedKeys = (keys: MutationKeySet | undefined, query: PrototypeKeyQuery | 'all'): string =>
  !keys
    ? ''
    : keys.every
      ? 'every'
      : [
          ...(query === 'all' ? keys.names : (query.names ?? []).filter((name) => keys.names.has(name))),
          ...(keys.numeric && (query === 'all' || query.numeric || query.arrayIndices) ? ['|numeric'] : []),
          ...(keys.programSymbols && (query === 'all' || query.programSymbols) ? ['|program-symbols'] : [])
        ].join(',')

const omitLaterNamedWrites = (
  keys: MutationKeySet,
  query: PrototypeKeyQuery | 'all',
  sitesOf: (name: string) => ReadonlySet<ts.Node> | null | undefined,
  siteIsLater: (site: ts.Node) => boolean
): MutationKeySet => {
  let names: Set<string> | undefined
  for (const name of keys.names) {
    if (
      query !== 'all' &&
      !query.names?.includes(name) &&
      !(query.prefix !== undefined && name.startsWith(query.prefix)) &&
      !(query.numeric && isCanonicalNumericKey(name)) &&
      !(query.arrayIndices && isArrayIndexKey(name))
    )
      continue
    const sites = sitesOf(name)
    if (sites?.size && [...sites].every(siteIsLater)) (names ??= new Set(keys.names)).delete(name)
  }
  return names ? { ...keys, names } : keys
}

/**
 * May the program have replaced what this global binding holds? Asked about the global object's own
 * slots, so an unknown-key write onto a receiver that can only be some other intrinsic does not count.
 */
export const globalBindingMayBeReplaced = (taint: GlobalHostMutationTaint, declaration: DeclarationId): boolean =>
  (taint.hasGlobalSurfaceWildcard?.() ?? taint.hasEntry('*')) || taint.hasEntry(declaration)

/** May a proof that depends on `query` of this intrinsic object still stand? */
export const intrinsicObjectKeysIntact = (
  taint: GlobalHostMutationTaint,
  object: DeclarationId,
  query: PrototypeKeyQuery | 'all',
  wildcardProvenLater = false,
  objectSiteIsLater?: (site: ts.Node, argumentOnly?: true) => boolean,
  orderNamedWrites = false
): boolean => {
  const star = !wildcardProvenLater && taint.hasEntry('*')
  let surfaceKeys = wildcardProvenLater ? { ...taint.surfaceKeys, every: false } : taint.surfaceKeys
  if (orderNamedWrites && objectSiteIsLater && taint.surfaceNamedSitesOf)
    surfaceKeys = omitLaterNamedWrites(surfaceKeys, query, taint.surfaceNamedSitesOf, objectSiteIsLater)
  const surface = keySetTouches(surfaceKeys, query)
  let ownKeys = taint.keysOf(object)
  if (ownKeys?.every && objectSiteIsLater) {
    const sites = taint.objectWildcardSitesOf?.(object)
    if (
      sites?.size &&
      [...sites].every((site) => objectSiteIsLater(site, taint.objectWildcardIsArgumentOnlyAt?.(object, site) === true ? true : undefined))
    )
      ownKeys = { ...ownKeys, every: false }
  }
  if (orderNamedWrites && ownKeys?.names.size && objectSiteIsLater && taint.objectNamedSitesOf) {
    const sitesOf = taint.objectNamedSitesOf
    ownKeys = omitLaterNamedWrites(ownKeys, query, (name) => sitesOf(object, name), objectSiteIsLater)
  }
  const own = keySetTouches(ownKeys, query)
  if (keyBlockDebug && (star || surface || own)) {
    const asked = query === 'all' ? 'all' : prototypeKeyQuerySignature(query)
    // The OBJECT belongs in the line. Without it every blocked query on every
    // intrinsic collapsed into one row -- `own=true(every) asked=keys` says
    // that SOME object is wildcarded, not which, and the whole next question
    // (which arguments reach the objects a program's own obligations name) is
    // unreadable from it. It is also what makes the dedupe per object rather
    // than per outcome.
    const line = `[KEY-BLOCK] ${object} star=${star} surface=${surface}(${matchedKeys(taint.surfaceKeys, query)}) own=${own}(${matchedKeys(taint.keysOf(object), query)}) asked=${asked}`
    if (!reportedKeyBlocks.has(line)) {
      reportedKeyBlocks.add(line)
      process.stderr.write(`${line}\n`)
    }
  }
  return !star && !surface && !own
}

type MutableKeySet = { names: Set<string>; prefixes: Set<string>; numeric: boolean; programSymbols: boolean; every: boolean }
const emptyKeys = (): MutableKeySet => ({ names: new Set(), prefixes: new Set(), numeric: false, programSymbols: false, every: false })

/**
 * TEMPORARY EXPERIMENT -- not for landing. `GEA_NO_WILDCARD=1` drops every
 * `every`-kind key, at the ONE place all of them are recorded, so a single
 * run answers the question that decides what to work on next: with the
 * wildcard gone, do the census diagnostics clear, or do the NAMED surface
 * keys block them anyway? Guarding `markWildcard` alone was not enough
 * -- `taintIntrinsicMember` and `markIntrinsicPrototypeKeys` reach these two
 * methods with `everyKey` without passing through it.
 */
const dropsWildcardKeys = process.env['GEA_NO_WILDCARD'] === '1'
const wildcardStackDebug = process.env['GEA_WILDCARD_STACK'] === '1'
const reportedWildcardStacks = new Set<string>()

/** The census's builder and its sealed result. Every record goes through `taintObject`/`taintSurface`. */
export class HostMutationTaint extends Set<DeclarationId | '*'> implements GlobalHostMutationTaint {
  readonly writtenGlobalNames = new Set<string>()
  readonly unresolvedMemberWrites = new Set<string>()
  readonly unresolvedMemberWriteSites = new Map<string, Set<ts.Node> | null>()
  readonly absentReceiverWriteSites = new Set<ts.Node>()
  readonly #reboundBindings = new Set<DeclarationId>()
  readonly #surface: MutableKeySet = emptyKeys()
  #surfaceWildcardSites: Set<ts.Node> | null = new Set()
  #ordinarySurfaceWildcardSites: Set<ts.Node> | null = new Set()
  readonly #argumentSurfaceWildcardSites = new Set<ts.CallExpression>()
  #globalSurfaceWildcard = false
  readonly #globalOrdinarySurfaceWildcardSites = new Set<ts.Node>()
  readonly #surfaceNamedSites = new Map<string, Set<ts.Node> | null>()
  readonly #objects = new Map<DeclarationId, MutableKeySet>()
  readonly #objectWildcardSites = new Map<DeclarationId, Set<ts.Node> | null>()
  readonly #ordinaryObjectWildcardSites = new Map<DeclarationId, Set<ts.Node> | null>()
  readonly #argumentObjectWildcardSites = new Map<DeclarationId, Set<ts.CallExpression>>()
  readonly #objectNamedSites = new Map<DeclarationId, Map<string, Set<ts.Node> | null>>()

  get surfaceKeys(): MutationKeySet {
    return this.#surface
  }

  get surfaceWildcardSites(): ReadonlySet<ts.Node> | null {
    return this.#surfaceWildcardSites
  }
  readonly surfaceNamedSitesOf = (key: string): ReadonlySet<ts.Node> | null | undefined => this.#surfaceNamedSites.get(key)

  get reboundBindings(): ReadonlySet<DeclarationId> {
    return this.#reboundBindings
  }

  taintBinding(binding: DeclarationId): void {
    this.#reboundBindings.add(binding)
    this.taintObject(binding, everyKey)
  }

  readonly keysOf = (object: DeclarationId): MutationKeySet | undefined => this.#objects.get(object)
  readonly objectWildcardSitesOf = (object: DeclarationId): ReadonlySet<ts.Node> | null | undefined => this.#objectWildcardSites.get(object)
  readonly objectWildcardIsArgumentOnlyAt = (object: DeclarationId, site: ts.Node): boolean => {
    const argumentsAt: ReadonlySet<ts.Node> | undefined = this.#argumentObjectWildcardSites.get(object)
    if (!argumentsAt?.has(site)) return false
    const ordinary = this.#ordinaryObjectWildcardSites.get(object)
    return ordinary !== null && ordinary?.has(site) !== true
  }
  readonly objectNamedSitesOf = (object: DeclarationId, key: string): ReadonlySet<ts.Node> | null | undefined =>
    this.#objectNamedSites.get(object)?.get(key)

  hasEntry(entry: DeclarationId | '*'): boolean {
    return this.has(entry)
  }

  readonly hasGlobalSurfaceWildcard = (): boolean => this.#globalSurfaceWildcard

  readonly taintedObjects = (): readonly DeclarationId[] => {
    const objects: DeclarationId[] = []
    for (const [object] of this.#objects) objects.push(object)
    return objects
  }

  /** A legacy add carries no key, so it is the whole object (or, for `'*'`, every surface key). */
  override add(entry: DeclarationId | '*'): this {
    if (entry === '*') this.taintSurface(everyKey)
    else this.taintObject(entry, everyKey)
    return this
  }

  taintArgumentWildcard(object: DeclarationId, call: ts.CallExpression): void {
    this.#recordObject(object, everyKey, call, call)
  }

  taintObject(object: DeclarationId, key: MutationKey, site?: ts.Node): void {
    this.#recordObject(object, key, site)
  }

  #recordObject(object: DeclarationId, key: MutationKey, site?: ts.Node, argumentCall?: ts.CallExpression): void {
    if (key.kind === 'every' && dropsWildcardKeys) return
    if (key.kind === 'every') {
      recordNamedSite(this.#objectWildcardSites, object, site)
      if (argumentCall === undefined) recordNamedSite(this.#ordinaryObjectWildcardSites, object, site)
      else {
        let calls = this.#argumentObjectWildcardSites.get(object)
        if (!calls) this.#argumentObjectWildcardSites.set(object, (calls = new Set()))
        calls.add(argumentCall)
      }
    }
    if (key.kind === 'name') {
      let names = this.#objectNamedSites.get(object)
      if (!names) this.#objectNamedSites.set(object, (names = new Map()))
      recordNamedSite(names, key.name, site)
    }
    // TEMPORARY INSTRUMENT -- not for landing. `GEA_WILDCARD_STACK=1` names the
    // RULE that stamps `every` on an object, by capturing the compiler-side call
    // path once per distinct path. Reading the census for it does not work: the
    // `add` override below routes several unrelated rules through this one
    // method, so the site is only visible from the stack.
    if (key.kind === 'every' && wildcardStackDebug) {
      const stack = (new Error().stack ?? '')
        .split('\n')
        .slice(2, 9)
        .map((line) =>
          line
            .trim()
            .replace(/^at /, '')
            .replace(/ \(.*$/, '')
        )
        .join(' <- ')
      // Deduped by OBJECT AND stack, not by stack alone. One rule wildcards
      // many objects through one code path, so a stack-only memo printed the
      // first object it reached and swallowed every other -- which reads as
      // "one intrinsic is wildcarded" when the truth is "this loop wildcards
      // all of them". That is the shape of the answer, and it was invisible:
      // located a program's whole remaining census gap at ONE site only after
      // cross-checking the printed frames against the source by hand.
      const seen = `${object} :: ${stack}`
      if (!reportedWildcardStacks.has(seen)) {
        reportedWildcardStacks.add(seen)
        process.stderr.write(`[WILDCARD-STACK] ${object} :: ${stack}\n`)
      }
    }
    let keys = this.#objects.get(object)
    if (!keys) this.#objects.set(object, (keys = emptyKeys()))
    record(keys, key)
    super.add(object)
  }

  taintSurface(key: MutationKey, site?: ts.Node): void {
    this.#recordSurface(key, site)
  }

  taintArgumentSurfaceWildcard(call: ts.CallExpression): void {
    this.#recordSurface(everyKey, call, call)
  }

  /** An unknown-key write whose receiver may be an intrinsic object but provably not the global object. */
  taintIntrinsicSurfaceWildcard(site: ts.Node): void {
    this.#recordSurface(everyKey, site, undefined, true)
  }

  #recordSurface(key: MutationKey, site?: ts.Node, argumentCall?: ts.CallExpression, intrinsicOnly = false): void {
    if (key.kind === 'every' && dropsWildcardKeys) return
    if (key.kind === 'every') {
      if (!intrinsicOnly || site === undefined) {
        this.#globalSurfaceWildcard = true
        if (site !== undefined && argumentCall === undefined) this.#globalOrdinarySurfaceWildcardSites.add(site)
      }
      if (site === undefined) this.#surfaceWildcardSites = null
      else this.#surfaceWildcardSites?.add(site)
      if (argumentCall !== undefined) this.#argumentSurfaceWildcardSites.add(argumentCall)
      else if (site === undefined) this.#ordinarySurfaceWildcardSites = null
      else this.#ordinarySurfaceWildcardSites?.add(site)
    }
    if (key.kind === 'name') recordNamedSite(this.#surfaceNamedSites, key.name, site)
    record(this.#surface, key)
    if (this.#surface.every) super.add('*')
  }

  noteUnresolvedMemberWrite(name: string, site: ts.Node): void {
    const sites = this.unresolvedMemberWriteSites.get(name)
    if (sites) sites.add(site)
    else if (sites === undefined) this.unresolvedMemberWriteSites.set(name, this.unresolvedMemberWrites.has(name) ? null : new Set([site]))
    this.unresolvedMemberWrites.add(name)
  }

  /** Copy a sealed census into this (shared, pre-allocated) one without losing a key. */
  absorb(
    other: GlobalHostMutationTaint,
    excludedArgumentWildcards?: ReadonlySet<ts.CallExpression>,
    excludedArgumentSurfaceWildcards?: ReadonlySet<ts.CallExpression>
  ): void {
    for (const name of other.writtenGlobalNames) this.writtenGlobalNames.add(name)
    for (const name of other.unresolvedMemberWrites ?? []) {
      const sites = other.unresolvedMemberWriteSites?.get(name)
      if (sites?.size) for (const site of sites) this.noteUnresolvedMemberWrite(name, site)
      else {
        this.unresolvedMemberWrites.add(name)
        this.unresolvedMemberWriteSites.set(name, null)
      }
    }
    for (const binding of other.reboundBindings) this.#reboundBindings.add(binding)
    const surface = other.surfaceKeys
    for (const name of surface.names) {
      const sites = other.surfaceNamedSitesOf?.(name)
      if (!sites?.size) this.taintSurface(namedKey(name))
      else for (const site of sites) this.taintSurface(namedKey(name), site)
    }
    for (const prefix of surface.prefixes ?? []) this.taintSurface({ kind: 'prefix', prefix })
    if (surface.numeric) this.taintSurface(numericKeys)
    if (surface.programSymbols) this.taintSurface(programSymbolKeys)
    if (surface.every) {
      if (other instanceof HostMutationTaint) {
        const sites = other.#ordinarySurfaceWildcardSites
        if (sites === null) this.taintSurface(everyKey)
        else
          for (const site of sites)
            if (other.#globalOrdinarySurfaceWildcardSites.has(site)) this.taintSurface(everyKey, site)
            else this.taintIntrinsicSurfaceWildcard(site)
        for (const call of other.#argumentSurfaceWildcardSites)
          if (!excludedArgumentSurfaceWildcards?.has(call)) this.taintArgumentSurfaceWildcard(call)
      } else {
        const sites = other.surfaceWildcardSites
        if (!sites?.size) this.taintSurface(everyKey)
        else for (const site of sites) this.taintSurface(everyKey, site)
      }
    }
    // The census's entries, read off its object table rather than iterated as
    // a Set: a `'*'` entry is `surface.every`, already absorbed above, and the
    // native build has no conversion from a Set subclass to a Set to iterate.
    for (const entry of other.taintedObjects()) {
      const keys = other.keysOf(entry)
      if (!keys) {
        this.taintObject(entry, everyKey)
        continue
      }
      for (const name of keys.names) {
        const sites = other.objectNamedSitesOf?.(entry, name)
        if (!sites?.size) this.taintObject(entry, namedKey(name))
        else for (const site of sites) this.taintObject(entry, namedKey(name), site)
      }
      for (const prefix of keys.prefixes ?? []) this.taintObject(entry, { kind: 'prefix', prefix })
      if (keys.numeric) this.taintObject(entry, numericKeys)
      if (keys.programSymbols) this.taintObject(entry, programSymbolKeys)
      if (keys.every || (keys.names.size === 0 && !keys.prefixes?.size && !keys.numeric && !keys.programSymbols)) {
        if (other instanceof HostMutationTaint) {
          const sites = other.#ordinaryObjectWildcardSites.get(entry)
          if (sites === null) this.taintObject(entry, everyKey)
          else if (sites) for (const site of sites) this.taintObject(entry, everyKey, site)
          for (const call of other.#argumentObjectWildcardSites.get(entry) ?? [])
            if (!excludedArgumentWildcards?.has(call)) this.taintArgumentWildcard(entry, call)
        } else {
          const sites = other.objectWildcardSitesOf?.(entry)
          if (!sites?.size) this.taintObject(entry, everyKey)
          else for (const site of sites) this.taintObject(entry, everyKey, site)
        }
      }
    }
  }
}

const recordNamedSite = <Key>(names: Map<Key, Set<ts.Node> | null>, key: Key, site?: ts.Node): void => {
  const sites = names.get(key)
  if (site === undefined) names.set(key, null)
  else if (sites) sites.add(site)
  else if (sites === undefined) names.set(key, new Set([site]))
}

const record = (keys: MutableKeySet, key: MutationKey): void => {
  if (key.kind === 'every') keys.every = true
  else if (key.kind === 'numeric') keys.numeric = true
  else if (key.kind === 'program-symbol') keys.programSymbols = true
  else if (key.kind === 'prefix') keys.prefixes.add(key.prefix)
  else keys.names.add(key.name)
}
