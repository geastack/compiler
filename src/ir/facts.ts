import type { DeclarationId, FunctionId, IrValueId } from '../identity/ids.js'
import type { Representation } from '../representation/model.js'
import type { ConversionNodeId } from '../conversion/algebra.js'
import { booleanConstantsOf, deadValuesOf, unreadValuesOf, type DeadValueRules } from './dead-values.js'
import { deferrableValuesOf } from './deferral.js'
import type { ForwardedBinding, ForwardingPolicy } from './deferral.js'
import { churningRemaindersOf, loopInvariantHoistsOf, loopInvariantValuesOf, type HoistPlan } from './hoist.js'
import { narrowableFloatsOf, type Float32Narrowing } from './floats.js'
import {
  narrowableIntegersOf,
  remainderFormGroups,
  type DeclaredIntegerWidth,
  type IntegerNarrowing,
  type IntegerStorageFacts
} from './integers.js'
import { localIteratorValuesOf } from './local-iterators.js'
import {
  allOperationsOf,
  type CallOperation,
  type ComputeOperation,
  type GetOperation,
  type IrBody,
  type IrOperand,
  type IrOperation
} from './model.js'
import { numericIntrinsicsOf, type NumericIntrinsic } from './numeric-intrinsics.js'
import { operandsOfIrOperation, resultOfIrOperation } from './queries.js'
import { sharedStringLayoutsOf, straightLineStringLayoutsOf, type SharedStringLayout } from './string-layout-reuse.js'
import { straightLineArrayWindowsOf, type DenseReadWindow } from './dense-read-windows.js'
import type { SetOperation } from './model.js'
import { stableStringReceiversOf, stringLengthReuseOf } from './string-length-reuse.js'
import { typeQueryResultsOf, type TypeQueryComparison } from './type-query-results.js'

/**
 * Every per-body census the printer needs before it renders a line, computed
 * in one place, in the one order they depend on each other in.
 *
 * Distinct from `IrBody.facts` (`ir/captures.ts`), which is the whole-program
 * capture answer sealed onto the body before rendering starts. These are the
 * per-body questions, asked once per body at render entry; the two converge
 * when the remaining Phase 3 rows land.
 *
 * These thirteen analyses used to run inline in `targets/cpp/emit.ts`, each
 * copying its answer into the emit context. Nothing about them is C++: they ask
 * what a body does -- which results nothing reads, which reads may be deferred
 * to their single use, which numbers fit a `long long`, which loop-invariant
 * reads may be hoisted -- and the printer only spells the answers. What made
 * them live in the target was the ORDER, which is real and subtle and was
 * recorded only as comments between the calls: the type-query census removes
 * values from the deferral census, the hoists remove more, and the string
 * length reuse removes more still, so reading the deferral set at the wrong
 * point in the sequence silently answers a question with a set that is about
 * to shrink. Here that order is the body of one function, stated once, and a
 * reader who needs to know why a step sits where it does finds the reason at
 * the step rather than in a comment beside a call site.
 *
 * The target still owns two decisions inside the sequence, because both are
 * about C++ storage rather than about the program, and both are needed
 * mid-order. They arrive as `IrBodyCensusPolicy` hooks, invoked exactly where
 * the inline pipeline invoked them.
 */
/**
 * Narrowed integers a `float` holds exactly: magnitude at most 2^24, the
 * float32 significand. `rounded[c] = lit + ROUND_MAGIC` adds one to a float32
 * value and stores the sum into a Float32Array, which is single-precision
 * arithmetic only if the integer counts as a float32 operand.
 */
const float32ExactIntegersOf = (narrowed: IntegerNarrowing): ReadonlySet<IrValueId> => {
  const exact = new Set<IrValueId>()
  for (const value of narrowed.values) {
    const magnitude = narrowed.magnitudes.get(value)
    if (magnitude?.kind === 'bounded' && magnitude.limit <= 2 ** 24) exact.add(value)
  }
  return exact
}

export interface IrBodyCensus {
  /** Protocol cursors that never escape their `get-iterator`, so the printer may hold them by value. */
  readonly localIterators: ReadonlySet<IrValueId>
  /** Values with exactly one reader, renderable at that reader -- already shrunk by every later census that claims one. */
  readonly deferrable: ReadonlySet<IrValueId>
  readonly callArgumentOnly: ReadonlySet<IrValueId>
  /** Cells whose one write renders nothing and whose one read spells the written value -- see `deferral.ts`'s `ForwardedBinding`. Shrunk with `deferrable`: a forwarding whose value or read stopped deferring is withdrawn. */
  readonly forwardedBindings: ReadonlyMap<DeclarationId, ForwardedBinding>
  /** Results nothing reads and whose producer has no other effect. Disjoint from `deferrable` by construction. */
  readonly dead: ReadonlySet<IrValueId>
  /** Results nothing reads, whatever their producer does. */
  readonly unread: ReadonlySet<IrValueId>
  readonly booleanConstants: ReadonlyMap<IrValueId, boolean>
  readonly typeQueryValues: ReadonlySet<IrValueId>
  readonly typeQueryBindings: ReadonlySet<DeclarationId>
  readonly typeQueryComparisons: ReadonlyMap<ComputeOperation, TypeQueryComparison>
  readonly integerValues: ReadonlySet<IrValueId>
  readonly integerBindings: ReadonlySet<DeclarationId>
  /** Values, cells and single-precision arithmetic held in `float` -- see `ir/floats.ts`. */
  readonly float32: Float32Narrowing
  readonly remainderForms: ReadonlyMap<IrValueId, 'restated' | 'dynamic'>
  /** See `IntegerNarrowing.roundingArithmetic`. */
  readonly roundingArithmetic: ReadonlySet<IrValueId>
  /** See `IntegerNarrowing.integerDivisions`. */
  readonly integerDivisions: ReadonlySet<IrValueId>
  /** See `IntegerNarrowing.nonZeroDivisors`. */
  readonly nonZeroDivisors: ReadonlySet<IrValueId>
  /** See `IntegerNarrowing.narrowDivisions`. */
  readonly narrowDivisions: ReadonlySet<IrValueId>
  /** See `IntegerNarrowing.declaredWidths`. */
  readonly declaredWidths: ReadonlyMap<IrValueId, DeclaredIntegerWidth>
  readonly exactNumericConversions: ReadonlySet<IrValueId>
  /** See `IntegerNarrowing.declaredBindings`. */
  readonly declaredIntegerCells: ReadonlyMap<DeclarationId, DeclaredIntegerWidth>
  readonly numericCalls: ReadonlyMap<CallOperation, NumericIntrinsic>
  readonly numericCallOnly: ReadonlySet<IrValueId>
  readonly loopInvariantValues: ReadonlySet<IrValueId>
  readonly hoists: HoistPlan
  readonly hoistedResults: ReadonlySet<IrValueId>
  readonly sharedStringLayouts: ReadonlyMap<IrValueId, SharedStringLayout>
  /** Constant-index element reads that share one dense window -- see `ir/dense-read-windows.ts`. */
  readonly denseReadWindows: ReadonlyMap<IrValueId, DenseReadWindow>
  /** The stores of those runs, keyed by operation since a store has no result. */
  readonly denseWriteWindows: ReadonlyMap<SetOperation, DenseReadWindow>
  readonly reusedStringLengths: ReadonlyMap<IrValueId, IrOperand>
}

/**
 * What the target answers for its own carriers, plus the two points in the
 * order where it must act.
 *
 * Every field here is a question the IR genuinely cannot answer for itself: it
 * is about how this backend spells or stores a thing, and a second answer
 * derived from the IR would be a second authority over the printer's own
 * storage decisions.
 */
export interface IrBodyCensusPolicy {
  /** Whether this member read is a plain load the printer can move to its single use (not, for instance, a reactive cell whose spelling differs inline). */
  readonly deferrableMemberRead: (operation: GetOperation) => boolean
  /** Which renderings spell a forwarded call once, and which cells are private enough to forward -- see `deferral.ts`'s `ForwardingPolicy`. */
  readonly forwarding: ForwardingPolicy
  /** What counts as a pure or by-name-reached producer, so a result nothing reads may be deleted with it. */
  readonly deadValues: DeadValueRules
  /** Whether this cell is a private local `string` whose `typeof` result may be saved rather than recomputed. */
  readonly stringQueryCell: (declaration: DeclarationId) => boolean
  /** Whether a number cell's storage is this body's own to declare `float` -- see `ir/floats.ts`. */
  readonly float32Cell: (declaration: DeclarationId) => boolean
  /** What a whole-program census already settled about this body's integer storage. */
  readonly integerStorage: IntegerStorageFacts
  /**
   * The target's constant spelling, which runs after the dead/unread censuses
   * and before the type-query census.
   *
   * Position is the whole contract: the spellings are read by the predicates
   * this sequence calls later, and the dead set is what decides which of them
   * are worth minting at all.
   */
  readonly spellConstants: () => void
  /**
   * The target's formal-cell and capacity decisions, which run after the
   * integer census -- the one thing that can make a cell and its own formal
   * two different storages -- and before the hoists, whose relocations this
   * step is allowed to name. Returns the values that ended up carried by a
   * formal cell, which is what the string-length reuse census treats as stable.
   *
   * It is handed the facts settled so far, because the deferral set it reads
   * is still the one the hoists have not yet claimed from: a bound this step
   * declines to name because a deferred value already withholds it must go on
   * declining after that value is relocated, and a step reading the final set
   * would name it a second time.
   */
  readonly formalStorage: (settled: IrBodyCensusBeforeHoists) => ReadonlySet<DeclarationId>
  /** Whether this body reads the declaration through its own by-value copy, which no call it makes can change. */
  readonly copiedCapture: (declaration: DeclarationId) => boolean
  /** Whether it reads a box written exactly once (`IrBodyFacts.settledBoxes`), which code the loop calls may still write. */
  readonly settledCapture?: (declaration: DeclarationId) => boolean
  /** Whether this store writes a data field and runs nothing: no setter, no view routine, no reactive cell. */
  readonly codeFreeStore?: (operation: SetOperation) => boolean
  /** Whether this property read runs none of the program's code (`ir/plain-field-read.ts`'s `codeFreeGetOf`); absent, only native data and host methods do. */
  readonly codeFreeGet?: (operation: GetOperation) => boolean
  /** Whether this body's own frame holds the cell (`ir/hoist.ts`'s `frameCellOf`); absent, none is. */
  readonly frameCell?: (declaration: DeclarationId) => boolean
}

/** What is known when `formalStorage` runs: everything except the hoists and the two censuses that read them. */
export type IrBodyCensusBeforeHoists = Pick<
  IrBodyCensus,
  | 'localIterators'
  | 'deferrable'
  | 'callArgumentOnly'
  | 'forwardedBindings'
  | 'dead'
  | 'unread'
  | 'booleanConstants'
  | 'typeQueryValues'
  | 'typeQueryBindings'
  | 'typeQueryComparisons'
  | 'integerValues'
  | 'integerBindings'
  | 'float32'
  | 'remainderForms'
  | 'roundingArithmetic'
  | 'integerDivisions'
  | 'nonZeroDivisors'
  | 'narrowDivisions'
  | 'declaredWidths'
  | 'exactNumericConversions'
  | 'declaredIntegerCells'
  | 'numericCalls'
  | 'numericCallOnly'
>

// The values an `i32` annotation holds in an `int32_t`: declared-width values,
// and every read of a cell declared `i32` (`let m: i32` updated in a loop), the
// int operands of a single-precision product (`ir/floats.ts`).
const int32DeclaredValuesOf = (body: IrBody, narrowed: IntegerNarrowing): ReadonlySet<IrValueId> => {
  const values = new Set([...narrowed.declaredWidths].filter(([, width]) => width === 'int32').map(([value]) => value))
  for (const block of body.blocks.values())
    for (const operation of block.operations)
      if (operation.kind === 'binding-read' && narrowed.declaredBindings.get(operation.declaration) === 'int32')
        values.add(operation.result.id)
  return values
}

export const irBodyCensusOf = (body: IrBody, policy: IrBodyCensusPolicy): IrBodyCensus => {
  const localIterators = localIteratorValuesOf(body)

  const censused = deferrableValuesOf(body, policy.deferrableMemberRead, policy.forwarding)
  const dead = deadValuesOf(body, policy.deadValues)
  const unread = unreadValuesOf(body)
  const booleanConstants = booleanConstantsOf(body)
  policy.spellConstants()

  // Mutable from here on: the three censuses below each claim values out of the
  // deferral set, and a claimed value must not be deferred by anyone.
  const deferrable = new Set(censused.values)

  const typeQueries = typeQueryResultsOf(body, policy.stringQueryCell)
  // A tag observes the value at the query/read site, even if a later call
  // mutates the input. Do not turn a saved result into a repeated typeof.
  for (const value of typeQueries.values) deferrable.delete(value)

  // Which `number` values may be held in a `long long`, before any rendering:
  // storage is decided at a first write. See `ir/integers.ts`.
  const narrowed = narrowableIntegersOf(body, policy.integerStorage)
  const numericIntrinsics = numericIntrinsicsOf(body)
  const remainderForms = new Map<IrValueId, 'restated' | 'dynamic'>()
  for (const [form, values] of remainderFormGroups(narrowed)) for (const value of values) remainderForms.set(value, form)
  // A divisor that changes every turn would rebuild its reciprocal every turn
  // (`churningRemaindersOf`): those keep the plain remainder.
  const dynamicRemainders = new Set([...remainderForms].filter(([, form]) => form === 'dynamic').map(([value]) => value))
  for (const value of churningRemaindersOf(body, dynamicRemainders)) remainderForms.delete(value)

  // The two cell facts the forwarding census leaves to this sequence: a
  // narrowed cell is `long long` storage and a type-query cell a saved tag,
  // and a read spelled as the written expression would be neither.
  const forwardedBindings = new Map<DeclarationId, ForwardedBinding>()
  for (const [declaration, forwarded] of censused.forwardedBindings) {
    if (narrowed.bindings.has(declaration) || typeQueries.bindings.has(declaration)) continue
    forwardedBindings.set(declaration, forwarded)
  }
  const settled: IrBodyCensusBeforeHoists = {
    localIterators,
    deferrable,
    callArgumentOnly: censused.consumedByCall,
    forwardedBindings,
    dead,
    unread,
    booleanConstants,
    typeQueryValues: typeQueries.values,
    typeQueryBindings: typeQueries.bindings,
    typeQueryComparisons: typeQueries.comparisons,
    integerValues: narrowed.values,
    integerBindings: narrowed.bindings,
    float32: narrowableFloatsOf(
      body,
      policy.float32Cell,
      narrowed.values,
      float32ExactIntegersOf(narrowed),
      policy.integerStorage?.declaredFloatCells,
      int32DeclaredValuesOf(body, narrowed)
    ),
    remainderForms,
    roundingArithmetic: narrowed.roundingArithmetic,
    integerDivisions: narrowed.integerDivisions,
    nonZeroDivisors: narrowed.nonZeroDivisors,
    narrowDivisions: narrowed.narrowDivisions,
    declaredWidths: narrowed.declaredWidths,
    exactNumericConversions: narrowed.exactNumericConversions,
    declaredIntegerCells: narrowed.declaredBindings,
    numericCalls: numericIntrinsics.calls,
    numericCallOnly: numericIntrinsics.callOnly
  }
  const stableFormals = policy.formalStorage(settled)

  const loopInvariantValues = loopInvariantValuesOf(body)
  const hoists = loopInvariantHoistsOf(
    body,
    policy.integerStorage.cellConstants,
    policy.copiedCapture,
    policy.settledCapture,
    policy.codeFreeStore,
    policy.codeFreeGet,
    policy.frameCell
  )
  const hoistedStringLayouts = sharedStringLayoutsOf(body, hoists, dead)
  const stringReceivers = stableStringReceiversOf(body, stableFormals, policy.stringQueryCell)
  const straightLineStringLayouts = straightLineStringLayoutsOf(
    body,
    stringReceivers,
    new Set([...dead, ...hoists.relocated]),
    Math.max(-1, ...[...hoistedStringLayouts.values()].map((layout) => layout.ordinal)) + 1
  )
  const sharedStringLayouts = new Map([...hoistedStringLayouts, ...straightLineStringLayouts])
  // A relocated value leaves the deferral census: a deferred value renders at
  // its use -- the place inside the loop the move exists to get it out of.
  const hoistedResults = new Set<IrValueId>()
  for (const value of hoists.relocated) {
    deferrable.delete(value)
    hoistedResults.add(value)
  }
  // A shared layout is initialized where its first read is defined and read
  // by every later member from there, so none of them may render at its use.
  for (const value of straightLineStringLayouts.keys()) deferrable.delete(value)
  // Likewise a window: its first read takes it, so every member renders in order.
  const denseWindows = straightLineArrayWindowsOf(body, new Set([...dead, ...hoists.relocated]))
  const denseReadWindows = denseWindows.reads
  const denseWriteWindows = denseWindows.writes
  for (const value of denseReadWindows.keys()) deferrable.delete(value)

  const reusedStringLengths = stringLengthReuseOf(
    body,
    stringReceivers,
    new Set([...dead, ...hoists.relocated, ...straightLineStringLayouts.keys()])
  )
  // A reused result must be stored at its dominating definition, even if its
  // original single consumer would otherwise defer that computation.
  for (const prior of reusedStringLengths.values()) deferrable.delete(prior.value)

  // Every census above that claimed a value out of `deferrable` may have taken
  // a forwarding's written value or read with it; a forwarding whose halves no
  // longer both defer would spell a value that now has storage of its own at
  // a place that storage is not written yet.
  for (const [declaration, forwarded] of forwardedBindings) {
    if ((!deferrable.has(forwarded.value.value) && forwarded.stepped !== true) || !deferrable.has(forwarded.read))
      forwardedBindings.delete(declaration)
  }
  return {
    ...settled,
    loopInvariantValues,
    hoists,
    hoistedResults,
    sharedStringLayouts,
    denseReadWindows,
    denseWriteWindows,
    reusedStringLengths
  }
}

/**
 * Where every value in this body came from -- purely syntactic indices over
 * the IR, with no C++ in the answer at all.
 *
 * The no-write-during-render rule, which moved these facts out of the target:
 * `targets/cpp/emit.ts`'s `emitCompute`, `targets/cpp/emit-properties.ts`'s
 * `emitGet` and `targets/cpp/emit-bindings.ts`'s `emitBindingRead` used to
 * record `computeOrigins`/`propertyReadOrigins`/`bindingReadDeclarations` as a
 * SIDE EFFECT of rendering the very operation each map is keyed by -- "the
 * compute operation that defined this value" needs nothing about what has
 * been printed, or in what order; it is answered by the operation's own
 * `result.id`, which exists before any statement is emitted. Recording it at
 * print time made the printer a second authority over a fact the IR already
 * settles, and meant a value visited twice (`ir/dead-values.ts`'s dead-value
 * short-circuit skipped `emitCompute` entirely, so `emit.ts`'s
 * `registerDirectCalleeOfDeadValue` had its OWN, independent
 * `bindingReadDeclarations.set` to avoid a hole) was one fact filled from two
 * places instead of one.
 *
 * `valueCellReads` (`targets/cpp/deferral-safety.ts`'s former
 * `collectValueCellReads`) is the fixed-point closure of `bindingReadDeclarations`
 * over every operand a value derives from -- also purely a property of the
 * operand graph, also unrelated to render order.
 */
export interface BodyValueOrigins {
  /** Every `compute` operation's own definition, by the value it produced. */
  readonly computeOrigins: ReadonlyMap<IrValueId, ComputeOperation>
  /** Every `get` operation's own definition, by the value it produced. */
  readonly propertyReadOrigins: ReadonlyMap<IrValueId, GetOperation>
  /**
   * Every `constant` operation's own literal text, by the value it defined.
   *
   * The same table the printer builds for itself in `spellConstants`, stated
   * here because a census that has to ask "is this property key a literal, and
   * which one" needs the answer before any spelling exists -- a static member
   * name is a fact about the operation, not about the line it becomes.
   *
   * Named for what it ANSWERS rather than for how it is built, because there
   * is a second map that would otherwise share the name and must never be
   * confused with it: `EmitContext.constantTexts` starts EMPTY at the point
   * this one is already complete, and then grows during the render as a
   * `typeof` whose operand's tag is known folds to a literal. Feeding that one
   * to a claim lets a fold decide a key the program computed. Both are
   * `ReadonlyMap<IrValueId, string>`, so only the name stands between them --
   * which is why `scripts/architecture.mjs` now also refuses to let
   * `ctx.constantTexts` be passed as an argument at all.
   */
  readonly staticKeyTexts: ReadonlyMap<IrValueId, string>
  /** The declaration every `binding-read` value loaded from, live or dead. */
  readonly bindingReadDeclarations: ReadonlyMap<IrValueId, DeclarationId>
  /** The operand every `convert` result was converted FROM, so a consumer can walk a value's history through a carrier change. */
  readonly conversionSources: ReadonlyMap<IrValueId, IrOperand>
  /** The certified recipe every `convert` result was produced by, beside its source above. */
  readonly conversionUses: ReadonlyMap<IrValueId, ConversionNodeId>
  /**
   * The callee value behind every call's result -- which value it CALLED,
   * which is the same fact whichever of the printer's dispatch paths spells
   * the call.
   */
  readonly callCallees: ReadonlyMap<IrValueId, IrValueId>
  /** Dynamic prototype queries observed only as strict identity with the Object intrinsic's prototype. */
  readonly objectPrototypeTests: ReadonlySet<IrValueId>
  /**
   * Every value whose EVERY read in this body is as a call's callee -- a host
   * function read and called on the spot (`Math.pow(x)`), never compared,
   * stored, passed or returned. Counted over the operands and terminators the
   * body states, so a read that also feeds a binding write (`(f = Math.pow)(x)`)
   * is not in it. The printer uses it to leave the hot call path alone: the
   * identity a value read of a host builtin must carry (`emit-host-properties.ts`)
   * is only observable where the value goes somewhere other than a call.
   */
  readonly calleeOnlyValues: ReadonlySet<IrValueId>
  /** Fresh {} used by just one operand. A structural {} type alone proves nothing about coercion hooks. */
  readonly emptyOrdinaryLiterals: ReadonlySet<IrValueId>
  /**
   * Where each member of a record-shaped value came FROM, by member key, so a
   * consumer can still see a member's expression after it has become struct
   * storage.
   *
   * Two producers, and the accumulation between them is why this is a walk in
   * block order rather than a map comprehension: an `allocate-record` states
   * every member at once, while an object literal that installs its members
   * by STORE builds the same answer one `set` at a time, each carrying the
   * accumulated map onto the receiver and onto its own result (a store
   * threads its receiver onward).
   *
   * A store counts only when its key is a `constant` -- the same test the
   * printer made against its own constant table, restated against the IR the
   * table is filled from.
   *
   * BOTH store kinds, because `emit-properties.ts`'s `emitPropertyStore`
   * serves both and accumulated for both: an object literal whose members are
   * installed by `define-own-property` (which is what a descriptor literal
   * is) builds its answer exactly the way a `set`-installed one does, and
   * covering only `set` loses the descriptor `Object.defineProperty` on a
   * dictionary reads its typed `value` operand out of.
   */
  readonly recordFieldSources: ReadonlyMap<IrValueId, ReadonlyMap<string, IrOperand>>
  /**
   * Every callable this body allocated as a THUNK -- a zero-parameter,
   * receiver-less `function-value-dispatch` -- to the function whose body it
   * runs.
   *
   * The carrier is unwrapped through `optional` first, because a thunk stored
   * into an absence-capable slot is still a thunk; that is the shape the
   * printer's own two write sites tested, one of them on the unwrapped
   * carrier and one on the bare one.
   */
  readonly thunkValues: ReadonlyMap<IrValueId, FunctionId>
  /** Every cell a value transitively reads, over the whole body -- see `targets/cpp/deferral-safety.ts`'s `readsCell`. */
  readonly valueCellReads: ReadonlyMap<IrValueId, ReadonlySet<DeclarationId>>
  /**
   * Every `set`/`define-own-property` whose receiver is an object this block
   * allocated and has not yet let out of its hands: between the allocation
   * and the store, the object was named only as the receiver of stores and
   * spread copies. Nothing can have frozen, sealed or redefined a field of an
   * object nothing else has seen, so such a store's integrity guard
   * (`emit-properties.ts`'s writable/extensible test, kept whole-program by
   * `ir/integrity-restrictions.ts`) is statically true.
   *
   * A store threads its receiver onward as its result, so the result is the
   * same fresh object; any other appearance -- a call argument, a value stored
   * into another object, a phi -- is an escape, after which a freeze could
   * reach it. Block-local on purpose: a successor block may be entered from a
   * path that did let the object escape.
   */
  readonly freshReceiverStores: ReadonlySet<IrOperation>
  /**
   * The fresh-receiver stores into a record that create a declared key
   * after a key the record declares LATER was already created: a literal
   * written out of its type's order (`const o: T = { late, early }`), or
   * built through its binding the same way. Every key a fresh record holds
   * came from its allocation or an earlier store in this block, so the order
   * is known here and the emitter hands the runtime a creation-order note
   * only for these (`emit-properties.ts`); a store into a record that is no
   * longer fresh asks the runtime instead. Each maps to the object's keys in
   * creation order through this store, the whole order the note states.
   */
  readonly outOfOrderFreshStores: ReadonlyMap<IrOperation, readonly string[]>
  /**
   * Every fresh-receiver store whose place in that order was decided here --
   * `outOfOrderFreshStores` is the subset that needs a note. A fresh store
   * outside it (a repeated key, a record whose keys a spread made unknown, a
   * computed key) asks the runtime like any other store.
   */
  readonly orderedFreshStores: ReadonlySet<IrOperation>
  /**
   * A spread into a fresh record that already holds keys, with those keys in
   * creation order: `{ late: 1, ...source }` creates `late` first, but its
   * struct also holds every required field from allocation, so the runtime
   * cannot tell which keys preceded the copy. Every other spread starts from
   * an empty literal or follows another spread.
   */
  readonly spreadPriorKeys: ReadonlyMap<IrOperation, readonly string[]>
}

const primitiveOperand = (operand: IrOperand): boolean => {
  const carrier = operand.representation.kind === 'optional' ? operand.representation.payload : operand.representation
  return (
    carrier.kind === 'scalar' ||
    carrier.kind === 'string' ||
    carrier.kind === 'symbol' ||
    carrier.kind === 'null' ||
    carrier.kind === 'undefined' ||
    carrier.kind === 'void'
  )
}

/**
 * Whether an operation can run none of the program's own code -- no call, no
 * getter, no `valueOf`, no iterator step -- so a cell holding a fresh object
 * is still private after it (`freshReceiverStores`). Stated as an allow-list:
 * a kind not named here is assumed to reach user code, which only costs a
 * store its guard, never its correctness.
 */
const runsNoProgramCode = (operation: IrOperation, staticKeyTexts: ReadonlyMap<IrValueId, string>): boolean => {
  switch (operation.kind) {
    case 'constant':
    case 'binding-read':
    case 'binding-write':
    case 'binding-renew':
    case 'parameter':
    case 'receiver':
    case 'global-this':
    case 'catch-binding':
    case 'phi':
    case 'jump':
    case 'branch':
    case 'switch':
    case 'return':
    case 'throw':
    case 'allocate-ordinary-object':
    case 'allocate-record':
    case 'allocate-regexp':
    case 'allocate-template-object':
      return true
    case 'allocate-array-object':
      // A `gather` walks an iterator, which is the program's code.
      return operation.elements.every((element) => element.kind !== 'gather')
    case 'compute':
      return operation.operands.every(primitiveOperand)
    case 'convert':
      return primitiveOperand(operation.source)
    case 'get': {
      // A declared field of a plain record is a member load; an accessor, a
      // class getter, a proxy trap, a dictionary's defined getter or a key the
      // record does not declare (answered along the prototype chain) is a call.
      const receiver = operation.receiver.representation
      const key = staticKeyTexts.get(operation.key.value)
      return (
        receiver.kind === 'record' &&
        receiver.accessors.length === 0 &&
        key !== undefined &&
        receiver.fields.some((field) => field.key === key)
      )
    }
    default:
      return false
  }
}

/**
 * `layoutKeysOf` answers a record carrier's declared keys in layout order where
 * the carrier does not list them itself (a `native-record-ref` names only its
 * shape); without it such a record's creation order is left to the runtime.
 */
export const bodyValueOriginsOf = (
  body: IrBody,
  layoutKeysOf: (representation: Representation) => readonly string[] | null = () => null
): BodyValueOrigins => {
  const computeOrigins = new Map<IrValueId, ComputeOperation>()
  const propertyReadOrigins = new Map<IrValueId, GetOperation>()
  const bindingReadDeclarations = new Map<IrValueId, DeclarationId>()
  const conversionSources = new Map<IrValueId, IrOperand>()
  const conversionUses = new Map<IrValueId, ConversionNodeId>()
  const callCallees = new Map<IrValueId, IrValueId>()
  const dynamicObjectQueries = new Set<IrValueId>()
  const emptyOrdinaryLiterals = new Set<IrValueId>()
  const recordFieldSources = new Map<IrValueId, ReadonlyMap<string, IrOperand>>()
  const thunkValues = new Map<IrValueId, FunctionId>()
  const staticKeyTexts = new Map<IrValueId, string>()
  const reads = new Map<IrValueId, number>()
  const calleeReads = new Map<IrValueId, number>()
  const freshReceiverStores = new Set<IrOperation>()
  const outOfOrderFreshStores = new Map<IrOperation, readonly string[]>()
  const orderedFreshStores = new Set<IrOperation>()
  const spreadPriorKeys = new Map<IrOperation, readonly string[]>()
  const layoutPosition = (representation: Representation, key: string): number =>
    representation.kind === 'record' || representation.kind === 'record-with-index'
      ? representation.fields.findIndex((field) => field.key === key)
      : (layoutKeysOf(representation)?.indexOf(key) ?? -1)
  for (const block of body.blocks.values()) {
    const fresh = new Set<IrValueId>()
    // The latest layout position a fresh record's keys were created at, one
    // box per object, shared by every value and binding that holds it.
    const createdThrough = new Map<IrValueId, { last: number; readonly keys: Set<string> }>()
    const bindingCreatedThrough = new Map<DeclarationId, { last: number; readonly keys: Set<string> }>()
    // The object's latest note. Each note states the whole order through its
    // store, and nothing can look at a fresh object between two of its own
    // stores, so a later note makes the earlier one dead: a literal written
    // out of layout order (a ten-key options literal) re-stated a growing
    // prefix at every key, ten runtime calls where one says it all.
    const notedThrough = new Map<{ last: number; readonly keys: Set<string> }, IrOperation>()
    // A literal is built through its binding (`const o = {}; o.a = 1`): the
    // store's receiver is a `binding-read`, not the allocation. A cell that
    // holds a fresh object keeps it fresh until something could run code
    // that reaches the cell -- a call, an await, a closure allocation -- or
    // the cell is written with anything else.
    const freshBindings = new Set<DeclarationId>()
    for (const operation of allOperationsOf(block)) {
      if (operation.kind === 'set' || operation.kind === 'define-own-property' || operation.kind === 'spread-copy') {
        const receiverFresh = fresh.has(operation.receiver.value)
        // A spread creates whatever keys its source holds, so the receiver's
        // creation order is no longer known here.
        if (operation.kind === 'spread-copy') {
          const created = createdThrough.get(operation.receiver.value)
          // A leading spread into indexed storage starts with no keys. The
          // generated struct already reserves required fields, including keys
          // introduced only by a subsequent spread.
          if (
            receiverFresh &&
            created !== undefined &&
            (created.keys.size > 0 || operation.receiver.representation.kind === 'record-with-index')
          )
            spreadPriorKeys.set(operation, [...created.keys])
          createdThrough.delete(operation.receiver.value)
        }
        for (const operand of operandsOfIrOperation(operation)) if (operand !== operation.receiver) fresh.delete(operand.value)
        if (receiverFresh && operation.kind !== 'spread-copy') {
          freshReceiverStores.add(operation)
          if (operation.result) fresh.add(operation.result.id)
          const created = createdThrough.get(operation.receiver.value)
          const key = staticKeyTexts.get(operation.key.value)
          const position = key === undefined ? -1 : layoutPosition(operation.receiver.representation, key)
          // A key stored again keeps its place (10.1.9 [[Set]] on an existing property).
          if (created !== undefined && key !== undefined && position !== -1 && !created.keys.has(key)) {
            created.keys.add(key)
            orderedFreshStores.add(operation)
            if (position < created.last) {
              const earlier = notedThrough.get(created)
              if (earlier !== undefined) outOfOrderFreshStores.delete(earlier)
              outOfOrderFreshStores.set(operation, [...created.keys])
              notedThrough.set(created, operation)
            } else created.last = position
          }
          if (created !== undefined && operation.result) createdThrough.set(operation.result.id, created)
        }
      } else if (operation.kind === 'binding-write') {
        if (fresh.has(operation.value.value)) {
          freshBindings.add(operation.declaration)
          const created = createdThrough.get(operation.value.value)
          if (created !== undefined) bindingCreatedThrough.set(operation.declaration, created)
        } else freshBindings.delete(operation.declaration)
      } else if (operation.kind === 'binding-read') {
        if (freshBindings.has(operation.declaration)) {
          fresh.add(operation.result.id)
          const created = bindingCreatedThrough.get(operation.declaration)
          if (created !== undefined) createdThrough.set(operation.result.id, created)
        }
      } else {
        for (const operand of operandsOfIrOperation(operation)) fresh.delete(operand.value)
        // An object literal typed as a record is allocated empty and filled
        // by stores, so either allocation starts the record's creation order.
        if (operation.kind === 'allocate-record') {
          const positions = operation.fields.map((field) => layoutPosition(operation.result.representation, field.key))
          createdThrough.set(operation.result.id, {
            last: Math.max(-1, ...positions),
            keys: new Set(operation.fields.map((field) => field.key))
          })
        } else if (operation.kind === 'allocate-ordinary-object') {
          createdThrough.set(operation.result.id, { last: -1, keys: new Set() })
        }
        if (operation.kind === 'allocate-ordinary-object' || operation.kind === 'allocate-record') fresh.add(operation.result.id)
        else if (operation.kind === 'binding-renew') freshBindings.delete(operation.declaration)
        else if (!runsNoProgramCode(operation, staticKeyTexts)) freshBindings.clear()
      }
      for (const operand of operandsOfIrOperation(operation)) {
        reads.set(operand.value, (reads.get(operand.value) ?? 0) + 1)
        if (operation.kind === 'call' && operand === operation.callee)
          calleeReads.set(operand.value, (calleeReads.get(operand.value) ?? 0) + 1)
      }
      if (operation.kind === 'compute') computeOrigins.set(operation.result.id, operation)
      else if (operation.kind === 'get') propertyReadOrigins.set(operation.result.id, operation)
      else if (operation.kind === 'binding-read') bindingReadDeclarations.set(operation.result.id, operation.declaration)
      else if (operation.kind === 'convert') {
        conversionSources.set(operation.result.id, operation.source)
        conversionUses.set(operation.result.id, operation.conversionUse)
      } else if (operation.kind === 'constant') staticKeyTexts.set(operation.result.id, operation.text)
      else if (operation.kind === 'call') {
        if (operation.result) callCallees.set(operation.result.id, operation.callee.value)
        if (
          operation.result?.representation.kind === 'dynamic' &&
          operation.arguments.length === 1 &&
          operation.arguments[0]?.representation.kind === 'dynamic' &&
          !operation.argumentsAreSpread
        )
          dynamicObjectQueries.add(operation.result.id)
      } else if (operation.kind === 'allocate-callable') {
        const carrier = operation.result.representation
        const payload = carrier.kind === 'optional' ? carrier.payload : carrier
        if (payload.kind === 'function-value-dispatch' && payload.abi.parameters.length === 0 && payload.abi.receiver === null) {
          thunkValues.set(operation.result.id, operation.functionId)
        }
      } else if (operation.kind === 'allocate-record') {
        if (operation.ordinaryObjectPrototype && !operation.fields.length && !operation.accessorImplementations?.length)
          emptyOrdinaryLiterals.add(operation.result.id)
        recordFieldSources.set(operation.result.id, new Map(operation.fields.map((field) => [field.key, field.value])))
      } else if (operation.kind === 'set' || operation.kind === 'define-own-property') {
        const storedKey = staticKeyTexts.get(operation.key.value)
        if (storedKey !== undefined) {
          const sources = new Map(recordFieldSources.get(operation.receiver.value) ?? [])
          sources.set(storedKey, operation.value)
          recordFieldSources.set(operation.receiver.value, sources)
          if (operation.result) recordFieldSources.set(operation.result.id, sources)
        }
      }
    }
  }

  // The transitive closure needs its own fixed point: a value's read set is
  // its own binding-read declaration (if any) unioned with every operand's
  // already-settled read set, iterated until nothing grows.
  const valueCellReads = new Map<IrValueId, ReadonlySet<DeclarationId>>()
  let changed = true
  while (changed) {
    changed = false
    for (const block of body.blocks.values()) {
      for (const operation of allOperationsOf(block)) {
        const result = resultOfIrOperation(operation)
        if (result === null) continue
        const current = valueCellReads.get(result.id)
        const next = new Set<DeclarationId>(current ?? [])
        const ownDeclaration = bindingReadDeclarations.get(result.id)
        if (ownDeclaration !== undefined) next.add(ownDeclaration)
        for (const operand of operandsOfIrOperation(operation)) {
          for (const declaration of valueCellReads.get(operand.value) ?? []) next.add(declaration)
        }
        if (current !== undefined && current.size === next.size) continue
        valueCellReads.set(result.id, next)
        changed = true
      }
    }
  }

  // The actual prototype may be a native class prototype whose members cannot
  // escape into an ordinary object. When the SSA result's only observation is
  // identity with %Object.prototype%, snapshot that bit at the call itself.
  // Both member reads must be from the authenticated Object constructor.
  const objectPrototypeTests = new Set<IrValueId>()
  const intrinsicRead = (id: IrValueId | undefined, member: string): boolean => {
    const read = id && propertyReadOrigins.get(id)
    if (!read) return false
    const receiver = read.receiver.representation
    return (
      receiver.kind === 'native-handle' &&
      (receiver.native ?? receiver.protocol) === 'ObjectConstructor' &&
      staticKeyTexts.get(read.key.value) === member
    )
  }
  if (dynamicObjectQueries.size)
    for (const comparison of computeOrigins.values()) {
      if (comparison.form !== 'equality' || (comparison.operator !== '===' && comparison.operator !== '!==')) continue
      const [left, right] = comparison.operands
      if (!left || !right) continue
      const [query, prototype] = dynamicObjectQueries.has(left.value) ? [left, right] : [right, left]
      if (
        dynamicObjectQueries.has(query.value) &&
        reads.get(query.value) === 1 &&
        intrinsicRead(callCallees.get(query.value), 'getPrototypeOf') &&
        intrinsicRead(prototype.value, 'prototype')
      )
        objectPrototypeTests.add(query.value)
    }
  return {
    objectPrototypeTests,
    computeOrigins,
    propertyReadOrigins,
    staticKeyTexts,
    bindingReadDeclarations,
    conversionSources,
    conversionUses,
    callCallees,
    calleeOnlyValues: new Set([...calleeReads].filter(([value, count]) => reads.get(value) === count).map(([value]) => value)),
    emptyOrdinaryLiterals: new Set([...emptyOrdinaryLiterals].filter((id) => reads.get(id) === 1)),
    recordFieldSources,
    thunkValues,
    valueCellReads,
    freshReceiverStores,
    orderedFreshStores,
    outOfOrderFreshStores,
    spreadPriorKeys
  }
}
