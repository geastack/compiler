/** A lazily expanded graph solved as strongly connected components. */
export interface DependencyComponentNode<K, R> {
  /** Facts local to this node are complete, without assuming dependencies. */
  readonly locallyComplete: boolean
  /** Every node whose answer this node requires. */
  readonly dependencies: readonly K[]
  /** Terminal reasons that made this node locally incomplete. */
  readonly causes?: readonly R[]
  /** Domain-specific grounding witness, used by the seeded-origin policy. */
  readonly seed?: boolean
  /** Grounding domains that must have a witness if this node is in a cycle. */
  readonly groundingRequirements?: readonly DependencyGroundingDomain[]
  /** Domain-specific witnesses local to this node. */
  readonly groundingSeeds?: readonly DependencyGroundingDomain[]
  /**
   * Edges that may carry the named grounding domain. Each edge must also be a
   * regular dependency. Untagged dependencies never propagate grounding.
   */
  readonly groundingDependencies?: readonly {
    readonly domain: DependencyGroundingDomain
    readonly dependency: K
  }[]
  /**
   * More grounding edges, all carrying `groundingDomain`, given as their
   * dependencies alone (see `DependencyGroundingKeys`). They follow
   * `groundingDependencies` in edge order.
   */
  readonly groundingDomain?: DependencyGroundingDomain
  readonly groundingKeys?: DependencyGroundingKeys<K>
}

export type DependencyGroundingDomain = string | symbol

/**
 * Grounding dependencies in one domain: a lone key as itself, more in an
 * array (a key that is itself an array goes inside one). A seal is kept for
 * the life of the solve, and a 48K-line app's ~100K grounded seals carry
 * ~147K edges in its one domain: a `{ domain, dependency }` record per edge is
 * 40 bytes, and a one-element array 56 more to hold a pointer.
 */
export type DependencyGroundingKeys<K> = K | readonly K[]
const NO_GROUNDING_KEYS: readonly never[] = []
const groundingKeysOf = <K>(node: {
  readonly groundingDomain?: DependencyGroundingDomain
  readonly groundingKeys?: DependencyGroundingKeys<K>
}): readonly K[] => {
  const keys = node.groundingKeys
  if (keys === undefined) return NO_GROUNDING_KEYS
  // Fail closed: keys with no domain to carry are a malformed node, not an empty one.
  if (node.groundingDomain === undefined) throw new Error('grounding keys need a grounding domain')
  return Array.isArray(keys) ? (keys as readonly K[]) : [keys as K]
}

export type DependencyComponentMode = 'all-dependencies' | 'seeded-origin' | 'grounding-domains'

export type DependencyRootCause<K, R> =
  | { readonly kind: 'opaque'; readonly root: K; readonly cause: R; readonly path: readonly K[] }
  | { readonly kind: 'incomplete-node'; readonly root: K; readonly path: readonly K[] }
  | { readonly kind: 'unseeded-cycle'; readonly members: readonly K[]; readonly path: readonly K[] }
  | {
      readonly kind: 'unseeded-cycle'
      readonly domain: DependencyGroundingDomain
      readonly members: readonly K[]
      /** The members whose own grounding requirement no walk witnessed: where to look. */
      readonly unmet: readonly K[]
      readonly path: readonly K[]
    }

export interface DependencyComponentResult<K, R> {
  readonly status: 'complete' | 'refused'
  /** Legacy aggregate witness flag retained for seeded-origin clients. */
  readonly grounded: boolean
  /** Witness domains reached over explicitly labelled edges. */
  readonly groundedDomains: ReadonlySet<DependencyGroundingDomain>
  /** Find an opaque cause without materializing dependency paths. */
  readonly hasOpaqueCause: (matches: (cause: R) => boolean) => boolean
  /** Materialize root causes and one shortest dependency path to each only when needed. */
  readonly explain: (limit?: number) => readonly DependencyRootCause<K, R>[]
}

/**
 * Solve a lazily discovered dependency graph. `all-dependencies` admits a
 * recursive component when every member has complete local facts and every
 * dependency outside it is complete. `seeded-origin` preserves the legacy
 * seed rule. `grounding-domains` enforces only domains required by members of
 * a cycle and propagates witnesses over explicitly labelled dependency edges.
 * An acyclic unseeded node remains a complete, vacuous answer.
 */
export const dependencyComponentSolver = <K, R>(
  expand: (key: K) => DependencyComponentNode<K, R>,
  mode: DependencyComponentMode,
  stopOnRefusal = false
): ((key: K) => DependencyComponentResult<K, R>) => {
  interface Expanded extends ComponentSlot {
    readonly node: DependencyComponentNode<K, R>
  }
  const expanded = new Map<K, Expanded>()
  const engine = componentEngine<K, R, Expanded>(
    {
      slotOf: (key) => {
        let slot = expanded.get(key)
        if (slot === undefined)
          expanded.set(
            key,
            (slot = {
              node: expand(key),
              componentRead: false,
              componentAnswer: null,
              groundedInNoDomain: false,
              groundedInFirstDomain: UNSETTLED
            })
          )
        return slot
      },
      existingSlotOf: (key) => expanded.get(key),
      localOf: (slot) => slot.node,
      dependenciesOf: (slot) => slot.node.dependencies
    },
    mode
  )
  return (key) => engine.solve(key, stopOnRefusal)
}

// The four answers a solved node can have, shared: a fresh pair per node was
// ~200K objects on a 48K-line app, and every reader only reads them.
type ComponentAnswer = { readonly status: 'complete' | 'refused'; readonly grounded: boolean }
const componentAnswers = {
  completeGrounded: Object.freeze({ status: 'complete', grounded: true }),
  complete: Object.freeze({ status: 'complete', grounded: false }),
  refusedGrounded: Object.freeze({ status: 'refused', grounded: true }),
  refused: Object.freeze({ status: 'refused', grounded: false })
} as const
const componentAnswer = (complete: boolean, grounded: boolean): ComponentAnswer =>
  complete
    ? grounded
      ? componentAnswers.completeGrounded
      : componentAnswers.complete
    : grounded
      ? componentAnswers.refusedGrounded
      : componentAnswers.refused

/** What `explain` needs of a component: kept only for one that has something to explain. */
interface Component<K> {
  readonly members: readonly K[]
  readonly unseededCycle: boolean
  readonly unseededDomains: ReadonlySet<DependencyGroundingDomain>
  readonly unmet: readonly K[]
}

/**
 * What the component solve remembers about one node, kept on the record the
 * caller already holds for that node rather than in maps of its own. Five
 * maps keyed by node (the expanded node as a copy of the caller's facts, its
 * answer, its component, its grounding, and whether it was expanded) were
 * each a hash entry per node of a graph that, on a 48K-line app, has ~224K
 * nodes: ~80 MB, a quarter of the whole solver.
 */
interface ComponentSlot {
  /** A cached answer has read this node (`invalidate` stops at a node no answer read). */
  componentRead: boolean
  componentAnswer: ComponentAnswer | null
  /** `groundingDomainsFrom` settled on no domain, the answer nearly every node it reaches has. */
  groundedInNoDomain: boolean
  /** `groundedFor`'s settled answer for the first domain the engine walks (`GroundedIn`). */
  groundedInFirstDomain: GroundedIn
}
/**
 * Whether a node reaches a witness of a domain: not settled, or settled
 * either way. Kept on the node for the first domain the engine walks (there
 * is one in this compiler), where a table of settled nodes per domain held
 * an entry per value-origin node -- ~60K on a 48K-line app.
 */
type GroundedIn = 0 | 1 | 2
const UNSETTLED = 0
const GROUNDED = 1
const UNGROUNDED = 2

type ComponentLocalFacts<K, R> = Omit<DependencyComponentNode<K, R>, 'dependencies'>

/**
 * The graph a component solve reads, through the caller's own records: its
 * local facts and its required edges are read live, never copied. A copy per
 * node was a second object and a second dependency array for every node.
 * Reading live is the same answer because a cached answer only stands while
 * nothing it read has changed: the caller invalidates every node whose local
 * facts or required edges moved before it solves again.
 */
interface ComponentGraph<K, R, S extends ComponentSlot> {
  /** The node's record, created if need be. */
  readonly slotOf: (key: K) => S
  /** The node's record, only if it already exists. */
  readonly existingSlotOf: (key: K) => S | undefined
  readonly localOf: (slot: S) => ComponentLocalFacts<K, R>
  /** Required edges, in the order they were first required. */
  readonly dependenciesOf: (slot: S) => Iterable<K>
}

/**
 * The same solver, plus eviction for a graph that keeps growing underneath it.
 * `invalidate` forgets every cached answer that could have read a changed
 * node: the changed nodes themselves and everything that reaches them over
 * required edges. A node nothing cached ever read cannot have contributed
 * to a cached answer, so the walk stops there. Every other answer is a pure
 * function of nodes that did not change, and stays.
 */
const componentEngine = <K, R, S extends ComponentSlot>(
  graph: ComponentGraph<K, R, S>,
  mode: DependencyComponentMode
): {
  readonly solve: (key: K, stopOnRefusal?: boolean) => DependencyComponentResult<K, R>
  readonly invalidate: (changed: Iterable<K>, requiredDependentsOf: (key: K) => Iterable<K>) => void
} => {
  // No `groundedDomains` in an answer. It is a pure function of the graph
  // (`groundingDomainsFrom`, memoized per node), never of how components
  // closed, so storing it per node only meant computing it for every node of
  // every component -- the whole value-origin subgraph walked ~115,000 times
  // on a large program -- when the only places it can change an answer are a
  // cyclic component's requirement check and the published result of a node
  // someone actually asks about.
  const { existingSlotOf, localOf, dependenciesOf } = graph
  // `groundingDomainsFrom`'s memo: a bit of the node for the empty answer and
  // this table for any other. A field per node holding the set was ~1.8 MB on
  // a 48K-line app's source-value solve (~224K nodes), and a table holding
  // every answer was as large again, since ~45K of them are the empty one.
  const domainsByRoot = new Map<K, ReadonlySet<DependencyGroundingDomain>>()
  const nodeOf = (key: K): S => {
    const slot = graph.slotOf(key)
    if (!slot.componentRead) {
      slot.componentRead = true
      // Checked here, once per node, rather than inside the grounding walk.
      // There it was `dependencies.includes(...)` per grounding edge, so a node
      // carrying g grounding edges over d required ones paid g*d comparisons --
      // and paid them again for every root whose walk reached it. One Set of
      // the node's own dependencies answers all g in O(d + g), and moving the
      // check to expansion makes it cover EVERY node the solver sees instead of
      // only the ones some grounding walk happened to reach.
      const local = localOf(slot)
      const grounding = local.groundingDependencies
      const keyed = groundingKeysOf(local)
      if ((grounding !== undefined && grounding.length > 0) || keyed.length > 0) {
        const declared = new Set<K>(dependenciesOf(slot))
        for (const edge of grounding ?? [])
          if (!declared.has(edge.dependency)) throw new Error('grounding dependency must also be a closure dependency')
        for (const dependency of keyed)
          if (!declared.has(dependency)) throw new Error('grounding dependency must also be a closure dependency')
      }
    }
    return slot
  }

  /**
   * Grounding walks only the domain-labelled subgraph, never all closure edges.
   *
   * One walk, labelled by the domain of the edge it arrived on -- not a walk to
   * collect the domain universe followed by a per-domain walk to search it. The
   * collecting walk visited every node reachable over ANY grounding edge and
   * could not stop early, because its purpose was to enumerate; the searching
   * walk stops at the first witness. In this compiler there is exactly one
   * domain (`source-value-session.ts`'s `VALUE_ORIGIN`), so the enumeration
   * pass was a full traversal of the value-origin subgraph -- repeated for
   * every node of every component -- to rediscover the single domain the
   * search was about to walk anyway.
   *
   * Dropping it is answer-preserving, not an approximation. A domain can only
   * enter the result by being witnessed on a path of its OWN edges from the
   * root, so the domains the enumeration pass added from a node's
   * `groundingRequirements`, or from an edge of some other domain, could never
   * survive the search: the search would walk no edge of such a domain out of
   * the root and would find nothing but the root's own seeds -- which are
   * admitted here unconditionally, before any edge is walked.
   */
  const NO_DOMAINS: ReadonlySet<DependencyGroundingDomain> = new Set()
  // A node's published grounding is kept for the life of its answer and is
  // nearly always one domain (this compiler has one): one shared set per
  // domain, not one per grounded node.
  const singleDomains = new Map<DependencyGroundingDomain, ReadonlySet<DependencyGroundingDomain>>()
  const onlyDomain = (domain: DependencyGroundingDomain): ReadonlySet<DependencyGroundingDomain> => {
    let set = singleDomains.get(domain)
    if (set === undefined) singleDomains.set(domain, (set = new Set([domain])))
    return set
  }
  const NO_MEMBERS: readonly K[] = []
  /**
   * Only the components `explain` has something to say about -- an unseeded
   * cycle or an unmet grounding domain -- which is nearly none of them:
   * `explain` reads a component for those two facts alone, so a members list
   * kept for every component was ~190K arrays for nothing.
   */
  const explained = new Map<K, Component<K>>()
  /**
   * Whether a node reaches a witness of `domain` over edges labelled with
   * `domain`, for every node any walk has settled. A node's own seed counts.
   *
   * This is what makes the walk below linear in the graph rather than in
   * (nodes asked x nodes reached). A per-root search that remembered only
   * its root's answer re-walked the same region from every member of a
   * cyclic component; on a large program the component is most of the graph
   * and a region with no witness in it is walked whole, once per member --
   * quadratic, and the reason a solve that had already converged never
   * finished. One walk settles every node it reaches: the region it visits is
   * closed under the domain's edges (an edge leaving it ends at a node already
   * settled), so each visited node's answer is exactly "a witness is reachable
   * inside the region or through a settled node", which a backward pass from
   * the witnesses decides for all of them at once.
   *
   * Invalidated with everything else: a domain edge is also a required edge
   * (checked in `nodeOf`), so a node whose answer could have read a changed
   * node is one of the required dependents `invalidate` already evicts.
   */
  let firstDomain: DependencyGroundingDomain | undefined
  const groundedIn = new Map<DependencyGroundingDomain, Map<K, boolean>>()
  // A settled node is one a walk visited, so it has a slot (`nodeOf`).
  const settledIn = (
    domain: DependencyGroundingDomain
  ): { readonly get: (key: K) => boolean | undefined; readonly set: (key: K, grounded: boolean) => void } => {
    firstDomain ??= domain
    if (domain === firstDomain)
      return {
        get: (key) => {
          const code = existingSlotOf(key)?.groundedInFirstDomain ?? UNSETTLED
          return code === UNSETTLED ? undefined : code === GROUNDED
        },
        set: (key, grounded) => {
          existingSlotOf(key)!.groundedInFirstDomain = grounded ? GROUNDED : UNGROUNDED
        }
      }
    let table = groundedIn.get(domain)
    if (table === undefined) groundedIn.set(domain, (table = new Map()))
    const settled = table
    return { get: (key) => settled.get(key), set: (key, grounded) => void settled.set(key, grounded) }
  }
  const groundedFor = (domain: DependencyGroundingDomain, start: K): boolean => {
    const settled = settledIn(domain)
    const known = settled.get(start)
    if (known !== undefined) return known
    // Forward over the domain's edges, stopping at settled nodes.
    const region: K[] = [start]
    const inRegion = new Set<K>(region)
    const predecessors = new Map<K, K[]>()
    const witnesses: K[] = []
    // One grounding edge of `key` in this domain: true when it reaches a settled witness, which ends `key`'s edges.
    const follow = (key: K, dependency: K): boolean => {
      const answer = settled.get(dependency)
      if (answer === true) {
        witnesses.push(key)
        return true
      }
      if (answer === false) return false
      let incoming = predecessors.get(dependency)
      if (incoming === undefined) predecessors.set(dependency, (incoming = []))
      incoming.push(key)
      if (!inRegion.has(dependency)) {
        inRegion.add(dependency)
        region.push(dependency)
      }
      return false
    }
    for (let cursor = 0; cursor < region.length; cursor++) {
      const key = region[cursor]!
      const local = localOf(nodeOf(key))
      if (local.groundingSeeds?.includes(domain)) {
        witnesses.push(key)
        continue
      }
      let witnessed = false
      for (const edge of local.groundingDependencies ?? []) if (edge.domain === domain && (witnessed = follow(key, edge.dependency))) break
      if (!witnessed && local.groundingDomain === domain)
        for (const dependency of groundingKeysOf(local)) if (follow(key, dependency)) break
    }
    // Backward from the witnesses: everything that reaches one is grounded.
    const grounded = new Set<K>(witnesses)
    for (let cursor = 0; cursor < witnesses.length; cursor++)
      for (const predecessor of predecessors.get(witnesses[cursor]!) ?? [])
        if (!grounded.has(predecessor)) {
          grounded.add(predecessor)
          witnesses.push(predecessor)
        }
    for (const key of region) settled.set(key, grounded.has(key))
    return grounded.has(start)
  }
  const groundingDomainsFrom = (root: K): ReadonlySet<DependencyGroundingDomain> => {
    const rootSlot = nodeOf(root)
    if (rootSlot.groundedInNoDomain) return NO_DOMAINS
    const known = domainsByRoot.get(root)
    if (known !== undefined) return known
    const rootNode = localOf(rootSlot)
    // A node that neither witnesses a domain nor labels an edge with one can
    // only ever answer the empty set, and that is most of them: `seeded-origin`
    // clients (`seeded-origins.ts`) never set a grounding field at all, and a
    // solver is built per query there. Answering without allocating a walk is
    // what keeps this off that path entirely.
    if (!rootNode.groundingSeeds?.length && !rootNode.groundingDependencies?.length && groundingKeysOf(rootNode).length === 0) {
      rootSlot.groundedInNoDomain = true
      return NO_DOMAINS
    }
    // The root's own seeds, whatever their domain, and each domain one of its
    // edges is labelled with when that edge leads to a witness of it.
    const found = new Set<DependencyGroundingDomain>(rootNode.groundingSeeds ?? [])
    for (const edge of rootNode.groundingDependencies ?? [])
      if (!found.has(edge.domain) && groundedFor(edge.domain, edge.dependency)) found.add(edge.domain)
    const keyedDomain = rootNode.groundingDomain
    for (const dependency of groundingKeysOf(rootNode))
      if (!found.has(keyedDomain!) && groundedFor(keyedDomain!, dependency)) found.add(keyedDomain!)
    const answer = found.size === 0 ? NO_DOMAINS : found.size === 1 ? onlyDomain(found.values().next().value!) : found
    if (answer === NO_DOMAINS) rootSlot.groundedInNoDomain = true
    else domainsByRoot.set(root, answer)
    return answer
  }

  const hasOpaqueCauseFrom = (root: K, matches: (cause: R) => boolean): boolean => {
    const seen = new Set<K>([root])
    const queue = [root]
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const slot = nodeOf(queue[cursor]!)
      const node = localOf(slot)
      if (!node.locallyComplete && node.causes?.some(matches)) return true
      for (const dependency of dependenciesOf(slot)) {
        if (seen.has(dependency)) continue
        seen.add(dependency)
        queue.push(dependency)
      }
    }
    return false
  }

  const explainFrom = (root: K, limit = Infinity): readonly DependencyRootCause<K, R>[] => {
    const seen = new Set<K>([root])
    const queue = [root]
    const parents = [-1]
    const pathTo = (position: number): readonly K[] => {
      const path: K[] = []
      for (let step = position; step !== -1; step = parents[step]!) path.push(queue[step]!)
      return path.reverse()
    }
    const emittedCycles = new Set<Component<K>>()
    const emittedDomainCycles = new Map<Component<K>, Set<DependencyGroundingDomain>>()
    const causes: DependencyRootCause<K, R>[] = []
    for (let cursor = 0; cursor < queue.length && causes.length < limit; cursor++) {
      const key = queue[cursor]!
      const slot = nodeOf(key)
      const node = localOf(slot)
      let path: readonly K[] | undefined
      const reasons = node.causes ?? []
      if (!node.locallyComplete) {
        if (reasons.length === 0) {
          causes.push({ kind: 'incomplete-node', root: key, path: (path ??= pathTo(cursor)) })
        } else {
          for (const cause of reasons.length === 1 ? reasons : new Set(reasons)) {
            causes.push({ kind: 'opaque', root: key, cause, path: (path ??= pathTo(cursor)) })
          }
        }
      }
      const component = explained.get(key)
      if (component?.unseededCycle && !emittedCycles.has(component)) {
        emittedCycles.add(component)
        causes.push({ kind: 'unseeded-cycle', members: component.members, path: (path ??= pathTo(cursor)) })
      }
      if (component?.unseededDomains.size) {
        let emitted = emittedDomainCycles.get(component)
        if (!emitted) emittedDomainCycles.set(component, (emitted = new Set()))
        for (const domain of component.unseededDomains) {
          if (emitted.has(domain)) continue
          emitted.add(domain)
          causes.push({
            kind: 'unseeded-cycle',
            domain,
            members: component.members,
            unmet: component.unmet,
            path: (path ??= pathTo(cursor))
          })
        }
      }
      for (const dependency of dependenciesOf(slot)) {
        if (seen.has(dependency)) continue
        seen.add(dependency)
        queue.push(dependency)
        parents.push(cursor)
      }
    }
    return causes.length <= limit ? causes : causes.slice(0, limit)
  }

  /**
   * A node's published grounding, computed when someone asks for it rather than
   * when its component closed. Same function, same memo, same answer: the walk
   * reads only nodes whose facts cannot change while the memo stands, so when
   * it runs cannot change what it returns. In `grounding-domains` mode the
   * legacy aggregate flag is the domain set's emptiness, exactly as the
   * component loop used to record it; in the other modes it stays the seed
   * witness that loop computes.
   *
   * A plain object, not one with accessors. Deferring these two fields behind
   * getters was tried and cost 4.7% of a whole compile in this one function:
   * a result is built for every top-level query, a solver is built per query,
   * and an object literal carrying accessors is far more expensive to create
   * than one carrying values. The walk itself is memoized and answers the
   * no-grounding case without allocating, which is the cheap half anyway.
   */
  const noOpaqueCause = (): false => false
  const publish = (root: K, known: ComponentAnswer): DependencyComponentResult<K, R> => {
    const groundedDomains = groundingDomainsFrom(root)
    return {
      status: known.status,
      grounded: mode === 'grounding-domains' ? groundedDomains.size > 0 : known.grounded,
      groundedDomains,
      hasOpaqueCause: known.status === 'complete' ? noOpaqueCause : (matches) => hasOpaqueCauseFrom(root, matches),
      explain: (limit) => explainFrom(root, limit)
    }
  }

  const answerOf = (key: K): ComponentAnswer | null => existingSlotOf(key)?.componentAnswer ?? null

  const solve = (root: K, stopOnRefusal = false): DependencyComponentResult<K, R> => {
    const known = answerOf(root)
    if (known !== null) return publish(root, known)

    const indices = new Map<K, number>()
    const low = new Map<K, number>()
    const stack: K[] = []
    const active = new Set<K>()
    let next = 0

    // The low-link is kept in a local for the length of the loop and written to
    // `low` once, on the way out. Nothing reads a node's low-link while its own
    // visit is running -- a back edge reads `indices`, and a tree edge reads the
    // child's low-link only after that child's visit has returned -- so the
    // read-modify-write through the map on every edge was three map operations
    // per edge to maintain a number only this frame could see.
    const visit = (key: K): boolean => {
      const slot = nodeOf(key)
      if (stopOnRefusal && !localOf(slot).locallyComplete) return false
      const index = next++
      indices.set(key, index)
      let lowest = index
      stack.push(key)
      active.add(key)
      for (const dependency of dependenciesOf(slot)) {
        const knownDependency = answerOf(dependency)
        if (knownDependency !== null) {
          if (stopOnRefusal && knownDependency.status === 'refused') return false
          continue
        }
        const seen = indices.get(dependency)
        if (seen === undefined) {
          if (!visit(dependency)) return false
          const reached = low.get(dependency)!
          if (reached < lowest) lowest = reached
        } else if (seen < lowest && active.has(dependency)) lowest = seen
      }
      low.set(key, lowest)
      if (lowest !== index) return true

      const members: K[] = []
      let member: K
      do {
        member = stack.pop()!
        active.delete(member)
        members.push(member)
      } while (member !== key)
      // A singleton component's only member is `key` itself, so membership is
      // an identity test. Most components are singletons, and building a Set to
      // ask one question about one element is the allocation that shows up.
      const memberSet = members.length === 1 ? null : new Set(members)
      let complete = true
      let grounded = false
      let cyclic = members.length > 1
      const unseededDomains = new Set<DependencyGroundingDomain>()
      const unmet: K[] = []
      for (const current of members) {
        const slot = nodeOf(current)
        const node = localOf(slot)
        complete &&= node.locallyComplete
        grounded ||= node.seed === true
        for (const dependency of dependenciesOf(slot)) {
          if (memberSet === null ? dependency === key : memberSet.has(dependency)) {
            cyclic = true
            continue
          }
          const dependencyResult = answerOf(dependency)
          complete &&= dependencyResult?.status === 'complete'
          grounded ||= dependencyResult?.grounded === true
        }
      }
      const unseededCycle = mode === 'seeded-origin' && complete && cyclic && !grounded
      if (unseededCycle) complete = false
      // Only a cyclic component can fail a grounding requirement -- an acyclic
      // node's requirement is discharged by the ordinary completeness rule --
      // so this is the one place the walk has to run before an answer is
      // published, and the members of one cycle are all it has to run for.
      if (mode === 'grounding-domains' && complete && cyclic) {
        for (const current of members) {
          const groundedForNode = groundingDomainsFrom(current)
          for (const domain of localOf(nodeOf(current)).groundingRequirements ?? []) {
            if (groundedForNode.has(domain)) continue
            unseededDomains.add(domain)
            unmet.push(current)
          }
        }
        if (unseededDomains.size > 0) complete = false
      }
      const component: Component<K> | null =
        unseededDomains.size > 0
          ? { members, unseededCycle, unseededDomains, unmet }
          : unseededCycle
            ? { members, unseededCycle, unseededDomains: NO_DOMAINS, unmet: NO_MEMBERS }
            : null
      const answer = componentAnswer(complete, grounded)
      for (const current of members) {
        nodeOf(current).componentAnswer = answer
        if (component !== null) explained.set(current, component)
      }
      return !stopOnRefusal || complete
    }

    if (!visit(root)) {
      // The witness is enough to refuse this admission. The unvisited graph
      // remains available to independent roots or a later explanation.
      return {
        ...componentAnswers.refused,
        groundedDomains: NO_DOMAINS,
        hasOpaqueCause: (matches) => solve(root).hasOpaqueCause(matches),
        explain: (limit) => solve(root).explain(limit)
      }
    }
    return publish(root, answerOf(root)!)
  }

  const invalidate = (changed: Iterable<K>, requiredDependentsOf: (key: K) => Iterable<K>): void => {
    const queue = [...changed]
    const seen = new Set<K>()
    for (let cursor = 0; cursor < queue.length; cursor++) {
      const key = queue[cursor]!
      if (seen.has(key)) continue
      seen.add(key)
      const slot = existingSlotOf(key)
      if (slot === undefined || !slot.componentRead) continue
      slot.componentRead = false
      slot.componentAnswer = null
      slot.groundedInNoDomain = false
      domainsByRoot.delete(key)
      slot.groundedInFirstDomain = UNSETTLED
      explained.delete(key)
      for (const settled of groundedIn.values()) settled.delete(key)
      for (const dependent of requiredDependentsOf(key)) queue.push(dependent)
    }
  }

  return { solve, invalidate }
}

/** A node whose fact set is transferred monotonically from discovered dependencies. */
/** Exact partitions read by one consumer accumulate. They limit notifications while the fact set and dependency remain complete. */
export type DependencyFactRead<K, V> = (dependency: K, partition?: string) => ReadonlySet<V>

/** Select an exact fact partition or every partition with the given prefix. */
export type DependencyFactPartition = string | { readonly prefix: string }

/** A discovery edge. An optional partition filters notifications, independent of completeness. */
export type DependencyFactObserve<K, V> = (dependency: K, partition?: DependencyFactPartition) => ReadonlySet<V>

/** Observe one fact's membership. Absence is provisional; a required read
 * still owns completeness and also upgrades the edge to a full observation. */
export type DependencyFactObserveHas<K, V> = (dependency: K, fact: V) => boolean
/** Observe whether the producer has any fact, without subscribing to later additions. */
export type DependencyFactObserveNonempty<K> = (dependency: K) => boolean

/** Require a dependency whose facts the transfer only adds wholesale to
 * its own result. Testing or filtering them requires an ordinary read. */
export type DependencyFactReadUnion<K, V> = (dependency: K) => ReadonlySet<V>

/** Require a dependency for completion without inspecting or subscribing to its facts. */
export type DependencyFactNeed<K> = (dependency: K) => void

/**
 * The reverse of `read`/`observe`: given a fact VALUE, the keys of every node
 * that holds it so far. `read`/`observe` name the dependency up front; this is
 * for the shape where the dependency is not knowable up front -- "which of an
 * unbounded candidate set holds this" -- which a per-key whole-program scan
 * inside a transfer is the usual symptom of. `unknownReadsOf` in
 * `source-value-session.ts` used to `observe` every computed-key read in a
 * large program from every one of its hundreds of containers, to ask a question that
 * does not depend on the key: whether the read's RECEIVER can be this
 * container. Asked in reverse, each container asks once, "who holds me",
 * instead of every container asking the same receivers again.
 *
 * Calling this still makes the caller a dependent, exactly as `observe`
 * would -- a node that comes to hold this fact LATER still wakes every past
 * caller, via a value-keyed subscription rather than a per-dependency edge.
 * Skipping that would mean a container that gains a holder only after this
 * ran publishes an incomplete answer forever: a silently wrong result, not a
 * slow one.
 *
 * Never becomes a required edge, and cannot: there is no dependency `K` here
 * to require -- the very thing being asked is which nodes hold this fact, not
 * whether one named node is complete. A consumer that needs this fact's
 * completeness must `read` a query that owns it directly.
 *
 * Only finds SEEDED nodes (`DependencyFactSolver.seed`), and only once they
 * have transferred. The candidate set is the caller's to name: a candidate
 * nothing else depends on would otherwise never be created, and a node that
 * merely happens to hold the same value is not a candidate. Indexing every
 * state instead made each call enumerate every holder in the program -- on
 * a large program, thousands of value queries holding one shared object, walked per
 * root per re-evaluation, a third of the whole first solve -- only for every
 * consumer to discard all but the seeded receivers it actually asked about.
 */
export interface DependencyFactPublisherScope<K> {
  /**
   * One shared node whose first transfer observes every candidate. It carries
   * their scheduling and admission dependencies without requiring their seals.
   */
  readonly observation: K
  /** Complete, immutable inventory for this lookup. Publishers still use `seed`. */
  readonly candidates: ReadonlyMap<K, unknown>
}

export type DependencyFactHoldersOf<K, V> = (fact: V, scope?: DependencyFactPublisherScope<K>) => Iterable<K>

/**
 * Both callbacks are handed the node's own key, so one definition object can
 * serve every node: a definition per node, closing over its key, was an object,
 * two closures and their context for the life of every node -- ~350 bytes a
 * node, ~80 MB on a 48K-line app.
 */
export interface DependencyFactDefinition<K, V, R> {
  /** Immutable fact partition. Undefined facts wake every partition reader. */
  readonly factPartition?: (producer: K, fact: V) => string | undefined
  /** Optional finer label for transfer profiling. It never schedules work. */
  readonly diagnosticTransferKind?: (key: K) => string | undefined
  /** Optional fact classification for aggregate first-wake profiling. */
  readonly diagnosticFirstWakeFact?: (
    producer: K,
    consumer: K,
    fact: V,
    subscription: 'membership' | 'union' | 'partition' | 'broad'
  ) => string | undefined
  /** One authored producer/consumer pair for bounded first-wake sampling. */
  readonly diagnosticWakeSite?: (
    producer: K,
    consumer: K
  ) => { readonly producer: object; readonly consumer: object; readonly describe: () => string } | null
  /** This node's dependencies schedule discovery only. Its local transfer
   * and seal do not depend on their facts, but admission still follows and
   * invalidates the same dependency edges. */
  readonly discoversOnly?: (key: K) => boolean
  /**
   * Add facts derivable now. `read` registers a required dependency, even when
   * its current fact set is empty. `observe` registers a discovery-only edge:
   * its facts are visible and it is revisited when they grow, but its local
   * completeness does not become a requirement of this node. Transfers must
   * be monotone: later reads may add facts, never retract them. If a transfer
   * relies on an observed node being complete, it must also call `read` for it.
   *
   * Declared `ReadonlySet<V>`, not `Iterable<V>`, on purpose. `propagate`
   * iterates this return value while it is still mutating the node's own
   * `facts` -- adding each yielded value before pulling the next one -- and
   * `read`/`observe` hand a dependency's `facts` out LIVE, with no defensive
   * copy (a copy per edge read was quadratic and unfinishable on a large
   * class; a copy per node doubled a large program's peak memory into a 4 GB
   * OOM -- see `factsFrom`). An `Iterable` return invites a generator, and a
   * generator's continuation runs interleaved with that iteration: for a
   * self- or mutually-cyclic node, a `read`/`observe` call made partway
   * through would see a partially-filled `facts` Set from the transfer pass
   * CURRENTLY IN PROGRESS instead of the stable snapshot taken when transfer
   * started, silently breaking the "transfers must be monotone" contract
   * above and making the answer depend on iteration order. Every
   * implementation already returns a materialised Set built before it
   * returns; this type makes that the only legal shape.
   */
  readonly transfer: (
    read: DependencyFactRead<K, V>,
    observe: DependencyFactObserve<K, V>,
    holdersOf: DependencyFactHoldersOf<K, V>,
    key: K,
    /** Report a local refusal that cannot disappear as facts accumulate. */
    refuse: () => void,
    observeHas: DependencyFactObserveHas<K, V>,
    readUnion: DependencyFactReadUnion<K, V>,
    need: DependencyFactNeed<K>,
    observeNonempty: DependencyFactObserveNonempty<K>
  ) => ReadonlySet<V>
  /**
   * Called only after transfer propagation reaches a fixed point. Calling
   * `read` or `observe` here registers that edge and causes propagation/sealing
   * to repeat. `read` makes the dependency closure-required; `observe` only
   * discovers it. This is where a domain decides whether all local alternatives
   * were accounted for and supplies terminal causes or a grounding witness.
   * A grounding dependency must be closure-required via `read`; observation
   * alone can never carry a grounding witness. `holdersOf` behaves like
   * `observe` here too: it can only ever grow what is locally complete, never
   * shrink it, and it cannot supply a grounding witness either.
   */
  readonly seal: (
    read: DependencyFactRead<K, V>,
    observe: DependencyFactObserve<K, V>,
    holdersOf: DependencyFactHoldersOf<K, V>,
    key: K,
    observeHas: DependencyFactObserveHas<K, V>,
    readUnion: DependencyFactReadUnion<K, V>,
    need: DependencyFactNeed<K>,
    observeNonempty: DependencyFactObserveNonempty<K>
  ) => {
    readonly locallyComplete: boolean
    /** A seal widened the transfer's local rule. Settle the new facts before publishing this seal. */
    readonly revisitTransfer?: true
    readonly causes?: readonly R[]
    readonly seed?: boolean
    readonly groundingRequirements?: readonly DependencyGroundingDomain[]
    readonly groundingSeeds?: readonly DependencyGroundingDomain[]
    readonly groundingDependencies?: readonly {
      readonly domain: DependencyGroundingDomain
      readonly dependency: K
    }[]
    readonly groundingDomain?: DependencyGroundingDomain
    readonly groundingKeys?: DependencyGroundingKeys<K>
  }
}

export type DependencyFactResult<K, V, R> =
  | {
      readonly status: 'complete'
      readonly grounded: boolean
      readonly groundedDomains: ReadonlySet<DependencyGroundingDomain>
      readonly facts: ReadonlySet<V>
      readonly hasOpaqueCause: (matches: (cause: R) => boolean) => boolean
      readonly explain: (limit?: number) => readonly DependencyRootCause<K, R>[]
    }
  | {
      readonly status: 'refused'
      readonly grounded: boolean
      readonly groundedDomains: ReadonlySet<DependencyGroundingDomain>
      readonly hasOpaqueCause: (matches: (cause: R) => boolean) => boolean
      readonly explain: (limit?: number) => readonly DependencyRootCause<K, R>[]
    }

/**
 * Demand-discover and monotonically propagate generic fact sets, then seal the
 * discovered graph with `dependencyComponentSolver`. Empty reads during
 * propagation are pending values, not refusals; only `seal` can mark a node
 * locally incomplete. Public facts are exposed only for a complete result.
 *
 * Keys and fact values must have stable identity/equality for the lifetime of
 * the solver. A consumer must ensure its transfer reaches a finite fixed point.
 */
/**
 * A solve, plus the proof graph it already holds.
 *
 * A consumer that walks "what did this node read" must not keep its own copy
 * of the answer: the solver records every required edge anyway, and the second
 * copy is a whole duplicate dependency graph -- on a large program, ~115,000
 * nodes per solve, enough to exhaust the heap a few solves in.
 */
export interface DependencyFactSolver<K, V, R> {
  readonly solve: (key: K) => DependencyFactResult<K, V, R>
  /** A null answer proves refusal without collecting every explanatory cause. */
  readonly solveForAdmission: (key: K) => DependencyFactResult<K, V, R> | null
  /** Read existing permanent refusal witnesses without scheduling any work. */
  readonly permanentRefusalPathsOf: (key: K) => readonly (readonly K[])[]
  readonly requiredDependenciesOf: (key: K) => Iterable<K>
  readonly observedDependenciesOf: (key: K) => Iterable<K>
  readonly hasKnownFact: (key: K, value: V) => boolean
  readonly wakePairSummary?: () => string
  readonly workCounts: () => {
    readonly states: number
    readonly transfers: number
    readonly seals: number
    readonly requiredVisits: number
    readonly observedVisits: number
    readonly observedPasses: number
    readonly observedScopeRestarts: number
    readonly observedRequirementOnlyPasses: number
    readonly observedInvalidationOnlyPasses: number
    readonly observedAbandonedPasses: number
    readonly admissionCuts: number
    readonly globalTransfers: number
    readonly holderFallbacks: number
    readonly transferKinds?: ReadonlyMap<string, readonly [number, number]>
    readonly wakePairs?: ReadonlyMap<string, Readonly<WakePair>>
  }
  /**
   * Materialise a node and schedule its transfer, without creating any edge
   * to it from anywhere.
   *
   * `holdersOf` only ever finds nodes that already exist, because it has
   * nothing to expand from -- it is handed a fact value, not a key. A caller
   * that builds a fixed candidate list up front (every computed-key receiver in the
   * program) used to force each candidate into existence as a SIDE EFFECT
   * of subscribing to it with `observe`; inverting the question removes the
   * subscription but does not remove the need for the candidate to exist and
   * have run at least once. This is that need, named: create-and-schedule
   * with no subscriber, so `seed`ing a whole candidate list costs one
   * scheduling operation per candidate and stores zero edges, instead of one
   * stored edge per (candidate, asker) pair. Seeding is also what makes a
   * node a candidate: `holdersOf` answers over seeded nodes only.
   */
  readonly seed: (key: K) => void
}

/**
 * A small edge collection of states: none, a lone state, or an exactly sized
 * array (grown by `concat`; `push` onto a one-element array reserves 17 slots).
 * A state is a `FactState`, never an array, Map or Set, so the forms are told
 * apart by those tests alone.
 */
type EdgeStates<S extends object> = S | readonly S[] | null
/** Past this many entries an edge collection becomes a hash table: a lookup is a linear scan below it. */
const SMALL_EDGES = 8
/** How far ahead of its last edge read `observedState` looks before asking the dependency. */
const CURSOR_WINDOW = 4
/**
 * Whether two equally sized fact collections hold the same facts in the same
 * order. Stepping two iterators by hand allocated a result object per fact on
 * each side, several percent of a large solve's allocation; an array side is
 * indexed instead, and only a set against a set steps one iterator by hand.
 */
const sameOrder = <V>(mine: Iterable<V> & object, theirs: Iterable<V> & object): boolean => {
  const indexed = Array.isArray(theirs) ? (theirs as readonly V[]) : Array.isArray(mine) ? (mine as readonly V[]) : null
  if (indexed !== null) {
    let index = 0
    for (const fact of indexed === theirs ? mine : theirs) if (fact !== indexed[index++]) return false
    return true
  }
  const right = (theirs as Set<V>).values()
  for (const fact of mine) if (fact !== right.next().value) return false
  return true
}

const edgeCount = (edges: unknown): number =>
  edges === null ? 0 : edges instanceof Map || edges instanceof Set ? edges.size : Array.isArray(edges) ? edges.length : 1
const NO_EDGE_STATES: readonly never[] = []
const edgeStates = <S extends object>(edges: EdgeStates<S> | Set<S>): Iterable<S> =>
  edges === null ? NO_EDGE_STATES : edges instanceof Set || Array.isArray(edges) ? (edges as Iterable<S>) : [edges as S]
const withDependent = <S extends object>(edges: EdgeStates<S> | Set<S>, state: S): EdgeStates<S> | Set<S> => {
  if (edges === null) return state
  if (edges instanceof Set) return edges.add(state)
  const small = Array.isArray(edges) ? (edges as readonly S[]) : [edges as S]
  return small.length < SMALL_EDGES ? small.concat([state]) : new Set(small).add(state)
}

const edgeHas = <S extends object>(edges: EdgeStates<S> | Set<S>, state: S): boolean =>
  edges === null
    ? false
    : edges instanceof Set
      ? edges.has(state)
      : Array.isArray(edges)
        ? (edges as readonly S[]).includes(state)
        : edges === state
/** `withDependent` for a collection that may already hold `state`. */
const withMember = <S extends object>(edges: EdgeStates<S> | Set<S>, state: S): EdgeStates<S> | Set<S> =>
  edgeHas(edges, state) ? edges : withDependent(edges, state)

const withoutDependent = <S extends object>(edges: EdgeStates<S> | Set<S>, state: S): EdgeStates<S> | Set<S> => {
  if (edges instanceof Set) {
    edges.delete(state)
    return edges.size === 0 ? null : edges
  }
  if (!Array.isArray(edges)) return edges === state ? null : edges
  const remaining = (edges as readonly S[]).filter((candidate) => candidate !== state)
  return remaining.length === 0 ? null : remaining.length === 1 ? remaining[0]! : remaining
}

type FactSeal<K, R> = ReturnType<DependencyFactDefinition<K, never, R>['seal']>

const NO_FACT: unique symbol = Symbol('no fact')
const NO_FACTS: ReadonlySet<never> = new Set()
const INDEXED = 1
const COMPONENT_READ = 2
/**
 * Every observed edge is required, in the order observed. ~151K of a
 * 48K-line app's ~155K states that require anything require exactly what
 * they observe: a second copy of the edge list, as keys, for each of them.
 */
const REQUIRES_OBSERVED = 4
/**
 * A state's component answer is one of the four shared `componentAnswers` or
 * none, so it is three bits of `flags` rather than a field: a field is 8 bytes
 * on each of a 48K-line app's ~224K states.
 */
const ANSWER_SHIFT = 3
const ANSWER_MASK = 7 << ANSWER_SHIFT
const answerCodes: readonly (ComponentAnswer | null)[] = [
  null,
  componentAnswers.completeGrounded,
  componentAnswers.complete,
  componentAnswers.refusedGrounded,
  componentAnswers.refused
]
/**
 * This state's fact collection may also be another state's, so it is copied
 * before it is written. ~23K of a 48K-line app's ~28K multi-fact states hold
 * the same facts, in the same order, as some other state -- 300K of 335K
 * entries -- mostly because a node forwards what it reads.
 */
const SHARED_FACTS = 64
/**
 * The required edges are some other list, kept by the solver beside its
 * states (`explicitRequired`) rather than in a field every state pays for:
 * ~4K states of ~224K.
 */
const EXPLICIT_REQUIRED = 128
/** `groundedInFirstDomain`, two bits of `flags`. */
const GROUNDED_SHIFT = 8
const GROUNDED_MASK = 3 << GROUNDED_SHIFT
/** `groundedInNoDomain`. */
const NO_GROUNDING_DOMAIN = 1 << 10
/** A key that is its own state (`keysAreStates`) has been made a node of the solver: `stateOf` has run for it. */
const MINTED = 1 << 11
const TRANSFER_PENDING = 1 << 12
const PROPAGATION_QUEUED = 1 << 13
const DISCOVERS_ONLY = 1 << 14
const SELECTIVE_DEPENDENTS = 1 << 15
/** One of the facts a state holds when it holds exactly one, told apart from the collection forms (see `FactState.facts`). */
const isLoneFact = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Set)

// Only multiply held backing sets need entries. An unreachable owner's
// count may remain until the backing set is collected. Overcounting can
// force an extra copy, but cannot let one live owner mutate another's facts.
const factSetOwners = new WeakMap<object, number>()
const releaseFactSet = (facts: object): boolean => {
  const owners = factSetOwners.get(facts)
  if (owners === undefined) return false
  if (owners === 2) factSetOwners.delete(facts)
  else factSetOwners.set(facts, owners - 1)
  return true
}

/**
 * A backing set may serve many forwarding states. Keep its lazy insertion
 * order with the backing set so every offset reader shares the same index.
 */
const factOrderTailEnabled = process.env.GEA_SOLVER_FACT_ORDER_TAIL === '1'
const factOrderDenseEnabled = !factOrderTailEnabled && process.env.GEA_SOLVER_FACT_ORDER_DENSE === '1'
const factOrderTailSize = 256
const denseFactOrderPageSize = 256
const denseFactOrderMinimum = 512
let factOrderTailHits = 0
let factOrderTailMisses = 0
let factOrderTailSkipped = 0
let factOrderTailSeeded = 0

/** Shared only by one solver's live states and backing tables. */
class FactOrdinalArena<V> {
  private readonly ordinals = new Map<V, number>()
  private readonly facts: V[] = []

  get size(): number {
    return this.facts.length
  }

  ordinalOf(fact: V): number {
    let found = this.ordinals.get(fact)
    if (found === undefined) {
      found = this.facts.length
      this.ordinals.set(fact, found)
      this.facts.push(fact)
    }
    return found
  }

  factAt(ordinal: number): V {
    return this.facts[ordinal]!
  }
}

const factOrdinalArenas = new WeakMap<object, FactOrdinalArena<unknown>>()
const factOrdinalArenaOf = <V>(state: object): FactOrdinalArena<V> | undefined =>
  factOrdinalArenas.get(state) as FactOrdinalArena<V> | undefined

class DenseFactOrder<V> {
  private readonly pages: Uint32Array[] = []
  length = 0

  constructor(private readonly arena: FactOrdinalArena<V>) {}

  get byteLength(): number {
    return this.pages.length * denseFactOrderPageSize * Uint32Array.BYTES_PER_ELEMENT
  }

  push(fact: V): void {
    const offset = this.length++ % denseFactOrderPageSize
    if (offset === 0) this.pages.push(new Uint32Array(denseFactOrderPageSize))
    this.pages[this.pages.length - 1]![offset] = this.arena.ordinalOf(fact)
  }

  at(index: number): V {
    const ordinal = this.pages[Math.floor(index / denseFactOrderPageSize)]![index % denseFactOrderPageSize]!
    return this.arena.factAt(ordinal)
  }
}

class FactTable<V> extends Set<V> {
  order?: V[] | DenseFactOrder<V>

  orderedFacts(): readonly V[] | DenseFactOrder<V> {
    return (this.order ??= [...this])
  }

  private densify(arena: FactOrdinalArena<V>): void {
    const order = new DenseFactOrder(arena)
    for (const fact of this) order.push(fact)
    this.order = order
  }

  recordAppend(value: V, state: object): void {
    const order = this.order
    if (!order) return
    // Match Set's canonicalization of -0 in iteration.
    const fact = Object.is(value, -0) ? (0 as V) : value
    if (factOrderTailEnabled && Array.isArray(order)) {
      order[(this.size - 1) % factOrderTailSize] = fact
      return
    }
    if (factOrderDenseEnabled && this.size === denseFactOrderMinimum && Array.isArray(order)) {
      const arena = factOrdinalArenaOf<V>(state)
      if (arena) {
        this.densify(arena)
        return
      }
    }
    order.push(fact)
  }

  *denseFactsFrom(start: number, state: object): IterableIterator<V> {
    if (!this.order && this.size >= denseFactOrderMinimum) {
      const arena = factOrdinalArenaOf<V>(state)
      if (arena) this.densify(arena)
    }
    this.orderedFacts()
    // A live cursor can resume after this backing's order densifies.
    for (let index = start; index < this.size; index++) {
      const order = this.order!
      yield Array.isArray(order) ? order[index]! : order.at(index)
    }
  }

  *tailFactsFrom(start: number): IterableIterator<V> {
    let order = this.order
    if (!Array.isArray(order)) {
      this.order = order = []
      factOrderTailSeeded += this.size
      const floor = Math.max(0, this.size - factOrderTailSize)
      let index = 0
      for (const fact of this) {
        if (index >= floor) order[index % factOrderTailSize] = fact
        index++
      }
    }
    if (start >= this.size - order.length) factOrderTailHits++
    for (let index = start; index < this.size; index++) {
      // The iterator can be suspended while this backing table grows. If
      // its unread position rolls out of the ring, resume from the Set.
      if (index < this.size - order.length) {
        factOrderTailMisses++
        factOrderTailSkipped += index
        let next = 0
        for (const fact of this) if (next++ >= index) yield fact
        return
      }
      yield order[index % factOrderTailSize]!
    }
  }
}

/**
 * One node of a `dependencyFactSolver`, which is also its own fact set:
 * `read`/`observe` hand the state itself out as the node's live
 * `ReadonlySet`. A consumer may keep that set to compare its size later (the
 * own-key stamps in `source-value-session.ts`), so it has to be one object for
 * the node's life -- and the state already is.
 *
 * The facts are held inline while there is at most one, in a `Set` only from
 * the second. Half the nodes of a 48K-line app's solve hold no fact and a
 * third hold exactly one, and the smallest `Set` is a 152-byte hash table:
 * ~30 MB of tables for ~200K sets of at most one element. Iteration is in
 * insertion order and `has` is SameValueZero, as for a `Set`.
 *
 * A class, so ~224K instances share one shape and one copy of the methods,
 * and so its two booleans can share one field. Abstract over where the key
 * lives: a caller that interns one record per key can make that record the
 * state itself (`keysAreStates`), and a key record and a state per node were
 * two headers and a pointer each way -- ~9 MB on a 48K-line app.
 */
export abstract class FactState<K, V, R> implements ReadonlySet<V>, ComponentSlot {
  /**
   * Every scheduled edge, holding the dependency's STATE and not just its
   * key. A transfer re-reads the same edges on every re-evaluation, so
   * resolving the key through the global state map each time was a lookup
   * per edge read across the whole solve -- the single largest self-time
   * entry in a large program's profile. The owner already has to touch this
   * collection to know the edge exists; carrying the state in it makes the
   * repeat read free.
   *
   * This and the two edge collections below are null until the first edge
   * that would go in them, a lone state or an exactly sized array while they
   * are small, and a hash table only past `SMALL_EDGES`. A 48K-line app's
   * solve holds ~224K states; three quarters of them have at most one edge
   * of each kind, and a one-entry Map or Set is ~180 bytes of hash table:
   * ~90 MB of tables for edges a field holds in 8. Insertion order, which
   * `propagate`'s wake-ups and `explain`'s paths follow, is the same in
   * every form.
   *
   * Observed edges never become a table: past `SMALL_EDGES` they are an
   * array of this state's own, grown by `push`, and whether an edge exists is
   * asked of the dependency's `dependents` instead (`observedState`). A
   * key-to-state Map was ~1.3 KB a state for the ~4K states that observe
   * more than eight.
   */
  observedDependencies: EdgeStates<FactState<K, V, R>> = null
  /**
   * Dependents, held as states for the same reason `key` is: `propagate`
   * fires an edge by re-enqueuing its owner, and it already holds that
   * owner's state from the moment the edge was recorded.
   */
  dependents: EdgeStates<FactState<K, V, R>> | Set<FactState<K, V, R>> = null
  /** The last seal, which the component solve reads as this node's local facts. */
  sealed: FactSeal<K, R> | undefined = undefined
  private flags = 0
  /**
   * No fact, one fact held as itself, two to `SMALL_EDGES` facts in an
   * exactly sized array, more in a `Set`: ~22K of a 48K-line app's ~28K
   * multi-fact states hold at most eight, and the smallest `Set` holding two
   * is ~180 bytes of hash table. One field for all four forms rather than one
   * for the lone fact and one for the collection: a lone fact that could be
   * mistaken for a collection (`isLoneFact`) is held as a one-element array.
   */
  private facts: V | readonly V[] | FactTable<V> | typeof NO_FACT = NO_FACT
  /**
   * Carried on the state so `dependents` and the propagation queue can hold
   * states directly instead of keys. Both used to hold `K`, and every drain
   * re-resolved `states.get(key)` per edge fire -- on a large program's
   * millions of observe edges, a Map lookup the caller already had the answer
   * to, since the state is in hand at both the point an edge is created
   * (`factsFrom`'s `dependencyState`) and the point it fires (`propagate`'s
   * queue).
   */
  abstract readonly solverKey: K
  /** Seeded: this state's facts are visible to `holdersOf`. */
  get indexed(): boolean {
    return (this.flags & INDEXED) !== 0
  }
  set indexed(value: boolean) {
    this.flags = value ? this.flags | INDEXED : this.flags & ~INDEXED
  }
  get requiresObserved(): boolean {
    return (this.flags & REQUIRES_OBSERVED) !== 0
  }
  set requiresObserved(value: boolean) {
    this.flags = value ? this.flags | REQUIRES_OBSERVED : this.flags & ~REQUIRES_OBSERVED
  }
  get groundedInFirstDomain(): GroundedIn {
    return ((this.flags & GROUNDED_MASK) >> GROUNDED_SHIFT) as GroundedIn
  }
  set groundedInFirstDomain(value: GroundedIn) {
    this.flags = (this.flags & ~GROUNDED_MASK) | (value << GROUNDED_SHIFT)
  }
  get groundedInNoDomain(): boolean {
    return (this.flags & NO_GROUNDING_DOMAIN) !== 0
  }
  set groundedInNoDomain(value: boolean) {
    this.flags = value ? this.flags | NO_GROUNDING_DOMAIN : this.flags & ~NO_GROUNDING_DOMAIN
  }
  get minted(): boolean {
    return (this.flags & MINTED) !== 0
  }
  set minted(value: boolean) {
    this.flags = value ? this.flags | MINTED : this.flags & ~MINTED
  }
  get explicitRequired(): boolean {
    return (this.flags & EXPLICIT_REQUIRED) !== 0
  }
  set explicitRequired(value: boolean) {
    this.flags = value ? this.flags | EXPLICIT_REQUIRED : this.flags & ~EXPLICIT_REQUIRED
  }
  get componentAnswer(): ComponentAnswer | null {
    return answerCodes[(this.flags & ANSWER_MASK) >> ANSWER_SHIFT]!
  }
  set componentAnswer(answer: ComponentAnswer | null) {
    const code = answerCodes.indexOf(answer)
    // Fail closed: only the shared answers have a code.
    if (code < 0) throw new Error('component answer is not one of the shared answers')
    this.flags = (this.flags & ~ANSWER_MASK) | (code << ANSWER_SHIFT)
  }
  get componentRead(): boolean {
    return (this.flags & COMPONENT_READ) !== 0
  }
  set componentRead(value: boolean) {
    this.flags = value ? this.flags | COMPONENT_READ : this.flags & ~COMPONENT_READ
  }
  get transferPending(): boolean {
    return (this.flags & TRANSFER_PENDING) !== 0
  }
  set transferPending(value: boolean) {
    this.flags = value ? this.flags | TRANSFER_PENDING : this.flags & ~TRANSFER_PENDING
  }
  get propagationQueued(): boolean {
    return (this.flags & PROPAGATION_QUEUED) !== 0
  }
  set propagationQueued(value: boolean) {
    this.flags = value ? this.flags | PROPAGATION_QUEUED : this.flags & ~PROPAGATION_QUEUED
  }
  get discoversOnly(): boolean {
    return (this.flags & DISCOVERS_ONLY) !== 0
  }
  /** Stop fact notifications after a state reaches a permanent result.
   * Admission and required-dependency refusal still follow its edges. */
  markDiscoveryOnly(): void {
    this.flags |= DISCOVERS_ONLY
  }
  get hasSelectiveDependents(): boolean {
    return (this.flags & SELECTIVE_DEPENDENTS) !== 0
  }
  set hasSelectiveDependents(value: boolean) {
    this.flags = value ? this.flags | SELECTIVE_DEPENDENTS : this.flags & ~SELECTIVE_DEPENDENTS
  }
  get size(): number {
    const facts = this.facts
    if (facts === NO_FACT) return 0
    if (Array.isArray(facts)) return facts.length
    return facts instanceof FactTable ? facts.size : 1
  }
  countBackingFacts(seen: WeakSet<object>, totals: { facts: number; order: number; denseBytes?: number; denseEntries?: number }): void {
    const facts = this.facts
    if (facts === NO_FACT) return
    if (Array.isArray(facts) || facts instanceof FactTable) {
      if (seen.has(facts)) return
      seen.add(facts)
      if (facts instanceof FactTable) {
        totals.facts += facts.size
        totals.order += facts.order?.length ?? 0
        if (facts.order instanceof DenseFactOrder && totals.denseBytes !== undefined && totals.denseEntries !== undefined) {
          totals.denseBytes += facts.order.byteLength
          totals.denseEntries += facts.order.length
        }
      } else totals.facts += facts.length
    } else totals.facts++
  }
  has(value: V): boolean {
    const facts = this.facts
    if (facts === NO_FACT) return false
    // `includes` is SameValueZero, as `Set.prototype.has` is.
    if (Array.isArray(facts)) return facts.includes(value)
    if (facts instanceof FactTable) return facts.has(value)
    // A lone fact is an object (`isLoneFact`), so identity is SameValueZero here.
    return facts === value
  }
  add(value: V): void {
    const facts = this.facts
    if (facts === NO_FACT) {
      this.facts = isLoneFact(value) ? value : [value]
      return
    }
    if (facts instanceof FactTable) {
      if ((this.flags & SHARED_FACTS) !== 0) {
        if (facts.has(value)) return
        this.flags &= ~SHARED_FACTS
        if (releaseFactSet(facts)) {
          // The old table and its order remain valid for every other owner.
          // The new table can build its own index later if needed.
          this.facts = new FactTable<V>(facts).add(value)
          return
        }
        facts.add(value)
      } else {
        const size = facts.size
        facts.add(value)
        if (facts.size === size) return
      }
      facts.recordAppend(value, this)
      return
    }
    if (this.has(value)) return
    // A new array rather than a push: a pushed array keeps growth slack,
    // and no reader iterates a state's facts while they are added
    // (`factsFrom`), so a replaced array is never mid-iteration.
    const small: readonly V[] = Array.isArray(facts) ? (facts as readonly V[]) : [facts as V]
    this.facts = small.length < SMALL_EDGES ? small.concat([value]) : new FactTable<V>(small).add(value)
    this.flags &= ~SHARED_FACTS
  }
  *factsFrom(start: number): IterableIterator<V> {
    const facts = this.facts
    if (facts === NO_FACT || start >= this.size) return
    if (facts instanceof FactTable) {
      if (start === 0) {
        yield* facts
        return
      }
      if (factOrderTailEnabled) {
        yield* facts.tailFactsFrom(start)
        return
      }
      if (factOrderDenseEnabled) {
        yield* facts.denseFactsFrom(start, this)
        return
      }
      const order = facts.orderedFacts()
      if (Array.isArray(order)) for (let index = start; index < order.length; index++) yield order[index]!
      return
    }
    if (Array.isArray(facts)) {
      for (let index = start; index < facts.length; index++) yield facts[index] as V
      return
    }
    yield facts as V
  }
  appendFactsTo(destination: Set<V>, start = 0): void {
    const facts = this.facts
    if (facts === NO_FACT || start >= this.size) return
    if (facts instanceof FactTable && start === 0) {
      for (const fact of facts) destination.add(fact)
      return
    }
    if (facts instanceof FactTable && factOrderTailEnabled) {
      for (const fact of facts.tailFactsFrom(start)) destination.add(fact)
      return
    }
    if (facts instanceof FactTable && factOrderDenseEnabled) {
      for (const fact of facts.denseFactsFrom(start, this)) destination.add(fact)
      return
    }
    const ordered = facts instanceof FactTable ? facts.orderedFacts() : facts
    if (Array.isArray(ordered)) {
      for (let index = start; index < ordered.length; index++) destination.add(ordered[index] as V)
    } else if (start === 0) destination.add(ordered as V)
  }
  /**
   * Holds `other`'s fact collection when it is the same facts in the same
   * order, so iteration is unchanged. An owner copies the backing set
   * before writing only while another owner still holds it. An array is
   * never mutated. None or a lone fact costs nothing.
   */
  shareFactsOf(other: FactState<K, V, R>): boolean {
    const mine = this.facts
    const theirs = other.facts
    if (mine === theirs) return true
    if (!(mine instanceof FactTable || Array.isArray(mine)) || !(theirs instanceof FactTable || Array.isArray(theirs))) return false
    if (this.size !== other.size) return false
    if (!sameOrder(mine as Iterable<V> & object, theirs as Iterable<V> & object)) return false
    if (mine instanceof FactTable && (this.flags & SHARED_FACTS) !== 0) releaseFactSet(mine)
    this.facts = theirs
    if (theirs instanceof FactTable) {
      factSetOwners.set(theirs, (factSetOwners.get(theirs) ?? 1) + 1)
      this.flags |= SHARED_FACTS
      other.flags |= SHARED_FACTS
    } else this.flags &= ~SHARED_FACTS
    return true
  }
  values(): SetIterator<V> {
    const facts = this.facts
    if (facts === NO_FACT) return NO_FACTS.values() as SetIterator<V>
    if (Array.isArray(facts) || facts instanceof FactTable) return facts.values() as SetIterator<V>
    return [facts as V].values() as SetIterator<V>
  }
  keys(): SetIterator<V> {
    return this.values()
  }
  [Symbol.iterator](): SetIterator<V> {
    return this.values()
  }
  entries(): SetIterator<[V, V]> {
    const facts = this.facts
    if (facts instanceof FactTable) return facts.entries() as SetIterator<[V, V]>
    return [...this.values()].map((value) => [value, value] as [V, V]).values() as SetIterator<[V, V]>
  }
  forEach(callback: (value: V, key: V, set: ReadonlySet<V>) => void, thisArg?: unknown): void {
    for (const value of this) callback.call(thisArg, value, value, this)
  }
}

/** A state for a key that cannot hold one, kept in the solver's own table. */
class KeyedFactState<K, V, R> extends FactState<K, V, R> {
  constructor(readonly solverKey: K) {
    super()
  }
}

/** `GEA_SOLVER_COUNTS` exit reports of the solvers still alive at exit. */
const exitReports = new Set<WeakRef<() => void>>()
// Keep only scalar counters for retired solvers. A live report closes over
// the graph and cannot be retained just to attribute the final total.
const solverWorkAtExit: {
  readonly counts: { readonly roots: number; readonly transfers: number; readonly seals: number }
  readonly kinds: ReadonlyMap<string, readonly [number, number]> | undefined
  readonly allocation: string
}[] = []
if (process.env['GEA_SOLVER_COUNTS'] !== undefined)
  process.on('exit', () => {
    for (const report of exitReports) report.deref()?.()
    let transfers = 0
    for (const [index, { counts, kinds, allocation }] of solverWorkAtExit.entries()) {
      transfers += counts.transfers
      if (counts.transfers > 0) {
        const detail = kinds ? ` transfer-kinds(total/no-new-facts): ${describeTransferKinds(kinds)}` : ''
        console.error(
          `[SOLVER-WORK] solver=${index + 1} roots=${counts.roots} transfers=${counts.transfers} seals=${counts.seals}${detail}\n${allocation}`
        )
      }
    }
    console.error(`[SOLVER-TOTAL] solvers=${solverWorkAtExit.length} transfers=${transfers}`)
  })

const describeTransferKinds = (kinds: ReadonlyMap<string, readonly [number, number]>): string =>
  [...kinds]
    .sort((left, right) => right[1][0] - left[1][0])
    .slice(0, 12)
    .map(([kind, [total, unchanged]]) => `${kind}=${total}/${unchanged}`)
    .join(', ')

type WakePair = {
  queued: number
  alreadyPending: number
  producerSizes: number
  largestProducer: number
}

/**
 * `expand` is either one definition for every node (its callbacks are handed
 * the node's key) or a function minting one per node, called once as the node
 * is created.
 *
 * With `keysAreStates`, every key is a `FactState` subclass instance the
 * caller interned once per question, and the key is the node's state: a table
 * keyed by key costs a hash entry per node -- ~7 MB of table for a 48K-line
 * app's ~224K nodes -- and a separate state per key a header and two pointers.
 * Such keys must be private to one solver. Otherwise states are kept in a
 * table keyed by key.
 */
export const dependencyFactSolver = <K, V, R>(
  expand: DependencyFactDefinition<K, V, R> | ((key: K) => DependencyFactDefinition<K, V, R>),
  mode: DependencyComponentMode,
  keysAreStates = false,
  cannotSeal?: (key: K) => boolean,
  requiredEdgesChanged?: (key: K) => void,
  measureWakePairs = false
): DependencyFactSolver<K, V, R> => {
  type Seal = FactSeal<K, R>
  type State = FactState<K, V, R>
  const table = keysAreStates ? null : new Map<K, State>()
  const ordinalArena = factOrderDenseEnabled ? new FactOrdinalArena<V>() : undefined
  const existingStateOf = (key: K): State | undefined => {
    if (table !== null) return table.get(key)
    const state = key as unknown as State
    return state.minted ? state : undefined
  }
  let stateCount = 0
  // Every state, for the `GEA_SOLVER_SIZES` report alone: keys that are states have no iteration.
  const everyState: State[] | null = process.env['GEA_SOLVER_SIZES'] === undefined ? null : []
  // A definition per key is kept beside the states only for a caller that
  // supplies one; a shared definition is not stored per state at all.
  const definitions = typeof expand === 'function' ? new Map<K, DependencyFactDefinition<K, V, R>>() : null
  const definitionOf = (state: State): DependencyFactDefinition<K, V, R> =>
    definitions === null ? (expand as DependencyFactDefinition<K, V, R>) : definitions.get(state.solverKey)!
  const observedState = (owner: State, dependency: K): State | undefined => {
    const observed = owner.observedDependencies
    if (observed === null) return undefined
    if (!Array.isArray(observed)) return (observed as State).solverKey === dependency ? (observed as State) : undefined
    if (observed.length <= SMALL_EDGES) {
      for (const candidate of observed as readonly State[]) if (candidate.solverKey === dependency) return candidate
      return undefined
    }
    // A transfer re-reads its edges in the order it first read them, so the
    // running owner's next edge is nearly always the one asked for: checked
    // first, a few places ahead for a read the transfer skipped this time.
    // The test below asks a dependency's dependents, which for a node read
    // from everywhere is a table of hundreds of thousands of states; on a
    // large three.js program it was a tenth of the session's time.
    if (owner === cursorOwner) {
      const end = Math.min(observed.length, readCursor + CURSOR_WINDOW)
      for (let at = readCursor; at < end; at++) {
        const candidate = (observed as readonly State[])[at]!
        if (candidate.solverKey === dependency) {
          readCursor = at + 1
          return candidate
        }
      }
    }
    // An owner is among a dependency's dependents exactly when it observes
    // it: the two edges are only ever added together (`factsFrom`).
    const state = existingStateOf(dependency)
    return state !== undefined && edgeHas(state.dependents, owner) ? state : undefined
  }
  // The state whose transfer or seal is running and where its edge reads have
  // reached (`observedState`). Only a hint: every hit is checked against the
  // dependency's key, so a stale cursor costs a miss, never a wrong edge.
  let cursorOwner: State | null = null
  let readCursor = 0
  let readingTransfer = false
  const withObserved = (observed: State['observedDependencies'], dependencyState: State): State['observedDependencies'] => {
    if (observed === null) return dependencyState
    if (!Array.isArray(observed)) return [observed as State, dependencyState]
    if (observed.length < SMALL_EDGES) return observed.concat([dependencyState])
    // Past `SMALL_EDGES` the array is this state's own (copied once, here) and grows in place.
    if (observed.length === SMALL_EDGES) return [...(observed as readonly State[]), dependencyState]
    ;(observed as State[]).push(dependencyState)
    return observed
  }
  // A key is held alone only when it cannot be mistaken for a collection of
  // keys: an object that is neither an array nor a `Set`. Any other key (none
  // in this solver's one caller) takes the one-element array it always had.
  const loneRequired = (dependency: K): boolean =>
    typeof dependency === 'object' && dependency !== null && !Array.isArray(dependency) && !(dependency instanceof Set)
  /**
   * Edges whose completeness contributes to the published answer, as keys:
   * the component solve and `requiredDependenciesOf` iterate them as given.
   * Only for a state whose required edges are not simply its observed ones
   * (`requiresObserved`): filled from those the first time an edge is
   * observed without being required. A lone key is held as itself
   * (`loneRequired`).
   */
  type Required = K | readonly K[] | Set<K>
  const explicitRequired = new Map<State, Required>()
  const explicitRequiredOf = (state: State): Required | null => (state.explicitRequired ? explicitRequired.get(state)! : null)
  const setExplicitRequired = (state: State, required: Required | null): void => {
    if (required === null) return
    explicitRequired.set(state, required)
    state.explicitRequired = true
  }
  // A dependent of `dependency` observes it, so under `requiresObserved` it also requires it.
  const isRequired = (state: State, dependency: K): boolean => {
    if (state.requiresObserved) return observedState(state, dependency) !== undefined
    const required = explicitRequiredOf(state)
    if (required === null) return false
    if (required instanceof Set) return required.has(dependency)
    if (Array.isArray(required)) return (required as readonly K[]).includes(dependency)
    return required === dependency
  }
  const withRequired = (required: Required | null, dependency: K): Required => {
    if (required === null) return loneRequired(dependency) ? dependency : [dependency]
    if (required instanceof Set) return required.add(dependency)
    const small = Array.isArray(required) ? (required as readonly K[]) : [required as K]
    return small.length < SMALL_EDGES ? small.concat([dependency]) : new Set(small).add(dependency)
  }
  // A copy for an array: a long one grows in place while its owner runs.
  const observedKeys = (observed: State['observedDependencies']): readonly K[] =>
    observed === null
      ? NO_DEPENDENCIES
      : Array.isArray(observed)
        ? (observed as readonly State[]).map((state) => state.solverKey)
        : [(observed as State).solverKey]
  const requiredOf = (state: State | undefined): Iterable<K> => {
    if (state === undefined) return NO_DEPENDENCIES
    if (state.requiresObserved) return observedKeys(state.observedDependencies)
    const required = explicitRequiredOf(state)
    return required === null
      ? NO_DEPENDENCIES
      : required instanceof Set || Array.isArray(required)
        ? (required as Iterable<K>)
        : [required as K]
  }
  // States, not keys: `propagate` used to hold keys and call `stateOf(key)`
  // on every drain, a Map lookup per edge fire across a large program's millions
  // of observe edges. The State is already in hand wherever an edge fires or is
  // created, so the queue (and `dependents`, on State above) carry it
  // directly and dedupe on State identity, which is 1:1 with key identity
  // because `states` is the only minter.
  const queue: State[] = []
  let queueStart = 0
  const reachesHolderReader = new WeakSet<State>()
  const markHolderReaderPath = (state: State): void => {
    if (reachesHolderReader.has(state)) return
    reachesHolderReader.add(state)
    const pending = [state]
    for (const dependency of pending) {
      for (const dependent of edgeStates<State>(dependency.dependents)) {
        if (reachesHolderReader.has(dependent)) continue
        reachesHolderReader.add(dependent)
        pending.push(dependent)
      }
    }
  }
  let admissionWork: { readonly known: ReadonlyMap<State, number>; readonly schedule: (state: State) => void } | null = null
  // Every member of a settled observation scope has sealed dependencies and
  // none can read the global holder index. A later root can stop walking at
  // any member until one of those states is dirtied.
  const settledAdmissionStates = new WeakSet<State>()
  // The cheap refusal-first pass may finish its required walk even when
  // the full observed scope needs the shared worklist for holder lookups.
  const settledRequiredWalks = new WeakSet<State>()
  let admissionRevision = 0
  const discardAdmissionCut = (state: State): boolean => {
    const observed = settledAdmissionStates.delete(state)
    const required = settledRequiredWalks.delete(state)
    if (observed) admissionRevision++
    return observed || required
  }
  const invalidateSettledAdmission = (state: State): void => {
    if (!discardAdmissionCut(state)) return
    // A cached scope includes every observed dependency, even those it
    // does not require for admission. Reopen only scopes that used this cut.
    const pending = [state]
    for (const dependency of pending)
      for (const dependent of edgeStates<State>(dependency.dependents)) if (discardAdmissionCut(dependent)) pending.push(dependent)
  }
  // The first permanent cause is either a local refusal or an already
  // refused required dependency. Keep the witness with the admission state.
  const refused = new Map<State, State | null>()
  const watchedAdmission = process.env['GEA_ADMISSION_REFUSAL']
  const watchedAdmissionSites = watchedAdmission ? new Set(watchedAdmission.split('|')) : null
  const watchedAdmissionLines = watchedAdmission ? new Set<number>() : null
  let watchesUnqualifiedAdmission = false
  for (const site of watchedAdmissionSites ?? []) {
    const line = /^(\d+):/.exec(site)
    if (line) watchedAdmissionLines!.add(Number(line[1]))
    else watchesUnqualifiedAdmission = true
  }
  const reportedAdmissionRefusals = watchedAdmission ? new WeakSet<State>() : null
  const refuse = (state: State, witness?: State): void => {
    if (refused.has(state)) return
    refused.set(state, witness ?? null)
    const pending = [state]
    for (const dependency of pending) {
      for (const dependent of edgeStates(dependency.dependents)) {
        if (refused.has(dependent)) continue
        if (!dependent.requiresObserved && !isRequired(dependent, dependency.solverKey)) continue
        refused.set(dependent, dependency)
        pending.push(dependent)
      }
    }
  }
  let dependencyRevision = 0
  let observedRevision = 0

  // Every reason a node's TRANSFER must run again is a reason its SEAL must run
  // again: the seal is the same transfer with `sealing` set, so it reads the
  // same dependencies and answers differently only when they do. `queue` is
  // drained by `propagate`; this set outlives it, because a seal pass happens
  // after the drain and needs to know what the drain touched.
  const sealDirty = new Set<K>()
  const enqueue = (state: State, producer?: State, fact?: V): void => {
    // Measure notifications that reach the enqueue boundary. Union reads
    // can suppress a duplicate even earlier in transfer().
    if (wakePairs && producer) {
      const selective = producer.hasSelectiveDependents ? selectiveDependents.get(producer) : undefined
      const mode = edgeHas(selective?.membership?.owners ?? null, state)
        ? 'membership'
        : edgeHas(selective?.unions ?? null, state)
          ? 'union'
          : 'broad'
      const pair = `${diagnosticKindOf(producer)}→${diagnosticKindOf(state)}:${mode}`
      let work = wakePairs.get(pair)
      if (!work) wakePairs.set(pair, (work = { queued: 0, alreadyPending: 0, producerSizes: 0, largestProducer: 0 }))
      if (state.transferPending) work.alreadyPending++
      else work.queued++
      work.producerSizes += producer.size
      work.largestProducer = Math.max(work.largestProducer, producer.size)
    }
    if (!state.transferPending) {
      if (slotWakeSources && firstWakeConsumerKinds!.has(diagnosticKindOf(state))) {
        let classified: string | undefined
        const describeFact = measureFirstWakeFacts ? definitionOf(state).diagnosticFirstWakeFact : undefined
        if (producer && fact !== undefined && describeFact) {
          const readers = producer.hasSelectiveDependents ? selectiveDependents.get(producer) : undefined
          const subscription = readers?.partitions?.byOwner.has(state)
            ? 'partition'
            : edgeHas(readers?.membership?.owners ?? null, state)
              ? 'membership'
              : edgeHas(readers?.unions ?? null, state)
                ? 'union'
                : 'broad'
          classified = describeFact(producer.solverKey, state.solverKey, fact, subscription)
        }
        slotWakeSources.set(
          state,
          classified ??
            (producer
              ? slotWakeMode === 'sites' || (valueWakeSites && diagnosticKindOf(producer) === 'value')
                ? diagnosticWakeSource(producer, state)
                : diagnosticKindOf(producer)
              : '<other>')
        )
      }
      if (
        wakeSiteSamples &&
        counts.transfers >= wakeSiteStart &&
        producer &&
        (slotAssignmentWakeKey !== undefined
          ? diagnosticKindOf(producer) === 'slot-at'
          : diagnosticKindOf(producer) === 'closure' ||
            (propertyWakeSiteMode !== undefined && ['closure-write-effects', 'value'].includes(diagnosticKindOf(producer)))) &&
        (diagnosticKindOf(state) === 'root-use' || (propertyWakeSiteMode !== undefined && diagnosticKindOf(state) === 'use')) &&
        canSampleWakeSite(producer)
      )
        sampleWakeSite(producer, state)
      invalidateSettledAdmission(state)
      state.transferPending = true
      sealDirty.add(state.solverKey)
    }
    if (admissionWork?.known.has(state)) admissionWork.schedule(state)
    // Admission may transfer this state while it still has a global queue position.
    if (state.propagationQueued) return
    state.propagationQueued = true
    queue.push(state)
  }

  const stateOf = (key: K): State => {
    let state = existingStateOf(key)
    if (state === undefined) {
      // No edge readers kept on the state: three closures and their context
      // for the life of every state, when only a running transfer or seal ever
      // calls them. `transferOf`/`sealOf` mint them for that call.
      const built: State = table !== null ? new KeyedFactState<K, V, R>(key) : (key as unknown as State)
      if (ordinalArena) factOrdinalArenas.set(built, ordinalArena)
      if (definitions !== null) definitions.set(key, (expand as (key: K) => DependencyFactDefinition<K, V, R>)(key))
      state = built
      if (table !== null) table.set(key, built)
      else built.minted = true
      if (definitionOf(built).discoversOnly?.(key)) built.markDiscoveryOnly()
      stateCount++
      everyState?.push(built)
      enqueue(built)
      if (cannotSeal?.(key)) refuse(built)
    }
    return state
  }

  /**
   * `seed` is exactly this, exposed: create the state (a no-op if it already
   * exists) and let `stateOf`'s own `enqueue` schedule its first transfer.
   * No edge is recorded anywhere -- nothing subscribes and nothing is
   * subscribed to -- because the only purpose is to make the node exist and
   * run, not to make anyone depend on it.
   */
  const seed = (key: K): void => {
    const state = stateOf(key)
    if (state.indexed) return
    state.indexed = true
    // Facts it published before it was seeded never reached the index.
    for (const fact of state) index(state, fact)
  }

  // The reverse of `observedDependencies`/`dependents`: every state that has
  // published a given fact VALUE, and every state that has ever asked
  // `holdersOf` about it. Only seeded states publish here (see
  // `DependencyFactHoldersOf`), so its size is bounded by the candidates'
  // facts, not by every (state, fact) pair in the program.
  // Each in the small edge forms (`EdgeStates`): ~12K of these sets on a
  // 48K-line app, most holding a few states, at ~200 bytes of table apiece.
  const holders = new Map<V, EdgeStates<State> | Set<State>>()
  const valueSubscribers = new Map<V, EdgeStates<State> | Set<State>>()
  type PublisherCandidates = DependencyFactPublisherScope<K>['candidates']
  const scopedValueSubscribers = new Map<
    V,
    {
      readonly byOwner: Map<State, PublisherCandidates | Set<PublisherCandidates>>
      readonly candidates: Set<PublisherCandidates>
      hasUnscoped: boolean
    }
  >()
  const matchesPublisher = (selection: PublisherCandidates | Set<PublisherCandidates>, publisher: K): boolean => {
    if (selection instanceof Set) {
      for (const candidates of selection) if (candidates.has(publisher)) return true
      return false
    }
    return selection.has(publisher)
  }
  // A node that asked `holdersOf(fact)` before this state held it named no
  // `K` to depend on, so an ordinary dependent edge cannot wake it; this is
  // the other half of that subscription. Without it, a container whose holder
  // shows up only after `unknown-reads` first ran would publish an incomplete
  // answer forever and never be asked again, which is the silently-wrong
  // result SEMANTIC-AUTHORITY ranks below a slow one.
  const index = (state: State, fact: V): void => {
    const holding = holders.get(fact) ?? null
    const held = withMember(holding, state)
    if (held !== holding) holders.set(fact, held)
    const subscribers = valueSubscribers.get(fact)
    if (subscribers === undefined) return
    const scoped = scopedValueSubscribers.get(fact)
    if (scoped === undefined) {
      for (const subscriber of edgeStates(subscribers)) enqueue(subscriber)
      return
    }
    const publisher = state.solverKey
    // One unrelated publisher can otherwise replay every subscriber to a
    // shared fact. Cut that case before walking the subscriber list.
    if (!scoped.hasUnscoped && !matchesPublisher(scoped.candidates, publisher)) return
    // Keep the original subscription order, including owners that switch
    // from a scoped lookup to an unscoped lookup during a later transfer.
    for (const subscriber of edgeStates(subscribers)) {
      const selection = scoped.byOwner.get(subscriber)
      if (selection === undefined || matchesPublisher(selection, publisher)) enqueue(subscriber)
    }
  }
  const NO_HOLDERS: readonly K[] = []
  const holdersOfFrom = (ownerState: State, fact: V, scope?: DependencyFactPublisherScope<K>): Iterable<K> => {
    if (scope === undefined) markHolderReaderPath(ownerState)
    else observeFrom(ownerState, scope.observation)
    const subscribers = valueSubscribers.get(fact) ?? null
    let scoped = scopedValueSubscribers.get(fact)
    if (scope === undefined) {
      if (scoped !== undefined) {
        scoped.hasUnscoped = true
        scoped.byOwner.delete(ownerState)
      }
    } else {
      if (scoped === undefined) {
        scoped = { byOwner: new Map(), candidates: new Set(), hasUnscoped: subscribers !== null }
        scopedValueSubscribers.set(fact, scoped)
      }
      const selection = scoped.byOwner.get(ownerState)
      const candidates = scope.candidates
      if (selection !== candidates && (selection !== undefined || !edgeHas(subscribers, ownerState))) {
        scoped.candidates.add(candidates)
        if (selection === undefined) scoped.byOwner.set(ownerState, candidates)
        else if (selection instanceof Set) selection.add(candidates)
        else scoped.byOwner.set(ownerState, new Set([selection, candidates]))
      }
    }
    const subscribed = withMember(subscribers, ownerState)
    if (subscribed !== subscribers) valueSubscribers.set(fact, subscribed)
    // Idempotent by construction (a membership test), so re-asking on every re-evaluation
    // of the same node costs a lookup and nothing else -- no revision to bump,
    // no queue entry to make, because registering the subscription changes
    // nothing about what THIS transfer already computed with the holders it
    // just read below. It only matters for facts published AFTER this call,
    // which `propagate` below wakes through this same set.
    const holding = holders.get(fact)
    if (holding === undefined) return NO_HOLDERS
    if (scope !== undefined) {
      const found: K[] = []
      for (const holder of edgeStates(holding)) if (scope.candidates.has(holder.solverKey)) found.push(holder.solverKey)
      return found
    }
    // A key that is its own state needs no copy: the collection only grows in
    // `index`, which runs after the transfer asking has returned.
    if (keysAreStates) return edgeStates(holding) as Iterable<unknown> as Iterable<K>
    const found: K[] = []
    for (const holder of edgeStates(holding)) found.push(holder.solverKey)
    return found
  }

  // The owner's state is handed in rather than looked up: every transfer and
  // every seal reads its dependencies through this, so a map lookup per edge
  // for a state the caller is already holding was, on a large program, a quarter
  // of the whole compile.
  type SelectiveKind = 'membership' | 'nonempty' | 'union' | 'need' | 'partition'
  type Subscribers = EdgeStates<State> | Set<State>
  type PartitionSelection = DependencyFactPartition | Set<string>
  type PartitionSubscribers = {
    readonly byOwner: Map<State, PartitionSelection>
    readonly byKey: Map<string, Subscribers>
    prefixes?: { readonly byText: Map<string, Subscribers>; readonly lengths: Map<number, number> }
  }
  type SelectiveDependents = {
    membership?: { owners: Subscribers; byFact?: Map<V, Subscribers>; firstFact?: Subscribers }
    partitions?: PartitionSubscribers
    unions?: Subscribers
    needs?: Subscribers
  }
  const selectiveDependents = new WeakMap<State, SelectiveDependents>()
  const addPartitionSubscriber = (partitions: PartitionSubscribers, key: DependencyFactPartition, owner: State): void => {
    partitions.byOwner.set(owner, key)
    if (typeof key === 'string') {
      partitions.byKey.set(key, withDependent(partitions.byKey.get(key) ?? null, owner))
      return
    }
    const prefixes = (partitions.prefixes ??= { byText: new Map(), lengths: new Map() })
    const { prefix } = key
    const previous = prefixes.byText.get(prefix)
    if (previous === undefined) prefixes.lengths.set(prefix.length, (prefixes.lengths.get(prefix.length) ?? 0) + 1)
    prefixes.byText.set(prefix, withDependent(previous ?? null, owner))
  }
  const removePartitionSubscriber = (partitions: PartitionSubscribers, key: DependencyFactPartition, owner: State): void => {
    if (typeof key === 'string') {
      const remaining = withoutDependent(partitions.byKey.get(key) ?? null, owner)
      if (remaining === null) partitions.byKey.delete(key)
      else partitions.byKey.set(key, remaining)
      return
    }
    const prefixes = partitions.prefixes!
    const { prefix } = key
    const remaining = withoutDependent(prefixes.byText.get(prefix) ?? null, owner)
    if (remaining !== null) {
      prefixes.byText.set(prefix, remaining)
      return
    }
    prefixes.byText.delete(prefix)
    const lengthCount = prefixes.lengths.get(prefix.length)!
    if (lengthCount === 1) prefixes.lengths.delete(prefix.length)
    else prefixes.lengths.set(prefix.length, lengthCount - 1)
    if (prefixes.byText.size === 0) delete partitions.prefixes
  }
  const partitionMatches = (selection: PartitionSelection, partition: string): boolean => {
    if (typeof selection === 'string') return selection === partition
    return selection instanceof Set ? selection.has(partition) : partition.startsWith(selection.prefix)
  }
  const mixedSelectiveReads = process.env.GEA_SOLVER_MIXED_SELECTIVE_READS === '1'
  const registerSelectiveRead = (
    owner: State,
    producer: State,
    newEdge: boolean,
    kind?: SelectiveKind,
    fact?: V,
    partition?: DependencyFactPartition
  ): void => {
    let selective = selectiveDependents.get(producer)
    if (!newEdge && kind === 'need') return
    const wasNeed = edgeHas(selective?.needs ?? null, owner)
    if (wasNeed && selective) {
      selective.needs = withoutDependent(selective.needs ?? null, owner)
      if (selective.needs === null) delete selective.needs
    }
    const extendSelective =
      mixedSelectiveReads &&
      selective !== undefined &&
      (edgeHas(selective.membership?.owners ?? null, owner) ||
        edgeHas(selective.unions ?? null, owner) ||
        selective.partitions?.byOwner.has(owner) === true)
    if ((newEdge || wasNeed || extendSelective) && kind !== undefined) {
      if (selective === undefined) {
        selective = {}
        selectiveDependents.set(producer, selective)
        producer.hasSelectiveDependents = true
      }
      if (kind === 'membership' || kind === 'nonempty') {
        const membership = (selective.membership ??= { owners: null })
        if (!edgeHas(membership.owners, owner)) membership.owners = withDependent(membership.owners, owner)
      } else if (kind === 'union') {
        if (!edgeHas(selective.unions ?? null, owner)) selective.unions = withDependent(selective.unions ?? null, owner)
      } else if (kind === 'partition') {
        const partitions = (selective.partitions ??= { byOwner: new Map(), byKey: new Map() })
        if (!partitions.byOwner.has(owner)) addPartitionSubscriber(partitions, partition!, owner)
      } else selective.needs = withDependent(selective.needs ?? null, owner)
    }
    if (selective === undefined) return
    if (kind === 'nonempty' && selective.membership && edgeHas(selective.membership.owners, owner)) {
      if (producer.size === 0) selective.membership.firstFact = withMember(selective.membership.firstFact ?? null, owner)
      return
    }
    if (kind === 'membership' && selective.membership && edgeHas(selective.membership.owners, owner)) {
      const observed = fact as V
      if (!producer.has(observed)) {
        const byFact = (selective.membership.byFact ??= new Map())
        const owners = byFact.get(observed) ?? null
        const subscribed = withMember(owners, owner)
        if (subscribed !== owners) byFact.set(observed, subscribed)
      }
      return
    }
    if (kind === 'union' && edgeHas(selective.unions ?? null, owner)) return
    const partitions = selective.partitions
    const previousPartition = partitions?.byOwner.get(owner)
    if (partitions && previousPartition !== undefined) {
      if (kind === 'partition') {
        if (previousPartition === partition) return
        if (typeof partition === 'string' && (typeof previousPartition === 'string' || previousPartition instanceof Set)) {
          // A check can consult multiple named fields on the same object.
          // Keep the union of those exact subscriptions without waking it
          // for every other named write on the receiver.
          const names = previousPartition instanceof Set ? previousPartition : new Set([previousPartition])
          if (!names.has(partition)) {
            names.add(partition)
            partitions.byOwner.set(owner, names)
            partitions.byKey.set(partition, withDependent(partitions.byKey.get(partition) ?? null, owner))
          }
          return
        }
        if (
          typeof previousPartition === 'object' &&
          !(previousPartition instanceof Set) &&
          typeof partition === 'object' &&
          previousPartition.prefix === partition.prefix
        )
          return
      }
      if (previousPartition instanceof Set) {
        for (const name of previousPartition) removePartitionSubscriber(partitions, name, owner)
      } else removePartitionSubscriber(partitions, previousPartition, owner)
      partitions.byOwner.delete(owner)
      if (partitions.byOwner.size === 0) delete selective.partitions
    }
    // An ordinary read upgrades the edge to full notifications. An existing
    // broad edge cannot become narrow.
    if (selective.membership && edgeHas(selective.membership.owners, owner)) {
      selective.membership.owners = withoutDependent(selective.membership.owners, owner)
      if (selective.membership.firstFact) selective.membership.firstFact = withoutDependent(selective.membership.firstFact, owner)
      if (!selective.membership.owners) delete selective.membership
    }
    if (edgeHas(selective.unions ?? null, owner)) {
      selective.unions = withoutDependent(selective.unions ?? null, owner)
      if (!selective.unions) delete selective.unions
    }
    if (!selective.membership && !selective.partitions && !selective.unions && !selective.needs) {
      selectiveDependents.delete(producer)
      producer.hasSelectiveDependents = false
    }
  }
  const factsFrom = (
    ownerState: State,
    dependency: K,
    required: boolean,
    selective?: SelectiveKind,
    fact?: V,
    partition?: DependencyFactPartition
  ): State => {
    let dependencyState = observedState(ownerState, dependency)
    const newEdge = dependencyState === undefined
    let changed = false
    // While every edge so far was required (a first edge that is required
    // starts it), a required new edge keeps `requiresObserved`. The first new
    // edge that is only observed ends it: the required edges are then exactly
    // the ones observed so far, in that order, and from here on are kept in
    // `explicitRequired`.
    let joinsObserved = false
    if (dependencyState === undefined) {
      if (required) joinsObserved = ownerState.requiresObserved || ownerState.observedDependencies === null
      else if (ownerState.requiresObserved) {
        let materialized: Required | null = null
        for (const key of observedKeys(ownerState.observedDependencies)) materialized = withRequired(materialized, key)
        setExplicitRequired(ownerState, materialized)
        ownerState.requiresObserved = false
      }
      dependencyState = stateOf(dependency)
      ownerState.observedDependencies = withObserved(ownerState.observedDependencies, dependencyState)
      // Appended without a membership test: an owner joins a dependency's
      // dependents exactly when its observed edge to it is new, and observed
      // edges are never removed, so it cannot already be there.
      dependencyState.dependents = withDependent(dependencyState.dependents, ownerState)
      if (reachesHolderReader.has(dependencyState)) markHolderReaderPath(ownerState)
      dependencyRevision++
      observedRevision++
      changed = true
    }
    if (joinsObserved) {
      ownerState.requiresObserved = true
      componentDirty.add(ownerState.solverKey)
      requiredEdgesChanged?.(ownerState.solverKey)
      dependencyRevision++
    } else if (required && !ownerState.requiresObserved && !isRequired(ownerState, dependency)) {
      setExplicitRequired(ownerState, withRequired(explicitRequiredOf(ownerState), dependency))
      componentDirty.add(ownerState.solverKey)
      requiredEdgesChanged?.(ownerState.solverKey)
      dependencyRevision++
      changed = true
    }
    if (changed) {
      // A transfer already reads this dependency's current facts. Wake it
      // again only when those facts grow. A seal's fact read may require
      // another transfer, but a completeness-only edge reads no facts.
      // Its producer is already scheduled, and dependencyRevision makes
      // admission visit the new required edge before returning an answer.
      if (readingTransfer) sealDirty.add(ownerState.solverKey)
      else if (selective !== 'need') enqueue(ownerState)
      if (required && refused.has(dependencyState)) refuse(ownerState, dependencyState)
    }
    if (
      reportedSlotReads &&
      selective === undefined &&
      (newEdge || edgeHas(selectiveDependents.get(dependencyState)?.needs ?? null, ownerState))
    )
      reportSlotRead(ownerState, dependencyState)
    if (propertyReadWatch && newEdge && selective !== 'need') reportPropertyRead(ownerState, dependencyState)
    if (selective !== undefined || dependencyState.hasSelectiveDependents)
      registerSelectiveRead(ownerState, dependencyState, newEdge, selective, fact, partition)
    // The fact set is handed over as `ReadonlySet`, not as a copy. Copying per
    // edge read was quadratic and made a large class unfinishable;
    // copying per (node, size) fixed the time and doubled the memory, which is
    // what put a large program's later solves into a 4 GB OOM. Neither is necessary:
    // `propagate` adds a node's facts only AFTER its transfer has returned --
    // `evaluate` builds its result eagerly and hands back a set of its own --
    // so no reader is ever iterating a set that is being written.
    return dependencyState
  }

  const readFrom = (ownerState: State, dependency: K, partition?: string): ReadonlySet<V> =>
    typeof partition === 'string'
      ? factsFrom(ownerState, dependency, true, 'partition', undefined, partition)
      : factsFrom(ownerState, dependency, true)
  const observeFrom = (ownerState: State, dependency: K, partition?: DependencyFactPartition): ReadonlySet<V> =>
    typeof partition === 'string' || (typeof partition === 'object' && typeof partition?.prefix === 'string')
      ? factsFrom(ownerState, dependency, false, 'partition', undefined, partition)
      : factsFrom(ownerState, dependency, false)
  const observeHasFrom = (ownerState: State, dependency: K, fact: V): boolean =>
    factsFrom(ownerState, dependency, false, 'membership', fact).has(fact)
  const observeNonemptyFrom = (ownerState: State, dependency: K): boolean => factsFrom(ownerState, dependency, false, 'nonempty').size !== 0
  const readUnionFrom = (ownerState: State, dependency: K): ReadonlySet<V> => factsFrom(ownerState, dependency, true, 'union')
  const needFrom = (ownerState: State, dependency: K): void => void factsFrom(ownerState, dependency, true, 'need')
  // A state's edge readers, minted per transfer or seal call rather than kept
  // on every state (see `stateOf`).
  const transferOf = (state: State): ReadonlySet<V> => {
    cursorOwner = state
    readCursor = 0
    readingTransfer = true
    try {
      return definitionOf(state).transfer(
        (dependency, partition) => readFrom(state, dependency, partition),
        (dependency, partition) => observeFrom(state, dependency, partition),
        (fact, scope) => holdersOfFrom(state, fact, scope),
        state.solverKey,
        () => refuse(state),
        (dependency, fact) => observeHasFrom(state, dependency, fact),
        (dependency) => readUnionFrom(state, dependency),
        (dependency) => needFrom(state, dependency),
        (dependency) => observeNonemptyFrom(state, dependency)
      )
    } finally {
      readingTransfer = false
    }
  }
  const sealOf = (state: State): Seal => {
    cursorOwner = state
    readCursor = 0
    return definitionOf(state).seal(
      (dependency, partition) => readFrom(state, dependency, partition),
      (dependency, partition) => observeFrom(state, dependency, partition),
      (fact, scope) => holdersOfFrom(state, fact, scope),
      state.solverKey,
      (dependency, fact) => observeHasFrom(state, dependency, fact),
      (dependency) => readUnionFrom(state, dependency),
      (dependency) => needFrom(state, dependency),
      (dependency) => observeNonemptyFrom(state, dependency)
    )
  }

  const transfer = (state: State): void => {
    if (!state.transferPending) return
    const wakeSource = slotWakeSources?.get(state)
    if (wakeSource !== undefined) slotWakeSources!.delete(state)
    state.transferPending = false
    counts.transfers++
    if (countsEnabled && counts.transfers % 200000 === 0) report()
    // Dependents are woken once per transfer, not once per new fact: nothing
    // is dequeued while this loop runs, so a repeat wake-up finds each
    // dependent already queued. The set can still grow mid-transfer (a state
    // that reads itself), and then the newcomer must be woken too.
    let wokenSize = -1
    let added = false
    let pendingUnions: State[] | undefined
    for (const fact of transferOf(state)) {
      if (state.has(fact)) continue
      added = true
      state.add(fact)
      const dependents = state.dependents
      const size = edgeCount(dependents)
      const selective = state.hasSelectiveDependents ? selectiveDependents.get(state)! : null
      if (selective !== null) {
        const membership = selective.membership
        const partitions = selective.partitions
        const partition = partitions && definitionOf(state).factPartition?.(state.solverKey, fact)
        const matches = membership?.byFact?.get(fact) ?? null
        const firstFact = membership?.firstFact ?? null
        if (wokenSize !== size) {
          wokenSize = size
          pendingUnions = undefined
          for (const dependent of edgeStates<State>(dependents)) {
            if (dependent.discoversOnly || edgeHas(selective.needs ?? null, dependent)) continue
            const selectedPartition = partitions?.byOwner.get(dependent)
            const observesMembership = edgeHas(membership?.owners ?? null, dependent)
            if (
              (selectedPartition !== undefined && (partition === undefined || partitionMatches(selectedPartition, partition))) ||
              (observesMembership && (edgeHas(matches, dependent) || edgeHas(firstFact, dependent)))
            ) {
              enqueue(dependent, state, fact)
            } else if (edgeHas(selective.unions ?? null, dependent)) {
              if (!dependent.transferPending) {
                if (dependent.has(fact)) (pendingUnions ??= []).push(dependent)
                else enqueue(dependent, state, fact)
              }
            } else if (!observesMembership && selectedPartition === undefined) enqueue(dependent, state, fact)
          }
        } else {
          for (const dependent of edgeStates<State>(matches))
            if (!dependent.discoversOnly && edgeHas(membership?.owners ?? null, dependent)) enqueue(dependent, state, fact)
          if (pendingUnions) {
            let remaining = 0
            for (const dependent of pendingUnions) {
              if (dependent.transferPending) continue
              if (dependent.has(fact)) pendingUnions[remaining++] = dependent
              else enqueue(dependent, state, fact)
            }
            pendingUnions.length = remaining
          }
          if (partitions) {
            const subscribers =
              partition === undefined ? partitions.byOwner.keys() : edgeStates<State>(partitions.byKey.get(partition) ?? null)
            for (const owner of subscribers) if (!owner.discoversOnly) enqueue(owner, state, fact)
            if (partition !== undefined && partitions.prefixes) {
              const { byText, lengths } = partitions.prefixes
              for (const length of lengths.keys()) {
                if (length > partition.length) continue
                for (const owner of edgeStates<State>(byText.get(partition.slice(0, length)) ?? null))
                  if (!owner.discoversOnly) enqueue(owner, state, fact)
              }
            }
          }
        }
        // A fact is added exactly once. This index is only for future
        // wakeups, so matched entries no longer need to retain their owners.
        if (matches !== null) membership!.byFact!.delete(fact)
        if (firstFact !== null) delete membership!.firstFact
      } else if (wokenSize !== size) {
        wokenSize = size
        if (dependents instanceof Set || Array.isArray(dependents)) {
          for (const dependent of dependents as Iterable<State>) if (!dependent.discoversOnly) enqueue(dependent, state, fact)
        } else if (dependents !== null && !(dependents as State).discoversOnly) enqueue(dependents as State, state, fact)
      }
      // Recorded at the exact point a fact is genuinely NEW, so `holders`
      // never grows for a re-observed fact.
      if (state.indexed) index(state, fact)
    }
    if (transferKinds) {
      const kind = definitionOf(state).diagnosticTransferKind?.(state.solverKey) ?? diagnosticKindOf(state)
      let work = transferKinds.get(kind)
      if (!work) transferKinds.set(kind, (work = [0, 0]))
      work[0]++
      if (!added) work[1]++
    }
    if (wakeSource !== undefined) {
      const consumer = firstWakeKindList ? (definitionOf(state).diagnosticTransferKind?.(state.solverKey) ?? diagnosticKindOf(state)) : ''
      const group = consumer ? `${wakeSource}→${consumer}` : wakeSource
      let work = slotWakeKinds!.get(group)
      if (!work) slotWakeKinds!.set(group, (work = [0, 0]))
      work[0]++
      if (!added) work[1]++
    }
    // A node forwarding what it reads ends up with the same facts as that
    // dependency: share its collection (`shareFactsOf`). Only a short edge
    // list is searched, and only a dependency of the same size compared.
    const observed = state.observedDependencies
    if (added && state.size > 1 && observed !== null && (!Array.isArray(observed) || observed.length <= SMALL_EDGES))
      for (const dependency of edgeStates<State>(observed)) if (dependency.size === state.size && state.shareFactsOf(dependency)) break
  }

  const propagate = (admissionRoot?: State): boolean => {
    for (; queueStart < queue.length;) {
      if (admissionRoot !== undefined && refused.has(admissionRoot)) return false
      const state = queue[queueStart++]!
      state.propagationQueued = false
      transfer(state)
    }
    queue.length = 0
    queueStart = 0
    return admissionRoot === undefined || !refused.has(admissionRoot)
  }

  const coalesceAdmissionRevisits = process.env.GEA_SOLVER_ADMISSION_FRONTIER === '1'
  const reuseAdmissionScope = process.env.GEA_SOLVER_REUSE_ADMISSION_SCOPE === '1'
  const batchAdmissionInputs = process.env.GEA_SOLVER_BATCH_ADMISSION_INPUTS === '1'
  const advanceAdmission = (root: State, includeObservations: boolean, walked?: Map<State, number>): Map<State, number> | null => {
    // The required pass keeps its refusal-first traversal. The observed pass
    // can batch repeat observers while newly discovered dependencies run.
    const revisits: (State | undefined)[] | null = includeObservations && coalesceAdmissionRevisits ? [] : null
    const initialOffset = revisits ? -1 : 0
    const known = walked ?? new Map([[root, initialOffset]])
    const queued = new Set<State>()
    const postponed = includeObservations && batchAdmissionInputs ? new Set<State>() : null
    // Restarting a Set iterator at each dequeue scans the deleted prefix of
    // a large frontier repeatedly. Keep FIFO order with an advancing cursor.
    const pending: State[] = []
    const schedule = (state: State): void => {
      if (queued.has(state)) return
      queued.add(state)
      if (revisits && known.get(state) !== initialOffset) revisits.push(state)
      else pending.push(state)
    }
    if (walked) {
      // The seals in the previous pass left the edges unchanged. Resume
      // dirty transfers and any previously cut observer that reopened.
      for (const [state, offset] of walked)
        if (state.transferPending || (!settledAdmissionStates.has(state) && offset < edgeCount(state.observedDependencies))) schedule(state)
    } else schedule(root)
    admissionWork = { known, schedule }
    try {
      let next = 0
      let oldestRevisit = 0
      let firstVisits = 0
      let revisitCount = 0
      work: while ((next < pending.length || (revisits && oldestRevisit < revisits.length)) && !refused.has(root)) {
        let state: State
        if (!revisits || oldestRevisit === revisits.length || (next < pending.length && firstVisits < 8)) {
          state = pending[next++]!
          if (revisits) firstVisits++
        } else {
          // A recent revisit is often a relay back toward an owner already
          // waiting on several descendants. Service the oldest one regularly
          // so a refusal or holder-boundary discovery cannot starve.
          firstVisits = 0
          if (++revisitCount % 8 === 0) {
            state = revisits[oldestRevisit]!
            revisits[oldestRevisit++] = undefined
          } else state = revisits.pop()!
          if (oldestRevisit === revisits.length) {
            oldestRevisit = 0
            revisits.length = 0
          }
        }
        if (postponed && state.transferPending && !postponed.delete(state)) {
          for (const dependency of edgeStates<State>(state.observedDependencies)) {
            if (dependency === state || !dependency.transferPending || !queued.has(dependency)) continue
            // Let already queued producers contribute to the same transfer.
            // A reader runs on its next turn even if its inputs form a cycle.
            postponed.add(state)
            pending.push(state)
            continue work
          }
        }
        queued.delete(state)
        if (revisits && known.get(state) === initialOffset) known.set(state, 0)
        if (admissionDiagnostics) {
          if (includeObservations) counts.observedWalkNodes++
          else counts.requiredWalkNodes++
        }
        if (settledAdmissionStates.has(state) || (!includeObservations && settledRequiredWalks.has(state))) {
          if (admissionDiagnostics) counts.admissionCuts++
          continue
        }
        // Keep the global queue position for any later invalidation. Merely
        // belonging to that queue does not make a completed transfer dirty.
        transfer(state)
        if (includeObservations && reachesHolderReader.has(state)) return null
        if (includeObservations) {
          // A wake can append observations, but it cannot remove an edge
          // or make a state already discovered in this walk undiscovered.
          // Resume at the first new edge, preserving first-discovery order.
          const edges = state.observedDependencies
          const offset = known.get(state)!
          if (countsEnabled) counts.observedEdgeSkips += offset
          if (Array.isArray(edges)) {
            for (let index = offset; index < edges.length; index++) {
              const dependency = edges[index] as State
              if (known.has(dependency)) continue
              known.set(dependency, initialOffset)
              schedule(dependency)
            }
            if (edges.length !== offset) known.set(state, edges.length)
          } else if (edges !== null && offset === 0) {
            const dependency = edges as State
            if (!known.has(dependency)) {
              known.set(dependency, initialOffset)
              schedule(dependency)
            }
            known.set(state, 1)
          }
        } else if (state.requiresObserved) {
          // Observed edges already retain their states in registration order.
          for (const dependency of edgeStates<State>(state.observedDependencies)) {
            if (known.has(dependency)) continue
            known.set(dependency, initialOffset)
            schedule(dependency)
          }
        } else {
          for (const key of requiredOf(state)) {
            const dependency = stateOf(key)
            if (known.has(dependency)) continue
            known.set(dependency, initialOffset)
            schedule(dependency)
          }
        }
      }
      if (!includeObservations && !refused.has(root)) for (const state of known.keys()) settledRequiredWalks.add(state)
      return known
    } finally {
      admissionWork = null
    }
  }

  // Seals survive between roots. A solved node whose facts and dependencies
  // have not moved seals to the same answer, and re-deriving it is the cost
  // that made this solver quadratic in (top-level queries x nodes discovered):
  // every query re-sealed the whole graph it had explored so far, so the last
  // query of a large program paid for all of it. Only what `enqueue` marked is
  // re-sealed, which is exactly what could have changed.
  // Nodes whose seal or required-edge set moved since the component solve last
  // ran: the only facts a component answer reads.
  const componentDirty = new Set<K>()
  const requiredDependentsOf = function* (key: K): Iterable<K> {
    const state = existingStateOf(key)
    if (state === undefined) return
    for (const dependent of edgeStates(state.dependents))
      if (dependent.requiresObserved || isRequired(dependent, key)) yield dependent.solverKey
  }
  // A changed seal evicts every cached component answer that reaches it, so
  // reporting a change for a re-seal that reproduces the same answer evicts
  // those answers for nothing -- on a large program nearly every seal was doing
  // exactly that. The grounding fields compare soundly by
  // value: `DependencyGroundingDomain` is `string | symbol`, and a grounding
  // edge's `dependency` is a `K`, which this solver's own contract already
  // requires to have stable identity. `causes` is `R`, a type this solver
  // never gives an equality contract to, so `===` per element is the only
  // sound comparison available here. A client that mints a fresh cause per
  // seal over-invalidates (safe, never wrong) and pays a full component
  // rebuild for every unchanged refusal; source-value-session interns its
  // `Cause` per (node, reason) for exactly that reason.
  const domainsEqual = (a: readonly DependencyGroundingDomain[], b: readonly DependencyGroundingDomain[]): boolean =>
    a.length === b.length && a.every((domain, index) => domain === b[index])
  const groundingEdgesEqual = (
    a: readonly { readonly domain: DependencyGroundingDomain; readonly dependency: K }[],
    b: readonly { readonly domain: DependencyGroundingDomain; readonly dependency: K }[]
  ): boolean =>
    a.length === b.length && a.every((edge, index) => edge.domain === b[index]!.domain && edge.dependency === b[index]!.dependency)
  const keysEqual = (a: readonly K[], b: readonly K[]): boolean => a.length === b.length && a.every((key, index) => key === b[index])
  const causesEqual = (a: readonly R[], b: readonly R[]): boolean => a.length === b.length && a.every((cause, index) => cause === b[index])
  const sealChanged = (previous: Seal | undefined, next: Seal): boolean =>
    previous === undefined ||
    previous.locallyComplete !== next.locallyComplete ||
    previous.seed !== next.seed ||
    !causesEqual(previous.causes ?? [], next.causes ?? []) ||
    !domainsEqual(previous.groundingRequirements ?? [], next.groundingRequirements ?? []) ||
    !domainsEqual(previous.groundingSeeds ?? [], next.groundingSeeds ?? []) ||
    !groundingEdgesEqual(previous.groundingDependencies ?? [], next.groundingDependencies ?? []) ||
    previous.groundingDomain !== next.groundingDomain ||
    !keysEqual(groundingKeysOf(previous), groundingKeysOf(next))
  const counts = {
    roots: 0,
    transfers: 0,
    seals: 0,
    sealRevisits: 0,
    componentNodes: 0,
    requiredWalkNodes: 0,
    observedWalkNodes: 0,
    observedEdgeSkips: 0,
    observedPasses: 0,
    observedScopeRestarts: 0,
    observedRequirementOnlyPasses: 0,
    observedInvalidationOnlyPasses: 0,
    observedAbandonedPasses: 0,
    admissionCuts: 0,
    globalTransfers: 0,
    holderFallbacks: 0
  }
  const transferKinds = process.env.GEA_SOLVER_TRANSFER_KINDS === undefined ? undefined : new Map<string, [number, number]>()
  const sealKinds =
    process.env.GEA_SOLVER_SEAL_KINDS === undefined
      ? undefined
      : new Map<string, { count: number; resealed: number; revisit: number; elapsed: number }>()
  // Only strings and counters, with no producer, consumer, or fact references.
  const wakePairs = measureWakePairs ? new Map<string, WakePair>() : undefined
  const propertyWakeSiteMode = process.env.GEA_SOLVER_PROPERTY_WAKE_SITES
  const slotAssignmentWakeKey = process.env.GEA_SOLVER_SLOT_ASSIGNMENT_WAKE_KEY
  const wakeSiteMode = propertyWakeSiteMode ?? process.env.GEA_SOLVER_ASSIGNMENT_WAKE_SITES
  const wakeSiteSamples: (() => string)[] | undefined =
    process.env.GEA_SOLVER_COUNTS !== undefined && wakeSiteMode !== undefined ? [] : undefined
  const wakeSiteStart = Math.max(0, Number(wakeSiteMode) || 0)
  const wakeSitePairs = wakeSiteSamples && new WeakMap<object, WeakSet<object>>()
  const wakeSiteCounts = new Map<string, { samples: number; attempts: number }>()
  const wakeSiteCount = (producer: State) => {
    const kind = propertyWakeSiteMode === undefined ? '' : diagnosticKindOf(producer)
    let count = wakeSiteCounts.get(kind)
    if (!count) wakeSiteCounts.set(kind, (count = { samples: 0, attempts: 0 }))
    return count
  }
  const canSampleWakeSite = (producer: State): boolean => {
    const count = wakeSiteCount(producer)
    return count.samples < 24 && count.attempts < 256
  }
  const sampleWakeSite = (producer: State, consumer: State): void => {
    const count = wakeSiteCount(producer)
    const sample = definitionOf(consumer).diagnosticWakeSite?.(producer.solverKey, consumer.solverKey)
    if ((propertyWakeSiteMode === undefined && slotAssignmentWakeKey === undefined) || sample) count.attempts++
    if (!sample) return
    let consumers = wakeSitePairs!.get(sample.producer)
    if (!consumers) wakeSitePairs!.set(sample.producer, (consumers = new WeakSet()))
    if (consumers.has(sample.consumer)) return
    consumers.add(sample.consumer)
    count.samples++
    wakeSiteSamples!.push(sample.describe)
  }
  const slotWakeMode = process.env.GEA_SOLVER_SLOT_WAKE_KINDS
  const valueWakeSites = process.env.GEA_SOLVER_VALUE_WAKE_SITES === '1'
  const firstWakeKindList = process.env.GEA_SOLVER_FIRST_WAKE_KINDS
  const measureFirstWakeFacts = process.env.GEA_SOLVER_ENUM_WAKE_FACTS === '1' || process.env.GEA_SOLVER_PUBLICATION_WAKE_FACTS === '1'
  const firstWakeConsumerKinds = firstWakeKindList
    ? new Set(firstWakeKindList.split(','))
    : slotWakeMode === undefined
      ? undefined
      : new Set(['slot-at'])
  const slotWakeSources = firstWakeConsumerKinds && new WeakMap<State, string>()
  const slotWakeKinds = slotWakeSources && new Map<string, [number, number]>()
  const slotReadWatch = process.env.GEA_DEBUG_SLOT_EFFECT_READS
  const watchedSlotReads = slotReadWatch ? new Set(slotReadWatch.split(',')) : undefined
  const slotValueReadWatch = process.env.GEA_DEBUG_SLOT_VALUE_READS
  const watchedSlotValueReads = slotValueReadWatch ? new Set(slotValueReadWatch.split(',')) : undefined
  const propertyReadWatch = process.env.GEA_DEBUG_PROPERTY_EFFECT_READS?.split(',')
  const reportedPropertyReads = propertyReadWatch && new Set<string>()
  const slotWakeSites =
    slotWakeMode === 'sites' || valueWakeSites || watchedSlotReads || watchedSlotValueReads || propertyReadWatch
      ? new WeakMap<State, string>()
      : undefined
  const reportedSlotReads = (watchedSlotReads || watchedSlotValueReads) && new Set<string>()
  const diagnosticKindOf = (state: State): string => {
    const key = state.solverKey
    return typeof key === 'object' && key !== null && 'kind' in key && typeof key.kind === 'string' ? key.kind : '<unknown>'
  }
  const diagnosticWakeSource = (producer: State, consumer: State): string => {
    if (!slotWakeSites) return diagnosticKindOf(producer)
    let site = slotWakeSites.get(producer)
    if (site === undefined) {
      const key = producer.solverKey as
        | {
            key?: string
            node?: {
              getStart?: () => number
              getSourceFile?: () => { fileName: string; getLineAndCharacterOfPosition: (position: number) => { line: number } } | undefined
            }
          }
        | null
        | undefined
      const node = key?.node
      const file = node?.getSourceFile?.()
      site = diagnosticKindOf(producer)
      if (node?.getStart && file)
        site += `@${file.fileName.split(/[/\\]/).pop()}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`
      if (key?.key !== undefined) site += `[${String(key.key)}]`
      slotWakeSites.set(producer, site)
    }
    return `${site}→${String((consumer.solverKey as { key?: string }).key ?? '')}`
  }
  const reportSlotRead = (consumer: State, producer: State): void => {
    if (!reportedSlotReads || reportedSlotReads.size >= 24 || diagnosticKindOf(consumer) !== 'slot-at') return
    const key = (consumer.solverKey as { key?: string }).key
    if (key === undefined) return
    const kind = diagnosticKindOf(producer)
    const watchEffect =
      (kind === 'closure' || kind === 'closure-write-effects' || kind === 'closure-slot-write-effects') && watchedSlotReads
    const watchValue = kind === 'value' && watchedSlotValueReads
    if (!watchEffect && !watchValue) return
    const location = diagnosticWakeSource(producer, consumer)
    const line = /:(\d+)(?:\[[^\]]*\])?→/.exec(location)?.[1]
    const locatedKey = key + ':' + line
    if (watchEffect && !watchEffect.has(key) && !watchEffect.has(locatedKey)) return
    if (watchValue && !watchValue.has(locatedKey)) return
    const stack = (new Error().stack ?? '').split('\n').slice(4, 13).join('\n')
    const witness = `${location}\n${stack}`
    if (reportedSlotReads.has(witness)) return
    reportedSlotReads.add(witness)
    console.error(`[SLOT-EFFECT-READ] ${location} requires all facts for ${key}\n${stack}`)
  }
  const reportPropertyRead = (consumer: State, producer: State): void => {
    if (reportedPropertyReads!.size >= 24) return
    const consumerKind = diagnosticKindOf(consumer)
    if (consumerKind !== 'use' && consumerKind !== 'root-use') return
    const kind = diagnosticKindOf(producer)
    if (kind !== 'closure' && kind !== 'closure-write-effects' && kind !== 'value') return
    const location = diagnosticWakeSource(producer, consumer)
    if (!propertyReadWatch!.some((site) => location.includes(`@${site}→`))) return
    const sample = definitionOf(consumer).diagnosticWakeSite?.(producer.solverKey, consumer.solverKey)
    if (!sample) return
    const stack = (new Error().stack ?? '').split('\n').slice(4, 13).join('\n')
    if (reportedPropertyReads!.has(stack)) return
    reportedPropertyReads!.add(stack)
    console.error(`[PROPERTY-EFFECT-READ] ${sample.describe()}\n${stack}`)
  }
  const sampleNearPrefixes = process.env['GEA_SOLVER_SIZES'] === 'prefix'
  type PrefixSample = { states: State[]; population: number; populationFacts: number; random: number }
  const samplePrefixState = (sample: PrefixSample, state: State): void => {
    if (state.size < 64) return
    sample.population++
    sample.populationFacts += state.size
    if (sample.states.length < 64) {
      sample.states.push(state)
      return
    }
    // A fixed-seed reservoir samples the whole fact history without retaining
    // it. The seed belongs to this census and never affects scheduling.
    sample.random = (Math.imul(sample.random, 1664525) + 1013904223) >>> 0
    const index = sample.random % sample.population
    if (index < sample.states.length) sample.states[index] = state
  }
  const describePrefixSample = (kind: string, sample: PrefixSample): string => {
    let compared = 0
    let budgetSkips = 0
    let short = 0
    let candidates = 0
    let matches = 0
    let sampledFacts = 0
    let matchedPrefixFacts = 0
    for (const state of sample.states) {
      sampledFacts += state.size
      if (edgeCount(state.observedDependencies) > SMALL_EDGES) continue
      short++
      let hasCandidate = false
      for (const base of edgeStates<State>(state.observedDependencies)) {
        const extra = state.size - base.size
        if (extra <= 0 || extra > SMALL_EDGES) continue
        if (!hasCandidate) {
          candidates++
          hasCandidate = true
        }
        // No offset cursors: diagnostics must not materialize order indexes.
        if (base.size > 50000 - compared) {
          budgetSkips++
          continue
        }
        const owned = state.values()
        let prefix = true
        for (const fact of base) {
          const next = owned.next()
          compared++
          if (next.done || (next.value !== fact && !Object.is(next.value, fact))) {
            prefix = false
            break
          }
        }
        if (!prefix) continue
        matches++
        matchedPrefixFacts += base.size
        break
      }
    }
    return (
      `
[SOLVER-NEAR-PREFIX] kind=${kind} population=${sample.population} population-facts=${sample.populationFacts}` +
      ` sample=${sample.states.length} sample-facts=${sampledFacts} short=${short} candidates=${candidates}` +
      ` matches=${matches} matched-prefix-facts=${matchedPrefixFacts} compared=${compared} budget-skips=${budgetSkips}`
    )
  }
  // What the heap is actually holding, for the runs where memory is the wall
  // rather than time. Counted only when asked for: it walks every state.
  const sizes = (): string => {
    if (process.env['GEA_SOLVER_SIZES'] === undefined) return ''
    let observed = 0
    let required = 0
    let dependents = 0
    let facts = 0
    let selectiveEdges = 0
    let prefixEdges = 0
    let selectiveInline = 0
    let selectiveTables = 0
    const countSelective = (collection: Subscribers | undefined): void => {
      if (!collection) return
      selectiveEdges += edgeCount(collection)
      if (collection instanceof Set) selectiveTables++
      else selectiveInline++
    }
    const backing = { facts: 0, order: 0, denseBytes: 0, denseEntries: 0 }
    const seenBacking = new WeakSet<object>()
    // This solver is generic over K by design -- SEMANTIC-AUTHORITY section 3
    // requires one solved graph, not a solver bespoke to one key shape -- so
    // nothing outside this debug path may assume a key has a `kind`. But
    // attributing a large program's millions of observe edges to a fix means knowing which
    // caller's loop owns them, and the one real caller's key (`Query` in
    // source-value-session.ts) is a `{ kind: ... }` discriminated union. This
    // reflects into that shape defensively, only inside the
    // GEA_SOLVER_SIZES-gated path that prints nothing in production, and
    // falls back to a single 'unknown' bucket for any key not shaped this way.
    const perKind = new Map<string, { states: number; observed: number; required: number; facts: number }>()
    const prefixSamples = sampleNearPrefixes
      ? new Map<string, PrefixSample>([
          ['publication', { states: [], population: 0, populationFacts: 0, random: 1 }],
          ['root-use', { states: [], population: 0, populationFacts: 0, random: 1 }]
        ])
      : null
    const rootUseSites = process.env['GEA_SOLVER_SIZES'] === 'sites' ? new Map<object, number>() : null
    for (const state of everyState ?? []) {
      observed += edgeCount(state.observedDependencies)
      required += [...requiredOf(state)].length
      dependents += edgeCount(state.dependents)
      facts += state.size
      state.countBackingFacts(seenBacking, backing)
      if (state.hasSelectiveDependents) {
        const selective = selectiveDependents.get(state)!
        countSelective(selective.needs)
        countSelective(selective.unions)
        countSelective(selective.membership?.owners)
        for (const subscribers of selective.partitions?.byKey.values() ?? []) countSelective(subscribers)
        for (const subscribers of selective.partitions?.prefixes?.byText.values() ?? []) {
          prefixEdges += edgeCount(subscribers)
          countSelective(subscribers)
        }
      }
      const key = state.solverKey as { readonly kind?: unknown; readonly node?: object }
      const kind = key.kind
      if (rootUseSites && kind === 'root-use' && key.node) rootUseSites.set(key.node, (rootUseSites.get(key.node) ?? 0) + 1)
      const bucketKey = typeof kind === 'string' ? kind : 'unknown'
      const prefixSample = prefixSamples?.get(bucketKey)
      if (prefixSample) samplePrefixState(prefixSample, state)
      let bucket = perKind.get(bucketKey)
      if (bucket === undefined) perKind.set(bucketKey, (bucket = { states: 0, observed: 0, required: 0, facts: 0 }))
      bucket.states++
      bucket.observed += edgeCount(state.observedDependencies)
      bucket.required += [...requiredOf(state)].length
      bucket.facts += state.size
    }
    const byKind = [...perKind]
      .sort(([, a], [, b]) => b.observed - a.observed)
      .map(
        ([kind, kindSizes]) =>
          `\n[SOLVER-KIND] kind=${kind} states=${kindSizes.states} observed=${kindSizes.observed} required=${kindSizes.required} facts=${kindSizes.facts}`
      )
      .join('')
    const sites = rootUseSites
      ? [...rootUseSites]
          .sort(([, left], [, right]) => right - left)
          .slice(0, 10)
          .map(([held, count]) => {
            const node = held as {
              getSourceFile?: () => { fileName: string; getLineAndCharacterOfPosition: (p: number) => { line: number } }
              getStart?: () => number
              getText?: () => string
            }
            if (!node.getSourceFile || !node.getStart || !node.getText) return ''
            const file = node.getSourceFile()
            const line = file.getLineAndCharacterOfPosition(node.getStart()).line + 1
            return `\n[SOLVER-USE-SITE] count=${count} ${file.fileName}:${line} ${node.getText().replace(/\s+/g, ' ').slice(0, 100)}`
          })
          .join('')
      : ''
    const prefixes = prefixSamples ? [...prefixSamples].map(([kind, sample]) => describePrefixSample(kind, sample)).join('') : ''
    const orderTail = factOrderTailEnabled
      ? ` order-tail-hits=${factOrderTailHits} order-tail-misses=${factOrderTailMisses} order-tail-skipped=${factOrderTailSkipped} order-tail-seeded=${factOrderTailSeeded}`
      : ''
    const orderDense = ordinalArena
      ? ` order-dense-entries=${backing.denseEntries} order-dense-bytes=${backing.denseBytes} order-dense-ordinals=${ordinalArena.size}`
      : ''
    return (
      ` observed=${observed} required=${required} dependents=${dependents} facts=${facts}` +
      ` backing-facts=${backing.facts} backing-order=${backing.order}${orderTail}${orderDense}` +
      ` selective-edges=${selectiveEdges} prefix-edges=${prefixEdges} selective-inline=${selectiveInline}` +
      ` selective-tables=${selectiveTables}${byKind}${sites}${prefixes}`
    )
  }
  let componentSolver: ReturnType<typeof componentEngine<K, R, State>> | null = null
  const countsEnabled = process.env['GEA_SOLVER_COUNTS'] !== undefined
  const admissionDiagnostics = countsEnabled || process.env.GEA_DEBUG_INITIAL_KEY_REPLAY !== undefined
  const reportId = countsEnabled
    ? solverWorkAtExit.push({
        counts,
        kinds: transferKinds,
        allocation: (new Error().stack ?? '').split('\n').slice(2, 8).join('\n')
      })
    : 0
  // Which question is being answered when the graph grows, and who asked it.
  // Reflective for the same reason `sizes` is: generic K, debug path only.
  let currentRoot: K | undefined
  let reportedRoot: K | undefined
  let reportedRootSite = ''
  const describeRoot = (): string => {
    if (currentRoot === undefined || currentRoot === null) return ''
    if (currentRoot === reportedRoot) return process.env.GEA_SOLVER_REPEAT_ROOT === '1' ? reportedRootSite : ''
    reportedRoot = currentRoot
    const key = currentRoot as { readonly kind?: unknown; readonly node?: unknown; readonly key?: unknown }
    const node = key.node as
      | {
          getSourceFile?: () => { fileName: string; getLineAndCharacterOfPosition: (p: number) => { line: number } } | undefined
          getStart?: () => number
          getText?: () => string
          parent?: { name?: { getText?: () => string } }
        }
      | undefined
    let where = ''
    try {
      const file = node?.getSourceFile?.()
      if (file && node?.getStart) {
        where = ` ${file.fileName}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${(node.getText?.() ?? '').slice(0, 80).replace(/\s+/g, ' ')}`
        const owner = key.kind === 'parameter' ? node.parent?.name?.getText?.() : undefined
        if (owner !== undefined) where += ` in ${owner}`
      }
    } catch {
      // Some diagnostic keys name synthesized nodes with no authored span.
    }
    const stack = (new Error().stack ?? '').split('\n').slice(3, 40).join('\n')
    reportedRootSite = `\n[SOLVER-ROOT] kind=${String(key.kind)}${key.key === undefined ? '' : ` key=${String(key.key)}`}${where}`
    return `${reportedRootSite}\n${stack}`
  }
  const wakePairSummary = (): string =>
    [...wakePairs!]
      .sort((left, right) => right[1].queued - left[1].queued)
      .slice(0, 20)
      .map(([pair, work]) => {
        const mean = work.producerSizes / (work.queued + work.alreadyPending)
        return `${pair}=${work.queued}/${work.alreadyPending}/${mean.toFixed(1)}/${work.largestProducer}`
      })
      .join(', ')
  const report = (): void => {
    if (!countsEnabled) return
    const kinds = transferKinds ? describeTransferKinds(transferKinds) : ''
    const slotWakes = slotWakeKinds
      ? [...slotWakeKinds]
          .sort((left, right) => right[1][1] - left[1][1])
          .slice(0, 12)
          .map(([kind, [total, unchanged]]) => `${kind}=${total}/${unchanged}`)
          .join(', ')
      : ''
    const pairWakes = wakePairs ? wakePairSummary() : ''
    const seals = sealKinds
      ? [...sealKinds]
          .sort((left, right) => right[1].elapsed - left[1].elapsed)
          .slice(0, 12)
          .map(([kind, { count, resealed, revisit, elapsed }]) => `${kind}=${count}/${resealed}/${revisit}/${Math.round(elapsed)}`)
          .join(', ')
      : ''
    const wakeSiteLabel = propertyWakeSiteMode === undefined ? 'SOLVER-ASSIGNMENT-WAKE' : 'SOLVER-PROPERTY-WAKE'
    const sampledWakes = wakeSiteSamples
      ?.splice(0)
      .map((describe) => describe())
      .join(`\n[${wakeSiteLabel}] `)
    console.error(
      `[SOLVER] roots=${counts.roots} states=${stateCount} transfers=${counts.transfers} seals=${counts.seals} component-expansions=${counts.componentNodes} solver=${reportId}` +
        ` required-walk=${counts.requiredWalkNodes} observed-walk=${counts.observedWalkNodes} observed-edge-skips=${counts.observedEdgeSkips}` +
        ` observed-passes=${counts.observedPasses} observed-scope-restarts=${counts.observedScopeRestarts}` +
        ` observed-requirement-only=${counts.observedRequirementOnlyPasses} observed-invalidation-only=${counts.observedInvalidationOnlyPasses}` +
        ` observed-abandoned=${counts.observedAbandonedPasses}` +
        ` seal-revisits=${counts.sealRevisits} admission-cuts=${counts.admissionCuts}` +
        ` global-transfers=${counts.globalTransfers} holder-fallbacks=${counts.holderFallbacks}${sizes()}` +
        (kinds ? ` transfer-kinds(total/no-new-facts): ${kinds}` : '') +
        (seals ? ` seal-kinds(total/previously-sealed/revisit/inclusive-ms): ${seals}` : '') +
        (slotWakes ? ` ${firstWakeKindList ?? 'slot-at'}-first-wake(total/no-new-facts): ${slotWakes}` : '') +
        (pairWakes ? ` wake-pairs(queued/already-pending/mean-source-facts/max-source-facts): ${pairWakes}` : '') +
        describeRoot() +
        (sampledWakes ? `\n[${wakeSiteLabel}] ${sampledWakes}` : '')
    )
  }
  // Weakly: an exit listener closing over `report` kept every solver's whole
  // graph alive for the rest of the process, so a run measured with counts on
  // held each retired census round's session (~3 GB apiece on a large program)
  // and ran out of heap where the same run without counts did not.
  if (countsEnabled) exitReports.add(new WeakRef(report))

  const NO_DEPENDENCIES: readonly K[] = []
  const reseal = (state: State): void => {
    counts.seals++
    if (countsEnabled && counts.seals % 200000 === 0) report()
    const started = sealKinds ? performance.now() : 0
    const next = sealOf(state)
    if (sealKinds) {
      const elapsed = performance.now() - started
      const kind = diagnosticKindOf(state)
      let work = sealKinds.get(kind)
      if (!work) sealKinds.set(kind, (work = { count: 0, resealed: 0, revisit: 0, elapsed: 0 }))
      work.count++
      if (state.sealed !== undefined) work.resealed++
      if (next.revisitTransfer) work.revisit++
      work.elapsed += elapsed
    }
    if (next.revisitTransfer) {
      if (countsEnabled) counts.sealRevisits++
      // Unlike discovering a dependency, revisiting only changes the owner.
      // Invalidate the current scoped admission even if no edge is added.
      admissionRevision++
      enqueue(state)
      return
    }
    if (sealChanged(state.sealed, next)) componentDirty.add(state.solverKey)
    state.sealed = next
  }
  const abandonObservedPass = (): false => {
    if (admissionDiagnostics) counts.observedAbandonedPasses++
    return false
  }
  const settleAdmission = (root: State): boolean => {
    // A reverse lookup can see publishers outside the observed dependencies.
    // That boundary is permanent once discovered, so later roots reaching it
    // can use the full worklist without walking the same scope first.
    let walked: Map<State, number> | undefined
    while (!refused.has(root) && !reachesHolderReader.has(root)) {
      if (admissionDiagnostics) counts.observedPasses++
      const admissionBeforePass = admissionRevision
      const scope = advanceAdmission(root, true, walked)
      if (scope === null || refused.has(root)) return abandonObservedPass()
      const revisionBeforeSeal = dependencyRevision
      const observedBeforeSeal = observedRevision
      for (const state of scope.keys()) {
        if (sealDirty.delete(state.solverKey)) {
          reseal(state)
          // A seal can promote an observed refusal to a required one. The
          // remaining dirty seals are still available to the next root.
          if (refused.has(root)) return abandonObservedPass()
        }
        // A reverse fact lookup can see a publisher outside this scope.
        // Only the full worklist can settle such a dependency.
        if (reachesHolderReader.has(state)) return abandonObservedPass()
      }
      // An invalidation can reopen a dependency behind an earlier cached cut.
      if (dependencyRevision === revisionBeforeSeal && admissionBeforePass === admissionRevision) {
        for (const state of scope.keys()) settledAdmissionStates.add(state)
        return true
      }
      const sameObservations = observedRevision === observedBeforeSeal
      if (admissionDiagnostics) {
        if (!sameObservations) counts.observedScopeRestarts++
        else if (dependencyRevision !== revisionBeforeSeal) counts.observedRequirementOnlyPasses++
        else counts.observedInvalidationOnlyPasses++
      }
      // Promoting a required edge changes the component and the refusal
      // graph, but preserves the observed walk's order and offsets.
      walked = reuseAdmissionScope && sameObservations ? scope : undefined
    }
    return false
  }
  const reportAdmissionRefusal = (root: State): void => {
    if (!watchedAdmissionSites || reportedAdmissionRefusals?.has(root)) return
    type DiagnosticNode = {
      readonly original?: DiagnosticNode
      getText: () => string
      getStart: () => number
      getSourceFile: () =>
        | {
            fileName: string
            getLineAndCharacterOfPosition: (position: number) => { line: number }
          }
        | undefined
    }
    const rootNode = (root.solverKey as { node?: DiagnosticNode }).node
    const source = rootNode?.getSourceFile()
    if (!rootNode || !source) return
    const rootFile = source.fileName
    const line = source.getLineAndCharacterOfPosition(rootNode.getStart()).line + 1
    if (!watchesUnqualifiedAdmission && !watchedAdmissionLines?.has(line)) return
    const text = rootNode.getText()
    if (!watchedAdmissionSites.has(text) && !watchedAdmissionSites.has(`${line}:${text}`)) return
    const describe = (state: State) => {
      const {
        kind,
        node,
        key,
        subject,
        root: owner
      } = state.solverKey as {
        kind?: string
        node?: DiagnosticNode
        key?: string
        subject?: { getText?: () => string }
        root?: { getSourceFile?: () => unknown; getText?: () => string }
      }
      const location = node?.getSourceFile() ? node : node?.original
      const file = location?.getSourceFile()
      if (!location || !file) return String(kind)
      const text = location.getText()
      const line = file.getLineAndCharacterOfPosition(location.getStart()).line + 1
      const detail = subject ?? (owner?.getSourceFile?.() ? owner : undefined)
      return `${kind} ${key ?? ''} ${state === root || file.fileName !== rootFile ? file.fileName : ''}:${line} ${text.replace(/\s+/g, ' ').slice(0, 90)}${detail?.getText ? ` [${detail.getText().replace(/\s+/g, ' ').slice(0, 90)}]` : ''}`
    }
    // A refusal and its witness are permanent within this solver. Later
    // consumers of the same query would print the same path.
    reportedAdmissionRefusals?.add(root)
    let leaf = root
    const path = []
    for (let parent = refused.get(leaf); parent; parent = refused.get(leaf)) {
      path.push(describe(leaf))
      leaf = parent
    }
    path.push(describe(leaf))
    for (const [index, step] of path.entries()) console.error(`[ADMISSION-REFUSAL] ${index + 1} ${step}`)
    if (process.env['GEA_DEBUG_REFUSAL_LEAVES']) {
      const pending = new Set([root])
      let reported = 0
      for (const state of pending) {
        if (refused.get(state) === null) {
          try {
            console.error(`[ADMISSION-LEAF] ${describe(state)}`)
            if (++reported === 30) break
          } catch {
            // A synthetic query can lack a printable source location.
          }
        }
        for (const dependency of requiredOf(state)) {
          const observed = existingStateOf(dependency)
          if (observed && refused.has(observed)) pending.add(observed)
        }
      }
    }
    if (process.env['GEA_DEBUG_REFUSED_FACTS']) {
      const candidates: string[] = []
      for (const fact of root) {
        const node = fact as { readonly parent?: object; getText?: () => string }
        if (node?.parent && typeof node.getText === 'function') {
          try {
            candidates.push(node.getText().replace(/\s+/g, ' ').slice(0, 100))
          } catch {
            // Synthetic facts may have a parent without source text.
          }
        }
        if (candidates.length >= 20) break
      }
      console.error(`[ADMISSION-CANDIDATES] ${line}:${text}: ${candidates.join(' | ')}`)
    }
  }
  const permanentRefusalPathsOf = (key: K): readonly (readonly K[])[] => {
    let state = existingStateOf(key)
    const path: K[] = []
    while (state !== undefined && path.length < 1536) {
      const cause = refused.get(state)
      if (cause === undefined) return []
      path.push(state.solverKey)
      if (cause === null) return [path]
      state = cause
    }
    return []
  }
  const solveRoot = (root: K, admissionOnly: boolean): DependencyFactResult<K, V, R> | null => {
    counts.roots++
    if (countsEnabled) currentRoot = root
    // Reported as it goes, not only at exit: a run that has to be killed to be
    // observed reports nothing, which is how a 20-minute compile stayed
    // unattributed for two profiling attempts.
    const rootState = stateOf(root)
    if (admissionOnly && refused.has(rootState)) {
      reportAdmissionRefusal(rootState)
      return null
    }
    const admissionRoot = admissionOnly ? rootState : undefined
    // Look for a decisive required dependency before exploring the wider
    // frontier. Even a fresh query can discover a large optional graph that
    // cannot change an already permanent refusal. The normal worklist still
    // holds these transfers if the scoped search cannot settle the answer.
    // With no dirty seals, every minted state has already settled globally.
    // The queue can still contain positions for transfers completed in scope.
    let settled = admissionRoot !== undefined && (sealDirty.size === 0 || settledAdmissionStates.has(admissionRoot))
    // A new root can read an already-settled graph. Run that one transfer
    // first. If it does not dirty another state or itself, the global
    // worklist only needs its seal, regardless of the size of its closure.
    if (!settled && admissionRoot !== undefined && sealDirty.size === 1 && sealDirty.has(root)) transfer(admissionRoot)
    if (!settled && admissionRoot !== undefined) {
      if (sealDirty.size !== 1 || !sealDirty.has(root) || admissionRoot.transferPending) {
        advanceAdmission(admissionRoot, false)
        settled = settleAdmission(admissionRoot)
      }
    }

    // Sealing may itself discover a dependency. In that case its transfer and
    // every affected dependent must run again before any status is published.
    if (admissionDiagnostics && !settled && admissionRoot && reachesHolderReader.has(admissionRoot)) counts.holderFallbacks++
    while (!settled) {
      const before = counts.transfers
      const propagated = propagate(admissionRoot)
      if (admissionDiagnostics) counts.globalTransfers += counts.transfers - before
      if (!propagated) {
        reportAdmissionRefusal(rootState)
        return null
      }
      const revisionBeforeSeal = dependencyRevision
      const dirty = [...sealDirty]
      sealDirty.clear()
      for (const key of dirty) {
        const state = existingStateOf(key)
        if (state === undefined) continue
        reseal(state)
      }
      if (queue.length === 0 && sealDirty.size === 0 && dependencyRevision === revisionBeforeSeal) break
    }

    // The component solve reads the SEALED graph, so an answer stands for
    // exactly as long as no node it reached has changed its seal or its
    // required edges. Built inside this per-root call it was thrown away for
    // every root: on a large program the graph stopped growing after a handful
    // of roots and the next tens of thousands each re-expanded hundreds of its
    // nodes. Rebuilt whole on any revision instead, it still re-expanded every
    // one of hundreds of thousands of sealed nodes whenever a later root added one state or one
    // observe edge -- neither of which any component answer reads. Only the
    // answers that could have read a changed node are evicted.
    if (componentSolver === null)
      componentSolver = componentEngine<K, R, State>(
        {
          slotOf: (key) => {
            const state = existingStateOf(key)
            if (state === undefined || state.sealed === undefined) throw new Error('unsealed dependency fact node')
            if (!state.componentRead) {
              counts.componentNodes++
              if (countsEnabled && counts.componentNodes % 200000 === 0) report()
            }
            return state
          },
          existingSlotOf: existingStateOf,
          localOf: (state) => state.sealed!,
          dependenciesOf: (state) => requiredOf(state)
        },
        mode
      )
    else if (componentDirty.size > 0) componentSolver.invalidate(componentDirty, requiredDependentsOf)
    componentDirty.clear()
    const result = componentSolver.solve(root)
    if (result.status === 'complete')
      return {
        status: 'complete',
        grounded: result.grounded,
        groundedDomains: result.groundedDomains,
        facts: new Set(stateOf(root)),
        hasOpaqueCause: result.hasOpaqueCause,
        explain: result.explain
      }
    return {
      status: 'refused',
      grounded: result.grounded,
      groundedDomains: result.groundedDomains,
      hasOpaqueCause: result.hasOpaqueCause,
      explain: result.explain
    }
  }

  return {
    solve: (root) => solveRoot(root, false)!,
    solveForAdmission: (root) => solveRoot(root, true),
    permanentRefusalPathsOf,
    requiredDependenciesOf: (key) => requiredOf(existingStateOf(key)),
    observedDependenciesOf: (key) => observedKeys(existingStateOf(key)?.observedDependencies ?? null),
    hasKnownFact: (key, value) => existingStateOf(key)?.has(value) === true,
    ...(wakePairs ? { wakePairSummary } : {}),
    workCounts: () => ({
      states: stateCount,
      transfers: counts.transfers,
      seals: counts.seals,
      requiredVisits: counts.requiredWalkNodes,
      observedVisits: counts.observedWalkNodes,
      observedPasses: counts.observedPasses,
      observedScopeRestarts: counts.observedScopeRestarts,
      observedRequirementOnlyPasses: counts.observedRequirementOnlyPasses,
      observedInvalidationOnlyPasses: counts.observedInvalidationOnlyPasses,
      observedAbandonedPasses: counts.observedAbandonedPasses,
      admissionCuts: counts.admissionCuts,
      globalTransfers: counts.globalTransfers,
      holderFallbacks: counts.holderFallbacks,
      ...(transferKinds ? { transferKinds: new Map([...transferKinds].map(([kind, work]) => [kind, [...work] as const])) } : {}),
      ...(wakePairs ? { wakePairs: new Map([...wakePairs].map(([pair, work]) => [pair, { ...work }])) } : {})
    }),
    seed
  }
}
