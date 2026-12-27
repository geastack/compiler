import type { DeclarationId, IrValueId } from '../identity/ids.js'
import type { TypedArrayElementDomain } from '../representation/model.js'
import type { NaturalLoop } from './dominance.js'
import type { CallOperation, IrBlockId, IrBody, IrNonTerminatorOperation, IrOperand } from './model.js'
import { numericIntrinsicsOf } from './numeric-intrinsics.js'
import { operandsOfIrOperation, resultOfIrOperation } from './queries.js'

/**
 * A counted loop that reads runs of 8- and 16-bit elements, computes with
 * integers and writes runs of them:
 *
 *     for (let i: i32 = 0; i < n; i++) {
 *       const c: i32 = ((right[at + i] - left[at + i]) * 55 + 64) >> 7
 *       out[to + i] = Math.max(-32768, Math.min(32767, left[at + i] + c))
 *     }
 *
 * On a chip with 16-bit vector lanes the whole body becomes one vector loop
 * (`runtime/gea_lanes.h`), its values in registers from load to store. Clang
 * finds these loops by itself; GCC for the ESP32-S3 has no idea of its vector
 * unit, so there they ran one element at a time.
 *
 * The rewrite is exact. Every value carries the range it can take, from the
 * element type it was loaded as and the operations since. A value lives in a
 * 16-bit lane only when that range fits one. Sums of products are the one thing
 * that may be wider: the unit adds them up in 40 bits, and what leaves that
 * register is a shift whose result fits, or one the program clamps to bounds
 * inside 16 bits. A value that could pass 32 bits on the way is refused, since
 * JavaScript would wrap or round it and 40 bits would not. Invariant numbers
 * have no range here, so the target checks them before the loop, along with
 * every index and every overlap of a store with another run.
 *
 * Elements side by side, as `out[2 * i]` and `out[2 * i + 1]`, are a run of pairs:
 * both are loaded at once, and both have to be stored.
 *
 * Eight elements side by side may also be followed by room for others, as in
 * `out[at + (i >> 3) * 24 + (i & 7)]`: a loop that makes three values of each
 * one it reads can store all three close together.
 *
 * A table may be read from an invariant place on, as in `texels[row + lane]`:
 * only the lane goes into the loop, so the place can be any number.
 *
 * A table of pairs may be added to where a lane says, as in
 *
 *     sums[cell * 2] = Math.max(-32768, Math.min(32767, sums[cell * 2] + weight))
 *     sums[cell * 2 + 1] = Math.max(-32768, Math.min(32767, sums[cell * 2 + 1] + share))
 *
 * Two turns may name the same cell, so these are added one turn after another.
 * Nothing else in the loop may read that table.
 *
 * What is refused stays the loop it was.
 */
export interface LaneLoop {
  readonly bound: IrOperand
  readonly nodes: readonly LaneNode[]
  readonly terms: readonly LaneTerm[]
  readonly streams: readonly LaneStream[]
  readonly scalars: readonly LaneLinear[]
  readonly tables: readonly LaneTable[]
  /** How many different places the streams start from, constants aside. */
  readonly bases: number
}

export interface LaneTable {
  readonly array: IrOperand
  readonly element: LaneElement
  /** Where index 0 of the loop lies in the array. */
  readonly base: LaneLinear
}

export type LaneElement = 'int16' | 'uint8'

export type LaneOp =
  | 'load'
  | 'splat'
  | 'constant'
  | 'add'
  | 'sub'
  | 'min'
  | 'max'
  | 'bitAnd'
  | 'bitOr'
  | 'bitXor'
  | 'product'
  | 'sum'
  | 'greater'
  | 'equal'
  | 'select'
  | 'gather'
  | 'first'
  | 'second'
  | 'store'
  | 'both'
  | 'scatter'

/** One step of a turn, in the shape `gea::lanes::Node` gives it. */
export interface LaneNode {
  readonly op: LaneOp
  readonly a: number
  readonly b: number
  readonly c: number
  readonly value: number
}

export interface LaneTerm {
  readonly a: number
  readonly b: number
  readonly weight: number
}

/** A sum of invariant operands and a number, of which only the bits of `mask` may be wanted. */
export interface LaneLinear {
  readonly terms: readonly { readonly operand: IrOperand; readonly negated: boolean }[]
  readonly constant: number
  readonly mask?: number
}

export interface LaneStream {
  readonly array: IrOperand
  readonly element: LaneElement
  readonly written: boolean
  readonly offset: LaneLinear
  /** Elements a turn: `a[2 * i]` and `a[2 * i + 1]` are one run of pairs. */
  readonly stride: 1 | 2
  /** Each group of eight turns starts this many groups after the last. */
  readonly every: number
  /** Streams of one base are a constant apart. */
  readonly base: number
}

/** `counter` times the loop's counter, `eighths` times an eighth of it rounded down, and what does not change. */
type Linear = LaneLinear & { readonly kind: 'linear'; readonly counter: number; readonly eighths: number }
type Lane = { readonly kind: 'lane'; readonly node: number; readonly lo: number; readonly hi: number }
type Wide = {
  readonly kind: 'wide'
  readonly terms: readonly LaneTerm[]
  readonly constant: number
  readonly shift: number
  /** The range before any clamp, then the clamps. */
  readonly lo: number
  readonly hi: number
  readonly low: number | null
  readonly high: number | null
}
type Mask = { readonly kind: 'mask'; readonly node: number; readonly inverted: boolean }
type Value = Linear | Lane | Wide | Mask

const LOW = -32768
const HIGH = 32767
const fits = (lo: number, hi: number): boolean => lo >= LOW && hi <= HIGH
const fitsWord = (lo: number, hi: number): boolean => lo >= -(2 ** 31) && hi < 2 ** 31
const number = (constant: number): Linear => ({ kind: 'linear', counter: 0, eighths: 0, terms: [], constant })
const isSteady = (value: Value): value is Linear => value.kind === 'linear' && value.counter === 0 && value.eighths === 0
const isNumber = (value: Value): value is Linear => isSteady(value) && value.terms.length === 0
const isCounter = (value: Value): boolean =>
  value.kind === 'linear' && value.counter === 1 && value.eighths === 0 && value.terms.length === 0 && value.constant === 0
const lowOf = (value: Wide): number => Math.max(value.lo, value.low ?? -Infinity)
const highOf = (value: Wide): number => Math.min(value.hi, value.high ?? Infinity)

const elementOf = (operand: IrOperand): TypedArrayElementDomain | null =>
  operand.representation.kind === 'typed-array' ? operand.representation.element : null

const laneElementOf = (operand: IrOperand): LaneElement | null => {
  const element = elementOf(operand)
  return element === 'int16' || element === 'uint8' ? element : null
}

const isNumeric = (operand: { readonly representation: IrOperand['representation'] }): boolean => {
  const value = operand.representation.kind === 'optional' ? operand.representation.payload : operand.representation
  return value.kind === 'scalar' && value.domain === 'number'
}

const isStore = (op: LaneOp): boolean => op === 'store' || op === 'both'
const isWrite = (op: LaneOp): boolean => isStore(op) || op === 'scatter'
const isMemory = (op: LaneOp): boolean => op === 'load' || op === 'first' || isWrite(op)
/** A scatter's `value` is its table and, from the fifth bit on, the highest pair a lane can name. */
const tableOf = (node: LaneNode): number => node.value & 15

/** Raised inside this module where a loop turns out to be none of these, and caught at its one entry. */
class Refused extends Error {}

const refuse = (why: string): never => {
  throw new Refused(why)
}

/** Builds the program: what is computed twice is one node. */
class Lanes {
  readonly nodes: LaneNode[] = []
  readonly terms: LaneTerm[] = []
  readonly streams: LaneStream[] = []
  readonly scalars: LaneLinear[] = []
  readonly tables: LaneTable[] = []
  private readonly known = new Map<string, number>()

  node(op: LaneOp, a = -1, b = -1, c = -1, value = 0): number {
    const key = `${op} ${a} ${b} ${c} ${value}`
    const same = isMemory(op) ? undefined : this.known.get(key)
    if (same !== undefined) return same
    this.nodes.push({ op, a, b, c, value })
    this.known.set(key, this.nodes.length - 1)
    return this.nodes.length - 1
  }

  sum(terms: readonly LaneTerm[], shift: number): number {
    const key = `sum ${shift} ${terms.map((term) => `${term.a},${term.b},${term.weight}`).join(' ')}`
    const same = this.known.get(key)
    if (same !== undefined) return same
    const at = this.terms.length
    this.terms.push(...terms)
    this.nodes.push({ op: 'sum', a: at, b: terms.length, c: -1, value: shift })
    this.known.set(key, this.nodes.length - 1)
    return this.nodes.length - 1
  }

  /** The value in a 16-bit lane. */
  lane(value: Value): Lane {
    if (value.kind === 'lane') return value
    if (value.kind === 'mask') return refuse('a comparison used as a number')
    if (value.kind === 'wide') return this.narrowed(value)
    if (!isSteady(value)) return refuse('the counter used as a value')
    if (value.terms.length === 0) {
      if (!Number.isInteger(value.constant) || !fits(value.constant, value.constant)) return refuse(`${value.constant} fits no lane`)
      return { kind: 'lane', node: this.node('constant', -1, -1, -1, value.constant), lo: value.constant, hi: value.constant }
    }
    // The target enters the loop only once it has seen that these fit.
    this.scalars.push({ terms: value.terms, constant: value.constant })
    return { kind: 'lane', node: this.node('splat', -1, -1, -1, this.scalars.length - 1), lo: LOW, hi: HIGH }
  }

  masked({ terms, constant }: LaneLinear, mask: number): Lane {
    this.scalars.push({ terms, constant, mask })
    return { kind: 'lane', node: this.node('splat', -1, -1, -1, this.scalars.length - 1), lo: 0, hi: mask }
  }

  private narrowed(value: Wide): Lane {
    const lo = lowOf(value)
    const hi = highOf(value)
    if (!fits(lo, hi)) return refuse(`a value from ${lo} to ${hi} fits no lane`)
    let node = this.settled(value)
    if (value.high !== null && value.high < Math.min(value.hi, HIGH)) node = this.node('min', node, this.lane(number(value.high)).node)
    if (value.low !== null && value.low > Math.max(value.lo, LOW)) node = this.node('max', node, this.lane(number(value.low)).node)
    return { kind: 'lane', node, lo, hi }
  }

  /** The sum in a lane, held at the ends of 16 bits where it would pass them. */
  private settled({ terms, constant, shift, lo, hi }: Wide): number {
    const [first, second] = terms
    if (first !== undefined && shift === 0 && terms.every((term) => term.b < 0)) {
      if (terms.length === 1 && constant === 0 && first.weight === 1) return first.a
      if (terms.length === 1 && first.weight === 1 && fits(constant, constant))
        return this.node('add', first.a, this.lane(number(constant)).node)
      if (terms.length === 1 && first.weight === -1 && fits(constant, constant))
        return this.node('sub', this.lane(number(constant)).node, first.a)
      if (terms.length === 2 && constant === 0 && second !== undefined) {
        if (first.weight === 1 && second.weight === 1) return this.node('add', first.a, second.a)
        if (first.weight === 1 && second.weight === -1) return this.node('sub', first.a, second.a)
        if (first.weight === -1 && second.weight === 1) return this.node('sub', second.a, first.a)
      }
    }
    if (first !== undefined && terms.length === 1 && constant === 0 && fits(lo, hi))
      return this.node('product', first.a, first.b < 0 ? this.lane(number(first.weight)).node : first.b, -1, shift)
    const all = [...terms]
    if (constant !== 0) {
      let weight = 1
      let part = constant
      while (!fits(part, part) && part % 2 === 0 && weight < 16384) {
        part /= 2
        weight *= 2
      }
      if (fits(part, part)) all.push({ a: this.lane(number(part)).node, b: -1, weight })
      else {
        // Too long for one factor: its upper bits and its lower ones.
        const low = constant & 255
        all.push({ a: this.lane(number((constant - low) / 256)).node, b: -1, weight: 256 })
        all.push({ a: this.lane(number(low)).node, b: -1, weight: 1 })
      }
    }
    return this.sum(all, shift)
  }

  /** The value as a sum that more can be added to. */
  wide(value: Value): Wide {
    if (value.kind === 'wide' && value.shift === 0 && value.low === null && value.high === null) return value
    if (isNumber(value))
      return { kind: 'wide', terms: [], constant: value.constant, shift: 0, lo: value.constant, hi: value.constant, low: null, high: null }
    const { node, lo, hi } = this.lane(value)
    return { kind: 'wide', terms: [{ a: node, b: -1, weight: 1 }], constant: 0, shift: 0, lo, hi, low: null, high: null }
  }
}

const checked = (value: Wide): Wide =>
  fitsWord(value.lo, value.hi) ? value : refuse(`a sum from ${value.lo} to ${value.hi} passes 32 bits`)

/** A shifted sum that fits no lane by itself. */
const isBeyond = (value: Value): value is Wide =>
  value.kind === 'wide' && value.shift > 0 && value.low === null && value.high === null && !fits(value.lo, value.hi)

/**
 * `(sum >> s) + b` is `(sum + b * 2^s) >> s`, all of it in the wide register:
 * a product of two lanes is brought back to size only after the last addition.
 * Subtracting rounds the other way, which `2^s - 1` makes up for.
 */
const underOneShift = (lanes: Lanes, sum: Wide, other: Value, sumSign: 1 | -1, otherSign: 1 | -1): Wide => {
  const by = 2 ** sum.shift
  const added = lanes.wide(other)
  const weighed = added.terms.map((term) => ({ ...term, weight: term.weight * otherSign * by }))
  const own = sum.terms.map((term) => ({ ...term, weight: term.weight * sumSign }))
  if ([...own, ...weighed].some((term) => !fits(term.weight, term.weight) || (term.b >= 0 && term.weight !== 1)))
    return refuse('a weight fits no lane')
  return checked({
    kind: 'wide',
    terms: [...own, ...weighed],
    constant: sum.constant * sumSign + added.constant * otherSign * by + (sumSign < 0 ? by - 1 : 0),
    shift: sum.shift,
    lo: (sumSign > 0 ? sum.lo : -sum.hi) + (otherSign > 0 ? added.lo : -added.hi),
    hi: (sumSign > 0 ? sum.hi : -sum.lo) + (otherSign > 0 ? added.hi : -added.lo),
    low: null,
    high: null
  })
}

const plus = (lanes: Lanes, a: Value, b: Value, sign: 1 | -1): Value => {
  if (a.kind === 'linear' && b.kind === 'linear') {
    return {
      kind: 'linear',
      counter: a.counter + sign * b.counter,
      eighths: a.eighths + sign * b.eighths,
      terms: [...a.terms, ...b.terms.map((term) => ({ operand: term.operand, negated: sign < 0 ? !term.negated : term.negated }))],
      constant: a.constant + sign * b.constant
    }
  }
  if (isBeyond(a)) return underOneShift(lanes, a, b, 1, sign)
  if (isBeyond(b)) return underOneShift(lanes, b, a, sign, 1)
  const left = lanes.wide(a)
  let right = lanes.wide(b)
  // Products can only be added up. One that fits a lane is subtracted there.
  if (sign < 0 && right.terms.some((term) => term.b >= 0) && fits(right.lo, right.hi)) right = lanes.wide(lanes.lane(right))
  const terms = [...left.terms]
  for (const term of right.terms) {
    const same = terms.findIndex((other) => other.b < 0 && term.b < 0 && other.a === term.a)
    if (same >= 0) terms[same] = { ...terms[same]!, weight: terms[same]!.weight + sign * term.weight }
    else if (sign > 0 || term.b < 0) terms.push({ ...term, weight: sign * term.weight })
    else return refuse('a product is subtracted')
  }
  if (terms.some((term) => !fits(term.weight, term.weight))) return refuse('a weight fits no lane')
  return checked({
    kind: 'wide',
    terms: terms.filter((term) => term.b >= 0 || term.weight !== 0),
    constant: left.constant + sign * right.constant,
    shift: 0,
    lo: left.lo + (sign > 0 ? right.lo : -right.hi),
    hi: left.hi + (sign > 0 ? right.hi : -right.lo),
    low: null,
    high: null
  })
}

const times = (lanes: Lanes, a: Value, b: Value): Value => {
  if (isNumber(a) && isNumber(b)) return number(a.constant * b.constant)
  // Twice an index is the index of a pair.
  if (a.kind === 'linear' && isNumber(b) && b.constant === 2) return plus(lanes, a, a, 1)
  if (a.kind === 'linear' && a.eighths !== 0 && a.counter === 0 && a.terms.length === 0 && isNumber(b))
    return { ...a, eighths: a.eighths * b.constant, constant: a.constant * b.constant }
  if (isNumber(a)) return times(lanes, b, a)
  if (isNumber(b)) {
    const by = b.constant
    if (!Number.isInteger(by)) return refuse('a fraction')
    const wide = lanes.wide(a)
    // A difference that fits a lane is one factor there, and may be wanted again.
    const one = wide.terms.length > 1 && fits(wide.lo, wide.hi)
    const plain = !one && wide.terms.every((term) => term.b < 0 && fits(term.weight * by, term.weight * by))
    if (!plain) {
      const lane = lanes.lane(a)
      if (!fits(by, by)) return refuse('a weight fits no lane')
      return checked({
        kind: 'wide',
        terms: [{ a: lane.node, b: -1, weight: by }],
        constant: 0,
        shift: 0,
        lo: Math.min(lane.lo * by, lane.hi * by),
        hi: Math.max(lane.lo * by, lane.hi * by),
        low: null,
        high: null
      })
    }
    return checked({
      ...wide,
      terms: wide.terms.map((term) => ({ ...term, weight: term.weight * by })),
      constant: wide.constant * by,
      lo: Math.min(wide.lo * by, wide.hi * by),
      hi: Math.max(wide.lo * by, wide.hi * by)
    })
  }
  const left = lanes.lane(a)
  const right = lanes.lane(b)
  const ends = [left.lo * right.lo, left.lo * right.hi, left.hi * right.lo, left.hi * right.hi]
  return checked({
    kind: 'wide',
    terms: [{ a: left.node, b: right.node, weight: 1 }],
    constant: 0,
    shift: 0,
    // A square is never negative.
    lo: left.node === right.node ? 0 : Math.min(...ends),
    hi: Math.max(...ends),
    low: null,
    high: null
  })
}

const shifted = (lanes: Lanes, a: Value, by: number): Value => {
  if (!Number.isInteger(by) || by < 0 || by > 31) return refuse('a shift by something else than a number')
  if (isNumber(a)) return number(a.constant >> by)
  if (by === 0) return a
  if (by === 3 && isCounter(a)) return { ...number(0), eighths: 1 }
  const wide = lanes.wide(a)
  return { ...wide, shift: by, lo: Math.floor(wide.lo / 2 ** by), hi: Math.floor(wide.hi / 2 ** by) }
}

/** `min` with a number, or `max`; or of two lanes. */
const bounded = (lanes: Lanes, a: Value, b: Value, which: 'min' | 'max'): Value => {
  if (isNumber(a) && isNumber(b)) return number(Math[which](a.constant, b.constant))
  if (isNumber(a)) return bounded(lanes, b, a, which)
  if (isNumber(b)) {
    const to = b.constant
    if (!Number.isInteger(to)) return refuse('a fraction')
    const wide: Wide = a.kind === 'wide' ? a : { ...lanes.wide(a) }
    // Two clamps that cross would depend on which came first.
    if (which === 'min') {
      if (wide.low !== null && to < wide.low) return refuse('clamps that cross')
      return { ...wide, high: Math.min(wide.high ?? Infinity, to) }
    }
    if (wide.high !== null && to > wide.high) return refuse('clamps that cross')
    return { ...wide, low: Math.max(wide.low ?? -Infinity, to) }
  }
  const left = lanes.lane(a)
  const right = lanes.lane(b)
  return {
    kind: 'lane',
    node: lanes.node(which, left.node, right.node),
    lo: Math[which](left.lo, right.lo),
    hi: Math[which](left.hi, right.hi)
  }
}

const bits = (lanes: Lanes, a: Value, b: Value, op: '&' | '|' | '^'): Value => {
  // `| 0` is how JavaScript says "an integer", which all of these are.
  if (op === '|' && isNumber(b) && b.constant === 0) return a
  if (op === '&' && isCounter(a) && isNumber(b)) {
    if (b.constant === -8) return { ...number(0), eighths: 8 }
    if (b.constant === 7) return { ...number(0), counter: 1, eighths: -8 }
  }
  // The low bits of an invariant are one too, and that says how large it can be.
  const [steady, mask] = a.kind === 'linear' ? [a, b] : [b, a]
  if (op === '&' && isSteady(steady) && steady.terms.length > 0 && isNumber(mask) && mask.constant >= 0)
    if (fits(mask.constant, mask.constant)) return lanes.masked(steady, mask.constant)
  const left = lanes.lane(a)
  const right = lanes.lane(b)
  const node = lanes.node(op === '&' ? 'bitAnd' : op === '|' ? 'bitOr' : 'bitXor', left.node, right.node)
  if (op === '&' && (left.lo >= 0 || right.lo >= 0)) {
    const hi = Math.min(left.lo >= 0 ? left.hi : Infinity, right.lo >= 0 ? right.hi : Infinity)
    return { kind: 'lane', node, lo: 0, hi }
  }
  if (left.lo >= 0 && right.lo >= 0) {
    // No bit above the highest of either.
    return { kind: 'lane', node, lo: 0, hi: 2 ** (32 - Math.clz32(Math.max(left.hi, right.hi))) - 1 }
  }
  return { kind: 'lane', node, lo: LOW, hi: HIGH }
}

const compared = (lanes: Lanes, a: Value, b: Value, op: string): Value => {
  // Held at the ends of 16 bits, a value is on the same side of any number
  // short of them.
  const held = (value: Value, other: Value): Lane =>
    value.kind === 'wide' && isNumber(other) && other.constant > LOW && other.constant < HIGH
      ? lanes.lane({ ...value, low: Math.max(value.low ?? LOW, LOW), high: Math.min(value.high ?? HIGH, HIGH) })
      : lanes.lane(value)
  const left = held(a, b)
  const right = held(b, a)
  if (op === '===' || op === '!==' || op === '==' || op === '!=')
    return { kind: 'mask', node: lanes.node('equal', left.node, right.node), inverted: op.startsWith('!') }
  if (op === '>' || op === '<=') return { kind: 'mask', node: lanes.node('greater', left.node, right.node), inverted: op === '<=' }
  if (op === '<' || op === '>=') return { kind: 'mask', node: lanes.node('greater', right.node, left.node), inverted: op === '>=' }
  return refuse(op)
}

const chosen = (lanes: Lanes, condition: Value, whenTrue: Value, whenFalse: Value): Value => {
  if (condition.kind !== 'mask') return refuse('a condition that is no comparison')
  const [yes, no] = condition.inverted ? [whenFalse, whenTrue] : [whenTrue, whenFalse]
  const a = lanes.lane(yes)
  const b = lanes.lane(no)
  if (a.node === b.node) return a
  return {
    kind: 'lane',
    node: lanes.node('select', condition.node, a.node, b.node),
    lo: Math.min(a.lo, b.lo),
    hi: Math.max(a.hi, b.hi)
  }
}

/**
 * The loop as a lane program, or the reason it is none. `constantOf` answers
 * for operands the target renders as a literal, such as a module's constants.
 */
export const laneLoopOf = (
  body: IrBody,
  loop: NaturalLoop,
  counter: DeclarationId,
  bound: IrOperand,
  constantOf: (operand: IrOperand) => number | null
): LaneLoop | string => {
  try {
    return laneLoop(body, loop, counter, bound, constantOf)
  } catch (error) {
    if (error instanceof Refused) return error.message
    throw error
  }
}

const laneLoop = (
  body: IrBody,
  loop: NaturalLoop,
  counter: DeclarationId,
  bound: IrOperand,
  constantOf: (operand: IrOperand) => number | null
): LaneLoop => {
  if (body.tryRegions.length || body.iteratorCloseRegions?.length) return refuse('a body that catches')
  const header = body.blocks.get(loop.header)
  if (header?.terminator.kind !== 'branch' || !loop.blocks.has(header.terminator.whenTrue) || loop.blocks.has(header.terminator.whenFalse))
    return refuse('no counted loop')
  if (header.operations.some((op) => !['binding-read', 'constant', 'compute', 'convert'].includes(op.kind)))
    return refuse('a test that does more')
  const definitions = new Map<IrValueId, IrNonTerminatorOperation>()
  const reads = new Map<IrValueId, DeclarationId>()
  const uses = new Map<DeclarationId, number>()
  const writers = new Map<DeclarationId, Set<IrBlockId>>()
  const results = new Set<IrValueId>()
  const written = new Set<DeclarationId>()
  for (const [id, block] of body.blocks)
    for (const op of block.operations) {
      const result = resultOfIrOperation(op)
      if (result) {
        definitions.set(result.id, op)
        if (loop.blocks.has(id)) results.add(result.id)
      }
      if (op.kind === 'binding-read') {
        reads.set(op.result.id, op.declaration)
        uses.set(op.declaration, (uses.get(op.declaration) ?? 0) + 1)
      }
      if (op.kind === 'binding-write') {
        writers.set(op.declaration, (writers.get(op.declaration) ?? new Set()).add(id))
        if (loop.blocks.has(id)) written.add(op.declaration)
      }
    }
  if (!written.has(counter)) return refuse('a counter that stands still')
  if (body.facts?.capturedDeclarations.some((declaration) => written.has(declaration))) return refuse('a captured variable')
  // Whatever else the loop assigns lives and dies in one turn.
  for (const declaration of written)
    if (declaration !== counter && [...(writers.get(declaration) ?? [])].some((id) => !loop.blocks.has(id)))
      return refuse('a value carried over')
  for (const [id, block] of body.blocks)
    if (!loop.blocks.has(id))
      for (const op of [...block.operations, block.terminator]) {
        if (op.kind === 'binding-read' && op.declaration !== counter && written.has(op.declaration))
          return refuse('a value read afterwards')
        if (operandsOfIrOperation(op).some((value) => results.has(value.value))) return refuse('a value read afterwards')
      }
  const invariant = (value: IrOperand): boolean => {
    const declaration = reads.get(value.value)
    if (declaration !== undefined) return !written.has(declaration)
    return !results.has(value.value) || definitions.get(value.value)?.kind === 'constant'
  }
  if (!invariant(bound)) return refuse('a bound that moves')

  const intrinsics = numericIntrinsicsOf(body)
  const lanes = new Lanes()
  const values = new Map<IrValueId, Value>()
  /** Sums of an invariant and a lane, taken apart again where they index a table. */
  const parts = new Map<Value, { readonly base: Linear; readonly rest: Value }>()
  type Cells = Map<DeclarationId, Value>
  const leaf = (operand: IrOperand): Value => {
    const known = constantOf(operand)
    if (known !== null) return number(known)
    return { ...number(0), terms: [{ operand, negated: false }] }
  }
  const read = (operand: IrOperand): Value => {
    const known = values.get(operand.value)
    if (known !== undefined) return known
    const definition = definitions.get(operand.value)
    if (definition?.kind === 'constant')
      return definition.literal === 'number' ? number(Number(definition.text)) : refuse('a constant that is no number')
    return invariant(operand) && isNumeric(operand) ? leaf(operand) : refuse('a value from elsewhere')
  }
  /** The half of a pair that is stored, waiting for the other one. */
  let unpaired: { readonly array: IrOperand; readonly key: Linear; readonly node: number } | null = null
  const stream = (array: IrOperand, key: Value, isWritten: boolean): number => {
    const element = laneElementOf(array)
    if (element === null || !invariant(array)) return refuse('an array of other elements')
    if (key.kind !== 'linear' || (key.counter !== 1 && key.counter !== 2)) return refuse('an index that is not the counter plus a base')
    if (key.counter === 2 && (element !== 'int16' || key.eighths !== 0)) return refuse('pairs of bytes')
    const every = 1 + key.eighths / 8
    if (!Number.isInteger(every) || every < 1 || every > 12) return refuse('groups that go another way')
    const offset = { terms: key.terms, constant: key.constant }
    const near = lanes.streams.find((other) => sameArray(other.array, array) && sameTerms(other.offset, offset))
    const base = near?.base ?? new Set(lanes.streams.map((other) => other.base)).size
    lanes.streams.push({ array, element, written: isWritten, offset, stride: key.counter, every, base })
    return lanes.streams.length - 1
  }
  const sameArray = (a: IrOperand, b: IrOperand): boolean =>
    a.value === b.value || (reads.has(a.value) && reads.get(a.value) === reads.get(b.value))
  const sameTerms = (a: LaneLinear, b: LaneLinear): boolean =>
    a.terms.length === b.terms.length &&
    a.terms.every((term, k) => term.negated === b.terms[k]!.negated && sameArray(term.operand, b.terms[k]!.operand))
  const sameOffset = (a: LaneLinear, b: LaneLinear): boolean => a.constant === b.constant && sameTerms(a, b)
  const load = (array: IrOperand, key: Value): Value => {
    if (key.kind === 'lane' || key.kind === 'wide') {
      const element = laneElementOf(array)
      if (element === null || !invariant(array)) return refuse('a table of other elements')
      const { base, rest } = parts.get(key) ?? { base: number(0), rest: key }
      const index = lanes.lane(rest)
      if (index.lo < 0) return refuse('an index into a table that may be negative')
      let table = lanes.tables.findIndex((other) => sameArray(other.array, array) && sameOffset(other.base, base))
      if (table < 0) table = lanes.tables.push({ array, element, base: { terms: base.terms, constant: base.constant } }) - 1
      const node = lanes.node('gather', index.node, -1, index.hi, table)
      return element === 'uint8' ? { kind: 'lane', node, lo: 0, hi: 255 } : { kind: 'lane', node, lo: LOW, hi: HIGH }
    }
    if (unpaired !== null) return refuse('a load between the halves of a pair')
    if (key.kind === 'linear' && key.counter === 2) {
      const odd = Math.abs(key.constant % 2)
      const pair: Linear = { ...key, constant: key.constant - odd }
      const stored = lanes.nodes.reduce((last, node, at) => (isWrite(node.op) ? at : last), -1)
      let first = lanes.nodes.findIndex(
        (node, at) =>
          node.op === 'first' &&
          at > stored &&
          sameArray(lanes.streams[node.value]!.array, array) &&
          sameOffset(lanes.streams[node.value]!.offset, pair)
      )
      if (first < 0) {
        first = lanes.node('first', -1, -1, -1, stream(array, pair, false))
        lanes.node('second', first)
      }
      return { kind: 'lane', node: first + odd, lo: LOW, hi: HIGH }
    }
    if (key.kind === 'linear' && key.counter === 1) {
      // Loaded twice with nothing written in between, it is one load.
      const stored = lanes.nodes.reduce((last, node, at) => (isWrite(node.op) ? at : last), -1)
      const again = lanes.nodes.findIndex(
        (node, at) =>
          node.op === 'load' &&
          at > stored &&
          sameArray(lanes.streams[node.value]!.array, array) &&
          lanes.streams[node.value]!.every === 1 + key.eighths / 8 &&
          sameOffset(lanes.streams[node.value]!.offset, key)
      )
      if (again >= 0)
        return lanes.streams[lanes.nodes[again]!.value]!.element === 'uint8'
          ? { kind: 'lane', node: again, lo: 0, hi: 255 }
          : { kind: 'lane', node: again, lo: LOW, hi: HIGH }
    }
    const from = stream(array, key, false)
    const node = lanes.node('load', -1, -1, -1, from)
    return lanes.streams[from]!.element === 'uint8' ? { kind: 'lane', node, lo: 0, hi: 255 } : { kind: 'lane', node, lo: LOW, hi: HIGH }
  }

  /** The half of a pair that is added to, waiting for the other one. */
  let lone: { readonly table: number; readonly index: number; readonly most: number; readonly odd: boolean; readonly node: number } | null =
    null
  const settle = (): void => {
    if (lone === null) return
    lanes.node('scatter', lone.index, lone.odd ? -1 : lone.node, lone.odd ? lone.node : -1, lone.table + 16 * lone.most)
    lone = null
  }
  /**
   * `table[2 * lane + k] = clamp(table[2 * lane + k] + more)`: the unit adds 16
   * bits and stops at their ends, which is what the clamp says. It reaches the
   * table a word at a time, hence pairs.
   */
  const leave = (array: IrOperand, key: Lane | Wide, value: Value): void => {
    const unknown = 'an index that is not the counter plus a base'
    if (laneElementOf(array) !== 'int16' || !invariant(array)) return refuse(unknown)
    const { base, rest } = parts.get(key) ?? { base: number(0), rest: key }
    const read = lanes.tables.findIndex((other) => sameArray(other.array, array) && sameOffset(other.base, base))
    if (read < 0 || value.kind !== 'wide') return refuse(unknown)
    if (value.shift !== 0) return refuse('a sum left in a table that fits no lane')
    // The element as the statement read it: the same lane, so the same node.
    const whole = lanes.lane(rest).node
    const olds = value.terms.filter((term) => {
      const node = lanes.nodes[term.a]!
      return term.b < 0 && node.op === 'gather' && node.value === read && node.a === whole
    })
    const [old] = olds
    if (old === undefined || olds.length > 1 || old.weight !== 1) return refuse(unknown)
    const lo = value.lo - LOW
    const hi = value.hi - HIGH
    if (!(value.low === LOW || (value.low === null && lo >= 0)) || !(value.high === HIGH || (value.high === null && hi <= 0)))
      return refuse('a sum left in a table without its clamp')
    const more = lanes.lane({ ...value, terms: value.terms.filter((term) => term !== old), lo, hi, low: null, high: null })
    // An odd number in the place is the upper half of a pair.
    const lift = Math.abs(base.constant % 2)
    const even = lanes.wide(rest)
    const twice = { ...even, constant: even.constant + lift, lo: even.lo + lift, hi: even.hi + lift }
    const odd = Math.abs(twice.constant % 2)
    const halved = twice.terms.map((term) => {
      if (term.b < 0 && term.weight % 2 === 0) return { ...term, weight: term.weight / 2 }
      // A name for twice a lane is a product by now.
      const node = lanes.nodes[term.a]!
      const by = node.op === 'product' && node.value === 0 ? lanes.nodes[node.b] : undefined
      if (term.b >= 0 || by?.op !== 'constant' || (term.weight * by.value) % 2 !== 0) return refuse('a sum left where no pair starts')
      return { a: node.a, b: -1, weight: (term.weight * by.value) / 2 }
    })
    // A number of pairs further on is another place in the array, and the same
    // lane: the corners around a cell then need one register between them.
    const ahead = twice.constant - odd
    const index = lanes.lane({
      ...twice,
      terms: halved,
      constant: 0,
      lo: Math.ceil((twice.lo - odd - ahead) / 2),
      hi: Math.floor((twice.hi - odd - ahead) / 2)
    })
    if (index.lo < 0) return refuse('an index into a table that may be negative')
    const from = plus(lanes, base, number(ahead - lift), 1) as Linear
    let table = lanes.tables.findIndex((other) => sameArray(other.array, array) && sameOffset(other.base, from))
    if (table < 0) table = lanes.tables.push({ array, element: 'int16', base: { terms: from.terms, constant: from.constant } }) - 1
    const other = lone
    if (other !== null && other.table === table && other.index === index.node && other.odd !== (odd === 1)) {
      lone = null
      lanes.node('scatter', index.node, odd === 1 ? other.node : more.node, odd === 1 ? more.node : other.node, table + 16 * index.hi)
      return
    }
    settle()
    lone = { table, index: index.node, most: index.hi, odd: odd === 1, node: more.node }
  }

  const compute = (operator: string, args: readonly Value[]): Value => {
    const [a, b] = args
    if (a === undefined) return refuse('no operand')
    if (b === undefined) {
      if (operator === '-') return plus(lanes, number(0), a, -1)
      if (operator === '+') return a
      if (operator === '++') return plus(lanes, a, number(1), 1)
      if (operator === '~') return plus(lanes, number(-1), a, -1)
      return refuse(operator)
    }
    switch (operator) {
      case '+': {
        const sum = plus(lanes, a, b, 1)
        const [base, rest] = isSteady(a) ? [a, b] : [b, a]
        if (!isSteady(base) || (rest.kind !== 'lane' && rest.kind !== 'wide')) return sum
        const known = parts.get(rest)
        if (known) parts.set(sum, { base: plus(lanes, known.base, base, 1) as Linear, rest: known.rest })
        else if (!isNumber(base)) parts.set(sum, { base, rest })
        return sum
      }
      case '-':
        return plus(lanes, a, b, -1)
      case '*':
        return times(lanes, a, b)
      case '>>':
        return isNumber(b) ? shifted(lanes, a, b.constant) : refuse('a shift by something else than a number')
      case '<<':
        return isNumber(b) && b.constant >= 0 && b.constant < 15
          ? times(lanes, a, number(2 ** b.constant))
          : refuse('a shift by something else than a number')
      case '&':
      case '|':
      case '^':
        return bits(lanes, a, b, operator)
      default:
        return compared(lanes, a, b, operator)
    }
  }

  const visited = new Set<IrBlockId>()
  const entered: IrNonTerminatorOperation[] = []
  /** Where the two sides of a branch meet again. */
  const meeting = (one: IrBlockId, other: IrBlockId): IrBlockId => {
    const reach = (from: IrBlockId): IrBlockId[] => {
      const order: IrBlockId[] = [from]
      for (const id of order) {
        if (id === loop.header) continue
        const end = body.blocks.get(id)?.terminator
        for (const next of end?.kind === 'jump' ? [end.target] : end?.kind === 'branch' ? [end.whenTrue, end.whenFalse] : [])
          if (!order.includes(next)) order.push(next)
      }
      return order
    }
    const others = new Set(reach(other))
    return reach(one).find((id) => others.has(id)) ?? refuse('sides that never meet')
  }

  // Runs one block after another up to `until`, and returns the block it came
  // from. Both sides of a branch are worked out, and the values that differ
  // are chosen between where they meet.
  const walk = (start: IrBlockId, from: IrBlockId, until: IrBlockId, cells: Cells, sided: boolean): IrBlockId => {
    let current = start
    let previous = from
    let choose: ((op: Extract<IrNonTerminatorOperation, { kind: 'phi' }>) => Value) | null = null
    while (current !== until) {
      if (!loop.blocks.has(current) || visited.has(current)) return refuse('a loop inside')
      visited.add(current)
      const block = body.blocks.get(current)
      if (!block) return refuse('no such block')
      for (const op of block.operations) {
        entered.push(op)
        const value = step(op, previous, cells, sided, choose)
        const result = resultOfIrOperation(op)
        if (result && value !== null) values.set(result.id, value)
      }
      choose = null
      const end = block.terminator
      if (end.kind === 'jump') {
        previous = current
        current = end.target
        continue
      }
      if (end.kind !== 'branch') return refuse('a way out')
      const condition = read(end.condition)
      const meet = meeting(end.whenTrue, end.whenFalse)
      if (meet === loop.header) return refuse('sides that meet in the next turn')
      const sides = [end.whenTrue, end.whenFalse].map((side) => {
        const own: Cells = new Map(cells)
        return { own, last: walk(side, current, meet, own, true) }
      })
      const [yes, no] = sides as [(typeof sides)[number], (typeof sides)[number]]
      for (const declaration of new Set([...yes.own.keys(), ...no.own.keys()])) {
        const [a, b] = [yes.own.get(declaration), no.own.get(declaration)]
        // Assigned on one side only, it is not read where they meet.
        if (a === undefined || b === undefined) cells.delete(declaration)
        else cells.set(declaration, a === b ? a : chosen(lanes, condition, a, b))
      }
      const at = current
      choose = (op) => {
        const incoming = (last: IrBlockId): Value => {
          const entry = op.incoming.find((candidate) => candidate.block === last)
          return entry ? read(entry.value) : refuse('a value from nowhere')
        }
        return chosen(lanes, condition, incoming(yes.last === at ? at : yes.last), incoming(no.last === at ? at : no.last))
      }
      previous = at
      current = meet
    }
    return previous
  }

  const step = (
    op: IrNonTerminatorOperation,
    previous: IrBlockId,
    cells: Cells,
    sided: boolean,
    choose: ((op: Extract<IrNonTerminatorOperation, { kind: 'phi' }>) => Value) | null
  ): Value | null => {
    switch (op.kind) {
      case 'constant':
        // The name of a `Math` method is one of these.
        return op.literal === 'number' ? number(Number(op.text)) : null
      case 'binding-read': {
        const cell = cells.get(op.declaration)
        if (cell !== undefined) return cell
        const operand = { value: op.result.id, representation: op.result.representation }
        if (!invariant(operand)) return refuse('a variable read before it is set')
        return isNumeric(operand) ? leaf(operand) : null
      }
      case 'binding-write': {
        const value = read(op.value)
        if (
          op.declaration === counter &&
          (sided || value.kind !== 'linear' || value.counter !== 1 || value.eighths !== 0 || value.terms.length > 0 || value.constant !== 1)
        )
          return refuse('a counter that does not go up by one')
        // What has a name and is read more than once is worked out once.
        const shared =
          value.kind === 'wide' && value.shift === 0 && (uses.get(op.declaration) ?? 0) > 1 && fits(lowOf(value), highOf(value))
        cells.set(op.declaration, shared ? lanes.lane(value) : value)
        return null
      }
      case 'phi': {
        if (choose) return choose(op)
        const incoming = op.incoming.find((entry) => entry.block === previous)
        return incoming ? read(incoming.value) : refuse('a value from nowhere')
      }
      case 'convert': {
        // A host read, such as `Math` itself, stays what it is.
        if (!isNumeric(op.source) || !isNumeric(op.result)) return refuse('a conversion')
        return read(op.source)
      }
      case 'compute':
        if (op.form !== 'binary' && op.form !== 'update' && op.form !== 'unary' && op.form !== 'equality') return refuse(op.form)
        return compute(op.operator, op.operands.map(read))
      case 'get': {
        if (intrinsics.callOnly.has(op.result.id)) return null
        return load(op.receiver, read(op.key))
      }
      case 'call': {
        const intrinsic = intrinsics.calls.get(op as CallOperation)
        const [a, b] = op.arguments.map(read)
        if ((intrinsic === 'min' || intrinsic === 'max') && a && b) return bounded(lanes, a, b, intrinsic)
        if (intrinsic === 'imul' && a && b) return times(lanes, a, b)
        if (intrinsic === 'abs' && a) return bounded(lanes, plus(lanes, number(0), a, -1), lanes.lane(a), 'max')
        return refuse('a call')
      }
      case 'set': {
        if (sided) return refuse('a store on one side of a branch')
        const key = read(op.key)
        if (key.kind === 'lane' || key.kind === 'wide') {
          leave(op.receiver, key, read(op.value))
          return null
        }
        settle()
        const value = lanes.lane(read(op.value))
        if (key.kind === 'linear' && key.counter === 2) {
          const half = { array: op.receiver, key, node: value.node }
          if (unpaired === null) {
            unpaired = half
            return null
          }
          const [first, second] = unpaired.key.constant < key.constant ? [unpaired, half] : [half, unpaired]
          if (!sameArray(first.array, second.array) || !sameOffset({ ...first.key, constant: first.key.constant + 1 }, second.key))
            return refuse('a store of half a pair')
          unpaired = null
          lanes.node('both', first.node, second.node, -1, stream(first.array, first.key, true))
          return null
        }
        if (unpaired !== null) return refuse('a store of half a pair')
        const to = stream(op.receiver, key, true)
        if (lanes.streams[to]!.element === 'uint8' && (value.lo < 0 || value.hi > 255)) return refuse('a value that fits no byte')
        lanes.node('store', value.node, -1, -1, to)
        return null
      }
      default:
        return refuse(op.kind)
    }
  }

  const cells: Cells = new Map([[counter, { ...number(0), counter: 1 } as Value]])
  walk(header.terminator.whenTrue, loop.header, loop.header, cells, false)
  const final = cells.get(counter)
  if (final?.kind !== 'linear' || final.constant !== 1) return refuse('a counter that does not go up by one')
  const seen = new Set(entered)
  for (const id of loop.blocks)
    if (id !== loop.header) for (const op of body.blocks.get(id)?.operations ?? []) if (!seen.has(op)) return refuse('code no turn reaches')
  if (unpaired !== null) return refuse('a store of half a pair')
  settle()
  if (!lanes.nodes.some((node) => isWrite(node.op))) return refuse('nothing stored')
  // More than the target has registers for, and no loop anyone would write.
  const { nodes, terms, scalars } = needed(lanes)
  // Eight turns read before any of them adds, which a turn at a time would not.
  for (const node of nodes) {
    if (node.op !== 'scatter') continue
    const { array } = lanes.tables[tableOf(node)]!
    if (nodes.some((other) => other.op === 'gather' && sameArray(lanes.tables[other.value]!.array, array)))
      return refuse('a table that is read and added to')
    if (lanes.streams.some((stream) => sameArray(stream.array, array))) return refuse('a run through a table that is added to')
  }
  // The elements such a loop read to add to them left tables nothing reads.
  const tables = nodes.some((node) => node.op === 'scatter') ? tablesOf(nodes, lanes.tables) : { nodes, tables: lanes.tables }
  // Stores that fill the room between each other's groups go along together.
  const runs = new Set(
    lanes.streams.map((stream, at) => (stream.every > 1 && stream.written ? `${stream.base} ${stream.element} ${stream.every}` : at))
  )
  if (runs.size + tables.tables.length > 10 || nodes.length > 128) return refuse('too many runs')
  const bases = new Set(lanes.streams.map((stream) => stream.base)).size
  return { bound, nodes: tables.nodes, terms, streams: lanes.streams, scalars, tables: tables.tables, bases }
}

/** The tables some node still names, and the nodes naming them by their new places. */
const tablesOf = (nodes: readonly LaneNode[], all: readonly LaneTable[]): { nodes: LaneNode[]; tables: LaneTable[] } => {
  const named = (node: LaneNode): number => (node.op === 'gather' ? node.value : node.op === 'scatter' ? tableOf(node) : -1)
  const kept = [...new Set(nodes.map(named).filter((table) => table >= 0))].sort((a, b) => a - b)
  return {
    nodes: nodes.map((node) =>
      node.op === 'gather'
        ? { ...node, value: kept.indexOf(node.value) }
        : node.op === 'scatter'
          ? { ...node, value: node.value - tableOf(node) + kept.indexOf(tableOf(node)) }
          : node
    ),
    tables: kept.map((table) => all[table]!)
  }
}

/**
 * What the stores depend on. An invariant that went into nothing but a table's
 * base must not be asked to fit a lane.
 */
const needed = (lanes: Lanes): Pick<LaneLoop, 'nodes' | 'terms' | 'scalars'> => {
  const used = new Set<number>()
  const use = (at: number): void => {
    if (at < 0 || used.has(at)) return
    used.add(at)
    const node = lanes.nodes[at]!
    if (node.op === 'sum') for (const term of lanes.terms.slice(node.a, node.a + node.b)) [term.a, term.b].forEach(use)
    // The second operand of a gather is none, its third the highest index.
    else if (node.op === 'gather') use(node.a)
    else [node.a, node.b, node.c].forEach(use)
  }
  // Loads stay: each has its own stream.
  lanes.nodes.forEach((node, at) => isMemory(node.op) && use(at))
  lanes.nodes.forEach((node, at) => node.op === 'second' && use(at))
  const kept = [...used].sort((a, b) => a - b)
  const places = new Map(kept.map((at, place) => [at, place]))
  const place = (at: number): number => places.get(at) ?? -1
  const terms: LaneTerm[] = []
  const scalars: LaneLinear[] = []
  const nodes = kept.map((at): LaneNode => {
    const node = lanes.nodes[at]!
    if (node.op === 'sum') {
      const from = terms.length
      terms.push(...lanes.terms.slice(node.a, node.a + node.b).map((term) => ({ ...term, a: place(term.a), b: place(term.b) })))
      return { ...node, a: from }
    }
    if (node.op === 'gather') return { ...node, a: place(node.a) }
    if (node.op === 'splat') return { ...node, value: scalars.push(lanes.scalars[node.value]!) - 1 }
    return { ...node, a: place(node.a), b: place(node.b), c: place(node.c) }
  })
  return { nodes, terms, scalars }
}
