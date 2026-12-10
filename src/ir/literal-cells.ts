import type { DeclarationId, IrValueId } from '../identity/ids.js'
import type { SemanticGraph } from '../semantics/model/graph.js'
import type { IrBody, IrNonTerminatorOperation } from './model.js'

/**
 * The `const` bindings the whole program writes exactly once, with a number it
 * can compute from literals alone: the number's text, by declaration.
 *
 * A module `const OUT = RES * SCALE` is a file-scope cell its module body
 * fills, and every function that reads it loaded it: a store the C++ compiler
 * cannot see through (the cell is mutable storage to it), so `y * (2 * OUT)`
 * multiplied at run time instead of folding, and under realm storage each read
 * was a call into the realm table -- inside the innermost loop of a worker's
 * renderer, which ran at half the speed of the same code on the main realm. A
 * read of such a cell IS the number: nothing can write it again, and the one
 * write is fixed before the program runs.
 *
 * The value is folded with the language's own Number arithmetic, through
 * literals, unary `-`/`+`, the arithmetic and bitwise binary operators, other
 * such cells, and conversions that keep the value. Anything else -- a call, a
 * non-finite result, `-0` (whose text would lose its sign) -- leaves the cell
 * a cell.
 *
 * `const` only: a `var` read before its initializer runs yields `undefined`,
 * which the number would not. (A `const` read inside its temporal dead zone
 * throws in the language; the cell this replaces never checked that either.)
 */
export const programLiteralCellsOf = (
  graph: Pick<SemanticGraph, 'operations'>,
  bodies: readonly IrBody[]
): ReadonlyMap<DeclarationId, string> => {
  const immutable = new Set<DeclarationId>()
  const mutable = new Set<DeclarationId>()
  for (const operation of graph.operations.values()) {
    if (operation.family !== 'binding') continue
    if (operation.mutable || operation.external !== undefined) mutable.add(operation.declaration)
    else if (operation.action === 'initialize') immutable.add(operation.declaration)
  }
  const writeCounts = new Map<DeclarationId, number>()
  for (const body of bodies) {
    for (const block of body.blocks.values()) {
      for (const operation of block.operations) {
        if (operation.kind === 'binding-write') writeCounts.set(operation.declaration, (writeCounts.get(operation.declaration) ?? 0) + 1)
      }
    }
  }
  const candidate = (declaration: DeclarationId): boolean =>
    writeCounts.get(declaration) === 1 && immutable.has(declaration) && !mutable.has(declaration)

  // A cell's number can rest on another cell's (`OUT = RES * SCALE`), written
  // by a body anywhere in the program: settle them together.
  const cells = new Map<DeclarationId, number>()
  for (let changed = true; changed;) {
    changed = false
    for (const body of bodies) {
      const values = new Map<IrValueId, number>()
      for (const blockId of body.blockOrder) {
        for (const operation of body.blocks.get(blockId)?.operations ?? []) {
          const value = foldedValue(operation, values, cells)
          if (value !== undefined) {
            if ('result' in operation && operation.result) values.set(operation.result.id, value)
            continue
          }
          if (operation.kind !== 'binding-write' || cells.has(operation.declaration) || !candidate(operation.declaration)) continue
          const written = values.get(operation.value.value)
          if (written === undefined || !Number.isFinite(written) || Object.is(written, -0)) continue
          cells.set(operation.declaration, written)
          changed = true
        }
      }
    }
  }
  return new Map([...cells].map(([declaration, value]) => [declaration, String(value)]))
}

const foldedValue = (
  operation: IrNonTerminatorOperation,
  values: ReadonlyMap<IrValueId, number>,
  cells: ReadonlyMap<DeclarationId, number>
): number | undefined => {
  switch (operation.kind) {
    case 'constant':
      return operation.literal === 'number' ? Number(operation.text) : undefined
    case 'binding-read':
      return cells.get(operation.declaration)
    case 'convert': {
      const source = values.get(operation.source.value)
      const target = operation.result.representation
      if (source === undefined || target.kind !== 'scalar' || target.domain === 'boolean' || target.domain === 'bigint') return undefined
      // An integer carrier truncates and wraps; only a value it already holds survives unchanged.
      if (target.integerWidth !== undefined || target.domain === 'int32' || target.domain === 'uint32') {
        return Number.isInteger(source) && source >= -2147483648 && source <= 2147483647 && (target.domain !== 'uint32' || source >= 0)
          ? source
          : undefined
      }
      return source
    }
    case 'compute': {
      const folded = foldedCompute(operation, values)
      const carrier = operation.result.representation
      // An integer-carried expression (`i32`, `int`) wraps and truncates where Number would not: keep only a value both agree on.
      const integerCarrier =
        carrier.kind === 'scalar' && (carrier.integerWidth !== undefined || carrier.domain === 'int32' || carrier.domain === 'uint32')
      if (folded !== undefined && integerCarrier && !(Number.isInteger(folded) && folded >= -2147483648 && folded <= 2147483647))
        return undefined
      return folded
    }
    default:
      return undefined
  }
}

const foldedCompute = (
  operation: Extract<IrNonTerminatorOperation, { kind: 'compute' }>,
  values: ReadonlyMap<IrValueId, number>
): number | undefined => {
  const operands = operation.operands.map((operand) => values.get(operand.value))
  if (operands.some((operand) => operand === undefined)) return undefined
  const [left, right] = operands as number[]
  if (operation.form === 'unary' && operands.length === 1 && left !== undefined) {
    if (operation.operator === '-') return -left
    if (operation.operator === '+') return left
    return undefined
  }
  if (operation.form !== 'binary' || operands.length !== 2 || left === undefined || right === undefined) return undefined
  switch (operation.operator) {
    case '+':
      return left + right
    case '-':
      return left - right
    case '*':
      return left * right
    case '/':
      return left / right
    case '%':
      return left % right
    case '|':
      return left | right
    case '&':
      return left & right
    case '^':
      return left ^ right
    case '<<':
      return left << right
    case '>>':
      return left >> right
    case '>>>':
      return left >>> right
    default:
      return undefined
  }
}
