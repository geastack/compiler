import type { DeclarationId, IrValueId } from '../identity/ids.js'
import type { NaturalLoop } from './dominance.js'
import type { IrBlockId, IrBody, IrNonTerminatorOperation, IrOperand } from './model.js'
import { operandsOfIrOperation, resultOfIrOperation } from './queries.js'

/**
 * `for (let i = start; i < end; i++) to[ti + i] = from[fi + i]` between two
 * typed arrays of one element type: a run copied element by element. Answered
 * as one `memmove` over the run (`gea::denseCopyGuarded`), where the loop is a
 * load, a store and its index arithmetic per element -- eight instructions a
 * byte on RV32, which no optimization level vectorizes.
 *
 * Exact: an element read and stored back into the same element type is its own
 * bits (an integer converts losslessly through Number; a float32 or float64
 * NaN's payload is the implementation's to choose, and keeping it is a valid
 * choice). The order of the copies is observable only where the runs overlap
 * with the destination after the source, which the emitted guard refuses; a
 * run that is not inside both views is left to the loop, which knows what an
 * out-of-range read and store mean.
 *
 * Every other condition is a way the rewrite could be observed: the counter
 * advances by exactly one against an invariant bound, the arrays and offsets
 * are invariant, the one store writes the one element read, and the loop does
 * nothing else -- no other cell write, call or store, and nothing it defines is
 * read after it.
 */
export interface TypedCopyLoop {
  readonly multiplyHigh?: IrOperand
  readonly scale?: { readonly gain: IrOperand | null; readonly shift: number }
  readonly bound: IrOperand
  readonly to: IrOperand
  readonly toOffset: IrOperand | null
  readonly from: IrOperand
  readonly fromOffset: IrOperand | null
}

type Symbolic =
  | number
  | { readonly kind: 'invariant'; readonly operand: IrOperand }
  | { readonly kind: 'index'; readonly base: IrOperand | null; readonly advance: number }
  | { readonly kind: 'pair-product' | 'high-half' }
  | { readonly kind: 'product'; readonly gain: IrOperand }
  | { readonly kind: 'shifted'; readonly gain: IrOperand | null; readonly shift: number }
  | { readonly kind: 'element'; readonly array: IrOperand; readonly base: IrOperand | null }

const elementOf = (operand: IrOperand): string | null =>
  operand.representation.kind === 'typed-array' ? operand.representation.element : null

const isNumber = (operand: IrOperand): boolean => {
  const value = operand.representation.kind === 'optional' ? operand.representation.payload : operand.representation
  return value.kind === 'scalar' && value.domain === 'number'
}

const compute = (operator: string, args: readonly Symbolic[]): Symbolic | null => {
  const [a, b] = args
  if (a === undefined) return null
  if (operator === '++' && typeof a === 'object' && a.kind === 'index') return { ...a, advance: a.advance + 1 }
  if (operator !== '+' || b === undefined || args.length !== 2) return null
  if (typeof a === 'object' && a.kind === 'index' && b === 1) return { ...a, advance: a.advance + 1 }
  if (typeof b === 'object' && b.kind === 'index' && a === 1) return { ...b, advance: b.advance + 1 }
  if (typeof a !== 'object' || typeof b !== 'object') return null
  const index = a.kind === 'index' ? a : b.kind === 'index' ? b : null
  const base = a.kind === 'invariant' ? a : b.kind === 'invariant' ? b : null
  if (index && base && index.base === null && index.advance === 0) return { ...index, base: base.operand }
  return null
}

export const typedCopyOfLoop = (body: IrBody, loop: NaturalLoop, counter: DeclarationId, bound: IrOperand): TypedCopyLoop | null => {
  if (body.tryRegions.length || body.iteratorCloseRegions?.length) return null
  const header = body.blocks.get(loop.header)
  if (header?.terminator.kind !== 'branch' || !loop.blocks.has(header.terminator.whenTrue) || loop.blocks.has(header.terminator.whenFalse))
    return null
  // A `convert` widens the counter for a Number bound (`i < 24`).
  if (header.operations.some((op) => !['binding-read', 'constant', 'compute', 'convert'].includes(op.kind))) return null
  const definitions = new Map<IrValueId, IrNonTerminatorOperation>()
  const reads = new Map<IrValueId, DeclarationId>()
  const results = new Set<IrValueId>()
  const written = new Set<DeclarationId>()
  let counterWrites = 0
  for (const [id, block] of body.blocks)
    for (const op of block.operations) {
      const result = resultOfIrOperation(op)
      if (result) {
        definitions.set(result.id, op)
        if (loop.blocks.has(id)) results.add(result.id)
      }
      if (op.kind === 'binding-read') reads.set(op.result.id, op.declaration)
      if (op.kind === 'binding-write' && loop.blocks.has(id)) {
        written.add(op.declaration)
        if (op.declaration === counter) counterWrites++
      }
    }
  // The counter, once, and no other cell.
  if (written.size !== 1 || !written.has(counter) || counterWrites !== 1) return null
  if (body.facts?.capturedDeclarations.includes(counter)) return null
  for (const [id, block] of body.blocks)
    if (!loop.blocks.has(id))
      for (const op of [...block.operations, block.terminator])
        if (operandsOfIrOperation(op).some((value) => results.has(value.value))) return null
  // A constant is invariant wherever it is defined: an inner loop's header
  // re-materializes a literal bound on every turn.
  const invariant = (value: IrOperand): boolean => {
    const declaration = reads.get(value.value)
    if (declaration !== undefined) return !written.has(declaration)
    return !results.has(value.value) || definitions.get(value.value)?.kind === 'constant'
  }
  if (!invariant(bound)) return null
  const values = new Map<IrValueId, Symbolic>()
  const cells = new Map<DeclarationId, Symbolic>([[counter, { kind: 'index', base: null, advance: 0 }]])
  const read = (operand: IrOperand): Symbolic | null => {
    const known = values.get(operand.value)
    if (known !== undefined) return known
    const definition = definitions.get(operand.value)
    if (definition?.kind === 'constant' && definition.literal === 'number') return Number(definition.text)
    return invariant(operand) ? { kind: 'invariant', operand } : null
  }
  const visitedOperations = new Set<IrNonTerminatorOperation>()
  let source: Extract<Symbolic, { kind: 'element' }> | null = null
  let second: Extract<Symbolic, { kind: 'element' }> | null = null
  let found: TypedCopyLoop | null = null
  let current = header.terminator.whenTrue
  let previous = loop.header
  const visited = new Set<IrBlockId>()
  while (current !== loop.header) {
    if (!loop.blocks.has(current) || visited.has(current)) return null
    visited.add(current)
    const block = body.blocks.get(current)
    if (!block) return null
    for (const op of block.operations) {
      visitedOperations.add(op)
      let value: Symbolic | null = null
      switch (op.kind) {
        case 'constant':
          value = op.literal === 'number' ? Number(op.text) : null
          break
        case 'binding-read': {
          const operand = { value: op.result.id, representation: op.result.representation }
          value = cells.get(op.declaration) ?? (invariant(operand) ? { kind: 'invariant', operand } : null)
          break
        }
        case 'binding-write': {
          value = read(op.value)
          if (typeof value !== 'object' || value?.kind !== 'index' || value.base !== null || value.advance !== 1) return null
          cells.set(op.declaration, value)
          break
        }
        case 'phi': {
          const incoming = op.incoming.find((entry) => entry.block === previous)
          value = incoming ? read(incoming.value) : null
          break
        }
        case 'convert':
          // Number <-> declared-integer moves of the element on its way to the
          // store, and of an index; nothing that changes a value.
          if (!isNumber(op.source) || op.result.representation.kind !== 'scalar' || op.result.representation.domain !== 'number')
            return null
          value = read(op.source)
          break
        case 'compute': {
          if (op.form !== 'binary' && op.form !== 'update') return null
          const args = op.operands.map(read)
          value = args.some((arg) => arg === null) ? null : compute(op.operator, args as Symbolic[])
          // A single read transformed on the way to its store. Preserve the
          // typed window proof, including alias order and the original fallback.
          const [a, b] = args
          if (source && args.length === 2 && op.form === 'binary') {
            if (op.operator === '*' && a === source && second && b === second) {
              value = { kind: 'pair-product' }
            } else if (
              typeof a === 'object' &&
              a?.kind === 'pair-product' &&
              ((op.operator === '>>>' && b === 16) || (op.operator === '/' && b === 65536))
            ) {
              // Both operands are Uint16 loads, so their product is exact in
              // Number and below 2^32. Scaling by 2^-16 is exact and the
              // Uint16 destination truncates the fraction on store.
              value = { kind: 'high-half' }
            } else if (op.operator === '*' && a === source && elementOf(source.array) === 'uint16') {
              // The arithmetic widens an i32 binding to Number each turn.
              // Use the invariant binding, never that loop-local conversion.
              const gain = typeof b === 'object' && b?.kind === 'invariant' ? b.operand : op.operands[1]!
              if (isNumber(gain) && invariant(gain)) value = { kind: 'product', gain }
            }
            if (op.operator === '>>' && typeof b === 'number' && Number.isInteger(b) && b > 0 && b < 32) {
              if (a === source && elementOf(source.array) === 'int32') value = { kind: 'shifted', gain: null, shift: b }
              if (typeof a === 'object' && a?.kind === 'product' && b <= 15) value = { kind: 'shifted', gain: a.gain, shift: b }
            }
          }
          // `from[i + 3]`: a literal offset other than the counter's own step
          // is a base like any invariant, named by its constant operand.
          if (value === null && op.form === 'binary' && op.operator === '+' && args.length === 2) {
            const at = args.findIndex((arg) => typeof arg === 'object' && arg?.kind === 'index' && arg.base === null && arg.advance === 0)
            const other = op.operands[1 - at]
            if (at !== -1 && other !== undefined && typeof args[1 - at] === 'number') value = { kind: 'index', base: other, advance: 0 }
          }
          break
        }
        case 'get': {
          if (found || second || elementOf(op.receiver) === null || !invariant(op.receiver)) return null
          const index = read(op.key)
          if (typeof index !== 'object' || index?.kind !== 'index' || index.advance !== 0) return null
          value = { kind: 'element', array: op.receiver, base: index.base }
          if (source) {
            // Only admit the exact two-input Q16 product. No extra reads,
            // offsets, or a store which discards either of the two operands.
            if (source.base || index.base || elementOf(source.array) !== 'uint16' || elementOf(op.receiver) !== 'uint16') return null
            second = value
          } else source = value
          break
        }
        case 'set': {
          if (found !== null || !invariant(op.receiver) || elementOf(op.receiver) === null) return null
          const index = read(op.key)
          const stored = read(op.value)
          if (typeof index !== 'object' || index?.kind !== 'index' || index.advance !== 0) return null
          if (!source || elementOf(source.array) !== elementOf(op.receiver)) return null
          if (second) {
            if (index.base || typeof stored !== 'object' || stored?.kind !== 'high-half') return null
            found = { bound, to: op.receiver, toOffset: null, from: source.array, fromOffset: null, multiplyHigh: second.array }
          } else if (stored === source)
            found = { bound, to: op.receiver, toOffset: index.base, from: source.array, fromOffset: source.base }
          else if (typeof stored === 'object' && stored?.kind === 'shifted') {
            found = { bound, to: op.receiver, toOffset: index.base, from: source.array, fromOffset: source.base, scale: stored }
          } else return null
          continue
        }
        default:
          return null
      }
      if (value === null) return null
      const result = resultOfIrOperation(op)
      if (result) values.set(result.id, value)
    }
    const terminator = block.terminator
    previous = current
    if (terminator.kind !== 'jump') return null
    current = terminator.target
  }
  const final = cells.get(counter)
  if (typeof final !== 'object' || final.kind !== 'index' || final.advance !== 1) return null
  for (const id of loop.blocks)
    if (id !== loop.header) for (const op of body.blocks.get(id)?.operations ?? []) if (!visitedOperations.has(op)) return null
  return found
}
