import type { DeclarationId, IrValueId } from '../identity/ids.js'
import type { NaturalLoop } from './dominance.js'
import type { IrBlockId, IrBody, IrNonTerminatorOperation, IrOperand } from './model.js'
import { operandsOfIrOperation, resultOfIrOperation } from './queries.js'

/**
 * The int8 matrix-vector product, written as the loop nest a convolution laid
 * out channels-innermost takes:
 *
 *   for (let t = start; t < taps; t++) {
 *     const v = x[xo + t]
 *     const row = wo + t * stride
 *     for (let o = 0; o < n; o++) acc[ao + o] = acc[ao + o] + v * w[row + o]
 *   }
 *
 * over `Int8Array` inputs and weights into an `Int32Array`. Answered as one
 * call over the whole nest (`gea::denseGemvInt8`), which a target with a
 * vector unit runs as sixteen accumulators held across every tap -- where the
 * same arithmetic as one dot product per output reduces and sets up per output.
 *
 * Exact, not approximate: each store's `ToInt32(acc + v*w)` is an exact double
 * sum (|acc| < 2^31, |v*w| <= 2^14) reduced modulo 2^32, so every accumulator
 * ends as its exact sum modulo 2^32 whatever order the products are added in.
 * The order the nest visits them in is observable only through aliasing,
 * which the emitted guard refuses (`acc` must share no byte with `x` or `w`).
 *
 * Every other condition is a way the rewrite could be observed: both counters
 * advance by exactly one, the inner from zero, against bounds invariant over
 * the whole nest; the one store writes the element it read; the offsets are
 * invariant or affine in `t`; and the nest does nothing else -- no other cell
 * write, call or store, and nothing it defines is read after it.
 */
export interface Int8GemvLoop {
  readonly bound: IrOperand
  readonly width: IrOperand
  readonly input: IrOperand
  readonly inputOffset: IrOperand | null
  readonly weights: IrOperand
  readonly weightOffset: IrOperand | null
  readonly stride: IrOperand | 1
  readonly accumulators: IrOperand
  readonly accumulatorOffset: IrOperand | null
}

/** `base + t * scale` (or, inside the inner loop, `base + o`). */
type Affine = { readonly kind: 'affine'; readonly base: IrOperand | null; readonly scale: IrOperand | 1 | 0; readonly advance: number }
type Symbolic =
  | number
  | { readonly kind: 'invariant'; readonly operand: IrOperand }
  | Affine
  | { readonly kind: 'input' }
  | { readonly kind: 'inner'; readonly base: IrOperand | Affine | null; readonly advance: number }
  | { readonly kind: 'weight'; readonly row: Affine }
  | { readonly kind: 'accumulator'; readonly base: IrOperand | null }
  | { readonly kind: 'product' }
  | { readonly kind: 'sum'; readonly base: IrOperand | null }

const isTyped = (operand: IrOperand, element: string): boolean =>
  operand.representation.kind === 'typed-array' && operand.representation.element === element

const isNumber = (operand: IrOperand): boolean => {
  const value = operand.representation.kind === 'optional' ? operand.representation.payload : operand.representation
  return value.kind === 'scalar' && value.domain === 'number'
}

const isAffine = (value: IrOperand | Affine | null): value is Affine => value !== null && 'kind' in value

export const int8GemvOfLoop = (
  body: IrBody,
  loop: NaturalLoop,
  counter: DeclarationId,
  bound: IrOperand,
  loops: readonly NaturalLoop[]
): Int8GemvLoop | null => {
  if (body.tryRegions.length || body.iteratorCloseRegions?.length) return null
  const header = body.blocks.get(loop.header)
  if (header?.terminator.kind !== 'branch' || !loop.blocks.has(header.terminator.whenTrue) || loop.blocks.has(header.terminator.whenFalse))
    return null
  const nested = loops.filter((candidate) => candidate.header !== loop.header && loop.blocks.has(candidate.header))
  if (nested.length !== 1) return null
  const inner = nested[0]!
  const innerHeader = body.blocks.get(inner.header)
  if (
    innerHeader?.terminator.kind !== 'branch' ||
    !inner.blocks.has(innerHeader.terminator.whenTrue) ||
    inner.blocks.has(innerHeader.terminator.whenFalse)
  )
    return null
  for (const block of [header, innerHeader])
    // A `convert` widens an int32 counter for its test against a Number bound.
    if (
      block.operations.some((op) => op.kind !== 'binding-read' && op.kind !== 'constant' && op.kind !== 'compute' && op.kind !== 'convert')
    )
      return null

  const definitions = new Map<IrValueId, IrNonTerminatorOperation>()
  const reads = new Map<IrValueId, DeclarationId>()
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
      if (op.kind === 'binding-write' && loop.blocks.has(id)) written.add(op.declaration)
    }
  if (!written.has(counter)) return null
  if (body.facts?.capturedDeclarations.some((declaration) => written.has(declaration))) return null
  // Nothing the nest computes is read after it, and no cell it writes but the
  // outer counter -- which the rewrite leaves at the bound, as the loop does.
  for (const [id, block] of body.blocks)
    if (!loop.blocks.has(id))
      for (const op of [...block.operations, block.terminator]) {
        if (operandsOfIrOperation(op).some((value) => results.has(value.value))) return null
        if (op.kind === 'binding-read' && op.declaration !== counter && written.has(op.declaration)) return null
      }
  // A literal is the same value wherever its constant sits: an inner loop's
  // header re-materializes `o < 16` on every turn.
  const invariant = (value: IrOperand): boolean => {
    const declaration = reads.get(value.value)
    if (declaration !== undefined) return !written.has(declaration)
    return !results.has(value.value) || definitions.get(value.value)?.kind === 'constant'
  }
  if (!invariant(bound)) return null
  // Two reads of one invariant: the same value, the same unwritten cell, or
  // the same number -- `acc[ao + o]` read and stored computes `ao` twice.
  const sameOperand = (left: IrOperand | null, right: IrOperand | null): boolean => {
    if (left === null || right === null) return left === right
    if (left.value === right.value) return true
    const leftCell = reads.get(left.value)
    if (leftCell !== undefined) return leftCell === reads.get(right.value)
    const a = definitions.get(left.value)
    const b = definitions.get(right.value)
    return a?.kind === 'constant' && b?.kind === 'constant' && a.literal === b.literal && a.text === b.text
  }

  // The inner loop's own test: its counter read `<` a nest-invariant width.
  const innerTest = definitions.get(innerHeader.terminator.condition.value)
  if (innerTest?.kind !== 'compute' || innerTest.form !== 'binary' || innerTest.operator !== '<') return null
  const tested = innerTest.operands[0] && definitions.get(innerTest.operands[0].value)
  const innerCounter =
    innerTest.operands[0] &&
    (reads.get(innerTest.operands[0].value) ?? (tested?.kind === 'convert' ? reads.get(tested.source.value) : undefined))
  const width = innerTest.operands[1]
  if (innerCounter === undefined || innerCounter === counter || width === undefined || !invariant(width)) return null

  const values = new Map<IrValueId, Symbolic>()
  const cells = new Map<DeclarationId, Symbolic>([[counter, { kind: 'affine', base: null, scale: 1, advance: 0 }]])
  const read = (operand: IrOperand): Symbolic | null => {
    const known = values.get(operand.value)
    if (known !== undefined) return known
    const definition = definitions.get(operand.value)
    if (definition?.kind === 'constant' && definition.literal === 'number') return Number(definition.text)
    return invariant(operand) ? { kind: 'invariant', operand } : null
  }

  const affineSum = (a: Symbolic, b: Symbolic): Symbolic | null => {
    if (typeof a === 'object' && a.kind === 'affine' && b === 1) return { ...a, advance: a.advance + 1 }
    if (typeof a === 'object' && a.kind === 'inner' && b === 1) return { ...a, advance: a.advance + 1 }
    if (typeof a !== 'object' || typeof b !== 'object' || b.kind !== 'invariant') return null
    if (a.kind === 'affine' && a.base === null && a.advance === 0) return { ...a, base: b.operand }
    if (a.kind === 'inner' && a.base === null && a.advance === 0) return { ...a, base: b.operand }
    return null
  }
  const compute = (operator: string, args: readonly Symbolic[], operands: readonly IrOperand[]): Symbolic | null => {
    const [a, b] = args
    if (a === undefined) return null
    if (operator === '++' && args.length === 1) return affineSum(a, 1)
    if (b === undefined || args.length !== 2) return null
    if (operator === '+') {
      const direct = affineSum(a, b) ?? affineSum(b, a)
      if (direct) return direct
      if (typeof a !== 'object' || typeof b !== 'object') return null
      // `row + o`: the inner counter offset by an outer-affine row.
      const innerIndex = a.kind === 'inner' ? a : b.kind === 'inner' ? b : null
      const row = a.kind === 'affine' ? a : b.kind === 'affine' ? b : null
      if (innerIndex && row && innerIndex.base === null && innerIndex.advance === 0 && row.advance === 0)
        return { ...innerIndex, base: row }
      // `wo + t * stride`: an invariant base added to a scaled counter.
      const scaled = a.kind === 'affine' ? a : b.kind === 'affine' ? b : null
      const base = a.kind === 'invariant' ? a : b.kind === 'invariant' ? b : null
      if (scaled && base && scaled.base === null && scaled.advance === 0) return { ...scaled, base: base.operand }
      const accumulator = a.kind === 'accumulator' ? a : b.kind === 'accumulator' ? b : null
      const product = a.kind === 'product' ? a : b.kind === 'product' ? b : null
      if (accumulator && product) return { kind: 'sum', base: accumulator.base }
      return null
    }
    if (operator !== '*') return null
    // `t * 16`: rows a literal apart, the literal's own operand the stride.
    if (typeof a === 'object' && a.kind === 'affine' && typeof b === 'number' && operands[1] !== undefined)
      return compute(operator, [a, { kind: 'invariant', operand: operands[1] }], operands)
    if (typeof b === 'object' && b.kind === 'affine' && typeof a === 'number' && operands[0] !== undefined)
      return compute(operator, [{ kind: 'invariant', operand: operands[0] }, b], operands)
    if (typeof a !== 'object' || typeof b !== 'object') return null
    const counterTerm = a.kind === 'affine' ? a : b.kind === 'affine' ? b : null
    const scale = a.kind === 'invariant' ? a : b.kind === 'invariant' ? b : null
    if (counterTerm && scale && counterTerm.base === null && counterTerm.scale === 1 && counterTerm.advance === 0)
      return { ...counterTerm, scale: scale.operand }
    const input = a.kind === 'input' ? a : b.kind === 'input' ? b : null
    const weight = a.kind === 'weight' ? a : b.kind === 'weight' ? b : null
    if (input && weight) return { kind: 'product' }
    return null
  }

  let input: { array: IrOperand; base: IrOperand | null } | null = null
  let weights: { array: IrOperand; row: Affine } | null = null
  let accumulatorRead: { array: IrOperand; base: IrOperand | null } | null = null
  let store: { array: IrOperand; base: IrOperand | null } | null = null
  const visitedOperations = new Set<IrNonTerminatorOperation>()

  /** Walks one straight-line path from `from` to `to`, evaluating every operation. */
  const walk = (from: IrBlockId, entry: IrBlockId, to: IrBlockId, within: NaturalLoop, stage: 'pre' | 'inner' | 'post'): boolean => {
    let current = from
    let previous = entry
    const visited = new Set<IrBlockId>()
    while (current !== to) {
      if (!within.blocks.has(current) || visited.has(current) || current === loop.header || current === inner.header) return false
      if (stage !== 'inner' && inner.blocks.has(current)) return false
      visited.add(current)
      const block = body.blocks.get(current)
      if (!block) return false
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
            if (value === null) return false
            if (op.declaration === counter) {
              if (stage !== 'post' || typeof value !== 'object' || value.kind !== 'affine' || value.base !== null || value.scale !== 1)
                return false
              if (value.advance !== 1) return false
            } else if (op.declaration === innerCounter) {
              if (stage === 'pre' && value !== 0) return false
              if (stage === 'inner' && (typeof value !== 'object' || value.kind !== 'inner' || value.base !== null || value.advance !== 1))
                return false
              if (stage === 'post') return false
              if (stage === 'pre') value = { kind: 'inner', base: null, advance: 0 }
            } else if (stage !== 'pre') return false
            cells.set(op.declaration, value)
            break
          }
          case 'phi': {
            const incoming = op.incoming.find((candidate) => candidate.block === previous)
            value = incoming ? read(incoming.value) : null
            break
          }
          case 'convert':
            if (!isNumber(op.source) || op.result.representation.kind !== 'scalar' || op.result.representation.domain !== 'number')
              return false
            value = read(op.source)
            break
          case 'compute': {
            if (op.form !== 'binary' && op.form !== 'update') return false
            const args = op.operands.map(read)
            value = args.some((arg) => arg === null) ? null : compute(op.operator, args as Symbolic[], op.operands)
            break
          }
          case 'get': {
            if (!invariant(op.receiver)) return false
            const index = read(op.key)
            if (typeof index !== 'object' || index === null) return false
            if (stage === 'pre') {
              if (input || !isTyped(op.receiver, 'int8') || index.kind !== 'affine' || index.scale !== 1 || index.advance !== 0)
                return false
              input = { array: op.receiver, base: index.base }
              value = { kind: 'input' }
            } else if (stage === 'inner' && index.kind === 'inner' && index.advance === 0) {
              if (isTyped(op.receiver, 'int8') && isAffine(index.base)) {
                if (weights) return false
                weights = { array: op.receiver, row: index.base }
                value = { kind: 'weight', row: index.base }
              } else if (isTyped(op.receiver, 'int32') && !isAffine(index.base)) {
                if (accumulatorRead) return false
                const base = index.base as IrOperand | null
                accumulatorRead = { array: op.receiver, base }
                value = { kind: 'accumulator', base }
              } else return false
            } else return false
            break
          }
          case 'set': {
            if (stage !== 'inner' || store || !isTyped(op.receiver, 'int32') || !invariant(op.receiver)) return false
            const index = read(op.key)
            const stored = read(op.value)
            if (typeof index !== 'object' || index?.kind !== 'inner' || index.advance !== 0) return false
            if (isAffine(index.base)) return false
            if (typeof stored !== 'object' || stored?.kind !== 'sum') return false
            const base = index.base as IrOperand | null
            if (!sameOperand(stored.base, base)) return false
            store = { array: op.receiver, base }
            continue
          }
          default:
            return false
        }
        if (value === null) return false
        const result = resultOfIrOperation(op)
        if (result) values.set(result.id, value)
      }
      const terminator = block.terminator
      previous = current
      if (terminator.kind !== 'jump') return false
      current = terminator.target
    }
    return true
  }

  if (!walk(header.terminator.whenTrue, loop.header, inner.header, loop, 'pre')) return null
  if (cells.get(innerCounter) === undefined) return null
  if (!walk(innerHeader.terminator.whenTrue, inner.header, inner.header, inner, 'inner')) return null
  const advanced = cells.get(innerCounter)
  if (typeof advanced !== 'object' || advanced.kind !== 'inner' || advanced.advance !== 1) return null
  if (!walk(innerHeader.terminator.whenFalse, inner.header, loop.header, loop, 'post')) return null
  const final = cells.get(counter)
  if (typeof final !== 'object' || final.kind !== 'affine' || final.advance !== 1) return null
  for (const id of loop.blocks)
    if (id !== loop.header && id !== inner.header)
      for (const op of body.blocks.get(id)?.operations ?? []) if (!visitedOperations.has(op)) return null
  const found = { input, weights, accumulatorRead, store } as {
    input: { array: IrOperand; base: IrOperand | null } | null
    weights: { array: IrOperand; row: Affine } | null
    accumulatorRead: { array: IrOperand; base: IrOperand | null } | null
    store: { array: IrOperand; base: IrOperand | null } | null
  }
  if (!found.input || !found.weights || !found.accumulatorRead || !found.store) return null
  if (!sameOperand(found.accumulatorRead.array, found.store.array) || !sameOperand(found.accumulatorRead.base, found.store.base))
    return null
  const row = found.weights.row
  if (row.scale === 0) return null
  return {
    bound,
    width,
    input: found.input.array,
    inputOffset: found.input.base,
    weights: found.weights.array,
    weightOffset: row.base,
    stride: row.scale,
    accumulators: found.store.array,
    accumulatorOffset: found.store.base
  }
}
