import { borrowSafeOperationsOf } from './borrow-effects.js'
import type { GetOperation, IrNonTerminatorOperation, SetOperation } from './model.js'
import type { DeclarationId, IrValueId } from '../identity/ids.js'
import { representationKey } from '../representation/model.js'
import { controlFlowGraphOf, dominatorTreeOf, loopsByHeaderOf } from './dominance.js'
import { allOperationsOf, type IrBlockId, type IrBody } from './model.js'
import { operandsOfIrOperation, resultOfIrOperation } from './queries.js'

/**
 * Cells that may hold the address of the dense window cell they are written
 * from, instead of a counted copy of the element.
 *
 * `const box = boxes[i]` in a loop over a dense window stores the element into
 * `box`'s cell, and for a counted element that store is a retain and a release
 * on every turn: a collision world's raycast and groundHeight paid one per box,
 * the largest piece of a game's enemy update. The window's cell already holds
 * the element, and keeps holding it for as long as nothing changes the array.
 *
 * So the cell may name the array's cell when:
 *
 *   - the body writes it exactly once, with a window read (`windowReads`, the
 *     reads the target renders as the cell itself) that has no other use;
 *   - the innermost loop around that write changes no array storage
 *     (`mutatesArrayStorage`, `ir/hoist.ts`'s authority): no element store
 *     can replace the element and release it, and no push or call can move the
 *     storage the address points into;
 *   - every read of the cell is inside that loop and comes after the write,
 *     dominating it and earlier in `blockOrder` as `stableFieldCellsOf` asks.
 *     Both in one loop, a read always sees this turn's write: a turn that
 *     reaches the read without passing the write would give a path from entry
 *     that skips it, and the write would not dominate. A read after the loop
 *     could see storage a later push moved;
 *   - nothing else names the cell (`admits`: a closure or another frame reads
 *     it with code this body does not render), and each read wants the
 *     written carrier.
 *
 * A body with exception or iterator-close regions keeps its cells: the
 * dominator tree does not carry those edges. A suspending body keeps them too:
 * other code runs while it is suspended.
 */
export const borrowedWindowCellsOf = (
  body: IrBody,
  windowReads: ReadonlySet<IrValueId>,
  mutatesArrayStorage: (blocks: ReadonlySet<IrBlockId>) => boolean,
  admits: (declaration: DeclarationId) => boolean
): ReadonlySet<DeclarationId> => {
  if (windowReads.size === 0 || body.tryRegions.length > 0 || (body.iteratorCloseRegions?.length ?? 0) > 0) return new Set()
  type Site = { readonly block: IrBlockId; readonly index: number }
  const writes = new Map<DeclarationId, (Site & { readonly value: IrValueId; readonly key: string })[]>()
  const reads = new Map<DeclarationId, (Site & { readonly key: string })[]>()
  const refused = new Set<DeclarationId>()
  const uses = new Map<IrValueId, number>()
  const definedIn = new Map<IrValueId, IrBlockId>()
  for (const [block, contents] of body.blocks) {
    for (const [index, operation] of allOperationsOf(contents).entries()) {
      if (operation.kind === 'await' || operation.kind === 'yield') return new Set()
      for (const operand of operandsOfIrOperation(operation)) uses.set(operand.value, (uses.get(operand.value) ?? 0) + 1)
      const result = resultOfIrOperation(operation)
      if (result !== null) definedIn.set(result.id, block)
      if (operation.kind === 'binding-write') {
        const sites = writes.get(operation.declaration) ?? []
        sites.push({ block, index, value: operation.value.value, key: representationKey(operation.value.representation) })
        writes.set(operation.declaration, sites)
      } else if (operation.kind === 'binding-read') {
        const sites = reads.get(operation.declaration) ?? []
        sites.push({ block, index, key: representationKey(operation.result.representation) })
        reads.set(operation.declaration, sites)
      } else if ('declaration' in operation && typeof operation.declaration === 'string') {
        refused.add(operation.declaration as DeclarationId)
      }
    }
  }
  const dominance = dominatorTreeOf(body)
  const loops = loopsByHeaderOf(controlFlowGraphOf(body), dominance)
  const innermostLoopOf = (block: IrBlockId): ReadonlySet<IrBlockId> | null => {
    let found: ReadonlySet<IrBlockId> | null = null
    for (const { blocks } of loops) if (blocks.has(block) && (found === null || blocks.size < found.size)) found = blocks
    return found
  }
  const neutral = new Map<ReadonlySet<IrBlockId>, boolean>()
  const order = new Map(body.blockOrder.map((block, position) => [block, position]))
  const cells = new Set<DeclarationId>()
  for (const [declaration, sites] of writes) {
    const write = sites[0]
    if (sites.length !== 1 || write === undefined || refused.has(declaration)) continue
    if (!windowReads.has(write.value) || uses.get(write.value) !== 1 || !admits(declaration)) continue
    const loop = innermostLoopOf(write.block)
    const readBlock = definedIn.get(write.value)
    if (loop === null || readBlock === undefined || !loop.has(readBlock)) continue
    const unchanged = neutral.get(loop) ?? !mutatesArrayStorage(loop)
    neutral.set(loop, unchanged)
    if (!unchanged) continue
    const writeOrder = order.get(write.block)
    if (writeOrder === undefined) continue
    const after = (read: Site): boolean => {
      if (read.block === write.block) return write.index < read.index
      const readOrder = order.get(read.block)
      return readOrder !== undefined && writeOrder < readOrder && dominance.dominates(write.block, read.block)
    }
    if ((reads.get(declaration) ?? []).every((read) => loop.has(read.block) && after(read) && read.key === write.key))
      cells.add(declaration)
  }
  return cells
}

// An irregular index has no dense window. Prove stability only from the
// lookup to each scalar field use, including paths through other blocks.
// Walk backwards so a call after the last use does not poison the loop.
export const borrowedIndexedCellsOf = (
  body: IrBody,
  eligible: (op: GetOperation) => boolean,
  admits: (id: DeclarationId) => boolean,
  plainGet: (op: GetOperation) => boolean,
  plainSet: (op: SetOperation) => boolean,
  safeArithmeticCalls: ReadonlySet<IrNonTerminatorOperation>,
  onStableIndex: (
    value: IrValueId,
    owner: DeclarationId,
    preheader: IrBlockId,
    views: ReadonlyMap<GetOperation | SetOperation, DeclarationId>
  ) => void
) => {
  const candidates = new Map<DeclarationId, IrValueId>()
  const owners = new Map<IrValueId, DeclarationId>()
  for (const block of body.blocks.values())
    for (const op of block.operations)
      if (op.kind === 'binding-read' && op.result.representation.kind === 'array-object' && admits(op.declaration))
        owners.set(op.result.id, op.declaration)
  if (!owners.size) return candidates
  for (const block of body.blocks.values())
    for (const [i, op] of block.operations.entries()) {
      const next = block.operations[i + 1]
      if (
        op.kind === 'get' &&
        owners.has(op.receiver.value) &&
        op.receiver.representation.kind === 'array-object' &&
        op.receiver.representation.element.kind === 'class-ref' &&
        representationKey(op.receiver.representation.element) === representationKey(op.result.representation) &&
        next?.kind === 'binding-write' &&
        next.value.value === op.result.id &&
        eligible(op)
      )
        candidates.set(next.declaration, op.result.id)
    }
  const cells = borrowedWindowCellsOf(body, new Set(candidates.values()), () => false, admits)
  const proven = new Map<DeclarationId, IrValueId>()
  if (!cells.size) return proven
  const safe = borrowSafeOperationsOf(body)
  // Native data reads in the hoist census include ordinary arrays. An
  // indexed descriptor can re-enter JS and replace the borrowed element.
  const stable = (op: IrNonTerminatorOperation): boolean => {
    switch (op.kind) {
      case 'binding-write':
        return op.value.representation.kind === 'scalar'
      case 'get':
        return op.receiver.representation.kind === 'class-ref' ? plainGet(op) : safe.has(op)
      case 'set':
        // A number stored into a typed view runs nothing and releases nothing.
        return op.receiver.representation.kind === 'class-ref' ? plainSet(op) && op.value.representation.kind === 'scalar' : safe.has(op)
      default:
        return safe.has(op) || safeArithmeticCalls.has(op)
    }
  }
  const cfg = controlFlowGraphOf(body)
  const dominance = dominatorTreeOf(body)
  const loops = loopsByHeaderOf(cfg, dominance)
  for (const cell of cells) {
    const value = candidates.get(cell)!
    const reads = new Set<IrValueId>()
    let start: IrBlockId | undefined
    let first = 0
    for (const [id, block] of body.blocks)
      for (const [i, op] of block.operations.entries()) {
        if (op.kind === 'binding-read' && op.declaration === cell) reads.add(op.result.id)
        if (op.kind === 'get' && op.result.id === value) {
          start = id
          first = i + 2
        }
      }
    if (start === undefined) continue
    const pending: [IrBlockId, number][] = []
    let ok = true
    for (const [id, block] of body.blocks)
      for (const [i, op] of allOperationsOf(block).entries()) {
        for (const operand of operandsOfIrOperation(op))
          if (reads.has(operand.value)) {
            if (
              !(
                (op.kind === 'get' && plainGet(op) && op.result.representation.kind === 'scalar') ||
                (op.kind === 'set' && plainSet(op) && op.value.representation.kind === 'scalar')
              ) ||
              op.receiver !== operand
            )
              ok = false
            pending.push([id, i + 1])
          }
      }
    if (!ok || pending.length < 2) continue
    const seen = new Map<IrBlockId, number>()
    while (ok && pending.length) {
      const [id, end] = pending.pop()!
      const block = body.blocks.get(id)!
      const prior = seen.get(id)
      const begin = prior ?? (id === start ? first : 0)
      if (!dominance.dominates(start, id) || (id === start && end < first)) {
        ok = false
        break
      }
      if (prior !== undefined && end <= prior) continue
      seen.set(id, end)
      for (let i = begin; i < end; i++) {
        const op = block.operations[i]!
        if (!stable(op)) {
          ok = false
          break
        }
      }
      if (id !== start && prior === undefined)
        for (const pred of cfg.predecessors.get(id) ?? []) {
          const from = body.blocks.get(pred)!
          if (from.terminator.kind !== 'branch' && from.terminator.kind !== 'jump') {
            ok = false
            break
          }
          pending.push([pred, from.operations.length])
        }
    }
    if (!ok) continue
    proven.set(cell, value)

    // A borrow lasts only until the last field access. Reusing the shape
    // check across iterations requires a stronger proof over the whole loop.
    // Reads of this owner can invoke getters only on the fallback path,
    // where the cached limit stays zero even if the getter changes storage.
    const read = body.blocks.get(start)!.operations[first - 2]!
    if (read.kind !== 'get') continue
    const owner = owners.get(read.receiver.value)!
    // A chain traversal often sits inside a row and a layer traversal.
    // Test the widest enclosing loop first. An outer mutation disqualifies
    // just that loop, not an otherwise stable inner traversal.
    const enclosing = loops.filter(({ blocks }) => blocks.has(start)).sort((a, b) => b.blocks.size - a.blocks.size)
    for (const loop of enclosing) {
      let stableLoop = true
      const entries = (cfg.predecessors.get(loop.header) ?? []).filter((id) => !loop.blocks.has(id))
      const entry = entries[0]
      if (entries.length !== 1 || entry === undefined || body.blocks.get(entry)!.terminator.kind !== 'jump') continue
      let initialized = false
      for (const [id, block] of body.blocks) {
        for (const op of block.operations) {
          if (op.kind === 'binding-write' && op.declaration === owner) {
            if (
              initialized ||
              loop.blocks.has(id) ||
              !dominance.dominates(id, entry) ||
              representationKey(op.value.representation) !== representationKey(read.receiver.representation)
            )
              stableLoop = false
            initialized = true
          }
          if (!loop.blocks.has(id) || op === read) continue
          if (op.kind === 'binding-write') {
            if (op.declaration === cell || op.value.representation.kind === 'scalar') continue
            // A second local can hold an ordinary element of the same
            // guarded array. It retains its normal ownership semantics.
            if (!cells.has(op.declaration) || candidates.get(op.declaration) !== op.value.value) stableLoop = false
          } else if (op.kind === 'get' && op.receiver.representation.kind === 'array-object') {
            // When the guard succeeds this owner has no indexed getters.
            // On failure every cached base stays disabled for the full loop.
            if (
              owners.get(op.receiver.value) !== owner ||
              !eligible(op) ||
              representationKey(op.receiver.representation) !== representationKey(read.receiver.representation) ||
              representationKey(op.result.representation) !== representationKey(read.result.representation)
            )
              stableLoop = false
          } else if (!stable(op)) stableLoop = false
        }
      }
      if (initialized && stableLoop) {
        // A dense class array cannot run an indexed getter. Only in that case
        // can the same proof keep an ordinary typed view attached until exit.
        // Accept only local, unaliased bindings initialized before this loop.
        const sources = new Map<IrValueId, DeclarationId>()
        const writes = new Map<DeclarationId, IrBlockId | null>()
        for (const [id, block] of body.blocks) {
          for (const op of block.operations) {
            if (op.kind === 'binding-write') writes.set(op.declaration, writes.has(op.declaration) ? null : id)
            if (op.kind === 'binding-read' && op.result.representation.kind === 'typed-array' && admits(op.declaration))
              sources.set(op.result.id, op.declaration)
          }
        }
        const views = new Map<GetOperation | SetOperation, DeclarationId>()
        for (const id of loop.blocks) {
          for (const op of body.blocks.get(id)!.operations) {
            if (
              (op.kind !== 'get' && op.kind !== 'set') ||
              op.receiver.representation.kind !== 'typed-array' ||
              op.key.representation.kind !== 'scalar' ||
              !safe.has(op)
            )
              continue
            const local = sources.get(op.receiver.value)
            if (local === undefined) continue
            const init = writes.get(local)
            if (init != null && !loop.blocks.has(init) && dominance.dominates(init, entry)) views.set(op, local)
          }
        }
        onStableIndex(value, owner, entry, views)
        break
      }
    }
  }
  return proven
}

// For indirect column indexing, capture ordinary typed-view data and length
// once per invariant local. The key is still checked at each access.
// Only a loop with no path to a callback, detach or binding replacement
// may reuse a snapshot. Nested loops can qualify independently.
export function stableIntegerColumns(
  body: IrBody,
  admits: (id: DeclarationId) => boolean,
  plainGet: (op: GetOperation) => boolean,
  plainSet: (op: SetOperation) => boolean,
  arithmetic: ReadonlySet<IrNonTerminatorOperation>
) {
  const reads = new Map<IrValueId, DeclarationId>()
  const writes = new Map<DeclarationId, IrBlockId | null>()
  for (const [id, b] of body.blocks)
    for (const op of b.operations) {
      if (op.kind === 'binding-read' && op.result.representation.kind === 'typed-array' && admits(op.declaration))
        reads.set(op.result.id, op.declaration)
      if (op.kind === 'binding-write') writes.set(op.declaration, writes.has(op.declaration) ? null : id)
    }
  const plans: { entry: IrBlockId; columns: Map<DeclarationId, (GetOperation | SetOperation)[]> }[] = []
  if (reads.size < 2 || body.tryRegions.length || body.iteratorCloseRegions?.length) return plans
  const safe = borrowSafeOperationsOf(body)
  const cfg = controlFlowGraphOf(body)
  const dom = dominatorTreeOf(body)
  const loops = loopsByHeaderOf(cfg, dom)
  for (const loop of [...loops].sort((a, b) => b.blocks.size - a.blocks.size)) {
    const entries = (cfg.predecessors.get(loop.header) ?? []).filter((id) => !loop.blocks.has(id))
    const entry = entries[0]
    if (entries.length !== 1 || entry === undefined || body.blocks.get(entry)!.terminator.kind !== 'jump') continue
    const columns = new Map<DeclarationId, (GetOperation | SetOperation)[]>()
    let ok = true
    for (const id of loop.blocks) {
      const b = body.blocks.get(id)!
      if (b.terminator.kind !== 'jump' && b.terminator.kind !== 'branch') {
        ok = false
        break
      }
      for (const op of b.operations) {
        if (op.kind === 'binding-write' && op.value.representation.kind !== 'scalar') {
          ok = false
          break
        }
        if ((op.kind === 'get' || op.kind === 'set') && op.receiver.representation.kind === 'class-ref') {
          if (op.kind === 'get' ? !plainGet(op) : !plainSet(op) || op.value.representation.kind !== 'scalar') {
            ok = false
            break
          }
          continue
        }
        if (!safe.has(op) && !arithmetic.has(op)) {
          ok = false
          break
        }
        if ((op.kind !== 'get' && op.kind !== 'set') || op.receiver.representation.kind !== 'typed-array') continue
        const owner = reads.get(op.receiver.value)
        if (owner === undefined) continue
        const write = writes.get(owner)
        if (write == null || loop.blocks.has(write) || !dom.dominates(write, entry)) continue
        const list = columns.get(owner) ?? []
        list.push(op)
        columns.set(owner, list)
      }
      if (!ok) break
    }
    if (ok && columns.size >= 2) plans.push({ entry, columns })
  }
  return plans
}
