import type { DeclarationId, FunctionId, IrValueId, PhysicalBodyId, RegionId } from '../identity/ids.js'
import type { BindingPlacement } from '../projection/bindings.js'
import { representationKey } from '../representation/model.js'
import { borrowEffectsOf, type PlainFieldRead } from './borrow-effects.js'
import { callableIdentityDemandOf, type CallableIdentityDemand } from './callable-identity-demand.js'
import { fixedFieldDeletionsOf, integrityRestrictionsOf, type IntegrityRestrictions } from './integrity-restrictions.js'
import { singleEvaluationClassesOf } from './class-evaluation.js'
import { callableMemberCandidatesOf } from './callable-member-candidates.js'
import { callableFlowCandidatesOf, type CallableFlowCandidate } from './callable-flow-candidates.js'
import { cyclicBlocksOf, dominatorTreeOf } from './dominance.js'
import { allOperationsOf, type IrBlockId, type IrBody, type IrNonTerminatorOperation } from './model.js'
import { operandsOfIrOperation } from './queries.js'
import { dyingArgumentFactsOf, type SunkStore } from './transfer.js'

/**
 * Whole-program indices a translation unit needs before any of its bodies are
 * rendered: which module-level cells route their call by name, which
 * constructor cells this unit constructs repeatedly, which arguments die into
 * their callee, and which formal parameters may be declared `const&` rather
 * than copied.
 *
 * These used to run inline at the top of `targets/cpp/translation-unit.ts`'s
 * `renderTranslationUnit` (a whole-program index, so it belongs to the IR
 * rather than the target). Nothing here is about C++ text: every one of these
 * questions is answered by walking the lowered IR of every body in the unit,
 * the same way `ir/facts.ts` answers the PER-body questions that used to live
 * beside them in `targets/cpp/emit.ts`. What stays with the target is
 * `targets/cpp/captures.ts`'s `buildCaptureIndex`/`buildDirectCallableIndex`:
 * the first is blocked on `CallOperation.target` (Phase 3, not yet moved),
 * and the second's admission genuinely depends on comparing two carriers'
 * C++ SPELLING (`cppTypeOf`), which is a target decision, not a program one.
 * Both are computed by the caller and handed in.
 */
const prototypeMutators: ReadonlySet<string> = new Set(['__defineSetter__', '__defineGetter__', 'setPrototypeOf', '__proto__'])

export interface ProgramFacts {
  readonly inlineArithmetic: ReadonlySet<string>
  readonly safeArithmeticCalls: ReadonlySet<IrNonTerminatorOperation>
  /** Module-level function cells a call may spell by name, keyed by the receiver-shape/key slot `callableMemberSlot` names. */
  readonly callableMemberCandidates: ReadonlyMap<string, FunctionId>
  /** Guard candidates for calls through callable parameters, captures and fields, per body (`callableFlowCandidatesOf`). */
  readonly callableFlowCandidates: ReadonlyMap<PhysicalBodyId, ReadonlyMap<IrValueId, CallableFlowCandidate>>
  /** Constructor cells this unit constructs through repeatedly, and the class each names. */
  readonly repeatedConstructors: ReadonlyMap<DeclarationId, DeclarationId>
  /** Argument reads whose value has no use after the call it feeds, so the printer may spell them `std::move(...)`. */
  readonly dyingArguments: ReadonlySet<IrValueId>
  /** The stores moved behind the reads of `dyingArguments` (`ir/transfer.ts`'s `SunkStore`). */
  readonly sunkStores: ReadonlyMap<IrValueId, SunkStore>
  /** Which parameter positions this body may declare `const T&` instead of `T`. */
  readonly formalsBorrowedIn: (owner: FunctionId | RegionId) => ReadonlySet<number>
  /**
   * Whether this body calls a callee this program CAN name and has NOT proven
   * effect-free -- as opposed to a callee reached only through an opaque value
   * (a callback parameter), which no whole-program analysis can ever resolve.
   *
   * `ir/borrowed-call-arguments.ts`'s `readonlyBorrowFormalsOf` proves
   * a formal read-only from LOCAL evidence alone (its own cell is never
   * rewritten) and relies on the CALLER supplying a stable actual
   * (`stableBorrowEntryAccepts`) to rule out external mutation. That call-site
   * proof is sound against a truly UNKNOWN callee -- nothing this compiler
   * could learn about it would change what the caller must guarantee -- but it
   * is NOT sound against a KNOWN, in-program callee this compiler already
   * knows is unsafe: `function snapshot(text: string, holder: Holder) {
   * middle(holder); return text }` reaches, through `middle`, a `mutate` that
   * writes `holder.text` -- a field of holder, which is THIS body's OWN other
   * parameter -- and the read-only proof has no way to see that, because it
   * never looks at 'call' operations at all. `borrowEffectsOf`'s `targets` map
   * already resolves such calls to a known `FunctionId`, and its `operations`
   * map already answers whether that particular call was ever proven safe
   * (present in the callee-safe set at the fixed point's end) -- this fact is
   * just that same answer, indexed by owner, so a target-side entry point
   * builder can refuse to treat a read-only formal as borrowable whenever its
   * body still has an unresolved known call in it. An opaque call (no `target`
   * resolves) never sets this: it is the caller-stability proof's job alone.
   */
  readonly bodyCallsUnsafeKnownCallee: (owner: FunctionId | RegionId) => boolean
  /** Which callable allocations must mint their function-object identity up front -- see `callable-identity-demand.ts`. */
  readonly callableIdentityDemand: CallableIdentityDemand
  /** Whether any operation can freeze, seal or redefine a native object's properties -- see `ir/integrity-restrictions.ts`. */
  readonly nativeIntegrityRestricted: IntegrityRestrictions
  /**
   * Whether every generated struct's required-field presence bits and
   * attribute triples are program-wide constants: nothing can freeze, seal
   * or redefine (`nativeIntegrityRestricted`) and nothing can delete a
   * declared field (`fixedFieldDeletionsOf`). `records.ts` then states them
   * once per struct instead of once per instance, and a field store skips
   * the presence byte it would otherwise re-set.
   */
  readonly fixedFieldStateConstant: boolean
  /** The classes evaluated exactly once, whose method state a struct may hold statically -- see `ir/class-evaluation.ts`. */
  readonly singleEvaluationClasses: ReadonlySet<DeclarationId>
  /** Cells the whole program writes once, with a function or class it allocates there -- see `definitionCellsOf`. */
  readonly definitionCells: ReadonlySet<DeclarationId>
  /** Cells the whole program writes once, with a record it allocates there -- see `allocationCellsOf`. */
  readonly allocationCells: ReadonlyMap<DeclarationId, AllocationCell>
}

/**
 * The target's own decisions this census needs mid-order, none of them
 * answerable from the IR alone:
 *
 * - `captureFree`/`isBoxed` come from `targets/cpp/captures.ts`'s whole-unit
 *   capture index, which stays in the target (see `ProgramFacts`'s doc).
 * - `isCoroutineBody` is a rendering fact -- whether this backend spells the
 *   body's `yield` as `co_yield`, which is what makes a function a C++20
 *   coroutine -- not a property the IR states about itself.
 * - `isPrivateLocal` is the binding-placement plan's answer to "does this
 *   declaration's storage belong only to this body", which the borrow-effect
 *   proof needs to admit a local write as safe.
 */
export interface ProgramFactsPolicy {
  readonly captureFree: (functionId: FunctionId) => boolean
  readonly isBoxed: (declaration: DeclarationId) => boolean
  readonly isCoroutineBody: (body: IrBody) => boolean
  readonly isPrivateLocal: (body: IrBody, declaration: DeclarationId) => boolean
  /** Whether the body is a class constructor, entered only from its construct function with owned arguments. */
  readonly isConstructorBody?: (body: IrBody) => boolean
  /** A constructor whose `this` is a sealed native layout with no accessor anywhere in its family: a store into it may be emitted later. */
  readonly isStoreSinkConstructor?: (body: IrBody) => boolean
  /** The instance carrier a class lays out, or `null` for one with no native layout -- the class table is the target's. */
  readonly classInstanceOf: (declaration: DeclarationId) => import('../representation/model.js').Representation | null
  /** The layout a `native-record-ref` shape derives to, so the callable-identity census can open a record named only by shape. */
  readonly shapeLayoutOf: (shapeId: string, recursive: boolean) => import('../representation/model.js').Representation | null
  /** Whether `receiver.key` is a plain data-field load -- see `borrow-effects.ts`'s `PlainFieldRead`. */
  readonly plainFieldRead: PlainFieldRead
}

/**
 * Constructor cells whose construction this unit should call BY NAME.
 *
 * Not every one of them: naming the construct function lets clang inline the
 * whole construction -- `gea::makeRef`, its pool refill, its `try`/`catch` --
 * into whatever body constructs, and that is either the point or a disaster
 * depending on how often the body constructs. Both were measured, on the same
 * day, with the same compiler:
 *
 * - A recursive binary-tree build constructs a million times inside a
 *   recursive body. Through the carrier the construction is an
 *   INDIRECT call taking two `gea::Ref` arguments by address, with a retain
 *   and a release around each: 46.1ms. Named, and therefore inlined: 41.9ms.
 * - A method-call loop constructs ONCE, before its hot loop. Naming it there spent the caller's inlining budget on a
 *   construction that runs a single time, and the loop's own callee stopped
 *   being inlined: 38.1ms to 49.0ms.
 *
 * So the question is not "can this be devirtualized" -- an earlier attempt
 * asked that, got `yes` for both, and was reverted as a net loss -- but "does
 * the program construct through this cell REPEATEDLY". A construction inside a
 * cyclic block or in a body that calls itself runs many times; one in
 * straight-line code in a non-recursive body runs as many times as its caller
 * does. Callback arguments and the known call graph extend that repeated
 * context to event-driven bodies without marking all initialization hot.
 *
 * `noinline` on the construct function was measured too, as the way to have
 * the direct call without the inlining, and it is worse than either
 * (the binary-tree build 41.9ms to 44.5ms): the inlining IS the win where the win is.
 */
/**
 * Cells the whole program writes exactly once, and with the function or class
 * it allocates at that write: a function declaration's hoisted cell, a class
 * declaration's binding, a `const f = () => ...`.
 *
 * Such a cell holds one value for as long as any body can read it -- the
 * premise `buildDirectCallableIndex` already calls through by name and
 * `buildRepeatedConstructorIndex` constructs through -- so a read may name
 * the cell instead of copying it into a counted temporary. That copy was a
 * retain/release pair around every `new SomeError(...)` and every callback
 * handed out of a module function, from bodies whose own write counts cannot
 * speak for a cell another frame owns.
 */
const definitionCellsOf = (bodies: readonly IrBody[]): ReadonlySet<DeclarationId> => {
  const allocated = new Set<IrValueId>()
  const writeCounts = new Map<DeclarationId, number>()
  const definitions = new Set<DeclarationId>()
  for (const body of bodies) {
    for (const block of body.blocks.values()) {
      for (const operation of block.operations) {
        if (operation.kind === 'allocate-callable' || operation.kind === 'allocate-constructor') allocated.add(operation.result.id)
        if (operation.kind !== 'binding-write') continue
        writeCounts.set(operation.declaration, (writeCounts.get(operation.declaration) ?? 0) + 1)
        if (allocated.has(operation.value.value)) definitions.add(operation.declaration)
      }
    }
  }
  for (const declaration of definitions) if (writeCounts.get(declaration) !== 1) definitions.delete(declaration)
  return definitions
}

/** The one allocation an `allocationCells` cell holds. */
export interface AllocationCell {
  /** The carrier the allocation was written into the cell as. */
  readonly representation: string
  /**
   * The keys the allocation itself defined before it was written: its
   * `allocate-record` fields and every default data definition on the chain of
   * values the literal threads (`define-own-property` answers the same
   * object). Each set its field's presence bit, and only a `delete` clears one.
   */
  readonly keys: ReadonlySet<string>
}

/**
 * Cells the whole program writes exactly once, and with a record or object it
 * allocates at that write: `const gull: Gull = { ... }`, a closure's own state
 * captured by every method it hands out.
 *
 * A field read through such a cell needs no copy of the cell: the cell holds
 * that one allocation from its write on (a read before the write is of
 * `undefined`, which no field read gets past). And the allocation is plain, never
 * a live view a dynamic writer stored, so its declared members are its own.
 * Writes are counted from every body, renewals included, so a cell written
 * anywhere else is not one.
 */
const allocationCellsOf = (bodies: readonly IrBody[]): ReadonlyMap<DeclarationId, AllocationCell> => {
  // Each allocated value, by the allocation it answers.
  const rootOf = new Map<IrValueId, IrValueId>()
  const writeCounts = new Map<DeclarationId, number>()
  const allocations = new Map<DeclarationId, AllocationCell>()
  for (const body of bodies) {
    const constants = new Map<IrValueId, string>()
    for (const block of body.blocks.values())
      for (const operation of allOperationsOf(block))
        if (operation.kind === 'constant' && operation.literal === 'string') constants.set(operation.result.id, operation.text)
    interface Site {
      readonly block: IrBlockId
      readonly index: number
    }
    const definitions = new Map<IrValueId, { readonly key: string; readonly at: Site }[]>()
    const writes: { readonly declaration: DeclarationId; readonly root: IrValueId; readonly representation: string; readonly at: Site }[] =
      []
    const initial = new Map<IrValueId, readonly string[]>()
    for (const block of body.blocks.values()) {
      allOperationsOf(block).forEach((operation, index) => {
        if (operation.kind === 'allocate-record' || operation.kind === 'allocate-ordinary-object') {
          rootOf.set(operation.result.id, operation.result.id)
          initial.set(operation.result.id, operation.kind === 'allocate-record' ? operation.fields.map((field) => field.key) : [])
        }
        // A literal's own properties are defined one by one, each answering the same object.
        if (operation.kind === 'define-own-property') {
          const root = rootOf.get(operation.receiver.value)
          if (root !== undefined) {
            if (operation.result !== null) rootOf.set(operation.result.id, root)
            const key = constants.get(operation.key.value)
            const { writable, enumerable, configurable } = operation.attributes
            if (key !== undefined && writable && enumerable && configurable && operation.typedComputedWrite === undefined)
              definitions.set(root, [...(definitions.get(root) ?? []), { key, at: { block: block.id, index } }])
          }
        }
        if (operation.kind === 'binding-renew') writeCounts.set(operation.declaration, 2)
        if (operation.kind !== 'binding-write') return
        writeCounts.set(operation.declaration, (writeCounts.get(operation.declaration) ?? 0) + 1)
        const root = rootOf.get(operation.value.value)
        if (root !== undefined)
          writes.push({
            declaration: operation.declaration,
            root,
            representation: representationKey(operation.value.representation),
            at: { block: block.id, index }
          })
      })
    }
    // A definition counts only where every path to the write ran it after
    // the allocation the write stores: earlier in the write's block, or in a
    // block dominating it (the allocation dominates the definition, so no path
    // re-allocates between the two without passing the definition again).
    let dominance: ReturnType<typeof dominatorTreeOf> | null = null
    for (const write of writes) {
      const keys = new Set(initial.get(write.root) ?? [])
      for (const definition of definitions.get(write.root) ?? []) {
        const before =
          definition.at.block === write.at.block
            ? definition.at.index < write.at.index
            : (dominance ??= dominatorTreeOf(body)).dominates(definition.at.block, write.at.block)
        if (before) keys.add(definition.key)
      }
      allocations.set(write.declaration, { representation: write.representation, keys })
    }
  }
  for (const declaration of allocations.keys()) if (writeCounts.get(declaration) !== 1) allocations.delete(declaration)
  return allocations
}

const buildRepeatedConstructorIndex = (
  bodies: readonly IrBody[],
  directCallables: ReadonlyMap<DeclarationId, FunctionId>
): ReadonlyMap<DeclarationId, DeclarationId> => {
  const allocated = new Map<IrValueId, DeclarationId>()
  const writeCounts = new Map<DeclarationId, number>()
  const written = new Map<DeclarationId, DeclarationId>()
  for (const body of bodies) {
    for (const block of body.blocks.values()) {
      for (const operation of block.operations) {
        if (operation.kind === 'allocate-constructor' && operation.captures.length === 0)
          allocated.set(operation.result.id, operation.declaration)
        if (operation.kind !== 'binding-write') continue
        writeCounts.set(operation.declaration, (writeCounts.get(operation.declaration) ?? 0) + 1)
        const declaration = allocated.get(operation.value.value)
        if (declaration !== undefined) written.set(operation.declaration, declaration)
      }
    }
  }
  // Callbacks may be invoked repeatedly by their consumer, including a host
  // event loop. Propagate that context through known calls instead of treating
  // every acyclic callback body as one-time initialization. This is an inlining
  // heuristic; the single-write constructor proof below remains mandatory.
  const callbacks = new Map<IrValueId, FunctionId>()
  const callbackReads = new Map<IrValueId, DeclarationId>()
  for (const body of bodies) {
    for (const block of body.blocks.values()) {
      for (const operation of block.operations) {
        if (operation.kind === 'allocate-callable') callbacks.set(operation.result.id, operation.functionId)
        if (operation.kind === 'binding-read') callbackReads.set(operation.result.id, operation.declaration)
      }
    }
  }
  const functionOf = (value: IrValueId): FunctionId | undefined => {
    const declaration = callbackReads.get(value)
    return callbacks.get(value) ?? (declaration === undefined ? undefined : directCallables.get(declaration))
  }
  const repeatedBodies = new Set<IrBody['sourceOwner']>()
  const calls = new Map<IrBody['sourceOwner'], Set<FunctionId>>()
  for (const body of bodies) {
    const cyclic = cyclicBlocksOf(body)
    for (const [blockId, block] of body.blocks) {
      for (const operation of block.operations) {
        if (operation.kind !== 'call' && operation.kind !== 'construct') continue
        for (const argument of operation.arguments) {
          const callback = functionOf(argument.value)
          if (callback !== undefined) repeatedBodies.add(callback)
        }
        if (operation.kind !== 'call') continue
        const callee = functionOf(operation.callee.value)
        if (callee === undefined) continue
        const targets = calls.get(body.sourceOwner) ?? new Set<FunctionId>()
        targets.add(callee)
        calls.set(body.sourceOwner, targets)
        if (cyclic.has(blockId) || callee === body.sourceOwner) repeatedBodies.add(callee)
      }
    }
  }
  for (const caller of repeatedBodies) {
    for (const callee of calls.get(caller) ?? []) repeatedBodies.add(callee)
  }
  const repeated = new Map<DeclarationId, DeclarationId>()
  for (const body of bodies) {
    const cyclic = cyclicBlocksOf(body)
    const reads = new Map<IrValueId, DeclarationId>()
    let recursive = false
    for (const block of body.blocks.values()) {
      for (const operation of block.operations) {
        if (operation.kind === 'binding-read') reads.set(operation.result.id, operation.declaration)
        // A body that calls ITSELF constructs as many times as it recurses,
        // which is the same fact a cyclic block states one level down. The
        // callee is a cell like any other, so the same index the emitter
        // devirtualizes calls through is what answers which body it names.
        if (operation.kind !== 'call') continue
        const callee = reads.get(operation.callee.value)
        if (callee !== undefined && directCallables.get(callee) === body.sourceOwner) recursive = true
      }
    }
    for (const [blockId, block] of body.blocks) {
      if (!recursive && !repeatedBodies.has(body.sourceOwner) && !cyclic.has(blockId)) continue
      for (const operation of block.operations) {
        if (operation.kind !== 'construct') continue
        const cell = reads.get(operation.callee.value)
        if (cell === undefined || writeCounts.get(cell) !== 1) continue
        const declaration = written.get(cell)
        if (declaration !== undefined) repeated.set(cell, declaration)
      }
    }
  }
  return repeated
}

/**
 * Which parameter positions this body may declare `const T&` instead of `T`.
 *
 * A `std::string` formal taken by value is a heap copy per call and a
 * `gea::Ref<T>` one an atomic pair, paid for an argument the caller already
 * holds for the whole call. Like the target's `borrowsReceiver`, this is the
 * BODY's spelling only: the ABI, the carrier and the thunk keep the by-value
 * convention every caller agrees on, and the thunk's own copy binds to the
 * reference.
 *
 * Unlike the receiver, a parameter may ALIAS storage the body can write.
 * `this.label = f(this.label)` passes the field itself (a plain read is spelled
 * inline, so the reference binds to `gea_this->label`), and a body that then
 * assigned that field before reading its parameter would read the new value
 * where the language gives it the old one. So a body borrows only when it can
 * change no caller-owned handle/string slot or re-enter program code. The
 * shared IR effect proof admits native byte stores and non-coercing primitive
 * calls, but excludes accessors, arbitrary calls, deletes and construction.
 * There is no `await`/`yield` (a
 * reference across a suspension dangles -- the coroutine rule
 * `borrowsReceiver` states), and writes only to its own locals. And a
 * parameter the body hands on as a DYING argument is not borrowed either: that
 * read is spelled `std::move(...)` (`emit-narrowing.ts`), which a `const&`
 * refuses.
 *
 * One UI program formats its values and labels through forty such string
 * parameters; every one of them was a copy.
 */
/** An `optional` over a reference-counted or string payload: physically one handle, copied by value only because the wrapper states no ownership. */
const refCarrierByValue = (value: import('../representation/model.js').Representation): boolean =>
  value.kind === 'optional' &&
  (value.payload.kind === 'string' || ('ownership' in value.payload && value.payload.ownership === 'shared-refcount'))

const borrowedFormalsOf = (
  body: IrBody,
  isDyingArgument: (value: IrValueId) => boolean,
  isBoxed: (declaration: DeclarationId) => boolean,
  isCoroutineBody: (body: IrBody) => boolean,
  placements: ReadonlyMap<DeclarationId, BindingPlacement>,
  safeOperations: ReadonlySet<IrNonTerminatorOperation>,
  borrowedForwarding: ReadonlySet<IrValueId>
): ReadonlySet<number> => {
  const borrowed = new Set<number>()
  if (!body.abi || isCoroutineBody(body)) return borrowed
  const parameters = new Map<IrValueId, number>()
  const seededBy = new Map<DeclarationId, IrValueId[]>()
  const readsOf = new Map<DeclarationId, IrValueId[]>()
  for (const block of body.blocks.values()) {
    for (const operation of block.operations) {
      if (!safeOperations.has(operation)) return borrowed
      if (operation.kind === 'parameter') parameters.set(operation.result.id, operation.ordinal)
      if (operation.kind === 'binding-write') {
        const placement = placements.get(operation.declaration)
        if (!placement || placement.storage.kind !== 'local' || String(placement.storage.owner) !== String(body.sourceOwner))
          return borrowed
        seededBy.set(operation.declaration, [...(seededBy.get(operation.declaration) ?? []), operation.value.value])
      }
      if (operation.kind === 'binding-read')
        readsOf.set(operation.declaration, [...(readsOf.get(operation.declaration) ?? []), operation.result.id])
    }
  }
  for (const [value, ordinal] of parameters) {
    const parameter = body.abi.parameters[ordinal]
    if (!parameter || parameter.ownership === 'borrowed') continue
    // A nullable handle (`TreeNode | null`) is passed by value -- `passingOf`
    // gives an `optional` no ownership of its own -- yet copying it is the
    // same retain/release as copying the handle it wraps, so it borrows on
    // the same terms.
    if (parameter.passing !== 'const-ref' && !refCarrierByValue(parameter.value)) continue
    // The parameter's own value usually has exactly one reader -- the write
    // that seeds its cell -- and is therefore "dying" into it. That write is
    // the one `collectFormalCells` elides (the body then reads the formal by
    // name), so it moves nothing; but it is elided only under that function's
    // own conditions -- one write, an unboxed cell, the same carrier -- and a
    // seed that stays is spelled `std::move(gea_arg_N)`, which a `const&`
    // refuses. So the same conditions decide here.
    let moved = false
    for (const [declaration, values] of seededBy) {
      if (!values.includes(value)) continue
      const placement = placements.get(declaration)
      const sameCarrier =
        placement?.representation != null && representationKey(placement.representation) === representationKey(parameter.value)
      if (values.length !== 1 || isBoxed(declaration) || !sameCarrier) moved = true
      for (const read of readsOf.get(declaration) ?? []) if (isDyingArgument(read) && !borrowedForwarding.has(read)) moved = true
    }
    if (!moved) borrowed.add(ordinal)
  }
  return borrowed
}

/** Host functions that only store and later call their callback argument. */
const identityBlindHostFunctions: ReadonlySet<string> = new Set(['gea::node::queue_microtask'])

/**
 * Everything a translation unit needs to know about the whole program before
 * it renders a body, in the one dependency order these questions actually
 * have: a callable must be named before repeated construction through it can
 * be counted, and both must exist before the borrow fixed point can ask which
 * calls forward an already-borrowed argument unchanged.
 */
export const programFactsOf = (
  bodies: readonly IrBody[],
  directCallables: ReadonlyMap<DeclarationId, FunctionId>,
  placements: ReadonlyMap<DeclarationId, BindingPlacement>,
  policy: ProgramFactsPolicy
): ProgramFacts => {
  const callableMemberCandidates = callableMemberCandidatesOf(bodies, directCallables, placements)
  const callableFlowCandidates = callableFlowCandidatesOf(bodies, directCallables)
  const repeatedConstructors = buildRepeatedConstructorIndex(bodies, directCallables)
  // A store held back behind later reads is invisible only while nothing can observe the
  // field in between. `this` never escapes such a constructor, so the one way an accessor can
  // appear is a prototype of the class family changing under it: that is `isStoreSinkConstructor`'s
  // per-family question (`integrityRestrictionsOf` for defineProperty/freeze on the family's
  // carrier, unresolved targets included). The calls that rewrite a prototype without naming
  // a carrier the census sees are looked for by name here, and fail the whole program closed.
  const integrity = integrityRestrictionsOf(bodies)
  const rewritesPrototypes = bodies.some((body) =>
    [...body.blocks.values()].some((block) =>
      block.operations.some(
        (operation) => operation.kind === 'constant' && [...prototypeMutators].some((name) => operation.text.includes(name))
      )
    )
  )
  const { dying: dyingArguments, sunkStores } = dyingArgumentFactsOf(
    bodies,
    policy.isConstructorBody,
    (body) => !rewritesPrototypes && policy.isStoreSinkConstructor?.(body) === true
  )
  // The borrow fixed point only asks membership.
  const isDyingArgument = (value: IrValueId): boolean => dyingArguments.has(value)
  const borrowEffects = borrowEffectsOf(
    bodies,
    directCallables,
    policy.captureFree,
    (body) => !policy.isCoroutineBody(body),
    policy.isPrivateLocal,
    policy.plainFieldRead
  )

  // Restrict forced inlining to small, straight-line numeric functions reached
  // from loops. Bound the expanded cost as well as the local cost, so a tree
  // of nested helpers cannot cause exponential code growth. No cycles qualify.
  const arithmeticCosts = new Map<string, number>()
  const safeArithmeticCalls = new Set<IrNonTerminatorOperation>()
  const inlineArithmetic = new Set<string>()
  const candidates = bodies.filter((body) => body.blocks.size === 1 && body.blocks.get(body.entry)!.operations.length <= 48)
  const numericTarget = (op: IrNonTerminatorOperation, owner: string) => {
    if (
      op.kind !== 'call' ||
      op.closedCallee?.kind !== 'exact' ||
      op.target?.kind !== 'direct' ||
      op.target.functionId !== op.closedCallee.functionId ||
      op.target.functionId !== borrowEffects.targets.get(op.callee.value) ||
      !borrowEffects.operations.get(owner)?.has(op) ||
      op.result?.representation.kind !== 'scalar' ||
      !op.arguments.every((arg) => arg.representation.kind === 'scalar')
    )
      return undefined
    return String(op.target.functionId)
  }
  for (let depth = 0; depth < 4; depth++) {
    const next = new Map<string, number>()
    for (const body of candidates) {
      const owner = String(body.sourceOwner)
      if (arithmeticCosts.has(owner)) continue
      const block = body.blocks.get(body.entry)!
      if (block.terminator.kind !== 'return' || block.terminator.value?.representation.kind !== 'scalar') continue
      let cost = block.operations.length
      if (
        block.operations.every((op) => {
          if (op.kind === 'call') {
            const target = numericTarget(op, owner)
            if (target === undefined || !arithmeticCosts.has(target)) return false
            cost += arithmeticCosts.get(target)!
            return true
          }
          if (op.kind === 'binding-write') return op.value.representation.kind === 'scalar' && policy.isPrivateLocal(body, op.declaration)
          if (op.kind === 'binding-read' && borrowEffects.targets.has(op.result.id)) return true
          return (
            (op.kind === 'parameter' ||
              op.kind === 'binding-read' ||
              op.kind === 'compute' ||
              op.kind === 'constant' ||
              op.kind === 'convert') &&
            op.result.representation.kind === 'scalar'
          )
        }) &&
        cost <= 64
      )
        next.set(owner, cost)
    }
    if (!next.size) break
    for (const [owner, cost] of next) arithmeticCosts.set(owner, cost)
  }
  const children = new Map<string, Set<string>>()
  for (const body of bodies) {
    const owner = String(body.sourceOwner)
    let loops: ReturnType<typeof cyclicBlocksOf> | undefined
    for (const [id, block] of body.blocks)
      for (const op of block.operations) {
        const target = numericTarget(op, owner)
        if (target === undefined || !arithmeticCosts.has(target)) continue
        safeArithmeticCalls.add(op)
        if (arithmeticCosts.has(owner)) {
          const nested = children.get(owner) ?? new Set<string>()
          nested.add(target)
          children.set(owner, nested)
        } else if ((loops ??= cyclicBlocksOf(body)).has(id)) inlineArithmetic.add(target)
      }
  }
  for (const owner of inlineArithmetic) for (const child of children.get(owner) ?? []) inlineArithmetic.add(child)

  // A fixed point over the whole unit: a call forwarding one of ITS OWN
  // already-borrowed formals to a callee position that callee also borrows
  // adds no new alias the callee doesn't already tolerate, so the caller may
  // borrow that formal too even though it also passes it on. Any other use
  // -- read for anything but such a forwarded argument -- disqualifies it.
  // Because a callee's admitted set can grow on a later pass (it may itself
  // depend on a third body not yet settled), this iterates until nothing
  // grows, exactly as `borrowEffectsOf`'s own effect proof does.
  const borrowedFormals = new Map<string, ReadonlySet<number>>()
  let borrowingChanged = true
  while (borrowingChanged) {
    borrowingChanged = false
    for (const body of bodies) {
      const forwarded = new Set<IrValueId>()
      const otherUses = new Set<IrValueId>()
      for (const block of body.blocks.values())
        for (const operation of allOperationsOf(block)) {
          const target = operation.kind === 'call' ? borrowEffects.targets.get(operation.callee.value) : undefined
          const admitted = target === undefined ? undefined : borrowedFormals.get(String(target))
          for (const operand of operandsOfIrOperation(operation)) {
            const positions =
              operation.kind === 'call'
                ? operation.arguments.flatMap((argument, index) => (argument.value === operand.value ? [index] : []))
                : []
            if (admitted && positions.length > 0 && positions.every((position) => admitted.has(position))) forwarded.add(operand.value)
            else otherUses.add(operand.value)
          }
        }
      for (const value of otherUses) forwarded.delete(value)
      const owner = String(body.sourceOwner)
      const next = borrowedFormalsOf(
        body,
        isDyingArgument,
        policy.isBoxed,
        policy.isCoroutineBody,
        placements,
        borrowEffects.operations.get(owner) ?? new Set(),
        forwarded
      )
      if (next.size > (borrowedFormals.get(owner)?.size ?? 0)) borrowingChanged = true
      borrowedFormals.set(owner, next)
    }
  }
  const formalsBorrowedIn = (owner: FunctionId | RegionId): ReadonlySet<number> => borrowedFormals.get(String(owner)) ?? new Set<number>()

  // See `ProgramFacts.bodyCallsUnsafeKnownCallee`'s doc: a body is flagged the
  // moment ONE of its 'call' operations names a resolvable target
  // (`borrowEffects.targets`) that the fixed point above never proved safe
  // (absent from that owner's own final safe-operation set). An opaque call
  // -- no resolvable target -- never flags anything here, on purpose: that
  // hazard is the call-SITE's to rule out, not this body's.
  const unsafeKnownCallees = new Set<string>()
  for (const body of bodies) {
    const owner = String(body.sourceOwner)
    const safe = borrowEffects.operations.get(owner)
    for (const block of body.blocks.values())
      for (const operation of allOperationsOf(block)) {
        if (operation.kind !== 'call' || !borrowEffects.targets.has(operation.callee.value)) continue
        if (!safe?.has(operation)) unsafeKnownCallees.add(owner)
      }
  }
  const bodyCallsUnsafeKnownCallee = (owner: FunctionId | RegionId): boolean => unsafeKnownCallees.has(String(owner))

  const callableIdentityDemand = callableIdentityDemandOf(bodies, {
    classInstanceOf: policy.classInstanceOf,
    shapeLayoutOf: policy.shapeLayoutOf,
    identityBlindHostFunction: (declaration) => {
      const storage = placements.get(declaration)?.storage
      return storage?.kind === 'host-function' && identityBlindHostFunctions.has(storage.emit)
    }
  })
  const nativeIntegrityRestricted = integrity
  const fixedFieldStateConstant = !nativeIntegrityRestricted.any && !fixedFieldDeletionsOf(bodies)
  const singleEvaluationClasses = singleEvaluationClassesOf(bodies)
  const definitionCells = definitionCellsOf(bodies)
  const allocationCells = allocationCellsOf(bodies)

  return {
    callableMemberCandidates,
    callableFlowCandidates,
    repeatedConstructors,
    dyingArguments,
    sunkStores,
    formalsBorrowedIn,
    bodyCallsUnsafeKnownCallee,
    inlineArithmetic,
    safeArithmeticCalls,
    callableIdentityDemand,
    nativeIntegrityRestricted,
    fixedFieldStateConstant,
    singleEvaluationClasses,
    definitionCells,
    allocationCells
  }
}
