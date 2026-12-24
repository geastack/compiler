import type { DeclarationId, IrValueId } from '../identity/ids.js'
import type { ConversionNode } from '../conversion/algebra.js'
import type { ConversionCensus } from '../conversion/nodes.js'
import { nativeArrayViewPlansOf } from '../conversion/array-view.js'
import { recipeClosureOf } from '../conversion/recipe-closure.js'
import type { BindingPlacement } from '../projection/bindings.js'
import {
  controlFlowGraphOf,
  dominatorTreeOf,
  naturalLoopsOf,
  type ControlFlowGraph,
  type DominatorTree,
  type NaturalLoop
} from './dominance.js'
import { frameCellOf, loopInvariantHoistsOf, type HoistPlan } from './hoist.js'
import { borrowSafeOperationsOf, type PlainFieldRead } from './borrow-effects.js'
import type { CodeFreeFieldRead } from './field-read-reuse.js'
import { codeFreeGetOf } from './plain-field-read.js'
import { representationKey, type Representation, type TypedArrayElementDomain } from '../representation/model.js'
import type { IrBlockId, IrBody, IrNonTerminatorOperation, IrOperand } from './model.js'
import { operandsOfIrOperation, resultOfIrOperation } from './queries.js'

/**
 * Loops whose Array accesses can run against a raw element pointer, and the
 * one loop-invariant condition that makes that sound.
 *
 * `c[i * N + j] += a_ik * b_kj` compiles to a load and a store through
 * `ArrayObject`, and both of them can GROW the array -- a store past the end
 * appends, which is what `a[a.length] = x` means in JavaScript. clang has to
 * assume the storage may be reallocated on every iteration, so it reloads the
 * base pointer each time and cannot vectorize anything. Measured on a
 * triple-loop matrix multiply: 35.5 ms, against 4.9 ms for the
 * hand-written C++ that indexes a `std::vector` it knows nobody resizes.
 *
 * Hoisting the base pointer alone does not fix it, and neither does a
 * per-access bounds check -- both measured 35 ms, because the branch that
 * could still reallocate is inside the loop either way. What does fix it is a
 * condition computed ONCE, before the loop:
 *
 *     geaFast = arr->holes.empty() && lower >= 0 && upper <= arr->size()
 *
 * and an access written `geaFast ? base[i].value : <the general form>`. The
 * flag is loop-invariant, so clang's own loop unswitching produces the two
 * loop bodies, and in the fast one nothing can resize: 7.9 ms, same answer.
 * That is why this is a flag rather than a duplicated block -- the versioning
 * already exists in the backend, and it only needed something invariant to
 * version on.
 *
 * The proof this computes is that the loop's own test bounds every index:
 *
 *   - the loop is ascending (`i < B` / `i <= B`) with the counter on the left,
 *     and the counter advances by a loop-invariant step, so inside the body
 *     `i` never exceeds `B`;
 *   - every index is the counter, or a loop-invariant base plus the counter,
 *     so the highest index the loop can reach is `base + B`;
 *   - and every use of the array inside the loop is one of those accesses --
 *     one `push`, one call taking the array, one write of the cell, and the
 *     window is no longer a window.
 *
 * The bound itself, the base and the counter's seed are all read at the
 * preheader and checked there. Nothing here assumes a length.
 */
export interface DenseArray {
  /** Distinguishes this window's pointer name within one body. */
  readonly ordinal: number
  /** The loop this window belongs to. One flag per loop, not per array: two invariant flags would ask the backend for four loop versions where one condition covers every window. */
  readonly group: number
  /** The array, as the emitter already knows how to spell it. */
  readonly reference: DenseReference
  /** The element carrier, for the pointer's own type. */
  readonly element: Representation
  /** Typed-array storage has no Cell wrapper or holes. */
  readonly typed: TypedArrayElementDomain | null
  /** The block the flag and the pointer are computed in. */
  readonly preheader: IrBlockId
  /** Every invariant addend used by an access, with `null` for the bare counter. All ranges must fit before any access is unchecked. */
  readonly bases: readonly DenseOffset[]
  /** The counter cell, read at the preheader for the lowest index the loop can touch. */
  readonly counter: DeclarationId
  /** The loop's own bound. */
  readonly bound: IrOperand
  /**
   * In-loop reads this window names at its preheader and that only the
   * target's hoist plan can put there: a cell this body never writes, read in
   * the loop's own test. Whether that read holds one value for the whole loop
   * is the target's capture question -- a by-value capture copy does, a shared
   * frame member does not once the loop calls out -- which the plan published
   * here cannot answer. `admittedDenseLoopPlanOf` keeps the window only when
   * every one of these was relocated, so the preheader names a value that is
   * both assigned and invariant.
   */
  readonly relocatedReads: readonly IrValueId[]
  /**
   * The cell whose own `length` is the loop's bound, when the bound is one of
   * `relocatedReads`. A window through that cell is the one array whose read
   * the hoist plan already had to prove the loop cannot change.
   */
  readonly lengthCell?: DeclarationId
  /** Whether the test admits the bound itself (`<=`), so the window is one wider. */
  readonly inclusive: boolean
  /** The counter's step, checked non-negative at the preheader. */
  readonly step: IrOperand | null
  /**
   * Whether this window's indices are REMAINDERS by the array's own length
   * rather than the loop's counter -- `ring[i % ring.length]`, the shape every
   * ring buffer and hash bucket is written in.
   *
   * A different proof, and a simpler one: `x % n` lies in `(-n, n)` for every
   * dividend whenever `n > 0` -- and in `[0, n)` once the access has tested
   * its sign (`DenseAccess.signed`) -- so the window needs no bound, no base and no
   * counter -- only that the array is non-empty and has no holes, which is what
   * the preheader checks. `bases`, `bound`, `inclusive`, `step` and `widened`
   * carry no meaning for one of these.
   *
   * Worth its own shape because the ordinary bounds test is not cheap enough to
   * leave in the loop. Measured on an object-allocation loop over a ring:
   * 11.3ms as emitted, 11.8ms with a per-access `key < size()` guard (no better
   * than doing nothing at all), 10.1ms with an unsigned integer one, and 7.9ms
   * with the bound gone. A per-access size read is what stops clang keeping the
   * base pointer in a register, so the bound has to leave the loop entirely.
   */
  readonly wrapped: boolean
  /**
   * What a wrapped window's indices are taken modulo: `null` for the array's
   * own `length`, a positive integer for a CONSTANT divisor.
   *
   * `x % n` lies in `[0, n)` either way, so the proof is the same one; what
   * differs is what the preheader has to check. The array's own length needs
   * only `size() > 0`, because an index below the length is inside the storage
   * by definition. A constant needs `size() >= n`, because nothing ties the two
   * together -- and that check is what makes `table[i % 16]` a window, which is
   * how every fixed-capacity ring buffer, hash bucket and dispatch table is
   * written.
   *
   * Meaningless when `wrapped` is false.
   */
  readonly modulus: number | null
  /**
   * Whether an access can see the counter AFTER this turn's advance.
   *
   * The loop's test bounds the counter at the top of the body; a body that
   * advances the counter and THEN reads reaches one step further, and the
   * window has to be that much wider. A latch that advances and jumps straight
   * back to the header -- which is what every `for` loop compiles to -- reaches
   * nothing, and widening it there would cost the window outright: an array of
   * exactly `bound` elements would fail `bound + 1 <= size` on every turn.
   */
  readonly widened: boolean
  /**
   * The counter's value on entry to its loop, named in place of reading the
   * counter cell -- present when this window's check was FOLDED into an
   * enclosing loop's flag (`DenseGroup` of that loop), whose preheader runs
   * before the inner loop's own seed write. Folding is what keeps an inner
   * loop's checks from being recomputed on every turn of the outer one: a
   * flag recomputed per turn is a condition the backend cannot version the
   * outer loop on, so the outer loop kept a cold path -- a call -- inside it,
   * and nothing could stay in a register across its turns.
   */
  readonly seed?: IrOperand
  /**
   * A ROW keyed by the enclosing loop's own counter (`grid[k][j]` folded into
   * the `k` loop): the check walks every row that counter can reach, once, at
   * the enclosing preheader, while `preheader` stays the inner loop's -- where
   * the row for the current turn is taken, behind the folded flag.
   */
  readonly rows?: DenseRowRange
  /**
   * A typed-array window whose indices the loop's own test does not bound --
   * `position[v * 3 + 1]`, a vertex writer's strided store. The preheader
   * takes the view's pointer and length once, and each access compares its
   * index with that length instead of re-reading the view.
   *
   * Worth a window without the proof because a typed element store is a
   * may-alias store: after each one the backend re-reads the view's buffer,
   * length, detach flag and base, so a quad writer paid five loads per float.
   * Measured on Saltline's HUD quad emit: 94 ns a quad, 66 with the six output
   * views taken once (V8 46). A view cannot be resized, and `nativeOnly`
   * already rules out code that could detach its buffer, so the length taken
   * at the preheader holds for the whole loop. `bases` carries no meaning for
   * one of these.
   */
  readonly checked?: true
}

/** The enclosing loop's counter range a folded row window's check walks. */
export interface DenseRowRange {
  readonly counter: DeclarationId
  readonly bound: IrOperand
  readonly step: IrOperand | null
  readonly inclusive: boolean
  readonly widened: boolean
}

/**
 * A loop whose dense windows can be given the backend as non-aliasing.
 *
 * A dense window's pointer is reached through a refcounted object, so the
 * backend cannot tell a stored array's cells from any other array's cells it
 * reads in the same nest, and keeps every stored element in memory across
 * turns -- a matrix multiply's output row reloaded and re-stored on every
 * turn of the middle loop instead of living in registers. A `restrict`
 * pointer says otherwise, and is sound exactly when, for as long as it is in
 * scope, the stored array's storage is reached through nothing else:
 *
 *   - every access in the loop renders behind the ONE flag of `group`, so
 *     either every access of a restricted window is the pointer or none is;
 *   - every other operation in the loop runs no program code and names no
 *     array except through a window, a row load a window excuses, or a
 *     `length` read;
 *   - and every other window of the same element carrier is a DIFFERENT
 *     object, checked at the preheader (`distinct`) -- ordinary dense storage
 *     is the object's own allocation, so different objects mean disjoint
 *     cells. A typed array is a view, not an allocation, so its pairs are
 *     every other typed window and the check is that their byte ranges do
 *     not overlap.
 *
 * `blocks` is the loop; `inert` the blocks outside it that run no program
 * code and name no array, which a target may enclose along with the loop.
 */
export interface DenseRegion {
  readonly group: number
  readonly header: IrBlockId
  readonly blocks: readonly IrBlockId[]
  readonly inert: readonly IrBlockId[]
  readonly restricted: readonly number[]
  readonly distinct: readonly { readonly restricted: number; readonly other: number }[]
}

/**
 * What an index adds to the counter: a signed sum of loop invariants, `null`
 * for the bare counter. A stencil names its neighbours by subtracting
 * (`u[c - 1]`, `u[c - PITCH]`) and by chaining (`u[c + up - 1]`), and every
 * one of those is the counter plus a number the preheader can add up and
 * check like any other base.
 */
export type DenseOffset = {
  readonly terms: readonly { readonly operand: IrOperand; readonly negated: boolean }[]
  /**
   * A positive integer literal the counter is multiplied by, absent for 1.
   * `col[d + x * 9]` gathers an im2col window and `img[(y * w + x) * 4 + c]`
   * walks one channel of a packed pixel buffer: the counter's reach is still a
   * straight line, just a steeper one, so the preheader checks it the same way
   * with the slope folded in (`gea::denseScaledIndexWindow`).
   */
  readonly scale?: number
  /**
   * Every value the index computes from the terms and the counter, leaves
   * included, across every access that shares this base. The loop adds the
   * terms one at a time, and whether a partial sum can round depends on how
   * the target spells those additions, which only it knows
   * (`gea::denseBaseReach`). Absent when unknown.
   */
  readonly steps?: readonly IrValueId[]
} | null

export type DenseReference =
  | {
      readonly kind: 'cell'
      readonly declaration: DeclarationId
      readonly representation: Representation
      readonly conversion?: ConversionNode
    }
  | { readonly kind: 'value'; readonly operand: IrOperand; readonly storage: Representation; readonly conversion?: ConversionNode }
  /**
   * A ROW of another array: `grid[i]` read inside the `j` loop.
   *
   * The receiver of `grid[i][j]` is loop-invariant and yet defined inside the
   * loop -- the row load is one of the loop's own operations -- so neither of
   * the two references above names it. `holder` is the array the row comes out
   * of and `key` the invariant index; the emitter re-reads the row at the
   * preheader, behind the condition that says the read is in range, and takes
   * the pointer from there. `operand` is the row value itself, whose every
   * other use inside the loop the window still has to account for.
   */
  | { readonly kind: 'element'; readonly holder: DenseReference; readonly key: IrOperand; readonly operand: IrOperand }

/**
 * One loop's condition.
 *
 * The flag is per LOOP and CUMULATIVE -- it ands its enclosing loop's flag --
 * because the backend's loop unswitching is what turns the ternary into two
 * loop bodies, and it versions on one invariant condition, not on several. An
 * inner body that named three flags measured 62 ms against 7.9 for the same
 * body behind one (a triple-loop matrix multiply): clang gave up rather
 * than emit eight versions. Anding outward is also what lets an access reached
 * inside a nested loop cite the innermost flag -- the only one that loop's own
 * unswitching can see -- and still stand for its own window's proof.
 */
export interface DenseGroup {
  readonly ordinal: number
  /** The enclosing loop's group, whose flag this one ands. */
  readonly parent: number | null
  readonly preheader: IrBlockId
}

export interface DenseAccess {
  /** The window whose pointer this access indexes. */
  readonly array: number
  /** The flag it renders behind: the innermost enclosing loop's, which implies the window's own. */
  readonly flag: number
  /**
   * Whether this access's index is a REMAINDER, which the window's flag does
   * not bound below: `x % n` takes the dividend's sign, so `-3 % 16` is `-3`
   * and no preheader check can see that coming. The emitter tests the index's
   * sign at the access itself -- a register compare, not the size reload the
   * window exists to remove. A mask (`x & M`) is never negative and needs none.
   */
  readonly signed: boolean
  /** The cell a masked index starts from, and how far past it this one lies. */
  readonly displacement?: IndexDisplacement
}

export interface IndexDisplacement {
  readonly cell: DeclarationId
  readonly by: number
}

export interface DenseLoopPlan {
  readonly arrays: readonly DenseArray[]
  readonly groups: readonly DenseGroup[]
  /** Which window each access renders against. */
  readonly accesses: ReadonlyMap<IrNonTerminatorOperation, DenseAccess>
  /**
   * Every read of a WRAPPED window's own `length`, and the window it belongs to.
   *
   * The divisor of `i % ring.length` is loop-invariant by the same admission
   * that made the window dense -- nothing in the loop resizes the array -- but
   * clang will not hoist the load: the element stores go through a pointer it
   * cannot prove disjoint from the vector's own header, so the length is
   * re-read on every turn and the base pointer never stays in a register.
   * Measured on an object-allocation ring loop: 11.5ms as emitted, 10.3ms with only the
   * length hoisted, 10.1ms with only the guard branch gone, 8.1ms with both.
   */
  readonly lengths: ReadonlyMap<IrValueId, number>
  readonly regions?: readonly DenseRegion[]
}

export const emptyDenseLoopPlan: DenseLoopPlan = {
  arrays: [],
  groups: [],
  accesses: new Map<IrNonTerminatorOperation, DenseAccess>(),
  lengths: new Map<IrValueId, number>()
}

const denseStorageConversionIsOrdinary = (node: ConversionNode, conversions: ConversionCensus): boolean =>
  nativeArrayViewPlansOf(recipeClosureOf([node], conversions.nodeById).values()).length === 0

/**
 * Dense preheaders perform real reads; their transport belongs to the lowered body's certificate too.
 *
 * `plainFieldRead` and `codeFreeFieldRead` are the target's own answers
 * (`plainFieldReadOf`, `codeFreeFieldReadOf`): the hoists this plan locates
 * values by may be no more optimistic than the ones the target renders, since
 * a window's setup names its bound where these put it. A window admits a loop
 * only when its reads run no program code, and a field of the receiver's own
 * type still runs a getter when the receiver is a live view of a shape that
 * answers the key with one, so admission asks both too.
 */
export const publishDenseLoopPlan = (
  body: IrBody,
  placements: ReadonlyMap<DeclarationId, BindingPlacement>,
  conversions: ConversionCensus,
  plainFieldRead: PlainFieldRead,
  codeFreeFieldRead: CodeFreeFieldRead,
  programConstants: ReadonlyMap<DeclarationId, number> = new Map<DeclarationId, number>()
): IrBody => {
  const raw = denseLoopsOf(
    body,
    loopInvariantHoistsOf(
      body,
      programConstants,
      undefined,
      undefined,
      undefined,
      codeFreeGetOf(body, plainFieldRead, codeFreeFieldRead),
      frameCellOf(placements, body)
    ),
    (receiver, key) => plainFieldRead(receiver, key) && codeFreeFieldRead(receiver, key),
    programConstants
  )
  const seal = (reference: DenseReference): DenseReference | null => {
    if (reference.kind === 'element') {
      const holder = seal(reference.holder)
      return holder === null ? null : { ...reference, holder }
    }
    const source = reference.kind === 'cell' ? placements.get(reference.declaration)?.representation : reference.storage
    const target = reference.kind === 'cell' ? reference.representation : reference.operand.representation
    if (source === undefined || source === null) return null
    const conversion = conversions.nodeFor(source, target)
    if (conversion.capability.kind === 'never' || !denseStorageConversionIsOrdinary(conversion, conversions)) return null
    // One spread per kind: a native build has no allocation for one literal
    // spread from a `cell | value` union (`conversion/nodes.ts`, `sealedCapabilityOf`).
    if (reference.kind === 'cell') {
      const cell: Extract<DenseReference, { kind: 'cell' }> = { ...reference, conversion }
      return cell
    }
    const value: Extract<DenseReference, { kind: 'value' }> = { ...reference, conversion }
    return value
  }
  const arrays = raw.arrays.flatMap((array) => {
    const reference = seal(array.reference)
    return reference === null ? [] : [{ ...array, reference }]
  })
  const ordinals = new Set(arrays.map((array) => array.ordinal))
  const accesses = new Map([...raw.accesses].filter(([, access]) => ordinals.has(access.array)))
  const lengths = new Map([...raw.lengths].filter(([, ordinal]) => ordinals.has(ordinal)))
  // A window dropped here renders through its holder, which a restricted
  // pointer's region cannot allow.
  const regions = (raw.regions ?? []).filter((region) =>
    raw.arrays.every((array) => ordinals.has(array.ordinal) || !regionNames(region, array))
  )
  return { ...body, denseLoopPlan: { arrays, accesses, lengths, groups: raw.groups, regions } }
}

/** Whether a region's soundness argument names this window: one of its own group's, or one checked distinct from a restricted one. */
const regionNames = (region: DenseRegion, array: DenseArray): boolean =>
  array.group === region.group ||
  region.restricted.includes(array.ordinal) ||
  region.distinct.some((pair) => pair.restricted === array.ordinal || pair.other === array.ordinal)

export const denseLoopConversionsOf = (plan: DenseLoopPlan): readonly ConversionNode[] => {
  const nodes = new Map<string, ConversionNode>()
  const visit = (reference: DenseReference): void => {
    if (reference.kind === 'element') visit(reference.holder)
    else if (reference.conversion !== undefined) nodes.set(reference.conversion.id, reference.conversion)
  }
  for (const array of plan.arrays) visit(array.reference)
  return [...nodes.values()]
}

export const denseLoopPlanMatches = (
  body: IrBody,
  plan: DenseLoopPlan,
  placements: ReadonlyMap<DeclarationId, BindingPlacement>,
  conversions: ConversionCensus
): boolean => {
  const currentOperations = new Set([...body.blocks.values()].flatMap((block) => block.operations))
  if ([...plan.accesses.keys()].some((operation) => !currentOperations.has(operation))) return false
  const matches = (reference: DenseReference): boolean => {
    if (reference.kind === 'element') return matches(reference.holder)
    const node = reference.conversion
    const source = reference.kind === 'cell' ? placements.get(reference.declaration)?.representation : reference.storage
    const target = reference.kind === 'cell' ? reference.representation : reference.operand.representation
    if (node === undefined || source === undefined || source === null || node.capability.kind === 'never') return false
    if (reference.kind === 'value') {
      const storage = body.values.get(reference.operand.value)
      if (storage === undefined || representationKey(storage) !== representationKey(reference.storage)) return false
    }
    return (
      conversions.nodeById(node.id) === node &&
      representationKey(node.source) === representationKey(source) &&
      representationKey(node.target) === representationKey(target) &&
      denseStorageConversionIsOrdinary(node, conversions)
    )
  }
  return plan.arrays.every((array) => matches(array.reference))
}

/**
 * The plan a body can actually RENDER, once the target has answered the one
 * question that is genuinely about its own storage.
 *
 * `denseLoopsOf` states what the loop's own control flow proves; it cannot
 * say whether THIS backend already has a plain name for a window's array or
 * counter cell to dereference through -- a local this body owns outright,
 * unboxed, or a global -- because that is the target's own placement, capture
 * and boxing decision, not a fact of the program. `admitsCell` is that one
 * hook (`emit-arrays.ts`'s `denseCellName` is its sole implementation).
 */
export type DenseCellPolicy = (declaration: DeclarationId, boundsTheLoop: boolean) => boolean

/** The windows a body ends up able to render, once `admittedDenseLoopPlanOf` has trimmed the raw plan. */
export interface AdmittedDenseLoopPlan {
  readonly arrays: readonly DenseArray[]
  readonly groups: ReadonlyMap<number, DenseGroup>
  readonly accesses: ReadonlyMap<IrNonTerminatorOperation, DenseAccess>
  readonly lengths: ReadonlyMap<IrValueId, number>
  /** The regions whose every window and every access survived admission: one dropped renders through its holder, which a restricted pointer cannot allow. */
  readonly regions: readonly DenseRegion[]
}

/**
 * Whether a window's array is one this body can actually dereference: a plain
 * cell needs the target's own storage answer; a value defined before the loop
 * needs nothing (it is simply named); and a ROW needs its own key already
 * settled to a real integer -- an un-narrowed `number` key is not an element
 * access at all (`ir/integers.ts`) -- on top of the same question for the
 * array it is a row of.
 */
const referenceIsAdmitted = (
  reference: DenseReference,
  integerValues: ReadonlySet<IrValueId>,
  admitsCell: DenseCellPolicy,
  lengthCell: DeclarationId | undefined
): boolean => {
  if (reference.kind === 'cell') return admitsCell(reference.declaration, reference.declaration === lengthCell)
  if (reference.kind === 'value') return true
  return integerValues.has(reference.key.value) && referenceIsAdmitted(reference.holder, integerValues, admitsCell, undefined)
}

/**
 * Narrows `denseLoopsOf`'s raw plan to the windows this body may actually
 * render.
 *
 * A window not admitted here is never a refusal: the array still renders
 * through the ordinary indexed path, which is always correct, and this only
 * decides which windows get the additional fast one. Three things a plan
 * built from the IR alone cannot settle are decided here, and only the first
 * is about this backend's own storage rather than about the program:
 *
 * - whether this body already has a plain name for the cells a window
 *   reaches through (`admitsCell`);
 * - whether the target's hoist plan moved every read the window names at
 *   its preheader out of the loop (`DenseArray.relocatedReads`, against
 *   `relocated`);
 * - whether the integer census narrowed every index a window's accesses
 *   read -- an un-narrowed `number` key is not an element access at all --
 *   except a WRAPPED window, which is exempt: its own admission already
 *   proves the array non-empty and hole-free (`DenseArray.wrapped`), so a
 *   remainder by that length or by a literal modulus needs no narrowed index
 *   to be a real one; one un-narrowed access anywhere in an ordinary window
 *   takes the WHOLE window down, since every access shares the one pointer
 *   the narrowing proof is about;
 * - and, once the two above have dropped some accesses, whether anything is
 *   left of a window at all: an array with no surviving access has no
 *   pointer worth materializing, and a flag chain with no claimed window
 *   below it has nothing to compute either -- a flag ands its enclosing
 *   loop's, so every group on a claimed window's chain has to exist even
 *   when nothing indexes anything in that loop, and no group outside that
 *   chain is needed at all.
 */
export const admittedDenseLoopPlanOf = (
  plan: DenseLoopPlan,
  integerValues: ReadonlySet<IrValueId>,
  admitsCell: DenseCellPolicy,
  relocated: ReadonlySet<IrValueId>
): AdmittedDenseLoopPlan => {
  if (plan.arrays.length === 0)
    return {
      arrays: [],
      groups: new Map<number, DenseGroup>(),
      accesses: new Map<IrNonTerminatorOperation, DenseAccess>(),
      lengths: new Map<IrValueId, number>(),
      regions: []
    }
  const admitted = new Set<number>(
    plan.arrays
      .filter(
        (array) =>
          admitsCell(array.counter, false) &&
          (array.rows === undefined || admitsCell(array.rows.counter, false)) &&
          referenceIsAdmitted(array.reference, integerValues, admitsCell, array.lengthCell) &&
          array.relocatedReads.every((value) => relocated.has(value))
      )
      .map((array) => array.ordinal)
  )
  for (const [operation, access] of plan.accesses) {
    const array = plan.arrays[access.array]
    if (operation.kind !== 'get' && operation.kind !== 'set') admitted.delete(access.array)
    else if (!array?.wrapped && array?.typed === null && !integerValues.has(operation.key.value)) admitted.delete(access.array)
  }
  const accesses = new Map<IrNonTerminatorOperation, DenseAccess>()
  const claimed = new Set<number>()
  for (const [operation, access] of plan.accesses) {
    if (!admitted.has(access.array)) continue
    accesses.set(operation, access)
    claimed.add(access.array)
  }
  const arrays = plan.arrays.filter((array) => claimed.has(array.ordinal))
  const lengths = new Map([...plan.lengths].filter(([, ordinal]) => claimed.has(ordinal)))
  const groups = new Map<number, DenseGroup>()
  for (const array of arrays)
    for (const access of accesses.values()) {
      if (access.array !== array.ordinal) continue
      for (let at: number | null = access.flag; at !== null;) {
        const group: DenseGroup | undefined = plan.groups[at]
        if (!group || groups.has(at)) break
        groups.set(at, group)
        at = group.parent
      }
    }
  const regions = (plan.regions ?? []).filter(
    (region) =>
      plan.arrays.every((array) => claimed.has(array.ordinal) || !regionNames(region, array)) &&
      [...plan.accesses].every(([operation, access]) => accesses.has(operation) || access.flag !== region.group)
  )
  return { arrays, groups, accesses, lengths, regions }
}

export const denseLoopsOf = (
  body: IrBody,
  hoists: HoistPlan = loopInvariantHoistsOf(body),
  plainFieldRead: PlainFieldRead = () => false,
  programConstants: ReadonlyMap<DeclarationId, number> = new Map<DeclarationId, number>()
): DenseLoopPlan => {
  // A try region renders as one assembled chunk, so a preheader inside one has
  // no single place for the setup to land -- the same restriction `hoist.ts`
  // takes, and for the same reason.
  if (body.tryRegions.length > 0 || (body.iteratorCloseRegions?.length ?? 0) > 0) return emptyDenseLoopPlan

  const graph = controlFlowGraphOf(body)
  const dominance = dominatorTreeOf(body)
  const loops = naturalLoopsOf(graph, dominance)
  if (loops.length === 0) return emptyDenseLoopPlan

  const location = new Map<IrValueId, IrBlockId>()
  const operationOf = new Map<IrValueId, IrNonTerminatorOperation>()
  const readsCell = new Map<IrValueId, DeclarationId>()
  const constantTexts = new Map<IrValueId, string>()
  const cellWrites = new Map<DeclarationId, { readonly value: IrOperand; readonly block: IrBlockId }[]>()
  const usesOf = new Map<IrValueId, { readonly operation: IrNonTerminatorOperation; readonly block: IrBlockId }[]>()
  const blockOfOperation = new Map<IrNonTerminatorOperation, IrBlockId>()

  for (const blockId of body.blockOrder) {
    const block = body.blocks.get(blockId)
    if (!block) continue
    for (const operation of block.operations) {
      blockOfOperation.set(operation, blockId)
      const result = 'result' in operation ? operation.result : null
      if (result) {
        location.set(result.id, blockId)
        operationOf.set(result.id, operation)
      }
      if (operation.kind === 'constant') constantTexts.set(operation.result.id, operation.text)
      if (operation.kind === 'binding-read') {
        readsCell.set(operation.result.id, operation.declaration)
        // `table[v & MASK]` with a module's `const MASK = 8191` bounds its
        // index as well as the literal does.
        const constant = programConstants.get(operation.declaration)
        if (constant !== undefined) constantTexts.set(operation.result.id, String(constant))
      }
      // ...and an `i32` constant beside a Number sum is widened first.
      if (operation.kind === 'convert' && operation.source.representation.kind === 'scalar') {
        const to = operation.result.representation
        const text = constantTexts.get(operation.source.value)
        const widened = to.kind === 'scalar' && to.domain === 'number' && to.integerWidth === undefined && to.floatWidth === undefined
        if (text !== undefined && widened && operation.source.representation.integerWidth !== undefined)
          constantTexts.set(operation.result.id, text)
      }
      if (operation.kind === 'binding-write') {
        const written = cellWrites.get(operation.declaration) ?? []
        written.push({ value: operation.value, block: blockId })
        cellWrites.set(operation.declaration, written)
      }
      for (const operand of operandsOfIrOperation(operation)) {
        const sites = usesOf.get(operand.value) ?? []
        sites.push({ operation, block: blockId })
        usesOf.set(operand.value, sites)
      }
    }
    // A terminator's own operand is a use like any other: an array named by a
    // branch condition is an array this window cannot account for.
    const terminator = block.terminator
    if (terminator.kind === 'branch') {
      const sites = usesOf.get(terminator.condition.value) ?? []
      usesOf.set(terminator.condition.value, sites)
    }
  }

  // A value the emitter HOISTS is defined where the hoist puts it, not where
  // the IR wrote it: `i * N` and the row load `a[i]` both live in the inner
  // loop's own body until `ir/hoist.ts` moves them to its preheader, and asking
  // the raw IR where they are answers "inside the loop" for every one of them.
  // `emitBody` runs the same plan, and renders it before this setup.
  for (const [blockId, operations] of hoists.into)
    for (const operation of operations) {
      blockOfOperation.set(operation, blockId)
      const result = resultOfIrOperation(operation)
      if (result) location.set(result.id, blockId)
    }

  const arrays: DenseArray[] = []
  const accesses = new Map<IrNonTerminatorOperation, DenseAccess>()
  const groups: DenseGroup[] = []

  const definedOutside = (value: IrValueId, blocks: ReadonlySet<IrBlockId>): boolean => {
    const where = location.get(value)
    return where === undefined || !blocks.has(where)
  }

  // A `const` local read inside a loop reaches it as a header phi whose
  // incoming values are the one value from before the loop and the phi
  // itself: invariant, but defined in the loop, so every offset Bloom's
  // stencil adds to its counter (`c + up`) looked like an unbounded index.
  // The preheader names what the phi always holds.
  // A literal is the same value wherever it is written: `x < 28` puts the
  // constant in the loop's own header, and taking that for loop-defined left
  // every fixed-size loop -- a 28-pixel row, a 3x3 kernel -- without a window.
  const invariantOperand = (operand: IrOperand, blocks: ReadonlySet<IrBlockId>): IrOperand | null => {
    const seen = new Set<IrValueId>()
    let current = operand
    while (!definedOutside(current.value, blocks)) {
      if (seen.has(current.value)) return null
      seen.add(current.value)
      if (operationOf.get(current.value)?.kind === 'constant') return current
      const phi = operationOf.get(current.value)
      if (phi?.kind !== 'phi') return null
      const sources = phi.incoming.map((incoming) => incoming.value).filter((value) => !seen.has(value.value))
      const first = sources[0]
      if (first === undefined || sources.some((source) => source.value !== first.value)) return null
      current = first
    }
    return current
  }

  // A value the preheader may NAME: defined before the loop, so it is both
  // unchanged by the loop (SSA) and already assigned where the setup renders.
  // A cell the loop never writes is not enough -- the READ of it can be one of
  // the loop's own operations, and naming that value in the preheader emits a
  // use of a variable no statement has assigned yet.

  // A typed window holds a raw pointer, so no operation in its loop may run
  // program code; a data field read (`plainFieldRead`, the target's answer)
  // runs none, and a quad writer reads its corners off `this` every turn.
  const nativeOperations = borrowSafeOperationsOf(body, new Set(), plainFieldRead)
  const found = loops.map((loop) =>
    loopWindowsOf(loop, body, graph, loops, {
      body,
      nativeOperations,
      values: body.values,
      readsCell,
      constantTexts,
      cellWrites,
      usesOf,
      operationOf,
      definedOutside,
      invariantOperand,
      dominance
    })
  )

  const groupOfLoop = new Map<number, number>()
  for (const [index, loop] of found.entries()) {
    if (loop === null) continue
    // Innermost-first, so an inner loop is numbered before the outer one it
    // ands: the ordinals are identities, not an emission order.
    groupOfLoop.set(index, groups.length)
    groups.push({ ordinal: groups.length, parent: null, preheader: loop.preheader })
  }
  const enclosingLoopOf = new Map<number, number>()
  for (const [index, group] of groupOfLoop) {
    const inner = loops[index]
    if (!inner) continue
    const enclosing = loops.findIndex((outer, at) => at !== index && outer.blocks.has(inner.header) && groupOfLoop.has(at))
    if (enclosing >= 0) enclosingLoopOf.set(index, enclosing)
    const parent = enclosing < 0 ? null : (groupOfLoop.get(enclosing) ?? null)
    groups[group] = { ordinal: group, parent, preheader: groups[group]?.preheader ?? inner.header }
  }

  // An inner loop whose every window can be checked before its enclosing loop
  // runs at all hands those checks to the enclosing loop's flag. One level:
  // a loop that received windows keeps its own flag, and innermost-first order
  // decides an inner loop before the loop it would fold into.
  const folds = new Map<number, { readonly host: number; readonly windows: readonly FoldedWindow[] }>()
  const hosts = new Set<number>()
  for (const [index, inner] of found.entries()) {
    const host = enclosingLoopOf.get(index)
    if (inner === null || host === undefined || hosts.has(index) || folds.has(host)) continue
    const outer = found[host]
    const innerLoop = loops[index]
    const outerLoop = loops[host]
    if (!outer || !innerLoop || !outerLoop) continue
    const windows = foldedWindowsOf(inner, innerLoop, outer, outerLoop, {
      body,
      nativeOperations,
      values: body.values,
      readsCell,
      constantTexts,
      cellWrites,
      usesOf,
      operationOf,
      definedOutside,
      invariantOperand,
      counter: inner.counter,
      dominance
    })
    if (windows === null) continue
    folds.set(index, { host, windows })
    hosts.add(host)
  }
  const foldedGroups = new Map<number, number>()
  for (const [index, fold] of folds) {
    const group = groupOfLoop.get(index)
    const host = groupOfLoop.get(fold.host)
    if (group !== undefined && host !== undefined) foldedGroups.set(group, host)
  }
  const resolveGroup = (group: number | null): number | null => (group === null ? null : (foldedGroups.get(group) ?? group))
  for (const [at, group] of groups.entries()) groups[at] = { ...group, parent: resolveGroup(group.parent) }

  /** The flag an access renders behind: the innermost enclosing loop that has one, or the loop it folded into. */
  const flagAt = (blockId: IrBlockId): number | null => {
    for (const [index, loop] of loops.entries()) {
      if (!loop.blocks.has(blockId)) continue
      const group = groupOfLoop.get(index)
      if (group !== undefined) return resolveGroup(group)
    }
    return null
  }

  const blocksOfArray = new Map<number, ReadonlySet<IrBlockId>>()
  const excusedOf = new Map<number, readonly IrNonTerminatorOperation[]>()
  for (const [index, loop] of found.entries()) {
    const group = groupOfLoop.get(index)
    if (loop === null || group === undefined) continue
    const fold = folds.get(index)
    const host = fold === undefined ? undefined : found[fold.host]
    for (const [at, candidate] of loop.candidates.entries()) {
      // A checked window pays a compare per access, so it must not take an
      // access a nested loop already bounds with its own counter: loops are
      // decided innermost-first, and `a[i * n + k]` in a `k` loop inside a
      // `j` loop is unbounded for `j` but a plain window for `k`.
      const operations = candidate.checked ? candidate.operations.filter((operation) => !accesses.has(operation)) : candidate.operations
      if (operations.length === 0) continue
      const ordinal = arrays.length
      const blocks = loops[index]?.blocks
      if (blocks) blocksOfArray.set(ordinal, blocks)
      excusedOf.set(ordinal, candidate.excused)
      const folded = fold?.windows[at]
      const rows: DenseRowRange | undefined =
        folded?.rows && host
          ? { counter: host.counter, bound: host.bound, step: host.step, inclusive: host.inclusive, widened: host.widened }
          : undefined
      arrays.push({
        ordinal,
        group: resolveGroup(group) ?? group,
        reference: folded?.reference ?? candidate.reference,
        element: candidate.element,
        typed: candidate.typed,
        preheader: folded && host && !folded.rows ? host.preheader : loop.preheader,
        wrapped: candidate.wrapped,
        modulus: candidate.modulus,
        bases: folded?.bases ?? candidate.bases,
        counter: loop.counter,
        bound: folded?.bound ?? loop.bound,
        relocatedReads: rows && host ? host.relocatedReads : loop.relocatedReads,
        ...(!rows && !folded && loop.lengthCell !== undefined ? { lengthCell: loop.lengthCell } : {}),
        inclusive: loop.inclusive,
        step: folded ? folded.step : loop.step,
        widened: loop.widened,
        ...(folded ? { seed: folded.seed } : {}),
        ...(rows ? { rows } : {}),
        ...(candidate.checked ? { checked: true as const } : {})
      })
      for (const operation of operations) {
        const flag = flagAt(blockOfOperation.get(operation) ?? loop.preheader)
        if (flag === null) continue
        const displacement = candidate.displaced.get(operation)
        accesses.set(operation, {
          array: ordinal,
          flag,
          signed: candidate.signed.includes(operation),
          ...(displacement === undefined ? {} : { displacement })
        })
      }
    }
  }

  const regions = denseRegionsOf(
    body,
    hoists,
    loops,
    groupOfLoop,
    new Set(folds.keys()),
    arrays,
    accesses,
    blockOfOperation,
    excusedOf,
    constantTexts
  )

  // A window whose array is reached THROUGH one (`grid[i]`) names it behind a
  // null check, and the preheader has no unconditional place to read a length.
  // A read the loop does not contain is already outside it -- and substituting
  // the preheader's name for one that renders BEFORE the preheader would name a
  // variable no statement has assigned yet, so `location` (which the hoist pass
  // updates) is what decides membership, not the block the IR wrote it in.
  const lengths = new Map<IrValueId, number>()
  for (const array of arrays) {
    // A constant modulus has no length to hoist: the divisor is already in the
    // emitted text, and `gea::Divisor`'s prepared reciprocal answers a question
    // a literal never asks.
    if (!array.wrapped || array.modulus !== null || array.reference.kind === 'element') continue
    const blocks = blocksOfArray.get(array.ordinal)
    if (!blocks) continue
    const cell = array.reference.kind === 'cell' ? array.reference.declaration : null
    const held = array.reference.kind === 'value' ? array.reference.operand.value : null
    for (const [result, operation] of operationOf) {
      if (operation.kind !== 'get' || constantTexts.get(operation.key.value) !== 'length') continue
      // The re-check every sibling `'length'` site in this file keeps
      // (line ~560, ~610, `wrapsOwnLength` above) and this one omitted: a
      // `get` whose key merely RENDERS as the text "length" says nothing on
      // its own about what kind of receiver it reads. The receiver-identity
      // test below (`readsCell.get(receiver) === cell` / `receiver === held`)
      // already only matches a value this loop's own `arrays` census settled
      // as `array-object` -- `array.reference` is never anything else once
      // `wrapped` is true -- so this is a defensive restatement of a fact
      // already implied, not a new refusal; kept for the same reason the
      // siblings state it locally rather than leaving it to be re-derived
      // from a different function's invariant.
      if (operation.receiver.representation.kind !== 'array-object') continue
      const where = location.get(result)
      if (where === undefined || !blocks.has(where)) continue
      const receiver = operation.receiver.value
      if (cell !== null ? readsCell.get(receiver) === cell : receiver === held) lengths.set(result, array.ordinal)
    }
  }

  return { arrays, groups, accesses, lengths, regions }
}

/** One inner window's check, restated so the enclosing loop's preheader can run it. */
interface FoldedWindow {
  readonly reference: DenseReference
  /** Keyed by the enclosing loop's counter: checked row by row (`DenseArray.rows`). */
  readonly rows: boolean
  readonly seed: IrOperand
  readonly bound: IrOperand
  readonly step: IrOperand | null
  readonly bases: readonly DenseOffset[]
}

type FoldContext = WindowContext

/**
 * The inner loop's windows as checks its enclosing loop's preheader can run,
 * or `null` when one of them cannot be.
 *
 * What the inner preheader would have read -- the counter's seed, the bound,
 * the step, every base -- has to be nameable before the enclosing loop starts:
 * a constant, or a value the enclosing loop does not define. The seed is the
 * one write that starts the inner loop on every turn of the outer: the only
 * write of the counter outside the inner loop and inside the outer one, in a
 * block that dominates the inner preheader. An array has to be one the
 * enclosing loop never reassigns, and a row has to be either loop-invariant
 * there or keyed by the enclosing loop's own counter, which the check then
 * walks. And the window's claim that nothing else touches the storage now
 * has to hold across the whole enclosing loop, not only the inner one: the
 * flag is computed once, and nothing between its computation and the last
 * inner turn may resize what it vouched for. A holder may still be read --
 * its other rows, its length -- but never written.
 */
const foldedWindowsOf = (
  inner: LoopWindows,
  innerLoop: NaturalLoop,
  outer: LoopWindows,
  outerLoop: NaturalLoop,
  context: FoldContext
): readonly FoldedWindow[] | null => {
  const blocks = outerLoop.blocks
  const nameable = (operand: IrOperand): IrOperand | null =>
    context.operationOf.get(operand.value)?.kind === 'constant' ? operand : context.invariantOperand(operand, blocks)
  if (inner.relocatedReads.length > 0) return null
  const bound = nameable(inner.bound)
  const step = inner.step === null ? null : nameable(inner.step)
  if (bound === null || (inner.step !== null && step === null)) return null
  const entries = (context.cellWrites.get(inner.counter) ?? []).filter(
    (write) => blocks.has(write.block) && !innerLoop.blocks.has(write.block)
  )
  const entry = entries.length === 1 ? entries[0] : undefined
  if (entry === undefined || !context.dominance.dominates(entry.block, inner.preheader)) return null
  const seed = nameable(entry.value)
  if (seed === null) return null
  const unwritten = (reference: DenseReference): boolean =>
    reference.kind === 'cell'
      ? (context.cellWrites.get(reference.declaration) ?? []).every((write) => !blocks.has(write.block))
      : reference.kind === 'value' && context.definedOutside(reference.operand.value, blocks)
  const folded: FoldedWindow[] = []
  for (const candidate of inner.candidates) {
    if (candidate.typed !== null || candidate.wrapped) return null
    const bases: DenseOffset[] = []
    for (const base of candidate.bases) {
      if (base === null) {
        bases.push(null)
        continue
      }
      const terms: { readonly operand: IrOperand; readonly negated: boolean }[] = []
      for (const term of base.terms) {
        const operand = nameable(term.operand)
        if (operand === null) return null
        terms.push({ operand, negated: term.negated })
      }
      bases.push({
        terms,
        ...(base.scale === undefined ? {} : { scale: base.scale }),
        ...(base.steps === undefined ? {} : { steps: base.steps })
      })
    }
    const reference = candidate.reference
    let placed: { readonly reference: DenseReference; readonly rows: boolean } | null = null
    if (reference.kind !== 'element') placed = unwritten(reference) ? { reference, rows: false } : null
    else if (unwritten(reference.holder)) {
      const key = context.readsCell.get(reference.key.value) === outer.counter ? null : nameable(reference.key)
      if (key !== null) placed = { reference: { ...reference, key }, rows: false }
      else if (context.readsCell.get(reference.key.value) === outer.counter) placed = { reference, rows: true }
    }
    if (placed === null) return null
    for (const held of candidate.watch)
      for (const site of usesOfReference(held, context)) {
        if (!blocks.has(site.block) || candidate.operations.includes(site.operation) || candidate.excused.includes(site.operation)) continue
        const operation = site.operation
        if (operation.kind === 'get' && (held !== candidate.reference || context.constantTexts.get(operation.key.value) === 'length'))
          continue
        return null
      }
    folded.push({ reference: placed.reference, rows: placed.rows, seed, bound, step, bases })
  }
  return folded
}

/** See `DenseRegion`: the loops whose stored windows may be handed to the backend as non-aliasing. */
const denseRegionsOf = (
  body: IrBody,
  hoists: HoistPlan,
  loops: readonly NaturalLoop[],
  groupOfLoop: ReadonlyMap<number, number>,
  folded: ReadonlySet<number>,
  arrays: readonly DenseArray[],
  accesses: ReadonlyMap<IrNonTerminatorOperation, DenseAccess>,
  blockOfOperation: ReadonlyMap<IrNonTerminatorOperation, IrBlockId>,
  excusedOf: ReadonlyMap<number, readonly IrNonTerminatorOperation[]>,
  constantTexts: ReadonlyMap<IrValueId, string>
): readonly DenseRegion[] => {
  const stored = new Set<number>()
  for (const [operation, access] of accesses) if (operation.kind === 'set') stored.add(access.array)
  if (stored.size === 0) return []
  const safe = borrowSafeOperationsOf(body)
  const rendered = (blockId: IrBlockId): readonly IrNonTerminatorOperation[] => [
    ...(body.blocks.get(blockId)?.operations ?? []),
    ...(hoists.into.get(blockId) ?? [])
  ]
  const plain = (blockId: IrBlockId): boolean => {
    const kind = body.blocks.get(blockId)?.terminator.kind
    return kind === 'jump' || kind === 'branch' || kind === 'switch'
  }
  const lengthRead = (operation: IrNonTerminatorOperation): boolean =>
    operation.kind === 'get' &&
    operation.receiver.representation.kind === 'array-object' &&
    constantTexts.get(operation.key.value) === 'length'
  const inert = body.blockOrder.filter((blockId) => plain(blockId) && rendered(blockId).every((operation) => safe.has(operation)))
  const regions: DenseRegion[] = []
  for (const [index, group] of groupOfLoop) {
    const loop = loops[index]
    if (!loop || folded.has(index)) continue
    const restricted = arrays.filter((array) => array.group === group && stored.has(array.ordinal) && array.rows === undefined)
    if (restricted.length === 0) continue
    // A checked access can take its cold half inside the fast version of the
    // loop, which a restricted pointer's region does not allow for.
    if (arrays.some((array) => array.group === group && array.checked === true)) continue
    const named = new Set(arrays.filter((array) => array.group === group).map((array) => array.ordinal))
    let sound = true
    for (const [operation, access] of accesses) {
      const at = blockOfOperation.get(operation)
      if (at === undefined || !loop.blocks.has(at)) continue
      named.add(access.array)
      if (access.flag !== group) sound = false
    }
    const excused = new Set([...named].flatMap((ordinal) => excusedOf.get(ordinal) ?? []))
    for (const ordinal of named) {
      const array = arrays[ordinal]
      if (array?.rows !== undefined && array.group !== group) sound = false
    }
    for (const blockId of loop.blocks) {
      if (!plain(blockId)) sound = false
      for (const operation of rendered(blockId))
        if (!safe.has(operation) && !accesses.has(operation) && !excused.has(operation) && !lengthRead(operation)) sound = false
    }
    if (!sound) continue
    const distinct: { readonly restricted: number; readonly other: number }[] = []
    for (const own of restricted)
      for (const ordinal of named) {
        const other = arrays[ordinal]
        if (!other || other === own) continue
        // Two typed arrays are views, and two different views can name the
        // same bytes of one buffer at any element width -- so a typed window
        // is checked against every other typed window, by the bytes each one
        // spans. An Array's cells are its own allocation, which no view and
        // no Array of another element carrier can reach.
        if ((other.typed === null) !== (own.typed === null)) continue
        if (own.typed === null && representationKey(other.element) !== representationKey(own.element)) continue
        if (restricted.includes(other) && other.ordinal < own.ordinal) continue
        distinct.push({ restricted: own.ordinal, other: ordinal })
      }
    regions.push({
      group,
      header: loop.header,
      blocks: [...loop.blocks],
      inert: inert.filter((blockId) => !loop.blocks.has(blockId)),
      restricted: restricted.map((array) => array.ordinal),
      distinct
    })
  }
  return regions
}

/**
 * One loop's counter, its bound, and the windows its body opens -- or `null`
 * when the loop is not one this can bound at all.
 */
interface LoopWindows {
  readonly preheader: IrBlockId
  readonly counter: DeclarationId
  readonly bound: IrOperand
  readonly relocatedReads: readonly IrValueId[]
  readonly lengthCell?: DeclarationId
  readonly inclusive: boolean
  readonly step: IrOperand | null
  readonly widened: boolean
  readonly candidates: readonly WindowCandidate[]
}

/**
 * The reads a bound of `captured.length` needs moved out of the loop: the
 * cell read and the length read on it. `for (let i = 0; i < boxes.length; i++)`
 * over an array a closure captured is the commonest loop a collision world
 * runs, and it re-read the capture and its length on every turn. Like a
 * captured bound, whether the read can move is the target's capture layout
 * and its proof that the loop resizes no array, so the window is taken
 * conditionally and admitted only when the target's hoist plan moved both.
 */
const capturedLengthOf = (
  bound: IrOperand,
  context: Omit<WindowContext, 'counter'>
): { readonly reads: readonly IrValueId[]; readonly cell: DeclarationId } | null => {
  const read = context.operationOf.get(bound.value)
  if (read?.kind !== 'get' || read.receiver.representation.kind !== 'array-object') return null
  if (context.constantTexts.get(read.key.value) !== 'length') return null
  const cell = context.readsCell.get(read.receiver.value)
  if (cell === undefined || (context.cellWrites.get(cell) ?? []).length > 0) return null
  return { reads: [read.receiver.value, bound.value], cell }
}

const loopWindowsOf = (
  loop: NaturalLoop,
  body: IrBody,
  graph: ControlFlowGraph,
  loops: readonly NaturalLoop[],
  context: Omit<WindowContext, 'counter'>
): LoopWindows | null => {
  const outside = (graph.predecessors.get(loop.header) ?? []).filter((predecessor) => !loop.blocks.has(predecessor))
  const preheader = outside.length === 1 ? outside[0] : undefined
  if (preheader === undefined) return null
  const header = body.blocks.get(loop.header)
  if (header?.terminator.kind !== 'branch') return null
  const test = context.operationOf.get(header.terminator.condition.value)
  if (test?.kind !== 'compute' || test.form !== 'binary') return null
  if (test.operator !== '<' && test.operator !== '<=') return null
  const [left, right] = test.operands
  if (!left || !right) return null
  const counter = cellReadThroughWidening(left, context)
  if (counter === undefined) return null
  const invariantBound = context.invariantOperand(right, loop.blocks)
  // A bound read from a cell this body never writes -- a closure capture, a
  // module binding -- is re-read by the test on every turn, and whether it can
  // change under a call the loop makes is the target's capture layout, not
  // something the IR states. The window takes it conditionally and the
  // target admits it only when its own hoist plan moved the read out.
  const boundCell = invariantBound === null ? context.readsCell.get(right.value) : undefined
  const capturedLength = invariantBound === null && boundCell === undefined ? capturedLengthOf(right, context) : null
  const relocatedReads =
    boundCell !== undefined && (context.cellWrites.get(boundCell) ?? []).length === 0 ? [right.value] : (capturedLength?.reads ?? [])
  const bound = invariantBound ?? (relocatedReads.length > 0 ? right : null)
  if (bound === null) return null
  // Exactly one advance, by an amount the preheader can name. Several
  // advances, or a step the loop itself computes, and "the counter never
  // exceeds the bound" stops being something the preheader can check.
  const steps = (context.cellWrites.get(counter) ?? []).filter((write) => loop.blocks.has(write.block))
  const advance = steps.length === 1 ? steps[0] : undefined
  if (!advance) return null
  // ...and reached at most once per turn. A write inside an INNER loop runs an
  // unknown number of times per turn of this one, and then no arithmetic on
  // this loop's own bound says where the counter got to. Structured TypeScript
  // compiles to reducible control flow, so every cycle within this loop is one
  // of `loops`.
  if (loops.some((inner) => inner.header !== loop.header && inner.blocks.has(advance.block) && loop.blocks.has(inner.header))) return null
  const advanced = stepOf(advance.value, counter, context.operationOf, context.readsCell)
  if (advanced === undefined) return null
  const step = advanced === null ? null : context.invariantOperand(advanced, loop.blocks)
  if (advanced !== null && step === null) return null
  const candidates = windowsOfLoop(loop.blocks, body, { ...context, counter })
  if (candidates.length === 0) return null
  return {
    preheader,
    counter,
    bound,
    relocatedReads,
    ...(capturedLength ? { lengthCell: capturedLength.cell } : {}),
    inclusive: test.operator === '<=',
    step,
    widened: advanceReachesAnAccess(loop, body, graph, advance.block, counter),
    candidates
  }
}

/**
 * Whether an element access can run after this turn's advance of the counter.
 *
 * True only when the body can reach an access from the counter's own write
 * without going back through the header -- which a `for` loop's latch, whose
 * one successor IS the header, never does.
 */
const advanceReachesAnAccess = (
  loop: NaturalLoop,
  body: IrBody,
  graph: ControlFlowGraph,
  advanceBlock: IrBlockId,
  counter: DeclarationId
): boolean => {
  const after = new Set<IrBlockId>()
  const pending = (graph.successors.get(advanceBlock) ?? []).filter((next) => loop.blocks.has(next) && next !== loop.header)
  while (pending.length > 0) {
    const blockId = pending.pop()
    if (blockId === undefined || after.has(blockId)) continue
    after.add(blockId)
    for (const next of graph.successors.get(blockId) ?? []) if (loop.blocks.has(next) && next !== loop.header) pending.push(next)
  }
  for (const blockId of after) {
    const block = body.blocks.get(blockId)
    if (block?.operations.some((operation) => operation.kind === 'get' || operation.kind === 'set')) return true
  }
  const written = body.blocks.get(advanceBlock)?.operations ?? []
  const at = written.findIndex((operation) => operation.kind === 'binding-write' && operation.declaration === counter)
  return at >= 0 && written.slice(at + 1).some((operation) => operation.kind === 'get' || operation.kind === 'set')
}

/** `counter + s` / `counter++`: the amount one turn adds, or `undefined` when the write is not an advance. */
const stepOf = (
  written: IrOperand,
  counter: DeclarationId,
  operationOf: ReadonlyMap<IrValueId, IrNonTerminatorOperation>,
  readsCell: ReadonlyMap<IrValueId, DeclarationId>
): IrOperand | null | undefined => {
  const compute = operationOf.get(written.value)
  if (compute?.kind !== 'compute') return undefined
  // An `i32`/`int` counter's advance reads the cell through the widening view
  // to a plain Number before `++` -- exact, so still the counter itself.
  const readsCounter = (operand: IrOperand): boolean => {
    if (readsCell.get(operand.value) === counter) return true
    const view = operationOf.get(operand.value)
    return (
      view?.kind === 'convert' &&
      view.source.representation.kind === 'scalar' &&
      view.source.representation.integerWidth !== undefined &&
      view.result.representation.kind === 'scalar' &&
      view.result.representation.domain === 'number' &&
      view.result.representation.integerWidth === undefined &&
      readsCell.get(view.source.value) === counter
    )
  }
  if (compute.form === 'update') {
    const target = compute.operands[0]
    return target && readsCounter(target) && compute.operator === '++' ? null : undefined
  }
  if (compute.form !== 'binary' || compute.operator !== '+') return undefined
  const [left, right] = compute.operands
  if (!left || !right) return undefined
  if (readsCounter(left)) return right
  if (readsCounter(right)) return left
  return undefined
}

interface WindowCandidate {
  readonly reference: DenseReference
  readonly watch: readonly DenseReference[]
  readonly excused: readonly IrNonTerminatorOperation[]
  readonly element: Representation
  readonly typed: TypedArrayElementDomain | null
  readonly wrapped: boolean
  readonly modulus: number | null
  readonly bases: readonly DenseOffset[]
  readonly operations: readonly IrNonTerminatorOperation[]
  readonly signed: readonly IrNonTerminatorOperation[]
  readonly displaced: ReadonlyMap<IrNonTerminatorOperation, IndexDisplacement>
  readonly checked: boolean
}

interface WindowRecord {
  readonly reference: DenseReference
  /** The references whose every in-loop use this window has to account for: the array itself, and the array it is a row of. */
  readonly watch: readonly DenseReference[]
  /** Uses that are the window's own bookkeeping rather than a use of the storage -- the row load, for a row. */
  readonly excused: readonly IrNonTerminatorOperation[]
  readonly element: Representation
  readonly typed: TypedArrayElementDomain | null
  wrapped: boolean
  modulus: number | null
  readonly bases: DenseOffset[]
  readonly operations: IrNonTerminatorOperation[]
  /** The accesses whose index is a remainder and may be negative (`DenseAccess.signed`). */
  readonly signed: IrNonTerminatorOperation[]
  readonly displaced: Map<IrNonTerminatorOperation, IndexDisplacement>
  /** Some access's index is not the counter plus invariants (`DenseArray.checked`). */
  checked: boolean
  sound: boolean
}

/** One window's identity, so two accesses to the same array in one loop meet. */
const referenceKey = (reference: DenseReference): string =>
  reference.kind === 'cell'
    ? `cell:${reference.declaration}`
    : reference.kind === 'value'
      ? `value:${reference.operand.value}`
      : `element:${referenceKey(reference.holder)}:${reference.key.value}`

/** Every in-loop site that names the storage this reference stands for. */
const usesOfReference = (
  reference: DenseReference,
  context: WindowContext
): readonly { readonly operation: IrNonTerminatorOperation; readonly block: IrBlockId }[] => {
  if (reference.kind === 'cell')
    return [...context.usesOf.entries()]
      .filter(([value]) => context.readsCell.get(value) === reference.declaration)
      .flatMap(([, sites]) => sites)
  const operand = reference.kind === 'value' ? reference.operand : reference.operand
  return context.usesOf.get(operand.value) ?? []
}

/**
 * The array one access reaches, as something the preheader can name.
 *
 * A cell the loop never writes, a value defined before the loop, or -- one
 * level in -- a row loaded from one of those by a loop-invariant index.
 */
const heldArrayOf = (
  receiver: IrOperand,
  context: WindowContext,
  blocks: ReadonlySet<IrBlockId>
): {
  readonly reference: DenseReference
  readonly watch: readonly DenseReference[]
  readonly excused: readonly IrNonTerminatorOperation[]
} | null => {
  const cell = context.readsCell.get(receiver.value)
  if (cell !== undefined) {
    if (!(context.cellWrites.get(cell) ?? []).every((write) => !blocks.has(write.block))) return null
    const reference: DenseReference = { kind: 'cell', declaration: cell, representation: receiver.representation }
    return { reference, watch: [reference], excused: [] }
  }
  if (context.definedOutside(receiver.value, blocks)) {
    const reference: DenseReference = {
      kind: 'value',
      operand: receiver,
      storage: context.values.get(receiver.value) ?? receiver.representation
    }
    return { reference, watch: [reference], excused: [] }
  }
  const load = context.operationOf.get(receiver.value)
  if (load?.kind !== 'get' || load.receiver.representation.kind !== 'array-object') return null
  if (!context.definedOutside(load.key.value, blocks)) return null
  const holder = heldArrayOf(load.receiver, context, blocks)
  // One level only: a row of a row would need the preheader to unpack two
  // loads behind two conditions, and nothing in the corpus asks for it.
  if (holder === null || holder.reference.kind === 'element') return null
  const reference: DenseReference = { kind: 'element', holder: holder.reference, key: load.key, operand: receiver }
  return { reference, watch: [reference, holder.reference], excused: [load] }
}

interface WindowContext {
  readonly body: IrBody
  /** The operations that run none of the program's code (`borrowSafeOperationsOf` with the target's field answer). */
  readonly nativeOperations: ReadonlySet<IrNonTerminatorOperation>
  /** Every value's producer carrier, before a use site applies flow narrowing. */
  readonly values: ReadonlyMap<IrValueId, Representation>
  readonly readsCell: ReadonlyMap<IrValueId, DeclarationId>
  /** Constant spellings, so a `length` read can be told from any other property get. */
  readonly constantTexts: ReadonlyMap<IrValueId, string>
  readonly cellWrites: ReadonlyMap<DeclarationId, { readonly value: IrOperand; readonly block: IrBlockId }[]>
  readonly usesOf: ReadonlyMap<IrValueId, { readonly operation: IrNonTerminatorOperation; readonly block: IrBlockId }[]>
  readonly operationOf: ReadonlyMap<IrValueId, IrNonTerminatorOperation>
  readonly counter: DeclarationId
  readonly definedOutside: (value: IrValueId, blocks: ReadonlySet<IrBlockId>) => boolean
  readonly dominance: DominatorTree
  /** What the preheader may name for this operand, looking through the loop's trivial phis; `null` when it varies. */
  readonly invariantOperand: (operand: IrOperand, blocks: ReadonlySet<IrBlockId>) => IrOperand | null
}

/**
 * The arrays this loop touches only through counter-indexed element accesses.
 *
 * Grouped by the array's own identity -- the CELL, not the read: every turn of
 * the loop reads the cell again, so asking where the receiver VALUE was defined
 * answers "inside the loop" for an array the loop plainly never changes.
 */
const windowsOfLoop = (blocks: ReadonlySet<IrBlockId>, body: IrBody, context: WindowContext): readonly WindowCandidate[] => {
  const byReference = new Map<string, WindowRecord>()
  const nativeOperations = context.nativeOperations
  // No pointer may outlive a callback that can replace/detach its storage.
  // Numeric typed-array writes alias bytes but cannot invalidate geometry.
  const nativeOnly = [...blocks].every((id) => body.blocks.get(id)?.operations.every((operation) => nativeOperations.has(operation)))

  const noteUnsound = (key: string): void => {
    const found = byReference.get(key)
    if (found) found.sound = false
  }

  // How many elements an index needs when a mask or a literal modulus bounds
  // it, whatever the counter does.
  const reachOf = (key: IrOperand, operations: readonly IrNonTerminatorOperation[], at: number, block: IrBlockId): number | null =>
    constantModulusOf(key, context, operations, at) ?? maskedReachOf(key, context, blocks, nativeOnly ? block : null)

  // A window is proved one way: by the counter, or by reaches like that. A view
  // indexed in both ways checks each access instead of having no window.
  const bounded = new Map<string, boolean>()
  const mixed = new Set<string>()
  for (const blockId of blocks) {
    const operations = body.blocks.get(blockId)?.operations ?? []
    for (const [at, operation] of operations.entries()) {
      if (operation.kind !== 'get' && operation.kind !== 'set') continue
      if (operation.receiver.representation.kind !== 'typed-array') continue
      if (operation.kind === 'get' && context.constantTexts.get(operation.key.value) === 'length') continue
      const held = heldArrayOf(operation.receiver, context, blocks)
      if (held === null) continue
      const key = referenceKey(held.reference)
      const reaches = reachOf(operation.key, operations, at, blockId) !== null
      if ((bounded.get(key) ?? reaches) !== reaches) mixed.add(key)
      bounded.set(key, reaches)
    }
  }

  for (const blockId of body.blockOrder) {
    if (!blocks.has(blockId)) continue
    const block = body.blocks.get(blockId)
    if (!block) continue
    for (const operation of block.operations) {
      if (operation.kind !== 'get' && operation.kind !== 'set') continue
      const receiver = operation.receiver
      if (receiver.representation.kind !== 'array-object' && receiver.representation.kind !== 'typed-array') continue
      // Dense typed-array windows lower to a cached raw T* and static
      // readInBounds/writeInBounds calls. A SharedArrayBuffer view must route
      // every ordinary access through its backing-store synchronization so it
      // cannot race Atomics or an overlapping view.
      if (receiver.representation.kind === 'typed-array' && receiver.representation.buffer === 'shared-array-buffer') continue
      const typed = receiver.representation.kind === 'typed-array' ? receiver.representation.element : null
      if (typed !== null && !nativeOnly) continue
      const element: Representation =
        receiver.representation.kind === 'array-object' ? receiver.representation.element : { kind: 'scalar', domain: 'number' }
      // `a.length` is a `get` on an array like any element read, and it is the
      // one that is not an ELEMENT access: it has no index to bound, so asking
      // for one answers "cannot bound this" and takes the window down with it.
      if (operation.kind === 'get' && context.constantTexts.get(operation.key.value) === 'length') continue
      const held = heldArrayOf(receiver, context, blocks)
      if (held === null) continue
      const key = referenceKey(held.reference)
      // The array's own length first: an index bounded by the length it is
      // taken modulo needs no number carried to the preheader, and a program
      // that spells both is better served by the shape that checks less.
      const ownLength = wrapsOwnLength(operation.key, receiver, context)
      const at = block.operations.indexOf(operation)
      const modulus = ownLength || mixed.has(key) ? null : reachOf(operation.key, block.operations, at, blockId)
      const wrapped = ownLength || modulus !== null
      const signed =
        ownLength ||
        (modulus !== null &&
          constantModulusOf(operation.key, context, block.operations, at) !== null &&
          !isMaskKey(operation.key, context, block.operations, at))
      // A typed array has no own-length remainder form here (its length is not
      // `cells`), but a constant reach is checked against its `size()` like any
      // other window.
      if (typed !== null && ((wrapped && modulus === null) || held.reference.kind === 'element')) continue
      const displacement = modulus === null || !nativeOnly ? null : displacementOf(operation.key, context, blocks, blockId)
      const base = wrapped ? null : indexBaseOf(operation.key, context, blocks, nativeOnly ? blockId : null)
      const found = byReference.get(key)
      // An unbounded index into a typed view still takes the view once; the
      // access checks itself against the length the preheader read.
      if (base === undefined && typed !== null && !wrapped) {
        if (!found)
          byReference.set(key, {
            ...held,
            element,
            typed,
            wrapped,
            modulus,
            bases: [],
            operations: [operation],
            signed: [],
            displaced: new Map(),
            checked: true,
            sound: true
          })
        else if (found.wrapped) found.sound = false
        else {
          found.checked = true
          found.operations.push(operation)
        }
        continue
      }
      if (base === undefined) {
        if (found) found.sound = false
        else
          byReference.set(key, {
            ...held,
            element,
            typed,
            wrapped,
            modulus,
            bases: [],
            operations: [],
            signed: [],
            displaced: new Map(),
            checked: false,
            sound: false
          })
        continue
      }
      if (!found) {
        byReference.set(key, {
          ...held,
          element,
          typed,
          wrapped,
          modulus,
          bases: [base],
          operations: [operation],
          signed: signed ? [operation] : [],
          displaced: new Map(displacement === null ? [] : [[operation, displacement]]),
          checked: false,
          sound: true
        })
        continue
      }
      // Different addends each contribute a range check to the one cumulative
      // preheader flag. Selecting only one would leave the others unchecked.
      // Wrapped and ordinary accesses still need different geometry proofs.
      // Constant reaches may differ: the preheader checks the largest of them,
      // which covers every access whose own reach is smaller. The array's own
      // length and a constant are two proofs, and one window has one.
      if (found.wrapped !== wrapped || (found.modulus === null) !== (modulus === null)) found.sound = false
      else {
        if (modulus !== null && found.modulus !== null) found.modulus = Math.max(found.modulus, modulus)
        const same = (known: DenseOffset): boolean =>
          known === null || base === null
            ? known === base
            : known.scale === base.scale &&
              known.terms.length === base.terms.length &&
              known.terms.every(
                (term, at) => term.operand.value === base.terms[at]?.operand.value && term.negated === base.terms[at]?.negated
              )
        const known = found.bases.findIndex(same)
        if (known < 0) found.bases.push(base)
        else {
          const kept = found.bases[known]
          if (kept !== null && kept !== undefined && base !== null)
            found.bases[known] =
              kept.steps === undefined || base.steps === undefined
                ? { terms: kept.terms, ...(kept.scale === undefined ? {} : { scale: kept.scale }) }
                : { ...kept, steps: [...new Set([...kept.steps, ...base.steps])] }
        }
        found.operations.push(operation)
        if (signed) found.signed.push(operation)
        if (displacement !== null) found.displaced.set(operation, displacement)
      }
    }
  }

  // Every OTHER use of the array inside the loop disqualifies the window: a
  // `push`, a call taking it, a store of it somewhere else -- each one can
  // resize the storage the pointer names, and none of them is something a
  // bound on the INDEX says anything about.
  for (const [key, window] of byReference) {
    if (!window.sound) continue
    for (const held of window.watch)
      for (const site of usesOfReference(held, context)) {
        if (!blocks.has(site.block)) continue
        if (window.operations.includes(site.operation) || window.excused.includes(site.operation)) continue
        // A read of the array's own `length` is not a use of the STORAGE: it
        // cannot resize anything, and it is exactly what a wrapped window's
        // index is computed from -- so counting it would make the one shape
        // that needs it impossible to admit.
        if (site.operation.kind === 'get' && context.constantTexts.get(site.operation.key.value) === 'length') continue
        noteUnsound(key)
      }
  }

  return [...byReference.values()].filter((window) => window.sound && window.operations.length > 0)
}

/**
 * Whether an index is a REMAINDER by this very array's `length`.
 *
 * `x % a.length` is in `(-a.length, a.length)` for every dividend, and the
 * access tests the sign (`DenseAccess.signed`), so an access keyed
 * by one needs no bound of its own -- which is the whole point, because the
 * bound is what a per-access size read would cost. The receiver of the length
 * read has to be the SAME value the access itself indexes: `a[x % b.length]`
 * proves nothing about `a`.
 *
 * The zero-length case is the one the arithmetic does not cover -- `x % 0` is
 * NaN, which is no index at all -- and it is the preheader's `size() > 0` that
 * rules it out, not this.
 */
const wrapsOwnLength = (key: IrOperand, receiver: IrOperand, context: WindowContext): boolean => {
  const compute = context.operationOf.get(key.value)
  if (compute?.kind !== 'compute' || compute.form !== 'binary' || compute.operator !== '%') return false
  const divisor = compute.operands[1]
  if (!divisor) return false
  const read = context.operationOf.get(divisor.value)
  if (read?.kind !== 'get' || context.constantTexts.get(read.key.value) !== 'length') return false
  if (read.receiver.representation.kind !== 'array-object') return false
  // The same ARRAY, which is not the same SSA value: every turn of the loop
  // reads the cell again, so `ring.length` and `ring[...]` name two different
  // values of one cell. Comparing the cell is what the window is grouped by
  // anyway (`referenceKey`), and the window already requires that the loop
  // never writes it.
  const own = context.readsCell.get(receiver.value)
  const divisorCell = context.readsCell.get(read.receiver.value)
  return read.receiver.value === receiver.value || (own !== undefined && own === divisorCell)
}

/**
 * The positive integer an index is taken modulo, when the divisor is a
 * CONSTANT -- `table[i % 16]`.
 *
 * The same arithmetic `wrapsOwnLength` relies on: `x % n` lies in `(-n, n)`
 * for every dividend whenever `n > 0`, and the access tests its sign. What this does NOT prove is that `n` is
 * inside the array, because a constant says nothing about a length; the
 * preheader's `size() >= n` is what closes that, and `DenseArray.modulus`
 * carries the number there.
 *
 * Rejects anything that is not a plain positive integer literal. A fractional
 * or negative divisor is not a modulus a window can be proved from, and a text
 * this cannot read is simply not one of these.
 */
const constantModulusOf = (
  key: IrOperand,
  context: WindowContext,
  operations: readonly IrNonTerminatorOperation[],
  at: number
): number | null => {
  const compute = remainderBehind(key, context, operations, at)
  if (compute?.kind !== 'compute' || compute.form !== 'binary') return null
  if (compute.operator === '&') return constantMaskReachOf(compute.operands, context)
  if (compute.operator !== '%') return null
  const divisor = compute.operands[1]
  if (!divisor) return null
  const text = context.constantTexts.get(divisor.value)
  if (text === undefined) return null
  const value = Number(text)
  if (!Number.isSafeInteger(value) || value <= 0) return null
  return value
}

/** Whether an index whose reach `constantModulusOf` read is a MASK, which is never negative. */
const isMaskKey = (key: IrOperand, context: WindowContext, operations: readonly IrNonTerminatorOperation[], at: number): boolean => {
  const compute = remainderBehind(key, context, operations, at)
  return compute?.kind === 'compute' && compute.form === 'binary' && compute.operator === '&'
}

/**
 * `table[v & 255]` -- the other way every lookup table is indexed, and the
 * one that needs no sign argument at all: `&` works on ToInt32 of both
 * operands, so with a mask `M` in `[0, 2^31)` the result lies in `[0, M]` for
 * EVERY left operand, NaN and negatives included. That is a window over
 * `M + 1` elements, which is exactly what a constant modulus of `M + 1` asks
 * the preheader to check, so it travels as one.
 *
 * Either operand may be the constant; a negative or fractional one bounds
 * nothing and is not one of these.
 */
const constantMaskReachOf = (operands: readonly IrOperand[], context: WindowContext): number | null => {
  for (const operand of operands) {
    const text = context.constantTexts.get(operand.value)
    if (text === undefined) continue
    const value = Number(text)
    if (Number.isSafeInteger(value) && value >= 0 && value <= 0x7fffffff) return value + 1
  }
  return null
}

/**
 * `const at = v & 8191; grid[at] + grid[at + 1] + grid[at + 80]` -- one masked
 * cell and its neighbours, a fixed distance away.
 *
 * A sum of masks and literals is never negative and never more than the sum of
 * what each can be, so it is bounded as well as one mask is, by one element
 * more than that. Masking every neighbour instead computes its index anew for
 * each access, where an address with a displacement is one instruction. `null`
 * for an index no mask takes part in: a bare literal says nothing the counter's
 * own window should give way to.
 */
const maskedReachOf = (key: IrOperand, context: WindowContext, blocks: ReadonlySet<IrBlockId>, access: IrBlockId | null): number | null => {
  let masked = false
  const largestOf = (operand: IrOperand, depth: number): number | null => {
    const text = context.constantTexts.get(operand.value)
    if (text !== undefined) {
      const value = Number(text)
      return Number.isSafeInteger(value) && value >= 0 ? value : null
    }
    if (depth > 5) return null
    const shared = sharedIndexOf(operand, context, blocks, access)
    if (shared !== undefined) return largestOf(shared, depth + 1)
    const operation = context.operationOf.get(operand.value)
    if (operation?.kind === 'convert')
      return wholeNumberCarrier(operation.source.representation) && wholeNumberCarrier(operation.result.representation)
        ? largestOf(operation.source, depth + 1)
        : null
    if (operation?.kind !== 'compute' || operation.form !== 'binary') return null
    if (operation.operator === '&') {
      const reach = constantMaskReachOf(operation.operands, context)
      if (reach === null) return null
      masked = true
      return reach - 1
    }
    const [left, right] = operation.operands
    if (operation.operator !== '+' || !left || !right) return null
    const first = largestOf(left, depth + 1)
    const second = first === null ? null : largestOf(right, depth + 1)
    // Never past an `i32`: no sum of these wraps on the way to its cell.
    return first === null || second === null || first + second > 0x7ffffffe ? null : first + second
  }
  const largest = largestOf(key, 0)
  return largest === null || !masked ? null : largest + 1
}

/**
 * How far an index lies past a cell this same turn wrote.
 *
 * Written as `at + 80`, each neighbour's address is worked out from the start of
 * the array; written as a distance from the cell's own address, it is a
 * displacement in the load or store. Only asked of an index `maskedReachOf`
 * bounds, whose terms are never negative and whose sum never wraps, so the two
 * name the same element.
 */
const displacementOf = (
  key: IrOperand,
  context: WindowContext,
  blocks: ReadonlySet<IrBlockId>,
  access: IrBlockId
): IndexDisplacement | null => {
  let operand = key
  let by = 0
  for (let depth = 0; depth <= 5; depth += 1) {
    if (by > 0 && sharedIndexOf(operand, context, blocks, access) !== undefined) {
      const cell = cellReadThroughWidening(operand, context)
      return cell === undefined ? null : { cell, by }
    }
    const operation = context.operationOf.get(operand.value)
    if (operation?.kind === 'convert') {
      if (!wholeNumberCarrier(operation.source.representation) || !wholeNumberCarrier(operation.result.representation)) return null
      operand = operation.source
      continue
    }
    if (operation?.kind !== 'compute' || operation.form !== 'binary' || operation.operator !== '+') return null
    const [left, right] = operation.operands
    if (!left || !right) return null
    const literalLeft = context.constantTexts.has(left.value)
    const text = context.constantTexts.get(literalLeft ? left.value : right.value)
    const value = text === undefined ? Number.NaN : Number(text)
    if (!Number.isSafeInteger(value) || value < 0) return null
    by += value
    operand = literalLeft ? right : left
  }
  return null
}

/** A Number, or an `i32` view of one: what an index in range is unchanged by. */
const wholeNumberCarrier = (representation: Representation): boolean =>
  representation.kind === 'scalar' &&
  representation.domain === 'number' &&
  representation.floatWidth === undefined &&
  (representation.integerWidth === undefined || representation.integerWidth === 'int32')

/**
 * Where an index's value was computed, seeing through a binding.
 *
 * `const slot = i % 16; table[slot] = v; return table[(slot + 1) % 16]` writes
 * the remainder into a cell and indexes with a READ of it, so the store's key
 * is a `binding-read` and the load's key is the `%` itself. Asking only the
 * operation the key names would make those two accesses disagree about the
 * window's shape, and a window whose accesses disagree is no window -- which is
 * how the two halves of an ordinary table update came to prove nothing.
 *
 * The write it resolves to is the LAST one this block made before the access,
 * which is the definition the read observes: within a block, operations run in
 * order and a binding is the only thing that writes a binding. It deliberately
 * looks no further -- a write in another block would need dominance, and the
 * shape this exists for puts both in the body it indexes from.
 */
const remainderBehind = (
  key: IrOperand,
  context: WindowContext,
  operations: readonly IrNonTerminatorOperation[],
  at: number
): IrNonTerminatorOperation | undefined => {
  const direct = context.operationOf.get(key.value)
  if (direct?.kind === 'compute') return direct
  const cell = context.readsCell.get(key.value)
  if (cell === undefined) return undefined
  let seen: IrNonTerminatorOperation | undefined
  for (let index = 0; index < at; index += 1) {
    const candidate = operations[index]
    if (candidate?.kind === 'binding-write' && candidate.declaration === cell) seen = context.operationOf.get(candidate.value.value)
  }
  return seen
}

/**
 * The cell a value reads, seeing through a widening of the read: an `i32`
 * counter compared with a Number literal (`x < 28`) or scaled by one
 * (`x * 9`) reaches the operation as a Number view of the counter's read, and
 * that view holds the counter's own value.
 */
const cellReadThroughWidening = (
  operand: IrOperand,
  context: Pick<WindowContext, 'readsCell' | 'operationOf'>
): DeclarationId | undefined => {
  const direct = context.readsCell.get(operand.value)
  if (direct !== undefined) return direct
  const widened = context.operationOf.get(operand.value)
  if (
    widened?.kind !== 'convert' ||
    widened.source.representation.kind !== 'scalar' ||
    widened.source.representation.domain !== 'number' ||
    operand.representation.kind !== 'scalar' ||
    operand.representation.domain !== 'number'
  )
    return undefined
  return context.readsCell.get(widened.source.value)
}

/**
 * What `const at = row + i` put into the cell this operand reads.
 *
 * A sum that several accesses share is written once and indexed by name, and
 * the name proves as much as the sum it stands for: the check the preheader
 * makes on `row + i` covers it, and an index narrowed to an `i32` on the way
 * into the cell is unchanged by that inside any array. The write has to be the
 * cell's only one and has to dominate the access, so that every turn reads what
 * that same turn wrote. Nor may the loop run program code, which could write a
 * cell a closure captured (`access` is `null` there).
 */
const sharedIndexOf = (
  operand: IrOperand,
  context: WindowContext,
  blocks: ReadonlySet<IrBlockId>,
  access: IrBlockId | null
): IrOperand | undefined => {
  if (access === null) return undefined
  const cell = cellReadThroughWidening(operand, context)
  if (cell === undefined || cell === context.counter) return undefined
  const writes = context.cellWrites.get(cell) ?? []
  const write = writes[0]
  if (write === undefined || writes.length !== 1 || !blocks.has(write.block)) return undefined
  const read = context.operationOf.get(operand.value)
  const sameBlock = write.block === access
  if (!sameBlock && !context.dominance.dominates(write.block, access)) return undefined
  if (sameBlock) {
    const operations = context.body.blocks.get(access)?.operations ?? []
    const written = operations.findIndex((operation) => operation.kind === 'binding-write' && operation.declaration === cell)
    if (read === undefined || read.kind === 'phi' || operations.indexOf(read) < written) return undefined
  }
  const narrowed = context.operationOf.get(write.value.value)
  if (narrowed?.kind !== 'convert') return write.value
  return wholeNumberCarrier(narrowed.source.representation) && wholeNumberCarrier(narrowed.result.representation)
    ? narrowed.source
    : undefined
}

/**
 * The loop-invariant addend an index carries, `null` for the bare counter, and
 * `undefined` for an index this cannot bound.
 */
const indexBaseOf = (
  key: IrOperand,
  context: WindowContext,
  blocks: ReadonlySet<IrBlockId>,
  access: IrBlockId | null
): DenseOffset | undefined => {
  if (context.readsCell.get(key.value) === context.counter) return null
  const parallel = parallelCounterBaseOf(key, context, blocks)
  if (parallel !== undefined) return { terms: [{ operand: parallel, negated: false }] }
  const terms: { readonly operand: IrOperand; readonly negated: boolean }[] = []
  let scale: number | undefined
  // A positive whole literal small enough that no reachable index it scales
  // leaves the int64 arithmetic the preheader checks in.
  const slopeOf = (operand: IrOperand): number | undefined => {
    const constant = context.operationOf.get(operand.value)
    if (constant?.kind !== 'constant' || constant.literal !== 'number' || !/^[0-9]+$/.test(constant.text)) return undefined
    const value = Number(constant.text)
    return value >= 1 && value <= 65536 ? value : undefined
  }
  // Exactly one positive counter leaf, possibly times a literal slope; every
  // other leaf invariant. Depth is bounded by the expression the program
  // wrote, a handful of terms.
  const steps: IrValueId[] = []
  const walk = (operand: IrOperand, negated: boolean, depth: number): number | undefined => {
    steps.push(operand.value)
    // Through the widening an int32 counter takes into a Number sum
    // (`acc[2 * n + o]` with `o: i32`): the same value.
    if (cellReadThroughWidening(operand, context) === context.counter) return negated ? undefined : 1
    const invariant = context.invariantOperand(operand, blocks)
    if (invariant !== null) {
      terms.push({ operand: invariant, negated })
      return 0
    }
    const shared = depth > 4 ? undefined : sharedIndexOf(operand, context, blocks, access)
    if (shared !== undefined) return walk(shared, negated, depth + 1)
    const compute = context.operationOf.get(operand.value)
    if (depth > 4 || compute?.kind !== 'compute' || compute.form !== 'binary') return undefined
    if (compute.operator === '*' && !negated && scale === undefined) {
      const [left, right] = compute.operands
      if (!left || !right) return undefined
      const counted = (side: IrOperand): boolean => cellReadThroughWidening(side, context) === context.counter
      const slope = counted(left) ? slopeOf(right) : counted(right) ? slopeOf(left) : undefined
      if (slope === undefined) return undefined
      steps.push(left.value, right.value)
      scale = slope
      return 1
    }
    if (compute.operator !== '+' && compute.operator !== '-') return undefined
    const [left, right] = compute.operands
    if (!left || !right) return undefined
    const counted = walk(left, negated, depth + 1)
    if (counted === undefined) return undefined
    const more = walk(right, compute.operator === '-' ? !negated : negated, depth + 1)
    return more === undefined ? undefined : counted + more
  }
  if (walk(key, false, 0) !== 1) return undefined
  return scale === undefined || scale === 1 ? { terms, steps } : { terms, scale, steps }
}

/** Two counters advanced together by one differ by their initial offset.
 * Requiring a zero primary seed and adjacent advances avoids synthesizing
 * arithmetic or assuming that a conditional/inner-loop advance ran. */
const parallelCounterBaseOf = (key: IrOperand, context: WindowContext, blocks: ReadonlySet<IrBlockId>): IrOperand | undefined => {
  const secondary = context.readsCell.get(key.value)
  if (secondary === undefined || secondary === context.counter) return undefined
  const primaryWrites = context.cellWrites.get(context.counter) ?? []
  const secondaryWrites = context.cellWrites.get(secondary) ?? []
  const primarySeeds = primaryWrites.filter((write) => !blocks.has(write.block))
  const secondarySeeds = secondaryWrites.filter((write) => !blocks.has(write.block))
  const primarySteps = primaryWrites.filter((write) => blocks.has(write.block))
  const secondarySteps = secondaryWrites.filter((write) => blocks.has(write.block))
  const isLiteral = (value: IrOperand, text: string): boolean => {
    const operation = context.operationOf.get(value.value)
    return operation?.kind === 'constant' && operation.literal === 'number' && operation.text === text
  }
  if (primarySeeds.length === 0 || !primarySeeds.every((seed) => isLiteral(seed.value, '0'))) return undefined
  if (secondarySeeds.length !== 1 || primarySteps.length !== 1 || secondarySteps.length !== 1) return undefined
  const seed = secondarySeeds[0]!
  const primary = primarySteps[0]!
  const other = secondarySteps[0]!
  if (primary.block !== other.block || !context.definedOutside(seed.value.value, blocks)) return undefined
  const unitStep = (value: IrOperand, cell: DeclarationId): boolean => {
    const step = stepOf(value, cell, context.operationOf, context.readsCell)
    return step === null || (step !== undefined && isLiteral(step, '1'))
  }
  if (!unitStep(primary.value, context.counter) || !unitStep(other.value, secondary)) return undefined
  const operations = context.body.blocks.get(primary.block)?.operations ?? []
  const first = operations.findIndex((operation) => operation.kind === 'binding-write' && operation.declaration === context.counter)
  const second = operations.findIndex((operation) => operation.kind === 'binding-write' && operation.declaration === secondary)
  if (first < 0 || second < 0) return undefined
  if (
    operations
      .slice(Math.min(first, second) + 1, Math.max(first, second))
      .some((operation) => operation.kind === 'get' || operation.kind === 'set')
  )
    return undefined
  return seed.value
}
