import type { StructuralTypeId } from '../../identity/ids.js'
import { structuralShapeKey, type StructuralShape, type StructuralType } from './structural-types.js'

/**
 * The interning table for structural types.
 *
 * Interning is what makes structural identity decidable: two shapes are the
 * same type exactly when they intern to the same id. Recursion is handled by
 * anchoring: a declared shape reserves its id before its members are built, so
 * a member that refers back to the declaration resolves to an id that already
 * exists instead of recursing forever.
 *
 * An id is a counter, never the shape's key. A key names the whole shape, and a
 * nested shape's key contains its members' keys -- so embedding the key in the
 * id would make identity strings grow with the depth of the type, and every
 * consumer that concatenates two of them grow quadratically. The key stays in
 * the interning map, where it is compared once.
 */

/**
 * An anchor and whether this call is the one that reserved it.
 *
 * `fresh` is the whole answer to "may I complete this?", and it has to come
 * from the table because the table is the only thing that knows. A caller
 * keeping its own set of anchors-it-has-marked is a second authority over one
 * fact, and the two drift: an anchor completed by one walk and then unmarked by
 * another walk's unwind reads as "not completed" and gets built a second time,
 * which `complete` then refuses.
 */
export interface AnchorReservation {
  readonly id: StructuralTypeId
  /** True exactly when this call created the reservation, so this caller owns completing or abandoning it. */
  readonly fresh: boolean
}

export interface StructuralTypeTable {
  /** Intern a shape and return its canonical identity. */
  readonly intern: (shape: StructuralShape) => StructuralTypeId
  /**
   * Reserve the identity of a recursive declared shape before its members are
   * known, then complete it. A shape must be completed before the table seals;
   * an anchor left open is a normalization defect, not an unresolved type.
   */
  readonly anchor: (declarationKey: string) => AnchorReservation
  readonly complete: (id: StructuralTypeId, shape: StructuralShape) => void
  /**
   * Give up on an anchor whose walk was abandoned.
   *
   * A walk can be unwound before it completes an anchor it reserved -- a
   * self-referential type retrying an outer entry does exactly that
   * (`semantics/normalize/structural-self-reference.ts`) -- and the retry does
   * not always reach the same anchor again: a declared anchor's key embeds its
   * type arguments' ids, and those change when a member that interned as a
   * union the first time anchors the second. So the reservation would sit open
   * forever and the table would refuse to seal.
   *
   * The id is not deleted: shapes interned during the abandoned walk still name
   * it, and reading one must answer rather than throw. It is completed with an
   * `unresolved` shape saying exactly what happened, and its *key* is released
   * so a retry that asks for the same key gets a fresh, completable anchor.
   */
  readonly abandon: (id: StructuralTypeId) => void
  /**
   * Release an anchor's KEY without touching its completed shape, so a later
   * `anchor()` call for the same declaration mints a fresh id instead of
   * reusing this one.
   *
   * Different from `abandon`: this anchor did not fail -- it completed, and
   * its shape stays exactly as built, valid forever for anyone who already
   * captured this id. The hazard is narrower and only visible from outside the
   * table: this anchor's build may have read another anchor's id while that
   * OTHER anchor was still open (a legitimate self-reference at the time), and
   * that other anchor has since been abandoned and, on retry, completes under
   * a *different* id. Reusing this anchor's key would keep handing out a
   * shape that cites the abandoned id forever, even though the retry produced
   * a correct answer nobody asked for again. The caller (`structural.ts`)
   * knows which ids were touched inside a failed attempt's journal and calls
   * this for every one of them; only the ones that are still an anchor key
   * (i.e. really were built by `anchor()`, not `intern()`) do anything -- a
   * plain content-addressed shape has no such key to release, so this is a
   * no-op for it and safe to call unconditionally.
   */
  readonly releaseKey: (id: StructuralTypeId) => void
  /**
   * Make a second declaration key name an anchor that already exists.
   *
   * A declared name reached through the self-referential retry anchors under
   * the retry's own key, because its type arguments cannot be computed before
   * the anchor exists (`type Tree = Map<string, Tree>`). Once they can, the
   * ordinary declared path would key the same instantiation by those
   * arguments and mint a twin -- `Map<string, Tree>` from `new Map()` beside
   * the alias's own `Map<string, Tree>` -- which derives as a second carrier
   * no conversion joins. Binding the declared key to the retry's anchor makes
   * both roads one id. The key is released with the anchor's own, and may be
   * bound while the anchor is still open -- the body walk is exactly where the
   * twin would otherwise be minted.
   */
  readonly bindAnchorKey: (declarationKey: string, id: StructuralTypeId) => void
  readonly get: (id: StructuralTypeId) => StructuralType
  /**
   * Whether this id is an anchor reserved and not yet completed -- the one
   * state `get` cannot answer. A walk that inspects the shapes behind ids it
   * was handed while sibling anchors are still open (`structural.ts`'s family
   * layout, flattening a member's union) asks this first.
   */
  readonly isOpen: (id: StructuralTypeId) => boolean
  /** Whether the shape at this id reaches an anchor a frame abandoned. See the implementation. */
  readonly citesAbandoned: (id: StructuralTypeId) => boolean
  /** Whether a memoized layout can still be reused after a recursive walk abandoned an anchor. */
  readonly reusable: (id: StructuralTypeId) => boolean
  /** The id the next reservation or new shape will get, as an ordinal: what `releaseCitingAbandonedSince` scopes a sweep by. */
  readonly watermark: () => number
  /**
   * Releases every completed id minted at or after `mark` whose shape reaches,
   * through ids minted at or after `mark`, an anchor some frame abandoned.
   * See the implementation for why the journal of remembered checker types
   * is not enough.
   */
  readonly releaseCitingAbandonedSince: (mark: number) => void
  readonly seal: () => ReadonlyMap<StructuralTypeId, StructuralType>
}

export const createStructuralTypeTable = (): StructuralTypeTable => {
  const byKey = new Map<string, StructuralTypeId>()
  // The reverse of `byKey`, kept in lockstep. `abandon` and `releaseKey` both
  // need "what key does this id currently own, if any" -- without this, that
  // question is a linear scan of `byKey`, paid on every rollback entry.
  const idToKey = new Map<StructuralTypeId, string>()
  const byId = new Map<StructuralTypeId, StructuralShape>()
  // The CONTENT key a completed anchor also owns, kept apart from `idToKey`
  // because an anchor owns two keys at once: `anchor:<declaration>`, which is
  // what recursion resolves through, and its shape's own canonical key, which
  // is what makes it findable by anyone who builds the identical shape later.
  const contentKeys = new Map<StructuralTypeId, string>()
  const openAnchors = new Set<StructuralTypeId>()
  // Extra anchor keys `bindAnchorKey` pointed at an existing id.
  const boundKeys = new Map<StructuralTypeId, string[]>()
  // Which anchors were given up on, and under which key. Kept only so the
  // completion guard below can say *why* an anchor is closed: "abandoned" and
  // "completed twice" are different defects with different fixes, and one
  // message covering both sends the reader to the wrong one.
  const abandoned = new Map<StructuralTypeId, string>()
  const watchedRecordFields = process.env['GEA_RECORD_LAYOUT_FIELDS_DEBUG']?.split(',')
  const traceRecordLayout = (stage: string, id: StructuralTypeId, shape: StructuralShape): void => {
    if (!watchedRecordFields || shape.kind !== 'object' || watchedRecordFields.length !== shape.members.length) return
    if (!shape.members.every((member, index) => member.key.kind === 'string' && member.key.value === watchedRecordFields[index])) return
    process.stderr.write(
      `[RECORD-LAYOUT] ${stage} ${id} ${JSON.stringify(shape.members.map((member) => [member.key, member.type]))}\n` +
        `${new Error().stack ?? ''}\n`
    )
  }
  // A monotonic counter, never `byKey.size`: `abandon` releases a key, and a
  // size-derived id would then hand the next shape an id already in use --
  // two unrelated types under one identity, which is not a wrong answer this
  // table could ever notice.
  let nextId = 0
  let sealed = false

  const requireOpen = (): void => {
    if (sealed) throw new Error('structural type table is sealed; interning a new shape after seal would create a second answer')
  }

  // Union is associative: a synthesized (A | B | undefined) | C | null
  // names the same values as A | B | C | undefined | null. Keeping the inner
  // union as an arm hides one absence from carrier selection and gives the
  // same type different identities depending on how inference grouped it.
  // A recursive alias reserves a declared id before filling its body. Once
  // filled, that union participates just like a direct one: adding undefined
  // to a nullable alias must keep both absence tags visible. Open anchors
  // and references inside object/class members or containers remain intact.
  const canonicalShape = (shape: StructuralShape): StructuralShape => {
    if (shape.kind !== 'union') return shape
    const members = new Set<StructuralTypeId>()
    const expanding = new Set<StructuralTypeId>()
    const visit = (id: StructuralTypeId): void => {
      const anchor = byId.get(id)
      const member = anchor?.kind === 'declared' && anchor.body !== null ? byId.get(anchor.body) : anchor
      if (member?.kind !== 'union' || expanding.has(id)) {
        members.add(id)
        return
      }
      expanding.add(id)
      for (const child of member.members) visit(child)
      expanding.delete(id)
    }
    for (const member of shape.members) visit(member)
    const joined = joinedNumberWidths([...members])
    // A union the width join left with one member is that member.
    if (joined.length === 1 && members.size > 1) return byId.get(joined[0]!) ?? { kind: 'union', members: joined }
    return { kind: 'union', members: joined }
  }

  // `int` and `i32` are numbers the program promises are integers of a width
  // (`semantics/declared-integers.ts`), so a union of widths is the widest of
  // them: `cond ? a - b : room` with `a - b` a `number` and `room` an `int` is
  // a `number`. Kept as separate arms, it became a tagged union of two number
  // carriers that no arithmetic accepts.
  //
  // `f32` is a Number of another kind: no integer width holds every float32
  // and float32 holds no integer width past 2^24, so it joins only into a
  // `number` member (which holds every value of each) and otherwise keeps its
  // own arm.
  const numberWidths: readonly string[] = ['int32', 'int64', 'number']
  const joinedNumberWidths = (members: readonly StructuralTypeId[]): readonly StructuralTypeId[] => {
    const hasNumber = members.some((id) => {
      const member = byId.get(id)
      return member?.kind === 'primitive' && member.primitive === 'number'
    })
    const widthOf = (id: StructuralTypeId): number => {
      const member = byId.get(id)
      if (member?.kind === 'primitive' && member.primitive === 'float32') return hasNumber ? 0 : -1
      return member?.kind === 'primitive' ? numberWidths.indexOf(member.primitive) : -1
    }
    const widest = Math.max(...members.map(widthOf))
    return widest < 0 ? members : members.filter((id) => widthOf(id) < 0 || widthOf(id) === widest)
  }

  const intern = (input: StructuralShape): StructuralTypeId => {
    requireOpen()
    const shape = canonicalShape(input)
    const key = structuralShapeKey(shape)
    const existing = byKey.get(key)
    if (existing) return existing
    const id = `type|${nextId++}` as StructuralTypeId
    byKey.set(key, id)
    idToKey.set(id, key)
    byId.set(id, shape)
    if (watchedRecordFields) traceRecordLayout('intern', id, shape)
    return id
  }

  const anchor = (declarationKey: string): AnchorReservation => {
    requireOpen()
    const key = `anchor:${declarationKey}`
    const existing = byKey.get(key)
    if (existing) return { id: existing, fresh: false }
    const id = `type|${nextId++}` as StructuralTypeId
    byKey.set(key, id)
    idToKey.set(id, key)
    openAnchors.add(id)
    return { id, fresh: true }
  }

  const keyOf = (id: StructuralTypeId): string | null => idToKey.get(id) ?? null

  const complete = (id: StructuralTypeId, input: StructuralShape): void => {
    requireOpen()
    if (!openAnchors.delete(id)) {
      const why = abandoned.has(id)
        ? `it was abandoned (key ${abandoned.get(id) ?? ''})`
        : `it was already completed (key ${keyOf(id) ?? '<released>'})`
      throw new Error(`structural type ${id} is not an open anchor and cannot be completed: ${why}`)
    }
    const shape = canonicalShape(input)
    byId.set(id, shape)
    if (watchedRecordFields) traceRecordLayout('complete', id, shape)
    // An anchor is reserved by DECLARATION and completed with CONTENT, and
    // until this line the content was never addressable: `intern` looks a
    // shape up by `structuralShapeKey`, `complete` only wrote `byId`, so the
    // very next `intern` of the identical shape missed and minted a second
    // id for it. One type, two ids -- and every consumer keyed on the id then
    // sees two carriers where the language has one, which is the
    // "field X is stored as ... and this read publishes ..." refusal with two
    // sides that print the same thing.
    //
    // Measured on one program: a handler union's own call signature was
    // anchored as `type|955` and re-interned as `type|1307`, which split a
    // `Result` tuple, `add`/`match` member conventions and a cached-result
    // cell into twins in five separate refusals.
    //
    // Nominal identity is not at risk: `declared`, `class-instance`,
    // `class-constructor` and `object-anchor` all carry their declaration in
    // their key, so two declarations with identical bodies keep two ids. What
    // this merges is what has no nominal identity to lose -- a signature, an
    // object body -- which is exactly what interning is for.
    //
    // An existing owner wins. A structurally identical shape interned WHILE
    // this anchor was open is already the id everything built since then
    // cites, and re-pointing the key would make `byKey` disagree with what is
    // already in the graph. The anchor stays reachable by its own key either
    // way.
    const contentKey = structuralShapeKey(shape)
    if (!byKey.has(contentKey)) {
      byKey.set(contentKey, id)
      contentKeys.set(id, contentKey)
    }
  }

  const abandon = (id: StructuralTypeId): void => {
    requireOpen()
    if (!openAnchors.delete(id)) return
    const realKey = idToKey.get(id)
    const key = realKey ?? '<key already released>'
    abandoned.set(id, key)
    if (realKey) {
      idToKey.delete(id)
      byKey.delete(realKey)
    }
    for (const bound of boundKeys.get(id) ?? []) if (byKey.get(bound) === id) byKey.delete(bound)
    boundKeys.delete(id)
    // The key travels into the reason. An abandoned anchor is only ever seen
    // downstream as an unresolved member of some other shape, and without the
    // key that report names neither the type that was being walked nor the
    // declaration it came from -- which is the whole question when one shows up.
    byId.set(id, { kind: 'unresolved', reason: `a walk reserved this anchor for ${key} and was unwound before completing it` })
  }

  /**
   * Whether the shape at `id` reaches, through any of the ids it names, an
   * anchor some frame gave up on.
   *
   * This is the question `releaseKey`'s only caller actually has. An unwound
   * walk has to withdraw the shapes it built *on an abandoned sibling* --
   * those cite an id that is now an `unresolved` stub -- but withdrawing the
   * rest is not conservative, it MINTS DUPLICATES: an anchor whose key is
   * released and whose declaration is walked again by a later specialization
   * view gets a second id for one type, and every consumer keyed on the id
   * then sees two carriers where the language has one. Measured on one program:
   * `Headers` held three ids and `Request` two, which is where
   * `binding-read-conversion:function-value-dispatch(...)->...(identical...)`
   * came from -- a conversion between a carrier and itself, unsatisfiable
   * because there is nothing to convert.
   *
   * A structural scan rather than a per-kind walk: this answers a diagnostic
   * question about ids a shape happens to name, not a semantic one about what
   * a shape MEANS, so it must not go stale when a shape kind gains a field --
   * which is exactly what a hand-maintained enumeration would do.
   */
  const forEachCitedId = (shape: StructuralShape, visit: (id: StructuralTypeId) => void): void => {
    const scan = (value: unknown): void => {
      if (typeof value === 'string') {
        if (/^type\|\d+$/.test(value)) visit(value as StructuralTypeId)
        return
      }
      if (Array.isArray(value)) {
        for (const element of value) scan(element)
        return
      }
      if (value !== null && typeof value === 'object') for (const element of Object.values(value)) scan(element)
    }
    scan(shape)
  }
  // A shape is written once per id (`intern`, or `complete`/`abandon` of an
  // anchor that had none), so the ids it cites never change and the scan that
  // finds them runs once per id rather than once per question.
  const citedIds = new Map<StructuralTypeId, readonly StructuralTypeId[]>()
  const citedIdsOf = (id: StructuralTypeId, shape: StructuralShape): readonly StructuralTypeId[] => {
    let cited = citedIds.get(id)
    if (!cited) {
      const found: StructuralTypeId[] = []
      forEachCitedId(shape, (next) => found.push(next))
      citedIds.set(id, (cited = found))
    }
    return cited
  }
  // Both answers are permanent once known. `abandoned` only grows and shapes
  // never change, so reaching an abandoned id stays true. A reach that met no
  // open anchor is closed -- nothing in it can gain a citation or be abandoned
  // later, since only open anchors are -- so every id it visited stays false.
  const citingAbandoned = new Set<StructuralTypeId>()
  const closedClean = new Set<StructuralTypeId>()
  const citesAbandoned = (id: StructuralTypeId): boolean => {
    if (citingAbandoned.has(id)) return true
    if (closedClean.has(id)) return false
    const seen = new Set<StructuralTypeId>()
    const pending: StructuralTypeId[] = [id]
    let closed = true
    while (pending.length > 0) {
      const next = pending.pop()
      if (next === undefined || seen.has(next)) continue
      seen.add(next)
      if (abandoned.has(next) || citingAbandoned.has(next)) {
        citingAbandoned.add(id)
        return true
      }
      if (closedClean.has(next)) continue
      if (openAnchors.has(next)) closed = false
      const shape = byId.get(next)
      if (!shape) continue
      for (const cited of citedIdsOf(next, shape)) pending.push(cited)
    }
    if (closed) for (const visited of seen) closedClean.add(visited)
    return false
  }
  const reuseChecks = new Map<StructuralTypeId, number>()
  const reusable = (id: StructuralTypeId): boolean => {
    if (abandoned.size === 0 || reuseChecks.get(id) === abandoned.size) return true
    if (citesAbandoned(id)) return false
    if (openAnchors.size === 0) reuseChecks.set(id, abandoned.size)
    return true
  }

  const watermark = (): number => nextId

  /**
   * The rest of an unwound walk's withdrawal: every id the failed attempt
   * minted that now stands on an abandoned sibling, not only the ones a
   * remembered checker type maps to.
   *
   * The walk's journal names checker types, so an anchor no checker type is
   * remembered under -- an interface family's shared layout
   * (`interface-family:<key>`), which every member of the family completes
   * with as its body -- was never released. Its members were, because their
   * shapes reach the abandoned stub THROUGH that layout; the retry then
   * re-reserved each member, found the very same layout under its unreleased
   * key, and completed it with a shape identical to the released one. Two
   * ids for one declared type: measured on the compiler's own sources,
   * `ts.Node` and 25 more family members each held two, which split every
   * record holding a node (`{ site: ts.Node }` inside a generic `push<K, V>`
   * copy against the same record outside it) and every generic class filled
   * with one (`SmallSet<AliasTerm>` grouped as two layouts).
   *
   * Scoped to ids at or after `mark`, the ordinal the failed attempt started
   * at: an older shape cannot name an anchor reserved after it was built, so
   * nothing older can stand on an anchor this attempt abandoned, and the
   * sweep stays proportional to the attempt rather than to the table. Exact
   * on cycles: badness spreads backwards from the abandoned ids along the
   * citations, never forwards through a memo a cycle could leave stale.
   */
  const releaseCitingAbandonedSince = (mark: number): void => {
    requireOpen()
    if (abandoned.size === 0) return
    const ordinalOf = (id: StructuralTypeId): number => Number(id.slice('type|'.length))
    const citedBy = new Map<StructuralTypeId, StructuralTypeId[]>()
    const bad: StructuralTypeId[] = []
    const recent: StructuralTypeId[] = []
    for (let ordinal = mark; ordinal < nextId; ordinal++) {
      const id = `type|${ordinal}` as StructuralTypeId
      if (abandoned.has(id)) {
        bad.push(id)
        continue
      }
      const shape = openAnchors.has(id) ? undefined : byId.get(id)
      if (!shape) continue
      recent.push(id)
      forEachCitedId(shape, (cited) => {
        if (ordinalOf(cited) < mark) return
        const citers = citedBy.get(cited)
        if (citers) citers.push(id)
        else citedBy.set(cited, [id])
      })
    }
    if (bad.length === 0) return
    const tainted = new Set<StructuralTypeId>(bad)
    while (bad.length > 0) {
      const next = bad.pop()!
      for (const citer of citedBy.get(next) ?? []) {
        if (tainted.has(citer)) continue
        tainted.add(citer)
        bad.push(citer)
      }
    }
    for (const id of recent) if (tainted.has(id)) releaseKey(id)
  }

  const releaseKey = (id: StructuralTypeId): void => {
    requireOpen()
    // An anchor still open belongs to `abandon`, not this: it has not
    // completed yet, and releasing its key out from under an in-flight build
    // would let a second, concurrent reservation mint a duplicate anchor for
    // the same declaration. Every caller of `releaseKey` only ever names an
    // id whose build already returned (see the docstring), so this is a
    // defensive no-op, not a path this table expects to take.
    if (openAnchors.has(id)) return
    // Both keys, for the one reason this function exists: nothing may reach
    // this id by name again. Leaving the content key behind would keep
    // handing it out to every later build of the identical shape, which is
    // precisely the "keeps citing an abandoned id forever" hazard the
    // docstring describes, reached by the other road.
    const contentKey = contentKeys.get(id)
    if (contentKey !== undefined) {
      contentKeys.delete(id)
      byKey.delete(contentKey)
    }
    for (const bound of boundKeys.get(id) ?? []) if (byKey.get(bound) === id) byKey.delete(bound)
    boundKeys.delete(id)
    const key = idToKey.get(id)
    if (!key || !key.startsWith('anchor:')) return
    idToKey.delete(id)
    byKey.delete(key)
  }

  const bindAnchorKey = (declarationKey: string, id: StructuralTypeId): void => {
    requireOpen()
    const key = `anchor:${declarationKey}`
    if (byKey.has(key) || (!byId.has(id) && !openAnchors.has(id))) return
    byKey.set(key, id)
    boundKeys.set(id, [...(boundKeys.get(id) ?? []), key])
  }

  const get = (id: StructuralTypeId): StructuralType => {
    const shape = byId.get(id)
    if (!shape) throw new Error(`structural type ${id} was referenced before it was interned`)
    return { id, shape }
  }

  /**
   * Every id that cites an abandoned anchor, the anchors included. An unwound
   * walk withdraws what it can name (`releaseCitingAbandonedSince`, the
   * journal), but a shape completed inside the failed attempt -- a declared
   * instantiation like `MessageEvent<any>` whose `source` member read a
   * sibling anchor while that sibling was still open -- keeps its id after
   * its key is released. The retry builds a live copy under a new id; this
   * set is how the sealed table tells the two apart.
   */
  const withdrawnIds = (): ReadonlySet<StructuralTypeId> => {
    const withdrawn = new Set<StructuralTypeId>(abandoned.keys())
    if (withdrawn.size === 0) return withdrawn
    const citedBy = new Map<StructuralTypeId, StructuralTypeId[]>()
    for (const [id, shape] of byId)
      forEachCitedId(shape, (cited) => {
        const citers = citedBy.get(cited)
        if (citers) citers.push(id)
        else citedBy.set(cited, [id])
      })
    const pending = [...withdrawn]
    while (pending.length > 0) {
      const next = pending.pop()!
      for (const citer of citedBy.get(next) ?? []) {
        if (withdrawn.has(citer)) continue
        withdrawn.add(citer)
        pending.push(citer)
      }
    }
    return withdrawn
  }

  const seal = (): ReadonlyMap<StructuralTypeId, StructuralType> => {
    if (openAnchors.size > 0) {
      throw new Error(
        `structural type table sealed with ${openAnchors.size} incomplete recursive anchor(s): ${[...openAnchors].join(', ')}`
      )
    }
    sealed = true
    const withdrawn = withdrawnIds()
    const result = new Map<StructuralTypeId, StructuralType>()
    for (const [id, shape] of byId)
      result.set(id, Object.freeze(withdrawn.has(id) ? { id, shape, withdrawn: true as const } : { id, shape }))
    return result
  }

  const isOpen = (id: StructuralTypeId): boolean => openAnchors.has(id)

  return {
    intern,
    anchor,
    complete,
    abandon,
    citesAbandoned,
    reusable,
    watermark,
    releaseCitingAbandonedSince,
    releaseKey,
    bindAnchorKey,
    get,
    isOpen,
    seal
  }
}
