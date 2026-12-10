import type { DeclarationId, IrValueId } from '../identity/ids.js'
import type { NaturalLoop } from './dominance.js'
import type { IrBlockId, IrBody, IrNonTerminatorOperation, IrOperand } from './model.js'
import { operandsOfIrOperation, resultOfIrOperation } from './queries.js'

/**
 * `for (let i = start; i < end; i++) acc = acc + a[ia + i] * b[ib + i]` over
 * two `Int8Array`s into an `i32` accumulator: the inner loop of every int8
 * convolution and dense layer. Answered as one call over the whole window
 * (`gea::denseDotInt8`), which a target with a vector unit runs sixteen pairs
 * an instruction -- the ESP32-P4's PIE multiply-accumulate.
 *
 * The rewrite is exact, not approximate: each turn's `ToInt32(acc + a*b)` is
 * an exact double sum (|acc| < 2^31, |a*b| <= 2^14) reduced modulo 2^32, so the
 * whole loop is the exact dot product added to `acc` modulo 2^32, which is
 * what wrapping the one sum gives.
 *
 * Every condition is a way the rewrite could be observed: the counter advances
 * by exactly one, once, and is tested `<` against a loop-invariant bound; the
 * accumulator is written once, with exactly `acc + a[..] * b[..]`; the arrays
 * and their offsets are loop-invariant; and the loop does nothing else -- no
 * other write, call or store, and nothing it defines is read after it.
 */
export interface Int8DotLoop {
  readonly accumulator: DeclarationId
  readonly bound: IrOperand
  readonly left: IrOperand
  readonly right: IrOperand
  readonly leftOffset: IrOperand | null
  readonly rightOffset: IrOperand | null
}

type Symbolic =
  | number
  | { readonly kind: 'invariant'; readonly operand: IrOperand }
  | { readonly kind: 'index'; readonly base: IrOperand | null; readonly advance: number }
  | { readonly kind: 'element'; readonly array: IrOperand; readonly base: IrOperand | null }
  | {
      readonly kind: 'product'
      readonly left: Extract<Symbolic, { kind: 'element' }>
      readonly right: Extract<Symbolic, { kind: 'element' }>
    }
  | { readonly kind: 'accumulator' }
  | { readonly kind: 'sum'; readonly product: Extract<Symbolic, { kind: 'product' }> }

const isInt8Array = (operand: IrOperand): boolean =>
  operand.representation.kind === 'typed-array' && operand.representation.element === 'int8'

const isNumber = (operand: IrOperand): boolean => {
  const value = operand.representation.kind === 'optional' ? operand.representation.payload : operand.representation
  return value.kind === 'scalar' && value.domain === 'number'
}

const compute = (operator: string, args: readonly Symbolic[]): Symbolic | null => {
  const [a, b] = args
  if (a === undefined) return null
  if (operator === '++' && typeof a === 'object' && a.kind === 'index') return { ...a, advance: a.advance + 1 }
  if (operator !== '+' && operator !== '*') return null
  if (b === undefined || args.length !== 2) return null
  if (operator === '+') {
    if (typeof a === 'object' && a.kind === 'index' && b === 1) return { ...a, advance: a.advance + 1 }
    if (typeof b === 'object' && b.kind === 'index' && a === 1) return { ...b, advance: b.advance + 1 }
    if (typeof a !== 'object' || typeof b !== 'object') return null
    const index = a.kind === 'index' ? a : b.kind === 'index' ? b : null
    const base = a.kind === 'invariant' ? a : b.kind === 'invariant' ? b : null
    if (index && base && index.base === null && index.advance === 0) return { ...index, base: base.operand }
    const product = a.kind === 'product' ? a : b.kind === 'product' ? b : null
    const accumulator = a.kind === 'accumulator' ? a : b.kind === 'accumulator' ? b : null
    if (product && accumulator) return { kind: 'sum', product }
    return null
  }
  if (typeof a === 'object' && typeof b === 'object' && a.kind === 'element' && b.kind === 'element')
    return { kind: 'product', left: a, right: b }
  return null
}

export const int8DotOfLoop = (body: IrBody, loop: NaturalLoop, counter: DeclarationId, bound: IrOperand): Int8DotLoop | null => {
  if (body.tryRegions.length || body.iteratorCloseRegions?.length) return null
  const header = body.blocks.get(loop.header)
  if (header?.terminator.kind !== 'branch' || !loop.blocks.has(header.terminator.whenTrue) || loop.blocks.has(header.terminator.whenFalse))
    return null
  if (header.operations.some((op) => !['binding-read', 'constant', 'compute'].includes(op.kind))) return null
  const definitions = new Map<IrValueId, IrNonTerminatorOperation>()
  const reads = new Map<IrValueId, DeclarationId>()
  const writes = new Map<DeclarationId, IrBlockId[]>()
  const results = new Set<IrValueId>()
  const written = new Set<DeclarationId>()
  for (const [id, block] of body.blocks)
    for (const op of block.operations) {
      const result = resultOfIrOperation(op)
      if (result) {
        definitions.set(result.id, op)
        if (loop.blocks.has(id)) results.add(result.id)
      }
      if (op.kind === 'binding-read') reads.set(op.result.id, op.declaration)
      if (op.kind === 'binding-write') {
        writes.set(op.declaration, [...(writes.get(op.declaration) ?? []), id])
        if (loop.blocks.has(id)) written.add(op.declaration)
      }
    }
  // The counter and the accumulator, and nothing else.
  if (!written.has(counter) || written.size !== 2) return null
  const accumulator = [...written].find((declaration) => declaration !== counter)
  if (accumulator === undefined) return null
  for (const declaration of written) if ((writes.get(declaration) ?? []).filter((id) => loop.blocks.has(id)).length !== 1) return null
  if (body.facts?.capturedDeclarations.some((declaration) => written.has(declaration))) return null
  // Nothing the loop computes is read after it; the two cells are, as cells.
  for (const [id, block] of body.blocks)
    if (!loop.blocks.has(id))
      for (const op of [...block.operations, block.terminator])
        if (operandsOfIrOperation(op).some((value) => results.has(value.value))) return null
  const invariant = (value: IrOperand): boolean => {
    const declaration = reads.get(value.value)
    if (declaration !== undefined) return !written.has(declaration)
    return !results.has(value.value)
  }
  if (!invariant(bound)) return null
  const values = new Map<IrValueId, Symbolic>()
  const cells = new Map<DeclarationId, Symbolic>([
    [counter, { kind: 'index', base: null, advance: 0 }],
    [accumulator, { kind: 'accumulator' }]
  ])
  const read = (operand: IrOperand): Symbolic | null => {
    const known = values.get(operand.value)
    if (known !== undefined) return known
    const definition = definitions.get(operand.value)
    if (definition?.kind === 'constant' && definition.literal === 'number') return Number(definition.text)
    return invariant(operand) ? { kind: 'invariant', operand } : null
  }
  const visitedOperations = new Set<IrNonTerminatorOperation>()
  let found: Int8DotLoop | null = null
  let gets = 0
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
          if (value === null || typeof value !== 'object') return null
          if (op.declaration === counter && !(value.kind === 'index' && value.base === null && value.advance === 1)) return null
          if (op.declaration === accumulator) {
            if (value.kind !== 'sum') return null
            const { left, right } = value.product
            found = { accumulator, bound, left: left.array, right: right.array, leftOffset: left.base, rightOffset: right.base }
          }
          cells.set(op.declaration, value)
          break
        }
        case 'phi': {
          const incoming = op.incoming.find((entry) => entry.block === previous)
          value = incoming ? read(incoming.value) : null
          break
        }
        case 'convert':
          // Number <-> declared-integer moves only: the accumulator's wrap is
          // the rewrite's own (see the header), and an index stays an index.
          if (!isNumber(op.source) || op.result.representation.kind !== 'scalar' || op.result.representation.domain !== 'number')
            return null
          value = read(op.source)
          break
        case 'compute': {
          if (op.form !== 'binary' && op.form !== 'update') return null
          const args = op.operands.map(read)
          value = args.some((arg) => arg === null) ? null : compute(op.operator, args as Symbolic[])
          break
        }
        case 'get': {
          if (++gets > 2 || !isInt8Array(op.receiver) || !invariant(op.receiver)) return null
          const index = read(op.key)
          if (typeof index !== 'object' || index?.kind !== 'index' || index.advance !== 0) return null
          value = { kind: 'element', array: op.receiver, base: index.base }
          break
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
  if (gets !== 2 || typeof final !== 'object' || final.kind !== 'index' || final.advance !== 1) return null
  for (const id of loop.blocks)
    if (id !== loop.header) for (const op of body.blocks.get(id)?.operations ?? []) if (!visitedOperations.has(op)) return null
  return found
}
