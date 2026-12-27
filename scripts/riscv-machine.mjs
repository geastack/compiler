// Runs what the ESP32-S31's compiler writes for `runtime/gea_lanes.h`: the
// integer instructions it picks and the vector ones of the asm loops. It counts
// instructions, not cycles, and an instruction it does not know is an error.

const NAMES = [
  'zero ra sp gp tp t0 t1 t2 s0 s1 a0 a1 a2 a3 a4 a5 a6 a7 s2 s3 s4 s5 s6 s7 s8 s9 s10 s11 t3 t4 t5 t6'.split(' '),
  Array.from({ length: 32 }, (_, n) => `x${n}`)
]
const REGISTERS = new Map(NAMES.flatMap((names) => names.map((name, n) => [name, n])))
REGISTERS.set('fp', 8)
// What cm.push keeps, in its order.
const SAVED = ['ra', ...Array.from({ length: 12 }, (_, n) => `s${n}`)].map((name) => REGISTERS.get(name))

const HALT = -1
const saturate = (value) => Math.max(-32768, Math.min(32767, value))
const flag = (condition) => (condition ? 1 : 0)

const TWO = {
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  and: (a, b) => a & b,
  andn: (a, b) => a & ~b,
  or: (a, b) => a | b,
  xor: (a, b) => a ^ b,
  sll: (a, b) => a << b,
  srl: (a, b) => a >>> b,
  sra: (a, b) => a >> b,
  slt: (a, b) => flag(a < b),
  sgt: (a, b) => flag(a > b),
  sltu: (a, b) => flag(a >>> 0 < b >>> 0),
  sgtu: (a, b) => flag(a >>> 0 > b >>> 0),
  min: Math.min,
  max: Math.max,
  minu: (a, b) => Math.min(a >>> 0, b >>> 0),
  maxu: (a, b) => Math.max(a >>> 0, b >>> 0),
  mul: Math.imul,
  mulh: (a, b) => Number((BigInt(a) * BigInt(b)) >> 32n),
  mulhu: (a, b) => Number((BigInt(a >>> 0) * BigInt(b >>> 0)) >> 32n),
  div: (a, b) => (b === 0 ? -1 : Math.trunc(a / b)),
  rem: (a, b) => (b === 0 ? a : a % b),
  sh1add: (a, b) => (a << 1) + b,
  sh2add: (a, b) => (a << 2) + b,
  sh3add: (a, b) => (a << 3) + b,
  ror: (a, b) => (a >>> b) | (a << (32 - b)),
  bext: (a, b) => (a >>> b) & 1,
  bset: (a, b) => a | (1 << b),
  bclr: (a, b) => a & ~(1 << b),
  binv: (a, b) => a ^ (1 << b)
}
// The same with a number in place of the second register.
const NUMBERED = { addi: 'add', andi: 'and', ori: 'or', xori: 'xor', slli: 'sll', srli: 'srl', srai: 'sra' }
Object.assign(NUMBERED, { slti: 'slt', sltiu: 'sltu', rori: 'ror', bexti: 'bext', bseti: 'bset', bclri: 'bclr', binvi: 'binv' })

const ONE = {
  mv: (a) => a,
  neg: (a) => -a,
  not: (a) => ~a,
  seqz: (a) => flag(a === 0),
  snez: (a) => flag(a !== 0),
  'sext.h': (a) => (a << 16) >> 16,
  'sext.b': (a) => (a << 24) >> 24,
  'zext.h': (a) => a & 0xffff,
  'zext.b': (a) => a & 0xff
}

const TESTS = {
  beq: (a, b) => a === b,
  bne: (a, b) => a !== b,
  blt: (a, b) => a < b,
  bge: (a, b) => a >= b,
  bgt: (a, b) => a > b,
  ble: (a, b) => a <= b,
  bltu: (a, b) => a >>> 0 < b >>> 0,
  bgeu: (a, b) => a >>> 0 >= b >>> 0,
  bgtu: (a, b) => a >>> 0 > b >>> 0,
  bleu: (a, b) => a >>> 0 <= b >>> 0
}

const LOADS = { lw: ['getInt32', 4], lh: ['getInt16', 2], lhu: ['getUint16', 2], lb: ['getInt8', 1], lbu: ['getUint8', 1] }
const STORES = { sw: ['setInt32', 4], sh: ['setInt16', 2], sb: ['setInt8', 1] }

const DATA = { word: ['setInt32', 4], half: ['setInt16', 2], byte: ['setInt8', 1] }

const LANES = {
  vadd: (a, b) => saturate(a + b),
  vsub: (a, b) => saturate(a - b),
  vmin: (a, b) => Math.min(a, b),
  vmax: (a, b) => Math.max(a, b),
  vmul: (a, b, shift) => saturate((a * b) >> shift)
}
// The same between 0 and 65535, where they are told apart.
const WHOLE = { vadd: (a, b) => a + b, vsub: (a, b) => a - b, vmul: (a, b, shift) => Math.floor((a * b) / 2 ** shift) }
const BITS = { andq: (a, b) => a & b, orq: (a, b) => a | b, xorq: (a, b) => a ^ b }
const COMPARES = { 'vcmp.gt.s16': (a, b) => a > b, 'vcmp.eq.s16': (a, b) => a === b }

export class RiscvMachine {
  constructor(text, { bytes = 1 << 20 } = {}) {
    this.view = new DataView(new ArrayBuffer(bytes))
    this.x = new Int32Array(32)
    this.q = Array.from({ length: 8 }, () => new Int16Array(8))
    // Eight wide accumulators, the shift of products and that of unaligned loads.
    this.qacc = new Float64Array(8)
    this.sar = 0
    this.sarBytes = 0
    this.cycles = 0
    this.labels = new Map()
    this.steps = []
    // Where the tables a program carries along are, from the first page on.
    this.data = new Map()
    const lines = []
    const numbered = []
    let constant = false
    let free = 0x1000
    for (const raw of text.split('\n')) {
      const line = raw.replace(/#.*/, '').trim()
      const label = /^([\w.$]+):$/.exec(line)
      const [, directive, values = ''] = /^\.(\w+)\s*(.*)$/.exec(line) ?? []
      if (directive === 'text') constant = false
      else if (directive === 'section') constant = /^\.s?rodata/.test(values)
      else if (constant && directive === 'align') free = Math.ceil(free / 2 ** values) * 2 ** values
      else if (constant && directive === 'zero') free += Number(values)
      else if (constant && DATA[directive]) {
        const [method, size] = DATA[directive]
        for (const value of values.split(',')) {
          this.view[method](free, Number(value), true)
          free += size
        }
      } else if (label) {
        if (constant) this.data.set(label[1], free)
        else if (/^\d+$/.test(label[1])) numbered.push([label[1], lines.length])
        else this.labels.set(label[1], lines.length)
      } else if (line && !line.startsWith('.')) lines.push(line)
    }
    // `0b` is the last 0 before it.
    const target = (name, at) => {
      if (/^\d+b$/.test(name)) return numbered.findLast(([label, line]) => label === name.slice(0, -1) && line <= at)[1]
      return this.labels.get(name) ?? this.unknown(name)
    }
    lines.forEach((line, at) => {
      const [, op, rest = ''] = /^(\S+)\s*(.*)$/.exec(line)
      this.steps.push(this.step(op, rest, at, target))
    })
  }

  unknown(what) {
    throw new Error(`the simulator does not know ${what}`)
  }

  // A number, or half of an address: `%lo(name)` of `lui`'s `%hi(name)`.
  number(text) {
    const [, half, name, , more = '0'] = /^%(hi|lo)\(([\w.$]+?)((\+\d+)?)\)$/.exec(text) ?? []
    if (!name) return Number(text)
    const place = (this.data.get(name) ?? this.unknown(name)) + Number(more)
    const low = (place << 20) >> 20
    return half === 'lo' ? low : (place - low) >>> 12
  }

  bytes(q) {
    return new Uint8Array(this.q[q].buffer)
  }

  // Sixteen bytes, or eight, at a boundary of as many.
  read(address, size = 16) {
    if (address % size !== 0) throw new Error(`a vector at 0x${address.toString(16)}, off the boundary`)
    return new Uint8Array(this.view.buffer, address, size)
  }

  // Each returns where to go on, or nothing for the next line.
  step(op, rest, at, target) {
    const { x, view } = this
    const parts = rest.split(',').map((part) => part.trim())
    const register = (part) => REGISTERS.get(part) ?? this.unknown(`the register ${part} of ${op} ${rest}`)
    const [first, second, third] = parts
    const put = (to, value) => {
      if (to !== 0) x[to] = value
    }

    if (op.startsWith('esp.')) {
      const work = this.vector(op.slice(4), parts, register)
      return () => {
        work()
      }
    }
    if (TWO[op] || NUMBERED[op]) {
      const work = TWO[NUMBERED[op] ?? op]
      const [d, a] = [register(first), register(second)]
      if (REGISTERS.has(third)) {
        const b = register(third)
        return () => put(d, work(x[a], x[b]))
      }
      const number = this.number(third)
      return () => put(d, work(x[a], number))
    }
    if (ONE[op]) {
      const [d, a] = [register(first), register(second)]
      return () => put(d, ONE[op](x[a]))
    }
    if (op === 'lui') {
      const [d, high] = [register(first), this.number(second)]
      return () => put(d, high << 12)
    }
    if (op === 'li') {
      const d = register(first)
      return () => put(d, Number(second))
    }
    if (TESTS[op]) {
      const [a, b, to] = [register(first), register(second), target(third, at)]
      return () => (TESTS[op](x[a], x[b]) ? to : undefined)
    }
    if (op === 'bnez' || op === 'beqz') {
      const [a, to] = [register(first), target(second, at)]
      return () => ((x[a] !== 0) === (op === 'bnez') ? to : undefined)
    }
    if ((op === 'call' || op === 'tail') && (first === 'memset' || first === 'memcpy')) {
      const memory = new Uint8Array(view.buffer)
      return () => {
        if (first === 'memset') memory.fill(x[11], x[10], x[10] + x[12])
        else memory.copyWithin(x[10], x[11], x[11] + x[12])
        return op === 'call' ? undefined : x[1]
      }
    }
    if (op === 'j' || op === 'tail') {
      const to = target(first, at)
      return () => to
    }
    if (op === 'call') {
      const to = target(first, at)
      return () => {
        x[1] = at + 1
        return to
      }
    }
    if (op === 'ret' || op === 'jr') {
      const a = op === 'ret' ? 1 : register(first)
      return () => x[a]
    }
    if (LOADS[op] || STORES[op]) {
      const [method, size] = LOADS[op] ?? STORES[op]
      const [, offset, base] = /^(-?\d*|%lo\(.*\))\((\w+)\)$/.exec(second) ?? this.unknown(`${op} ${rest}`)
      const [d, a, by] = [register(first), register(base), this.number(offset)]
      const place = () => {
        if ((x[a] + by) % size !== 0) throw new Error(`${op} ${rest} at 0x${(x[a] + by).toString(16)}`)
        return x[a] + by
      }
      if (LOADS[op]) return () => put(d, view[method](place(), true))
      return () => view[method](place(), x[d], true)
    }
    if (op === 'cm.push' || op === 'cm.pop') {
      const [, list, size] = /^\{(.*)\},\s*(-?\d+)$/.exec(rest) ?? this.unknown(`${op} ${rest}`)
      const last = /s(\d+)\s*$/.exec(list)
      const kept = SAVED.slice(0, last ? Number(last[1]) + 2 : 1).reverse()
      const by = Number(size)
      if (op === 'cm.push')
        return () => {
          kept.forEach((k, n) => view.setInt32(x[2] - 4 * (n + 1), x[k], true))
          x[2] += by
        }
      return () => {
        x[2] += by
        kept.forEach((k, n) => (x[k] = view.getInt32(x[2] - 4 * (n + 1), true)))
      }
    }
    return this.unknown(`${op} ${rest}`)
  }

  vector(op, parts, register) {
    const { q, x, qacc } = this
    const of = (part) => (/^q[0-7]$/.test(part) ? Number(part[1]) : this.unknown(`the vector ${part} of esp.${op}`))
    // Vectors go through the eight registers a short instruction reaches.
    const near = (part) => {
      const n = register(part)
      return n >= 8 && n < 16 ? n : this.unknown(`esp.${op} through ${part}`)
    }
    const move = (to, a, by) => {
      this.bytes(to).set(this.read(x[a]))
      x[a] += by
    }
    const unsigned = /^(vadd|vsub|vmul)\.u16$/.exec(op)
    if (unsigned) {
      const [d, a, b] = parts.map(of)
      const work = WHOLE[unsigned[1]]
      return () => q[d].set(q[a].map((value, n) => Math.max(0, Math.min(65535, work(value & 0xffff, q[b][n] & 0xffff, this.sar)))))
    }
    const joined = /^(v(?:add|sub|min|max|mul))\.s16(?:\.(ld|st)\.incp)?$/.exec(op)
    if (joined) {
      const [, name, how] = joined
      const [d, a, b] = parts.slice(-3).map(of)
      const lanes = () => q[a].map((value, n) => LANES[name](value, q[b][n], this.sar))
      if (!how) return () => q[d].set(lanes())
      const [other, address] = [of(parts[0]), near(parts[1])]
      if (how === 'ld')
        return () => {
          const result = lanes()
          move(other, address, 16)
          q[d].set(result)
        }
      return () => {
        const result = lanes()
        this.read(x[address]).set(this.bytes(other))
        x[address] += 16
        q[d].set(result)
      }
    }
    const products = /^v(s?)mulas\.s16\.qacc(\.ld\.incp|\.ld\.ip)?$/.exec(op)
    if (products) {
      const loads = products[2] !== undefined
      const operands = parts.slice(loads ? (products[2] === '.ld.ip' ? 3 : 2) : 0)
      const [a, b] = operands.slice(0, 2).map(of)
      const lane = products[1] ? Number(operands[2]) : -1
      const [other, address] = loads ? [of(parts[0]), near(parts[1])] : [0, 0]
      const by = products[2] === '.ld.ip' ? Number(parts[2]) : 16
      return () => {
        for (let n = 0; n < 8; n++) qacc[n] += q[a][n] * q[b][lane < 0 ? n : lane]
        if (loads) move(other, address, by)
      }
    }
    if (BITS[op]) {
      const [d, a, b] = parts.map(of)
      return () => q[d].set(q[a].map((value, n) => BITS[op](value, q[b][n])))
    }
    if (COMPARES[op]) {
      const [d, a, b] = parts.map(of)
      return () => q[d].set(q[a].map((value, n) => (COMPARES[op](value, q[b][n]) ? -1 : 0)))
    }
    if (op === 'zero.q') {
      const d = of(parts[0])
      return () => q[d].fill(0)
    }
    if (op === 'zero.qacc') return () => qacc.fill(0)
    if (op === 'movx.w.sar' || op === 'movx.w.sar.bytes') {
      const a = near(parts[0])
      return op === 'movx.w.sar' ? () => (this.sar = x[a] & 63) : () => (this.sarBytes = x[a] & 15)
    }
    if (op === 'srcmb.s16.qacc') {
      const [d, a] = [of(parts[0]), near(parts[1])]
      // With a 1 it saturates, with a 0 it only drops what does not fit.
      const fit = parts[2] === '1' ? saturate : (value) => value % 65536
      return () => q[d].forEach((_, n) => (q[d][n] = fit(Math.floor(qacc[n] / 2 ** x[a]))))
    }
    if (op === 'src.q') {
      const [d, a, b] = parts.map(of)
      return () => {
        const both = new Uint8Array(32)
        both.set(this.bytes(a))
        both.set(this.bytes(b), 16)
        this.bytes(d).set(both.subarray(this.sarBytes, this.sarBytes + 16))
      }
    }
    if (op === 'ld.128.usar.ip') {
      const [d, a, by] = [of(parts[0]), near(parts[1]), Number(parts[2])]
      return () => {
        this.sarBytes = x[a] & 15
        this.bytes(d).set(this.read(x[a] & -16))
        x[a] += by
      }
    }
    const memory = /^v(ld|st)\.(128|l\.64)\.ip$/.exec(op)
    if (memory) {
      const [d, a, by] = [of(parts[0]), near(parts[1]), Number(parts[2])]
      const size = memory[2] === '128' ? 16 : 8
      return () => {
        const place = this.read(x[a], size)
        const lanes = this.bytes(d).subarray(0, size)
        if (memory[1] === 'ld') lanes.set(place)
        else place.set(lanes)
        x[a] += by
      }
    }
    if (op === 'vldbc.16.ip' || op === 'vldbc.32.ip') {
      const [d, a, by] = [of(parts[0]), near(parts[1]), Number(parts[2])]
      return () => {
        if (op === 'vldbc.16.ip') q[d].fill(this.view.getInt16(x[a], true))
        else new Int32Array(q[d].buffer).fill(this.view.getInt32(x[a], true))
        x[a] += by
      }
    }
    if (op === 'ldxq.32') {
      const [d, index, a] = [of(parts[0]), of(parts[1]), near(parts[2])]
      const [to, from] = parts.slice(3).map(Number)
      return () => {
        const address = x[a] + (q[index][from] & 0xffff) * 4
        if (address % 4 !== 0) throw new Error(`a word at 0x${address.toString(16)}`)
        new Int32Array(q[d].buffer)[to] = this.view.getInt32(address, true)
      }
    }
    if (op === 'stxq.32') {
      const [d, index, a] = [of(parts[0]), of(parts[1]), near(parts[2])]
      const [from, lane] = parts.slice(3).map(Number)
      return () => {
        const address = x[a] + (q[index][lane] & 0xffff) * 4
        if (address % 4 !== 0) throw new Error(`a word at 0x${address.toString(16)}`)
        this.view.setInt32(address, new Int32Array(q[d].buffer)[from], true)
      }
    }
    const pairs = /^v(un)?zip\.(8|16|32)$/.exec(op)
    if (pairs) {
      const [a, b] = parts.map(of)
      const size = Number(pairs[2]) / 8
      return () => {
        const [one, two] = [this.bytes(a), this.bytes(b)]
        const from = new Uint8Array(32)
        from.set(one)
        from.set(two, 16)
        const to = new Uint8Array(32)
        for (let n = 0; n < 16 / size; n++)
          for (let k = 0; k < size; k++) {
            // Element n of the first and n of the second lie side by side.
            if (pairs[1]) {
              to[n * size + k] = from[n * 2 * size + k]
              to[16 + n * size + k] = from[(n * 2 + 1) * size + k]
            } else {
              to[n * 2 * size + k] = from[n * size + k]
              to[(n * 2 + 1) * size + k] = from[16 + n * size + k]
            }
          }
        one.set(to.subarray(0, 16))
        two.set(to.subarray(16))
      }
    }
    return this.unknown(`esp.${op} ${parts.join(', ')}`)
  }

  /** Calls `symbol` with integer arguments and returns its result. */
  call(symbol, args, stack) {
    const { x, steps } = this
    x.fill(0x5a5a5a5a)
    x[0] = 0
    x[1] = HALT
    x[2] = stack
    args.forEach((value, n) => (x[10 + n] = value))
    // Whatever used the vectors before left its own numbers in there.
    for (const lanes of this.q) lanes.fill(0x2525)
    this.qacc.fill(0x5a5a5a)
    this.sar = 11
    this.sarBytes = 11
    let at = this.labels.get(symbol) ?? this.unknown(symbol)
    while (at !== HALT) {
      this.cycles++
      at = steps[at]() ?? at + 1
    }
    return x[10]
  }
}
