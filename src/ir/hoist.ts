import type { DeclarationId, IrValueId } from '../identity/ids.js'
import type { BindingPlacement } from '../projection/bindings.js'
import { controlFlowGraphOf, cyclicBlocksOf, dominatorTreeOf, loopsByHeaderOf, naturalLoopsOf, type DominatorTree } from './dominance.js'
import { borrowSafeOperationsOf } from './borrow-effects.js'
import { codeFreeGetOf } from './plain-field-read.js'
import type { GetOperation, IrBlockId, IrBody, IrNonTerminatorOperation, IrOperand, SetOperation } from './model.js'
import { operandsOfIrOperation, resultOfIrOperation } from './queries.js'
import { representationKey } from '../representation/model.js'

/**
 * Loop-invariant operations, and the block each one moves to.
 *
 * `c[i * N + j] += a[i][k] * b[k][j]` recomputes `a[i][k]`, `b[k]` and `i * N`
 * on every turn of the `j` loop, and no C++ compiler will move them out: an
 * element read goes through a handle, and a store through another handle may
 * alias it as far as the optimizer can prove, so the loads have to be repeated.
 * The compiler that DOES know they are invariant is this one -- the index
 * expressions name loop variables it can see are not written in the inner loop
 * -- and hoisting them is what lets clang see a straight-line inner loop it can
 * then vectorize.
 *
 * Two conditions make the move observationally neutral, and both are checked
 * rather than assumed:
 *
 *   - **The loop runs at least once.** Moving a load into the preheader runs
 *     it even when the body never would, and a load that would not have
 *     happened can fault. Only a loop whose counter starts at a known constant
 *     below a known constant bound is hoisted out of.
 *   - **The operation runs on every iteration.** Its block has to dominate
 *     every back edge, or the move turns a conditional load into an
 *     unconditional one -- the same fault, one level in. A load also has to
 *     dominate every block that leaves the loop past its test: an `if (stop)
 *     break` ahead of it runs on the first turn too. An immutable
 *     string's length or method read can fault on nothing and is exempt.
 *
 * Only operations that read: arithmetic, a cell whose loop writes nothing, and
 * an Array element load, or native immutable-string length/method reads. Never
 * a call, a store, a construction, or a property access that could reach an
 * accessor. Strings need no array-storage alias proof: their values are immutable.
 */
export interface HoistPlan {
  /** Operations to render at the head of a block, in dependency order. */
  readonly into: ReadonlyMap<IrBlockId, readonly IrNonTerminatorOperation[]>
  /** The results of every relocated operation, so its original block skips it. */
  readonly relocated: ReadonlySet<IrValueId>
}

export const emptyHoistPlan: HoistPlan = {
  into: new Map<IrBlockId, readonly IrNonTerminatorOperation[]>(),
  relocated: new Set<IrValueId>()
}

/** The operators whose C++ spelling reads nothing and traps on nothing. */
const pureOperators: ReadonlySet<string> = new Set([
  '+',
  '-',
  '*',
  '/',
  '<',
  '>',
  '<=',
  '>=',
  '===',
  '!==',
  '==',
  '!=',
  '&',
  '|',
  '^',
  '<<',
  '>>',
  '>>>',
  '~',
  '++',
  '--',
  // `%` traps on nothing: a narrowed one only ever reaches
  // `gea::integerRemainder` with a non-zero CONSTANT divisor (the integer
  // census admits no other), and an unnarrowed one is a double `fmod`.
  '%'
])

/** Receivers whose numeric-keyed element access reads or writes storage and runs no other code. */
const elementStorageKinds: ReadonlySet<string> = new Set(['array-object', 'typed-array'])

/** A conversion between two Number carriers, which differ only in width. */
const isNumberWidthConversion = (operation: IrNonTerminatorOperation): boolean =>
  operation.kind === 'convert' &&
  operation.source.representation.kind === 'scalar' &&
  operation.source.representation.domain === 'number' &&
  operation.result.representation.kind === 'scalar' &&
  operation.result.representation.domain === 'number'

/**
 * A value put into an optional of its own carrier: `hitBox = box` stores a
 * box into a `CollisionBox | null`. The payload is already the right carrier,
 * so the conversion only marks it present and reaches no user code.
 */
const isPresenceConversion = (operation: IrNonTerminatorOperation): boolean =>
  operation.kind === 'convert' &&
  operation.result.representation.kind === 'optional' &&
  representationKey(operation.result.representation.payload) === representationKey(operation.source.representation)

/**
 * The operation kinds that cannot change what an array answers.
 *
 * Deliberately a whitelist: a kind absent here blocks the move, so a kind
 * added to the IR later is fail-closed rather than silently admitted. `set`,
 * `convert` and every allocation are out on purpose -- a store writes array
 * storage, and a conversion of an unknown value can reach user code. A `phi`
 * only names which incoming value a merge holds. A `get` is out too: a getter
 * runs program code, so each read asks `codeFreeGet`.
 */
const storageNeutralKinds: ReadonlySet<string> = new Set([
  'constant',
  'compute',
  'binding-read',
  'binding-write',
  'parameter',
  'receiver',
  'phi'
])

/**
 * Whether anything in a set of blocks can change what an array answers: a
 * store, a call, an allocation -- any operation outside the whitelist below.
 *
 * A store into a record's data field and a pure `Math` call over Numbers run
 * none of the program's code and touch no array: a capsule mover clamps with
 * `Math.max(box.min.x, Math.min(box.max.x, p.x))` and pushes `position.x` out
 * of each box, and either one kept its box loop from checking `boxes` once.
 * `codeFreeStore` is the target's answer to which stores those are.
 *
 * `codeFreeGet` says which property reads run none of the program's code
 * (`codeFreeGetOf`). A getter is a read too, and it can push onto the array
 * the loop walks: trusting every read hoisted a loop's `boxes.length` past a
 * getter that grew `boxes`, so the loop stopped at the length it began with,
 * and a push that moved the storage left its window reading freed cells.
 */
export const arrayStorageMutationOf = (
  body: IrBody,
  codeFreeStore: (operation: SetOperation) => boolean,
  codeFreeGet: (operation: GetOperation) => boolean
): ((blocks: ReadonlySet<IrBlockId>) => boolean) => {
  let neutralCalls: ReadonlySet<IrNonTerminatorOperation> | null = null
  const touchesNoArray = (operation: IrNonTerminatorOperation): boolean => {
    if (operation.kind === 'get') return codeFreeGet(operation)
    if (storageNeutralKinds.has(operation.kind) || isNumberWidthConversion(operation) || isPresenceConversion(operation)) return true
    if (operation.kind === 'set') return codeFreeStore(operation)
    if (operation.kind !== 'call') return false
    neutralCalls ??= borrowSafeOperationsOf(body)
    return neutralCalls.has(operation)
  }
  return (blocks) => {
    for (const blockId of blocks) {
      const block = body.blocks.get(blockId)
      if (!block) continue
      for (const operation of block.operations) if (!touchesNoArray(operation)) return true
    }
    return false
  }
}

/**
 * Whether a cell lives in this body's own frame and no closure shares it, so
 * only this body's writes change it. A module cell does not, nor does a cell
 * an enclosing function owns, nor a boxed one: a function the loop calls, or
 * an accessor it reaches, can write each of those.
 */
export const frameCellOf =
  (placements: ReadonlyMap<DeclarationId, BindingPlacement>, body: IrBody): ((declaration: DeclarationId) => boolean) =>
  (declaration) => {
    const placement = placements.get(declaration)
    return (
      placement?.storage.kind === 'local' &&
      placement.storage.owner === body.sourceOwner &&
      body.facts !== undefined &&
      !body.facts.boxed.has(declaration)
    )
  }

/**
 * @param programConstants cells written exactly once program-wide, with that
 *   integer literal (`ir/integers.ts`'s `programCellConstantsOf`). A module
 *   `const` is written by the module body, so every OTHER body that reads it
 *   sees no write of its own -- and without this, the read could never leave
 *   a loop: `for (c = 1; c < LAST - 1; c++)` recomputed its bound every turn,
 *   in software doubles on a core with no double FPU, and `dense-loops.ts`
 *   refused the window because its bound was defined inside the loop.
 * @param frameCell `frameCellOf`: which cells only this body writes.
 */
export const loopInvariantHoistsOf = (
  body: IrBody,
  programConstants: ReadonlyMap<DeclarationId, number> = new Map<DeclarationId, number>(),
  copiedCapture: (declaration: DeclarationId) => boolean = () => false,
  settledCapture: (declaration: DeclarationId) => boolean = () => false,
  codeFreeStore: (operation: SetOperation) => boolean = () => false,
  codeFreeGet: (operation: GetOperation) => boolean = codeFreeGetOf(
    body,
    () => false,
    () => false
  ),
  frameCell: (declaration: DeclarationId) => boolean = () => false
): HoistPlan => {
  // A try region renders as one `try { } catch { }` chunk assembled from
  // several blocks at once, so a relocation into or out of one has no single
  // place to land. Bodies with a region are left alone entirely.
  if (body.tryRegions.length > 0 || (body.iteratorCloseRegions?.length ?? 0) > 0) return emptyHoistPlan

  const graph = controlFlowGraphOf(body)
  const dominance = dominatorTreeOf(body)
  const loops = loopsByHeaderOf(graph, dominance)
  if (loops.length === 0) return emptyHoistPlan

  const constants = new Map<IrValueId, number>()
  const constantTexts = new Map<IrValueId, string>()
  const cellWrites = new Map<DeclarationId, { readonly value: IrOperand; readonly block: IrBlockId }[]>()
  const readsCell = new Map<IrValueId, DeclarationId>()
  const location = new Map<IrValueId, IrBlockId>()
  const operationOf = new Map<IrValueId, IrNonTerminatorOperation>()
  const conditionOf = new Map<IrBlockId, IrValueId>()

  for (const blockId of body.blockOrder) {
    const block = body.blocks.get(blockId)
    if (!block) continue
    if (block.terminator.kind === 'branch') conditionOf.set(blockId, block.terminator.condition.value)
    for (const operation of block.operations) {
      const result = 'result' in operation ? operation.result : null
      if (result) {
        location.set(result.id, blockId)
        operationOf.set(result.id, operation)
      }
      if (operation.kind === 'constant') constantTexts.set(operation.result.id, operation.text)
      if (operation.kind === 'constant' && operation.literal === 'number') {
        const value = Number(operation.text)
        if (Number.isFinite(value)) constants.set(operation.result.id, value)
      }
      if (operation.kind === 'binding-read') readsCell.set(operation.result.id, operation.declaration)
      if (operation.kind === 'binding-write') {
        const written = cellWrites.get(operation.declaration) ?? []
        written.push({ value: operation.value, block: blockId })
        cellWrites.set(operation.declaration, written)
      }
    }
  }

  // Local closure allocation can expose bindings to writes in another body.
  // IR allocation operands alone do not carry the emitter's complete capture
  // layout. Until that proof is published here, keep local reads in place in
  // bodies that create closures/constructors; SSA parameters remain eligible.
  const mayCaptureLocals = [...operationOf.values()].some(
    (operation) => operation.kind === 'allocate-callable' || operation.kind === 'allocate-constructor'
  )

  /** A cell this body never writes and the whole program writes once: it holds the same value at every read here. */
  const isProgramConstant = (cell: DeclarationId): boolean => programConstants.has(cell) && !cellWrites.has(cell)

  /**
   * A cell the whole program writes once, with a constant, in a block of this
   * body that runs before the loop is entered: every read in the loop sees
   * that constant, whatever the loop calls. A module body's
   * `const W = 16` is one, read by the loops that same body runs.
   */
  const settledBefore = (cell: DeclarationId, preheader: IrBlockId): boolean =>
    programConstants.has(cell) && (cellWrites.get(cell) ?? []).some((write) => dominance.dominates(write.block, preheader))

  /**
   * Whether a `continue` gave this loop's header more than one back edge.
   * Main hoisted nothing out of such a loop. A one-latch loop keeps main's
   * rules; a loop with several latches, and an enclosing loop moving what one
   * of those moved, takes the strict ones (`strict` below).
   */
  const hasSeveralLatches = (header: IrBlockId, blocks: ReadonlySet<IrBlockId>): boolean =>
    (graph.predecessors.get(header) ?? []).filter((latch) => blocks.has(latch)).length > 1

  /** The number this value always holds, through at most one single-assignment cell. */
  const knownNumber = (value: IrValueId): number | null => {
    const literal = constants.get(value)
    if (literal !== undefined) return literal
    const cell = readsCell.get(value)
    if (cell === undefined) return null
    const written = cellWrites.get(cell) ?? []
    if (written.length === 0) return programConstants.get(cell) ?? null
    const only = written.length === 1 ? written[0] : undefined
    return only ? (constants.get(only.value.value) ?? null) : null
  }

  const passes = (operator: string, start: number, bound: number): boolean => {
    if (operator === '<') return start < bound
    if (operator === '<=') return start <= bound
    if (operator === '>') return start > bound
    return start >= bound
  }

  /**
   * Whether this loop's first test is known to pass.
   *
   * The counter's seed and the bound both have to be constants, and the seed
   * has to satisfy the test. Anything less is a loop that might run zero times,
   * and its preheader is not a place a load may be moved to. A passing test
   * has to stay in the loop: in `do { if (i < 2) break; ... } while (...)` the
   * header's test is the `break`, and passing it leaves.
   *
   * The `strict` proof takes the values the first test reads (`firstRead`,
   * `firstBound`). The other one is main's: every write to the counter outside
   * the loop is a seed that has to pass, and the bound is a cell's one
   * constant write anywhere in the body.
   */
  const entersAtLeastOnce = (header: IrBlockId, blocks: ReadonlySet<IrBlockId>, strict: boolean): boolean => {
    const terminator = body.blocks.get(header)?.terminator
    if (terminator?.kind !== 'branch' || !blocks.has(terminator.whenTrue) || blocks.has(terminator.whenFalse)) return false
    const condition = conditionOf.get(header)
    if (condition === undefined) return false
    const test = operationOf.get(condition)
    if (test?.kind !== 'compute' || test.form !== 'binary') return false
    const ascending = test.operator === '<' || test.operator === '<='
    const descending = test.operator === '>' || test.operator === '>='
    if (!ascending && !descending) return false
    const [left, right] = test.operands
    if (!left || !right) return false
    if (strict) {
      const bound = firstBound(right.value, header, blocks)
      if (bound === null) return false
      const start = firstRead(left.value, header, blocks)
      return start !== null && passes(test.operator, start, bound)
    }
    const bound = knownNumber(right.value)
    if (bound === null) return false
    const counter = readsCell.get(left.value)
    if (counter === undefined) return false
    const seeds = (cellWrites.get(counter) ?? []).filter((write) => !blocks.has(write.block))
    if (seeds.length === 0) return false
    return seeds.every((seed) => {
      const start = constants.get(seed.value.value)
      return start !== undefined && passes(test.operator, start, bound)
    })
  }

  /**
   * The bound the first test of a loop with several latches compares against:
   * a literal, a cell the whole program writes once and that is settled before
   * the loop, or a cell read the way the counter is. A cell this
   * body writes once is not enough: the write can run after the first test,
   * in the loop or after an inner loop, and a call between the write and the
   * loop can write a module cell again.
   *
   * A program constant this body never writes may not be written yet: a
   * `var` read before its initializer runs, or an inner function called
   * above its outer function's `var`.
   */
  const firstBound = (value: IrValueId, header: IrBlockId, blocks: ReadonlySet<IrBlockId>): number | null => {
    const literal = constants.get(value)
    if (literal !== undefined) return literal
    const cell = readsCell.get(value)
    if (cell === undefined) return null
    const preheader = preheaderOf(header, blocks)
    if (preheader !== null && settledBefore(cell, preheader)) return programConstants.get(cell) ?? null
    return firstRead(value, header, blocks)
  }

  /**
   * The constant a header's cell read sees on the loop's first test, or
   * `null` when that is not known.
   *
   * It is the last write ahead of the read: one in the header, as in
   * `while ((i = 5, i < 2))`, or else the preheader's last write. A call that
   * can write the cell, between that write and the read, changes it. The
   * value an inner loop left behind also reaches its next entry, so an older
   * write further up proves nothing.
   */
  const firstRead = (value: IrValueId, header: IrBlockId, blocks: ReadonlySet<IrBlockId>): number | null => {
    const cell = readsCell.get(value)
    if (cell === undefined) return null
    const headerOperations = body.blocks.get(header)?.operations ?? []
    const readAt = headerOperations.findIndex((operation) => operation.kind === 'binding-read' && operation.result.id === value)
    if (readAt === -1) return null
    const inHeader = heldAfter(headerOperations, readAt, cell)
    if (inHeader !== undefined) return inHeader
    const preheader = preheaderOf(header, blocks)
    const entryOperations = preheader === null ? [] : (body.blocks.get(preheader)?.operations ?? [])
    return heldAfter(entryOperations, entryOperations.length, cell) ?? null
  }

  /**
   * What a cell holds once the operations before `end` have run: the constant
   * the last write stored, `undefined` when none of them writes it, and `null`
   * when that write stores no constant or a later operation can run code that
   * writes the cell.
   */
  const heldAfter = (operations: readonly IrNonTerminatorOperation[], end: number, cell: DeclarationId): number | null | undefined => {
    for (let at = end - 1; at >= 0; at -= 1) {
      const operation = operations[at]
      if (operation === undefined) return null
      if (operation.kind === 'binding-write' && operation.declaration === cell) return constants.get(operation.value.value) ?? null
      if (!runsNoOtherCodeAt(operation)) return null
    }
    return undefined
  }

  /** The single entry into this loop from outside it. */
  const preheaderOf = (header: IrBlockId, blocks: ReadonlySet<IrBlockId>): IrBlockId | null => {
    const outside = (graph.predecessors.get(header) ?? []).filter((predecessor) => !blocks.has(predecessor))
    return outside.length === 1 ? (outside[0] ?? null) : null
  }

  const dominatesEveryLatch = (blockId: IrBlockId, header: IrBlockId, blocks: ReadonlySet<IrBlockId>, tree: DominatorTree): boolean =>
    (graph.predecessors.get(header) ?? []).every((latch) => !blocks.has(latch) || tree.dominates(blockId, latch))

  /**
   * The blocks past the header that can leave the loop: a `break`, a `return`
   * or a `throw`, or a later half of the test. The entry proof covers only the
   * header's test, so a load that one of these can skip on the first turn
   * would run in the preheader when the source never runs it.
   */
  const exitingBlocksOf = (header: IrBlockId, blocks: ReadonlySet<IrBlockId>): readonly IrBlockId[] =>
    [...blocks].filter((blockId) => blockId !== header && (graph.successors.get(blockId) ?? []).some((next) => !blocks.has(next)))

  /**
   * Whether running this operation where it never would have run can fault.
   *
   * Only an element LOAD can: its index is a value the loop computed, and off
   * the end of the storage is a read of memory the array does not own. A
   * `length` read, a cell read and arithmetic all answer from something that
   * already exists, so running one an extra time costs a few instructions and
   * changes nothing -- which is what lets them leave a loop whose trip count is
   * a parameter nobody can bound. Those loops are most of them: `for (let i =
   * 0; i < iterations; i++)` is the shape of every fixture's outer loop, and
   * requiring the entry proof for a `ring.length` read left it inside.
   */
  const immutableStringRead = (operation: IrNonTerminatorOperation): boolean =>
    operation.kind === 'get' &&
    operation.receiver.representation.kind === 'string' &&
    ['length', 'charCodeAt'].includes(constantTexts.get(operation.key.value) ?? '')

  // What an immutable string read names: only these leave a branch with it.
  const stringReadOperands = new Set<IrValueId>()
  for (const block of body.blocks.values())
    for (const operation of block.operations)
      if (operation.kind === 'get' && immutableStringRead(operation)) {
        stringReadOperands.add(operation.receiver.value)
        stringReadOperands.add(operation.key.value)
      }

  const mayFault = (operation: IrNonTerminatorOperation): boolean =>
    operation.kind === 'get' && !immutableStringRead(operation) && constantTexts.get(operation.key.value) !== 'length'

  /**
   * Whether anything inside this loop can change what an array answers.
   *
   * A `get` on an `array-object` is invariant only while its STORAGE is, and the
   * operand check below proves something strictly weaker: that the HANDLE is
   * defined outside the loop. `wanted.length` in
   *
   *     while (wanted.length > 0) { ...; wanted.splice(best, 1) }
   *
   * passes the operand check -- it is the same array every turn -- and hoisting
   * it froze the loop's own condition at the value it had before the loop began.
   * Measured on a grid-routing UI program: the `while`'s test AND the inner
   * `for (j = 1; j < wanted.length; j++)` bound were both computed once in the
   * preheader, and the program aborted on its first frame reading `grid[11]` of an
   * eleven-element array.
   *
   * So the storage has to be proved unmodified, and what proves it here is a
   * body that writes no array at all: `push`/`splice`/`pop` are CALLS, and a
   * call may reach any array the program can name -- including one this loop
   * never spells, which is why the check is not narrowed to the receiver. The
   * cost is that a loop which stores into one array no longer hoists a load out
   * of another; regaining that needs an alias proof (distinct allocation sites),
   * not a weaker invariance test.
   */
  const mutatesArrayStorage = arrayStorageMutationOf(body, codeFreeStore, codeFreeGet)

  /** Whether this one operation cannot hand control to other code: see `runsNoOtherCode`. */
  const runsNoOtherCodeAt = (operation: IrNonTerminatorOperation): boolean => {
    if (operation.kind === 'constant' || operation.kind === 'phi') return true
    if (operation.kind === 'binding-read' || operation.kind === 'binding-write' || operation.kind === 'parameter') return true
    if (operation.kind === 'compute' && pureOperators.has(operation.operator))
      return operation.operands.every((operand) => operand.representation.kind === 'scalar')
    if (isNumberWidthConversion(operation)) return true
    if ((operation.kind === 'get' || operation.kind === 'set') && elementStorageKinds.has(operation.receiver.representation.kind))
      return operation.key.representation.kind === 'scalar' && operation.key.representation.domain === 'number'
    return false
  }

  /**
   * Whether every operation in these blocks is one that cannot hand control to
   * other code: no call or construction, no property access that could reach
   * an accessor, no conversion that could reach `valueOf`. Element access to an
   * array or a typed array, arithmetic and local cells only.
   */
  const runsNoOtherCode = (blocks: ReadonlySet<IrBlockId>): boolean => {
    for (const blockId of blocks) {
      const block = body.blocks.get(blockId)
      if (!block) return false
      for (const operation of block.operations) if (!runsNoOtherCodeAt(operation)) return false
    }
    return true
  }

  /** Answered once per loop: the walk is over every operation the loop owns. */
  const arrayStorageMutated = new Map<IrBlockId, boolean>()

  const storageMutatedBy = (loop: { readonly header: IrBlockId; readonly blocks: ReadonlySet<IrBlockId> }): boolean => {
    const mutated = arrayStorageMutated.get(loop.header) ?? mutatesArrayStorage(loop.blocks)
    arrayStorageMutated.set(loop.header, mutated)
    return mutated
  }

  /**
   * The field keys a loop stores through, or `null` when it may store any:
   * a computed key, a call that is not a pure native one, a read that can run
   * a getter. An element store into an Array or a typed view writes no field.
   */
  const storedKeys = new WeakMap<ReadonlySet<IrBlockId>, ReadonlySet<string> | null>()
  let neutralCalls: ReadonlySet<IrNonTerminatorOperation> | null = null
  const fieldKeysStoredBy = (blocks: ReadonlySet<IrBlockId>): ReadonlySet<string> | null => {
    if (storedKeys.has(blocks)) return storedKeys.get(blocks) ?? null
    const keys = new Set<string>()
    const scan = (): ReadonlySet<string> | null => {
      for (const blockId of blocks)
        for (const operation of body.blocks.get(blockId)?.operations ?? []) {
          if (storageNeutralKinds.has(operation.kind) || isNumberWidthConversion(operation) || isPresenceConversion(operation)) continue
          if (operation.kind === 'get') {
            if (codeFreeGet(operation)) continue
            return null
          }
          if (operation.kind === 'set') {
            const receiver = operation.receiver.representation.kind
            if (receiver === 'typed-array' || receiver === 'array-object') continue
            const text = constantTexts.get(operation.key.value)
            if (text === undefined) return null
            keys.add(text)
            continue
          }
          if (operation.kind === 'call') {
            neutralCalls ??= borrowSafeOperationsOf(body)
            if (neutralCalls.has(operation)) continue
          }
          return null
        }
      return keys
    }
    const found = scan()
    storedKeys.set(blocks, found)
    return found
  }

  /**
   * A data field read the loop cannot change: no getter answers it
   * (`codeFreeGet`) and nothing in the loop stores that key. A quad writer
   * reads its corner arrays off `this` on every turn, and each read stood
   * between the typed view and a window over it. A field is not array storage,
   * so a loop that writes arrays may still move it.
   */
  const settledFieldRead = (operation: IrNonTerminatorOperation, blocks: ReadonlySet<IrBlockId>): boolean => {
    if (operation.kind !== 'get') return false
    const receiver = operation.receiver.representation.kind
    if (receiver !== 'class-ref' && receiver !== 'record' && receiver !== 'native-record-ref') return false
    const key = constantTexts.get(operation.key.value)
    if (key === undefined || !codeFreeGet(operation)) return false
    const stored = fieldKeysStoredBy(blocks)
    return stored !== null && !stored.has(key)
  }

  const relocated = new Set<IrValueId>()
  const into = new Map<IrBlockId, IrNonTerminatorOperation[]>()

  const quietLoops = new Map<ReadonlySet<IrBlockId>, boolean>()
  const runsNoOtherCodeOnce = (blocks: ReadonlySet<IrBlockId>): boolean => {
    const known = quietLoops.get(blocks)
    if (known !== undefined) return known
    const quiet = runsNoOtherCode(blocks)
    quietLoops.set(blocks, quiet)
    return quiet
  }

  /** Whether this operation reads only, and reads only things that cannot move. */
  const isPureRead = (operation: IrNonTerminatorOperation, blocks: ReadonlySet<IrBlockId>, strict: boolean): boolean => {
    if (operation.kind === 'constant') return true
    // The body's receiver names one object for the whole call.
    if (operation.kind === 'receiver') return true
    if (operation.kind === 'compute') {
      if (!pureOperators.has(operation.operator)) return false
      // Only a non-zero constant divisor: a narrowed `%` becomes an integer
      // division, and moving one whose divisor could be zero would move a trap.
      return true
    }
    if (operation.kind === 'binding-read') {
      // The one write may run while the loop runs: in a call, or across an
      // `await` or `yield`. Only main's rules take it on trust.
      if (isProgramConstant(operation.declaration)) return !strict || runsNoOtherCodeOnce(blocks)
      // A closure that captured the cell writes it only when it runs, and a
      // loop that runs no other code runs none. Refusing regardless kept every
      // bound in a module body that declares any function re-read from its
      // global each turn, and with the bound unnamed at the preheader
      // `dense-loops.ts` refused every window.
      if (mayCaptureLocals && !runsNoOtherCodeOnce(blocks)) return false
      // Invariant only while the loop writes the cell nowhere.
      return (cellWrites.get(operation.declaration) ?? []).every((write) => !blocks.has(write.block))
    }
    // A Number carried at another width -- an `int` read as a plain Number --
    // is arithmetic, not a conversion that can reach user code. Left in the
    // loop, it kept every loop bounded by an `int` (`for (j = 0; j < n; j++)`
    // with `n: int`) from naming its bound in the preheader, so
    // `dense-loops.ts` refused the window and each element read paid its
    // bounds and view checks on every turn.
    if (operation.kind === 'convert') return isNumberWidthConversion(operation)
    if (operation.kind === 'get') {
      // Array elements and immutable string builtins: a record or class receiver can
      // reach an accessor, which is a call, and a call is not something this
      // may run an extra time or in a different order.
      return (
        operation.receiver.representation.kind === 'array-object' || immutableStringRead(operation) || settledFieldRead(operation, blocks)
      )
    }
    return false
  }

  const operandsOf = (operation: IrNonTerminatorOperation): readonly IrOperand[] => {
    if (operation.kind === 'compute') return operation.operands
    if (operation.kind === 'convert') return [operation.source]
    if (operation.kind === 'get') return [operation.receiver, operation.key]
    return []
  }

  // Where each operation started, and the ones a loop with several latches
  // moved. Such a loop takes an operation from blocks main never moved out of,
  // under its own stricter rules; an enclosing one-latch loop that moves it on
  // past a call has to meet those rules too.
  const origin = new Map(location)
  const leftSeveralLatches = new Set<IrValueId>()

  for (let moving = true; moving;) {
    moving = false
    for (const loop of loops) {
      const preheader = preheaderOf(loop.header, loop.blocks)
      if (preheader === null) continue
      const severalLatches = hasSeveralLatches(loop.header, loop.blocks)
      const proved = new Map<boolean, { readonly entered: boolean; readonly exiting: readonly IrBlockId[] }>()
      const proofOf = (strict: boolean): { readonly entered: boolean; readonly exiting: readonly IrBlockId[] } => {
        const known = proved.get(strict)
        if (known !== undefined) return known
        const entered = entersAtLeastOnce(loop.header, loop.blocks, strict)
        const found = { entered, exiting: entered ? exitingBlocksOf(loop.header, loop.blocks) : [] }
        proved.set(strict, found)
        return found
      }

      /** Whether `operation`, rendered in `blockId`, may move to the preheader under one rule set. */
      const movable = (operation: IrNonTerminatorOperation, result: IrValueId, blockId: IrBlockId, strict: boolean): boolean => {
        const everyTurn = dominatesEveryLatch(blockId, loop.header, loop.blocks, dominance)
        // An immutable string's length or method read faults on nothing, so
        // running it on a turn that would have skipped it changes nothing.
        // Left under its branch (`i < text.length ? text.charCodeAt(i) : 0`)
        // every character re-measured the whole string natively. Its operands
        // go with it: a constant, and a cell read the checks below prove
        // assigned before the loop and unwritten in it. Any other such read
        // stays, so code that names no string keeps its shape.
        if (!everyTurn && !immutableStringRead(operation) && !stringReadOperands.has(result)) return false
        if (!isPureRead(operation, loop.blocks, strict)) return false
        if (mayFault(operation)) {
          // A load that can fault moves only when the first turn is sure to
          // reach it: the test passes, and no `break` or `return` can leave
          // before it.
          const { entered, exiting } = proofOf(strict)
          if (!entered || !everyTurn || !exiting.every((exit) => dominance.dominates(blockId, exit))) return false
        }
        // An element load and a `length` read both answer from storage this
        // loop may rewrite. `isPureRead` proved the handle invariant; this
        // proves the bytes behind it are too.
        if (
          operation.kind === 'get' &&
          !immutableStringRead(operation) &&
          !settledFieldRead(operation, loop.blocks) &&
          storageMutatedBy(loop)
        )
          return false
        // A cell read moved ahead of the loop has to name a cell something
        // already assigned; a write that only happens AFTER the loop leaves
        // the variable uninitialized at the new position.
        // A cell this body never writes -- a closure's capture, a module
        // binding -- was assigned before the body began; what could change
        // it is other code running while the loop does. A loop that runs
        // none reads the same value on every turn as at its preheader's end,
        // and a capture this body holds its own copy of reads the same value
        // whatever the loop calls: a row loop calling a helper otherwise re-read
        // its captured bound on every turn. A settled box holds one value
        // from its one write on, but that write can run inside the loop, in
        // code the loop calls, after the preheader read: only a loop that
        // changes no storage reads it early.
        if (operation.kind === 'binding-read' && !isProgramConstant(operation.declaration)) {
          const written = cellWrites.get(operation.declaration) ?? []
          const assigned =
            written.length === 0
              ? copiedCapture(operation.declaration) ||
                runsNoOtherCode(loop.blocks) ||
                (settledCapture(operation.declaration) && !storageMutatedBy(loop))
              : written.some((write) => dominance.dominates(write.block, preheader))
          if (!assigned) return false
          // `isPureRead` saw no write in the loop's own blocks, but a call
          // in the loop can still write a cell another body can name.
          if (
            written.length > 0 &&
            strict &&
            !frameCell(operation.declaration) &&
            !settledBefore(operation.declaration, preheader) &&
            !runsNoOtherCodeOnce(loop.blocks)
          )
            return false
        }
        return operandsOf(operation).every((operand) => {
          const where = location.get(operand.value)
          return where === undefined || !loop.blocks.has(where)
        })
      }

      for (const blockId of body.blockOrder) {
        if (!loop.blocks.has(blockId)) continue
        const block = body.blocks.get(blockId)
        if (!block) continue
        // Everything that renders here NOW: what the block owns, plus whatever
        // an inner loop already moved in. The second half is what lets an
        // operation invariant in two nested loops travel all the way out --
        // it lands in the inner preheader on one round and leaves it on the
        // next.
        for (const operation of [...(into.get(blockId) ?? []), ...block.operations]) {
          const result = 'result' in operation ? operation.result : null
          if (!result) continue
          if (location.get(result.id) !== blockId) continue
          // One that a loop with several latches moved here goes on under
          // main's rules only if main could have moved it from where it
          // started (`nestCascade` in the PR: the inner loop's preheader is
          // past the outer loop's call, its body was not).
          const started = origin.get(result.id) ?? blockId
          const moves = severalLatches
            ? movable(operation, result.id, blockId, true)
            : leftSeveralLatches.has(result.id)
              ? movable(operation, result.id, started, false) || movable(operation, result.id, blockId, true)
              : movable(operation, result.id, blockId, false)
          if (!moves) continue
          if (severalLatches) leftSeveralLatches.add(result.id)
          relocated.add(result.id)
          const previous = into.get(blockId)
          if (previous)
            into.set(
              blockId,
              previous.filter((held) => held !== operation)
            )
          location.set(result.id, preheader)
          const landing = into.get(preheader) ?? []
          landing.push(operation)
          into.set(preheader, landing)
          moving = true
        }
      }
    }
  }

  return { into, relocated }
}

/**
 * The values a loop cannot change: what clang's licm would lift, stated here.
 *
 * A value defined where no loop re-enters is invariant by position. Inside a
 * loop it still is when nothing the loop does can move it: a constant, a formal,
 * a read of a cell no cyclic block writes, or arithmetic over those. Everything
 * else -- a merge, a call, a load through a receiver -- is not, and is refused
 * rather than guessed at, because the caller's transform is only free for a
 * value that is genuinely computed once.
 *
 * This distinction is the whole difference between restating a loop's BOUND and
 * restating the quantity it is compared against: `x * x + y * y <= 4` in
 * an escape-time loop reads two cells the loop writes every iteration, and
 * turning its left side into an integer bound cost such a loop 13% before this
 * existed.
 */
export const loopInvariantValuesOf = (body: IrBody): ReadonlySet<IrValueId> => {
  const cyclic = cyclicBlocksOf(body)
  const invariant = new Set<IrValueId>()
  const pending: IrNonTerminatorOperation[] = []
  const writtenInLoop = new Set<DeclarationId>()
  for (const id of body.blockOrder) {
    const block = body.blocks.get(id)
    if (block === undefined) continue
    for (const operation of block.operations) {
      if (operation.kind === 'binding-write' && cyclic.has(id)) writtenInLoop.add(operation.declaration)
      const result = resultOfIrOperation(operation)
      if (result === null) continue
      if (!cyclic.has(id)) invariant.add(result.id)
      else pending.push(operation)
    }
  }
  let growing = true
  while (growing) {
    growing = false
    for (const operation of pending) {
      const result = resultOfIrOperation(operation)
      if (result === null || invariant.has(result.id)) continue
      const stable =
        operation.kind === 'constant' ||
        operation.kind === 'parameter' ||
        (operation.kind === 'binding-read' && !writtenInLoop.has(operation.declaration)) ||
        (operation.kind === 'compute' && operandsOfIrOperation(operation).every((operand) => invariant.has(operand.value))) ||
        (isNumberWidthConversion(operation) && operation.kind === 'convert' && invariant.has(operation.source.value))
      if (!stable) continue
      invariant.add(result.id)
      growing = true
    }
  }
  return invariant
}

/**
 * The `%` results whose divisor changes on every turn of the innermost loop
 * around them: a cell that loop writes, or a merge at its header.
 *
 * `gea::preparedDivisor` pays a 64-bit division to build a reciprocal that
 * later remainders reuse for a multiply -- a win for `i % ring.length`, whose
 * divisor holds still while the dividend runs, and a loss for trial division,
 * `n % d` with `d` the loop's own counter: a rebuild on every turn is a
 * division AND the multiply, where the plain remainder is the division alone.
 * Measured on a trial-division loop: 890 ms with the memo, against 490 ms for
 * the same loop in Rust.
 */
export const churningRemaindersOf = (body: IrBody, remainders: ReadonlySet<IrValueId>): ReadonlySet<IrValueId> => {
  const churning = new Set<IrValueId>()
  if (remainders.size === 0) return churning
  const graph = controlFlowGraphOf(body)
  const loops = naturalLoopsOf(graph, dominatorTreeOf(body))
  if (loops.length === 0) return churning
  const definitions = new Map<IrValueId, { readonly operation: IrNonTerminatorOperation; readonly block: IrBlockId }>()
  const writes = new Map<DeclarationId, IrBlockId[]>()
  for (const [block, contents] of body.blocks) {
    for (const operation of contents.operations) {
      const result = resultOfIrOperation(operation)
      if (result !== null) definitions.set(result.id, { operation, block })
      if (operation.kind === 'binding-write') writes.set(operation.declaration, [...(writes.get(operation.declaration) ?? []), block])
    }
  }
  for (const [block, contents] of body.blocks) {
    // Innermost first (`naturalLoopsOf`), so the first loop holding the block is the tightest.
    const loop = loops.find((candidate) => candidate.blocks.has(block))
    if (loop === undefined) continue
    for (const operation of contents.operations) {
      if (operation.kind !== 'compute' || operation.operator !== '%' || !remainders.has(operation.result.id)) continue
      const divisor = operation.operands[1]
      const definition = divisor === undefined ? undefined : definitions.get(divisor.value)
      if (definition === undefined || !loop.blocks.has(definition.block)) continue
      const moves =
        definition.operation.kind === 'phi' ||
        (definition.operation.kind === 'binding-read' &&
          (writes.get(definition.operation.declaration) ?? []).some((written) => loop.blocks.has(written)))
      if (moves) churning.add(operation.result.id)
    }
  }
  return churning
}
