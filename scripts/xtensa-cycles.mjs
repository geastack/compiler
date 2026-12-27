/**
 * Runs one compiled Xtensa function from GCC's `-S` output on real memory.
 *
 * Counting instructions in a listing misleads: most of a generated function is
 * cold fallback code, and which branch is the hot one is a guess. This executes
 * the assembly instead, so every count is of an instruction the program ran,
 * and the memory it leaves behind can be compared with a reference to prove the
 * compiled code computes the same answer.
 *
 * The cycle model is the ESP32-S3's LX7: one instruction per cycle, one bubble
 * when a load or multiply result is used by the next instruction, two after a
 * taken branch. It is an estimate for comparing two listings of one function.
 * `penalty(address, bytes, store)` adds the cost of slow memory when supplied,
 * and `fetch(line)` hears of every step into another 32 bytes of code.
 * `device.read(address, cycle)` and `device.write(address, value, cycle)` stand
 * in for the registers of the chip, and say how many cycles that takes.
 */

const LOADS = { l32i: 4, 'l32i.n': 4, l16ui: 2, l16si: 2, l8ui: 1, lsi: 4, lsx: 4 }
const STORES = { s32i: 4, 's32i.n': 4, s16i: 2, s8i: 1, ssi: 4, ssx: 4 }
const float = new Float32Array(1)
const floatBits = new Int32Array(float.buffer)

const real = (bits) => {
  floatBits[0] = bits
  return float[0]
}
const double = new Float64Array(1)
const doubleBits = new Int32Array(double.buffer)
const wide = (a, n) => {
  doubleBits[0] = a[n]
  doubleBits[1] = a[n + 1]
  return double[0]
}
const returnWide = (a, value) => {
  double[0] = value
  a[3] = doubleBits[1]
  return doubleBits[0]
}

// libgcc helpers the compiler calls for operations the core lacks. The charge
// is the length of the routine's ordinary path.
const LIBRARY = {
  memcpy: (a, machine) => {
    machine.cycles += 20 + (a[4] >> 1)
    new Uint8Array(machine.view.buffer).copyWithin(a[2], a[3], a[3] + a[4])
  },
  // The firmware sends ranges that do not meet to memcpy; the ROM's own memmove
  // takes eleven cycles for every byte (targets' esp32/services/memmove.cpp).
  memmove: (a, machine) => {
    const meet = a[2] < a[3] + a[4] && a[3] < a[2] + a[4]
    machine.cycles += meet ? 40 + a[4] * 11 : 40 + (a[4] >> 1)
    new Uint8Array(machine.view.buffer).copyWithin(a[2], a[3], a[3] + a[4])
  },
  __floatsidf: (a, machine) => {
    machine.cycles += 35
    return returnWide(a, a[2])
  },
  __fixdfsi: (a, machine) => {
    machine.cycles += 25
    return Math.trunc(wide(a, 2)) | 0
  },
  __muldf3: (a, machine) => {
    machine.cycles += 120
    return returnWide(a, wide(a, 2) * wide(a, 4))
  },
  __adddf3: (a, machine) => {
    machine.cycles += 90
    return returnWide(a, wide(a, 2) + wide(a, 4))
  },
  __extendsfdf2: (a, machine) => {
    machine.cycles += 20
    return returnWide(a, real(a[2]))
  },
  __divsf3: (a, machine) => {
    machine.cycles += 45
    float[0] = real(a[2]) / real(a[3])
    return floatBits[0]
  },
  __fixsfdi: (a, machine) => {
    machine.cycles += 30
    const whole = BigInt(Math.trunc(real(a[2])))
    a[3] = Number(BigInt.asIntN(32, whole >> 32n))
    return Number(BigInt.asIntN(32, whole))
  },
  memset: (a, machine) => {
    machine.cycles += 20 + (a[4] >> 1)
    new Uint8Array(machine.view.buffer).fill(a[3], a[2], a[2] + a[4])
  },
  _xtos_set_intlevel: (a, machine) => {
    machine.cycles += 14
    machine.level = a[2] & 15
    if (machine.level === 0) machine.spoil()
  },
  sqrtf: (a, machine) => {
    machine.cycles += 45
    float[0] = Math.sqrt(real(a[2]))
    return floatBits[0]
  },
  __subdf3: (a, machine) => {
    machine.cycles += 90
    return returnWide(a, wide(a, 2) - wide(a, 4))
  },
  __divdf3: (a, machine) => {
    machine.cycles += 550
    return returnWide(a, wide(a, 2) / wide(a, 4))
  },
  __truncdfsf2: (a, machine) => {
    machine.cycles += 25
    float[0] = wide(a, 2)
    return floatBits[0]
  },
  __floatdidf: (a, machine) => {
    machine.cycles += 60
    return returnWide(a, a[3] * 4294967296 + (a[2] >>> 0))
  },
  __fixdfdi: (a, machine) => {
    machine.cycles += 60
    const value = Math.trunc(wide(a, 2))
    a[3] = Math.floor(value / 4294967296)
    return value | 0
  },
  __fixunsdfsi: (a, machine) => {
    machine.cycles += 35
    return wide(a, 2) >>> 0
  },
  __floatunsidf: (a, machine) => {
    machine.cycles += 35
    return returnWide(a, a[2] >>> 0)
  }
}

// Comparisons return a number with the sign the operator tests for, and one
// that fails the test when either side is not a number.
for (const [name, unordered] of [
  ['eq', 1],
  ['ne', 1],
  ['lt', 1],
  ['le', 1],
  ['gt', -1],
  ['ge', -1]
]) {
  LIBRARY[`__${name}df2`] = (a, machine) => {
    machine.cycles += 25
    const [x, y] = [wide(a, 2), wide(a, 4)]
    return x < y ? -1 : x > y ? 1 : x === y ? 0 : unordered
  }
}
LIBRARY.__unorddf2 = (a, machine) => {
  machine.cycles += 15
  return Number.isNaN(wide(a, 2)) || Number.isNaN(wide(a, 4)) ? 1 : 0
}

// newlib's mathematics, by its measured order of magnitude.
for (const [name, cycles] of [
  ['cos', 150],
  ['sin', 150],
  ['atan', 180],
  ['exp', 160],
  ['floor', 40],
  ['ceil', 40],
  ['round', 40],
  ['trunc', 30],
  ['nearbyint', 40]
]) {
  LIBRARY[`${name}f`] = (a, machine) => {
    machine.cycles += cycles
    float[0] = (Math[name] ?? Math.round)(real(a[2]))
    return floatBits[0]
  }
  LIBRARY[name] = (a, machine) => {
    machine.cycles += cycles * 15
    return returnWide(a, (Math[name] ?? Math.round)(wide(a, 2)))
  }
}
LIBRARY.sqrt = (a, machine) => {
  machine.cycles += 500
  return returnWide(a, Math.sqrt(wide(a, 2)))
}

// Where the instructions seem to lie: outside the memory image.
const CODE = 0x60000000
// Registers of the chip's devices, which `device` answers for.
const DEVICES = 0x60000000

/** Splits a listing into instructions, code labels and literal values. */
export function parseAssembly(text) {
  const code = []
  const labels = new Map()
  const literals = new Map()
  // Inline assembly names its loops with digits it may define again: `1f` is
  // the next `1:`, `1b` the last one. Each definition gets a name of its own.
  const digits = new Map()
  // Small constants in read-only data, as bytes by label.
  const data = new Map()
  // How far each of them is aligned, in bytes, as the assembler takes `.align`.
  const alignments = new Map()
  let alignment = 4
  // The targets a `switch` jumps to, by the label of its table.
  const tables = new Map()
  let bytes = null
  let table = null
  // Which function an instruction is part of, and whether the linker is told to
  // keep that one in on-chip memory.
  let owner = ''
  let section = '.text'
  const numbered = (digit, ahead) => `.L${digit}@${(digits.get(digit) ?? 0) + ahead}`
  for (const raw of text.split('\n')) {
    let line = raw.replace(/#.*$/, '').trim()
    if (!line) continue
    const digit = /^(\d+):\s*(.*)$/.exec(line)
    if (digit) {
      digits.set(digit[1], (digits.get(digit[1]) ?? 0) + 1)
      labels.set(numbered(digit[1], 0), code.length)
      line = digit[2]
      if (!line) continue
    }
    const label = /^([^\s:]+):$/.exec(line)
    if (label) {
      labels.set(label[1], code.length)
      if (!label[1].startsWith('.L')) owner = label[1]
      bytes = []
      data.set(label[1], bytes)
      alignments.set(label[1], alignment)
      alignment = 4
      table = label[1]
      continue
    }
    const literal = /^\.literal\s+([^,]+),\s*(.+)$/.exec(line)
    if (literal) {
      literals.set(literal[1].trim(), literal[2].trim())
      continue
    }
    const aligned = /^\.(?:b?align)\s+(\d+)/.exec(line)
    if (aligned) alignment = Math.max(4, Number(aligned[1]))
    const value = /^\.(word|short|byte|zero|space)\s+(.+)$/.exec(line)
    if (value && bytes) {
      const size = { word: 4, short: 2, byte: 1 }[value[1]]
      const numbers = value[2].split(',').map(Number)
      if (size === 4 && value[2].startsWith('.L')) tables.set(table, [...(tables.get(table) ?? []), value[2].trim()])
      // Other tables of addresses are of no use here.
      else if (numbers.some(Number.isNaN) || bytes.length > 4096) bytes = null
      else if (size) for (const number of numbers) for (let k = 0; k < size; k++) bytes.push((number >> (k * 8)) & 255)
      else for (let k = 0; k < numbers[0]; k++) bytes.push(0)
    }
    const placed = /^\.(?:section\s+([^\s,]+)|(text)\b)/.exec(line)
    if (placed) section = placed[1] ?? '.text'
    if (line.startsWith('.')) continue
    const [, op, rest] = /^(\S+)\s*(.*)$/.exec(line)
    const args = rest
      ? rest.split(',').map((part) => {
          const arg = part.trim()
          if (arg === 'sp') return { kind: 'a', n: 1 }
          const local = /^(\d+)([fb])$/.exec(arg)
          if (local) return { kind: 's', name: numbered(local[1], local[2] === 'f' ? 1 : 0) }
          const register = /^([abfq])(\d+)$/.exec(arg)
          if (register) return { kind: register[1], n: Number(register[2]) }
          if (/^-?(0x[0-9a-f]+|\d+)$/i.test(arg)) return { kind: 'i', n: arg.startsWith('-') ? -Number(arg.slice(1)) : Number(arg) }
          return { kind: 's', name: arg }
        })
      : []
    code.push({ op, args, text: line, owner, internal: section.startsWith('.iram1') })
  }
  relax(code, labels)
  const callers = new Set(code.filter(({ op }) => op === 'call8' || op === 'callx8').map((line) => line.owner))
  return { code, labels, literals, data, alignments, tables, callers }
}

/**
 * GCC emits every conditional branch as if it reached. The assembler inverts
 * one that does not and hops over a jump, so falling through such a branch is
 * itself a taken branch. Marks those: compares of two operands reach 128
 * bytes, compares with zero 2048. One pass over the unrelaxed sizes, which is
 * close enough for a model that only has to rank layouts.
 */
function relax(code, labels) {
  const offsets = new Int32Array(code.length + 1)
  code.forEach((line, n) => {
    // Vector steps that also load or store and move the pointer take four bytes.
    const size = line.op.endsWith('.n') ? 2 : /^ee\.\w+\..*\.(ld|st)\./.test(line.op) ? 4 : 3
    offsets[n + 1] = offsets[n] + size
    line.block = offsets[n] >> 5
  })
  code.forEach((line, n) => {
    if (!/^b(?!reak)/.test(line.op) && !line.op.startsWith('loop')) return
    const target = labels.get(line.args.at(-1)?.name)
    if (target === undefined) return
    const distance = Math.abs(offsets[target] - offsets[n])
    line.far = distance >= (/^b(eqz|nez|ltz|gez)/.test(line.op) ? 2044 : 124)
  })
}

/** The one code label containing `part`, so callers need not spell a mangled name. */
export function findFunction(program, part) {
  const found = [...program.labels.keys()].filter((name) => !name.startsWith('.L') && name.includes(part))
  if (found.length !== 1) throw new Error(`${part}: ${found.length} functions match`)
  return found[0]
}

// Arithmetic that also moves another register: qu, as, then qa, qx, qy.
const JOINED = /^ee\.v(adds|subs|min|max|mul)\.(s16|u16|s32)\.(ld|st)\.incp$/
// What a processor is up to, all but the interrupts it lets wait.
const STATE = 0x60020

// These overwrite their first register without reading it.
const LOADS_VECTOR = /^ee\.(zero|v?ld|src|andq|orq|xorq|vadds|vsubs|vmin|vmax|vmul\.|srcmb|v?s?mulas.*\.ld)/

export class Machine {
  constructor(program, { bytes = 1 << 22, penalty = null, fetch = null, calls = {}, device = null } = {}) {
    this.program = program
    this.device = device
    this.view = new DataView(new ArrayBuffer(bytes))
    this.penalty = penalty
    this.keptFrom = 0
    this.keptEnd = 0
    this.fetch = fetch
    this.block = -1
    this.calls = { ...LIBRARY, ...calls }
    this.hooks = Object.keys(calls)
    // How often each library routine ran.
    this.routines = {}
    this.f = new Float32Array(16)
    this.b = new Uint8Array(16)
    this.q = Array.from({ length: 8 }, () => new Uint8Array(16))
    this.sar = 0
    // Eight 40-bit accumulators, the byte shift of unaligned loads, and when
    // each vector register's newest value can be read.
    this.qacc = new Float64Array(8)
    this.sarByte = 0
    this.late = new Float64Array(8)
    this.accumulated = 0
    // The one accumulator that sums up all lanes.
    this.accx = 0
    // Which interrupts have to wait: those up to this level.
    this.level = 0
    this.masks = program.code.some(({ op }) => op === 'rsil')
    this.counts = new Uint32Array(program.code.length)
    // Cycles by instruction: what passes from its start to that of the next.
    this.spent = new Float64Array(program.code.length)
    this.last = 0
    this.mark = 0
    this.within = new Map()
    this.symbols = new Map()
    this.constants = 0x400
    this.reset()
  }

  // A task that gets its turn may use the vector unit, and leaves its own numbers
  // in there.
  spoil() {
    for (const lanes of this.q) lanes.fill(0xa5)
    this.qacc.fill(0x5a5a5a)
    this.sarByte = 11
    this.accx = 0x5a5a5a
  }

  reset() {
    this.cycles = 0
    this.instructions = 0
    this.interlocks = 0
    this.branches = 0
    this.memory = 0
    this.counts.fill(0)
    this.spent.fill(0)
    this.mark = 0
  }

  /**
   * The top of a frame belongs to the processor: interrupts and deep calls put
   * registers of the functions further out there, 16 bytes, and 32 in a function
   * that calls others. What a function keeps there is gone at any time.
   */
  spare(address, size) {
    if (address < this.keptEnd && address + size > this.keptFrom)
      throw new Error(`0x${address.toString(16)} is where the processor saves registers, ${this.keptEnd - address} below the frame's end`)
  }

  memoryTouch(address, size, store) {
    this.spare(address, size)
    if (this.penalty) {
      const extra = this.penalty(address, size, store)
      this.cycles += extra
      this.memory += extra
    }
  }

  /** Loads sixteen aligned bytes into a vector register. */
  load(register, address) {
    this.memoryTouch(address, 16, false)
    this.q[register].set(new Uint8Array(this.view.buffer, address, 16))
    this.late[register] = this.cycles + 1
  }

  literal(name) {
    const value = this.program.literals.get(name)
    if (value === undefined) throw new Error(`no literal ${name}`)
    return this.value(value)
  }

  /** A number, or where the constant of that name lies. */
  value(value) {
    if (/^-?(0x[0-9a-f]+|\d+)$/i.test(value)) return Number(value) | 0
    const table = this.program.tables.get(value)
    if (table) {
      if (!this.symbols.has(value))
        this.symbols.set(value, (this.constants += Math.ceil(table.length / 16) * 64) - Math.ceil(table.length / 16) * 64)
      table.forEach((target, n) => this.view.setInt32(this.symbols.get(value) + n * 4, CODE + this.program.labels.get(target), true))
      return this.symbols.get(value)
    }
    const constant = this.program.data.get(value)
    if (constant?.length > 0 && constant.length <= 256) {
      // Below the stack; written again each time, since callers clear memory.
      // No better aligned than it asks to be: a vector loaded from there would
      // come from elsewhere on the board.
      const room = Math.ceil(constant.length / 64) * 64 + 64
      const off = (this.program.alignments.get(value) ?? 4) % 64
      if (!this.symbols.has(value)) this.symbols.set(value, (this.constants += room) - room + off)
      new Uint8Array(this.view.buffer).set(constant, this.symbols.get(value))
      return this.symbols.get(value)
    }
    // An address nothing may dereference: far outside the memory image.
    if (!this.symbols.has(value)) this.symbols.set(value, 0x70000000 + this.symbols.size * 16)
    return this.symbols.get(value)
  }

  /** Calls `symbol` with integer arguments and returns the first result register. */
  call(symbol, args, stack) {
    const start = this.program.labels.get(symbol)
    if (start === undefined) throw new Error(`no function ${symbol}`)
    const a = new Int32Array(16)
    // Callers may have started the clock again.
    this.mark = this.cycles
    this.late.fill(0)
    this.accumulated = 0
    // The lowest stack pointer any function of this call had.
    this.deepest = stack
    a[1] = stack
    // Six arguments go in registers, the rest where the caller's stack ends.
    args.forEach((value, n) => {
      if (n < 6) a[n + 2] = value
      else this.view.setInt32(stack + (n - 6) * 4, value, true)
    })
    this.run(start, a)
    return a[2]
  }

  run(start, a) {
    const { code, labels } = this.program
    const { view, f, b } = this
    const ready = new Float64Array(48)
    let pc = start
    let loop = null
    const slot = (arg) => (arg.kind === 'a' ? arg.n : arg.kind === 'f' ? 16 + arg.n : 32 + arg.n)
    const jump = (name) => {
      const target = labels.get(name)
      if (target === undefined) throw new Error(`no label ${name}`)
      this.cycles += 2
      this.branches += 2
      return target
    }

    const { level } = this

    for (;;) {
      const at = pc
      const line = code[pc++]
      const { op, args, text, far } = line
      if (this.fetch && line.block !== this.block) {
        this.block = line.block
        this.fetch(line)
      }
      this.counts[at]++
      this.spent[this.last] += this.cycles - this.mark
      this.mark = this.cycles
      this.last = at
      this.instructions++
      const reads = op.startsWith('s32') || op.startsWith('s16') || op.startsWith('s8') || op.startsWith('ss') || op.startsWith('b') ? 0 : 1
      let issue = this.cycles
      for (let k = reads; k < args.length; k++) if ('abf'.includes(args[k].kind)) issue = Math.max(issue, ready[slot(args[k])])
      for (const arg of op.startsWith('ee.') ? args : []) {
        if (
          arg.kind === 'q' &&
          this.late[arg.n] > issue &&
          !(arg === args[0] && LOADS_VECTOR.test(op)) &&
          !(arg === args[2] && JOINED.test(op))
        )
          issue = this.late[arg.n]
      }
      this.interlocks += issue - this.cycles
      this.cycles = issue + 1
      if (this.masks && this.level === 0 && op.startsWith('ee.')) throw new Error(`${text} while a task may take the vector unit`)
      const x = args[0]
      const y = args[1]
      const z = args[2]
      const Y = () => (y.kind === 'i' ? y.n : a[y.n])
      const Z = () => (z.kind === 'i' ? z.n : a[z.n])
      const set = (value, latency = 1) => {
        a[x.n] = value
        ready[x.n] = issue + latency
      }
      const setFloat = (value) => {
        f[x.n] = value
        ready[16 + x.n] = issue + 2
      }
      const go = (taken, label) => {
        if (taken) pc = jump(label.name)
        if (far) {
          // Inverted: one more instruction when taken, a hop when not.
          this.cycles += taken ? 1 : 2
          this.branches += taken ? 1 : 2
        }
      }

      if (this.device && y?.kind === 'a' && (op === 'l32i' || op === 's32i') && a[y.n] >>> 0 >= DEVICES) {
        const address = (a[y.n] + Z()) >>> 0
        if (op === 's32i') this.cycles += this.device.write(address, a[x.n], this.cycles)
        else {
          const { value, cycles } = this.device.read(address, this.cycles)
          this.cycles += cycles
          set(value, 2)
        }
      } else if (op in LOADS || op in STORES) {
        const size = LOADS[op] ?? STORES[op]
        const address = (a[y.n] + Z()) >>> 0
        if (address < 64 || address + size > view.byteLength) {
          const before = code.slice(Math.max(0, at - 12), at + 1).map((line) => line.text.replace(/\t/g, ' '))
          throw new Error(`bad address 0x${address.toString(16)}\n${before.join('\n')}`)
        }
        this.memoryTouch(address, size, op in STORES)
        if (op === 'l32i' || op === 'l32i.n') set(view.getInt32(address, true), 2)
        else if (op === 'l16ui') set(view.getUint16(address, true), 2)
        else if (op === 'l16si') set(view.getInt16(address, true), 2)
        else if (op === 'l8ui') set(view.getUint8(address), 2)
        else if (op === 'lsi' || op === 'lsx') setFloat(view.getFloat32(address, true))
        else if (op === 's32i' || op === 's32i.n') view.setInt32(address, a[x.n], true)
        else if (op === 's16i') view.setInt16(address, a[x.n], true)
        else if (op === 's8i') view.setInt8(address, a[x.n])
        else view.setFloat32(address, f[x.n], true)
      } else {
        switch (op) {
          case 'entry':
            this.keptEnd = a[1]
            this.keptFrom = a[1] - (this.program.callers.has(line.owner) ? 32 : 16)
            a[1] -= y.n
            if (a[1] < this.deepest) this.deepest = a[1]
            break
          case 'retw':
          case 'retw.n':
            this.cycles += 2
            if (this.level !== level) throw new Error(`returns with interrupts at level ${this.level}, not ${level}`)
            return
          case 'call8': {
            const callee = new Int32Array(16)
            callee[1] = a[1]
            for (let k = 2; k < 8; k++) callee[k] = a[k + 8]
            // Library routines go by their exact name, a caller's hooks by part of one.
            const hook = x.name in LIBRARY ? x.name : this.hooks.find((part) => x.name.includes(part))
            if (hook) {
              this.routines[hook] = (this.routines[hook] ?? 0) + 1
              const result = this.calls[hook](callee, this)
              if (typeof result === 'number') callee[2] = result
            } else if (labels.has(x.name)) {
              const before = this.cycles
              const { keptFrom, keptEnd } = this
              try {
                this.run(labels.get(x.name), callee)
                this.keptFrom = keptFrom
                this.keptEnd = keptEnd
                this.within.set(x.name, (this.within.get(x.name) ?? 0) + this.cycles - before)
              } catch (error) {
                error.message += `\n  in ${x.name}`
                throw error
              }
            } else
              throw new Error(
                `call to ${x.name}\n${code
                  .slice(Math.max(0, at - 6), at)
                  .map((line) => line.text.replace(/\t/g, ' '))
                  .join('\n')}`
              )
            this.cycles += 2
            for (let k = 2; k < 8; k++) a[k + 8] = callee[k]
            // Where it returned to, and its stack.
            a[8] = 0x80000000 | at
            a[9] = callee[1]
            break
          }
          case 'mov':
          case 'mov.n':
            set(a[y.n])
            break
          case 'movi':
          case 'movi.n':
            // The assembler makes a literal of an address.
            if (y.kind === 's') set(this.value(y.name), 2)
            else set(y.n)
            break
          case 'l32r':
            set(this.literal(y.name), 2)
            break
          case 'jx':
            pc = a[x.n] - CODE
            this.cycles += 2
            this.branches += 2
            break
          case 'add':
          case 'add.n':
          case 'addi':
          case 'addi.n':
          case 'addmi':
            set(a[y.n] + Z())
            break
          case 'addx2':
            set((a[y.n] << 1) + a[z.n])
            break
          case 'addx4':
            set((a[y.n] << 2) + a[z.n])
            break
          case 'addx8':
            set((a[y.n] << 3) + a[z.n])
            break
          case 'sub':
            set(a[y.n] - a[z.n])
            break
          case 'subx2':
            set((a[y.n] << 1) - a[z.n])
            break
          case 'subx4':
            set((a[y.n] << 2) - a[z.n])
            break
          case 'subx8':
            set((a[y.n] << 3) - a[z.n])
            break
          case 'neg':
            set(-a[y.n])
            break
          case 'abs':
            set(Math.abs(a[y.n]))
            break
          case 'and':
            set(a[y.n] & a[z.n])
            break
          case 'or':
            set(a[y.n] | a[z.n])
            break
          case 'xor':
            set(a[y.n] ^ a[z.n])
            break
          case 'min':
            set(Math.min(a[y.n], a[z.n]))
            break
          case 'max':
            set(Math.max(a[y.n], a[z.n]))
            break
          case 'minu':
            set(Math.min(a[y.n] >>> 0, a[z.n] >>> 0))
            break
          case 'maxu':
            set(Math.max(a[y.n] >>> 0, a[z.n] >>> 0))
            break
          case 'nsau':
            set(Math.clz32(a[y.n]))
            break
          case 'nsa':
            set(Math.clz32(a[y.n] ^ (a[y.n] >> 31)) - 1)
            break
          case 'saltu':
            set(a[y.n] >>> 0 < a[z.n] >>> 0 ? 1 : 0)
            break
          case 'salt':
            set(a[y.n] < a[z.n] ? 1 : 0)
            break
          case 'sext': {
            const drop = 31 - z.n
            set((a[y.n] << drop) >> drop)
            break
          }
          case 'clamps':
            set(Math.max(-(2 ** z.n), Math.min(2 ** z.n - 1, a[y.n])))
            break
          case 'slli':
            set(z.n > 31 ? 0 : a[y.n] << z.n)
            break
          case 'srli':
            set(a[y.n] >>> z.n)
            break
          case 'srai':
            set(a[y.n] >> z.n)
            break
          case 'extui':
            set((a[y.n] >>> z.n) & (2 ** args[3].n - 1))
            break
          case 'ssl':
            this.sar = 32 - (a[x.n] & 31)
            break
          case 'ssr':
            this.sar = a[x.n] & 31
            break
          case 'ssai':
            this.sar = x.n
            break
          case 'sll':
            set(this.sar === 0 ? 0 : a[y.n] << (32 - this.sar))
            break
          case 'srl':
            set(this.sar > 31 ? 0 : a[y.n] >>> this.sar)
            break
          case 'sra':
            set(a[y.n] >> Math.min(31, this.sar))
            break
          case 'src':
            set(Number(BigInt.asIntN(32, ((BigInt(a[y.n] >>> 0) << 32n) | BigInt(a[z.n] >>> 0)) >> BigInt(this.sar))))
            break
          case 'mull':
            set(Math.imul(a[y.n], a[z.n]), 2)
            break
          case 'mulsh':
            set(Number(BigInt.asIntN(32, (BigInt(a[y.n]) * BigInt(a[z.n])) >> 32n)), 2)
            break
          case 'muluh':
            set(Number(BigInt.asIntN(32, (BigInt(a[y.n] >>> 0) * BigInt(a[z.n] >>> 0)) >> 32n)), 2)
            break
          // The divider takes 3 to 13 cycles by the size of its operands.
          case 'quos':
            this.cycles += 12
            set(a[z.n] === 0 ? 0 : (a[y.n] / a[z.n]) | 0, 2)
            break
          case 'rems':
            this.cycles += 12
            set(a[z.n] === 0 ? 0 : a[y.n] % a[z.n], 2)
            break
          case 'quou':
            this.cycles += 12
            set(a[z.n] === 0 ? 0 : Math.trunc((a[y.n] >>> 0) / (a[z.n] >>> 0)), 2)
            break
          case 'remu':
            this.cycles += 12
            set(a[z.n] === 0 ? 0 : (a[y.n] >>> 0) % (a[z.n] >>> 0), 2)
            break
          case 'mul16u':
            set(Math.imul(a[y.n] & 65535, a[z.n] & 65535), 2)
            break
          case 'mul16s':
            set(Math.imul((a[y.n] << 16) >> 16, (a[z.n] << 16) >> 16), 2)
            break
          case 'moveqz':
            if (a[z.n] === 0) set(a[y.n])
            break
          case 'movnez':
            if (a[z.n] !== 0) set(a[y.n])
            break
          case 'movltz':
            if (a[z.n] < 0) set(a[y.n])
            break
          case 'movgez':
            if (a[z.n] >= 0) set(a[y.n])
            break
          case 'movt':
            if (b[z.n]) set(a[y.n])
            break
          case 'movf':
            if (!b[z.n]) set(a[y.n])
            break
          case 'j':
            pc = jump(x.name)
            break
          case 'beqz':
          case 'beqz.n':
            go(a[x.n] === 0, y)
            break
          case 'bnez':
          case 'bnez.n':
            go(a[x.n] !== 0, y)
            break
          case 'bltz':
            go(a[x.n] < 0, y)
            break
          case 'bgez':
            go(a[x.n] >= 0, y)
            break
          case 'beq':
          case 'beqi':
            go(a[x.n] === Y(), z)
            break
          case 'bne':
          case 'bnei':
            go(a[x.n] !== Y(), z)
            break
          case 'blt':
          case 'blti':
            go(a[x.n] < Y(), z)
            break
          case 'bge':
          case 'bgei':
            go(a[x.n] >= Y(), z)
            break
          case 'bltu':
          case 'bltui':
            go(a[x.n] >>> 0 < Y() >>> 0, z)
            break
          case 'bgeu':
          case 'bgeui':
            go(a[x.n] >>> 0 >= Y() >>> 0, z)
            break
          case 'bany':
            go((a[x.n] & a[y.n]) !== 0, z)
            break
          case 'bnone':
            go((a[x.n] & a[y.n]) === 0, z)
            break
          case 'ball':
            go((a[x.n] & a[y.n]) === a[y.n], z)
            break
          case 'bnall':
            go((a[x.n] & a[y.n]) !== a[y.n], z)
            break
          case 'bbsi':
            go(((a[x.n] >>> y.n) & 1) === 1, z)
            break
          case 'bbci':
            go(((a[x.n] >>> y.n) & 1) === 0, z)
            break
          // The bit's number in a register, of which the low five bits count.
          case 'bbs':
            go(((a[x.n] >>> (a[y.n] & 31)) & 1) === 1, z)
            break
          case 'bbc':
            go(((a[x.n] >>> (a[y.n] & 31)) & 1) === 0, z)
            break
          case 'bt':
            go(b[x.n] === 1, y)
            break
          case 'bf':
            go(b[x.n] === 0, y)
            break
          case 'loop':
          case 'loopgtz':
          case 'loopnez': {
            const end = labels.get(y.name)
            const trips = a[x.n]
            if ((op === 'loopgtz' && trips <= 0) || (op === 'loopnez' && trips === 0)) pc = jump(y.name)
            else loop = { start: pc, end, left: trips - 1 }
            break
          }
          case 'wfr':
            floatBits[0] = a[y.n]
            setFloat(float[0])
            break
          case 'rfr':
            float[0] = f[y.n]
            set(floatBits[0], 2)
            break
          case 'mov.s':
            setFloat(f[y.n])
            break
          case 'movt.s':
            if (b[z.n]) setFloat(f[y.n])
            break
          case 'movf.s':
            if (!b[z.n]) setFloat(f[y.n])
            break
          case 'moveqz.s':
            if (a[z.n] === 0) setFloat(f[y.n])
            break
          case 'movnez.s':
            if (a[z.n] !== 0) setFloat(f[y.n])
            break
          case 'movltz.s':
            if (a[z.n] < 0) setFloat(f[y.n])
            break
          case 'movgez.s':
            if (a[z.n] >= 0) setFloat(f[y.n])
            break
          case 'const.s':
            setFloat([0, 1, 2, 0.5][y.n])
            break
          case 'add.s':
            setFloat(f[y.n] + f[z.n])
            break
          case 'sub.s':
            setFloat(f[y.n] - f[z.n])
            break
          case 'mul.s':
            setFloat(f[y.n] * f[z.n])
            break
          case 'madd.s':
            setFloat(f[x.n] + f[y.n] * f[z.n])
            break
          case 'msub.s':
            setFloat(f[x.n] - f[y.n] * f[z.n])
            break
          case 'neg.s':
            setFloat(-f[y.n])
            break
          case 'abs.s':
            setFloat(Math.abs(f[y.n]))
            break
          case 'float.s':
            setFloat(a[y.n] / 2 ** z.n)
            break
          case 'ufloat.s':
            setFloat((a[y.n] >>> 0) / 2 ** z.n)
            break
          case 'trunc.s':
            set(Math.max(-2147483648, Math.min(2147483647, Math.trunc(f[y.n] * 2 ** z.n))), 2)
            break
          case 'olt.s':
            b[x.n] = f[y.n] < f[z.n] ? 1 : 0
            break
          case 'ole.s':
            b[x.n] = f[y.n] <= f[z.n] ? 1 : 0
            break
          case 'oeq.s':
            b[x.n] = f[y.n] === f[z.n] ? 1 : 0
            break
          case 'ult.s':
            b[x.n] = f[y.n] >= f[z.n] ? 0 : 1
            break
          case 'ule.s':
            b[x.n] = f[y.n] > f[z.n] ? 0 : 1
            break
          case 'un.s':
            b[x.n] = Number.isNaN(f[y.n]) || Number.isNaN(f[z.n]) ? 1 : 0
            break
          // Vector instructions (PIE). Loads and products are ready one cycle
          // late; `ready` tracks general registers only, so the vector ones
          // are kept in `late`.
          case 'ee.zero.q':
            this.q[x.n].fill(0)
            break
          case 'ee.zero.qacc':
            this.qacc.fill(0)
            break
          case 'ee.vld.128.ip':
          case 'ee.vld.128.xp':
          case 'ee.ld.128.usar.ip': {
            const from = a[y.n]
            this.load(x.n, from & ~15)
            if (op === 'ee.ld.128.usar.ip') this.sarByte = from & 15
            a[y.n] += Z()
            ready[y.n] = issue + 1
            break
          }
          case 'ee.vldbc.16':
          case 'ee.vldbc.16.ip': {
            this.memoryTouch(a[y.n], 2, false)
            new Uint16Array(this.q[x.n].buffer).fill(view.getUint16(a[y.n] & ~1, true))
            this.late[x.n] = this.cycles + 1
            if (z) a[y.n] += z.n
            ready[y.n] = issue + 1
            break
          }
          case 'ee.vldbc.32':
          case 'ee.vldbc.32.ip': {
            this.memoryTouch(a[y.n], 4, false)
            new Uint32Array(this.q[x.n].buffer).fill(view.getUint32(a[y.n] & ~3, true))
            this.late[x.n] = this.cycles + 1
            if (z) a[y.n] += z.n
            ready[y.n] = issue + 1
            break
          }
          case 'ee.vst.128.ip':
          case 'ee.vst.128.xp': {
            const address = a[y.n] & ~15
            this.memoryTouch(address, 16, true)
            new Uint8Array(view.buffer).set(this.q[x.n], address)
            a[y.n] += Z()
            ready[y.n] = issue + 1
            break
          }
          case 'ee.movi.32.q':
            new Int32Array(this.q[x.n].buffer)[z.n] = a[y.n]
            this.late[x.n] = this.cycles + 1
            break
          case 'ee.src.q': {
            const joined = new Uint8Array(32)
            joined.set(this.q[y.n], 0)
            joined.set(this.q[z.n], 16)
            this.q[x.n].set(joined.subarray(this.sarByte, this.sarByte + 16))
            break
          }
          case 'ee.src.q.qup': {
            const joined = new Uint8Array(32)
            joined.set(this.q[y.n], 0)
            joined.set(this.q[z.n], 16)
            this.q[y.n].set(this.q[z.n])
            this.q[x.n].set(joined.subarray(this.sarByte, this.sarByte + 16))
            break
          }
          case 'ee.andq':
          case 'ee.orq':
          case 'ee.xorq': {
            const p = new Uint32Array(this.q[y.n].buffer)
            const r = new Uint32Array(this.q[z.n].buffer)
            const to = new Uint32Array(this.q[x.n].buffer)
            for (let k = 0; k < 4; k++) to[k] = op === 'ee.andq' ? p[k] & r[k] : op === 'ee.orq' ? p[k] | r[k] : p[k] ^ r[k]
            break
          }
          case 'ee.vadds.s16.ld.incp':
          case 'ee.vadds.s32.ld.incp':
          case 'ee.vsubs.s32.ld.incp':
          case 'ee.vmin.s32.ld.incp':
          case 'ee.vmax.s32.ld.incp':
          case 'ee.vsubs.s16.ld.incp':
          case 'ee.vmin.s16.ld.incp':
          case 'ee.vmax.s16.ld.incp':
          case 'ee.vmul.s16.ld.incp':
          case 'ee.vmul.u16.ld.incp':
          case 'ee.vadds.s16.st.incp':
          case 'ee.vadds.s32.st.incp':
          case 'ee.vsubs.s32.st.incp':
          case 'ee.vmin.s32.st.incp':
          case 'ee.vmax.s32.st.incp':
          case 'ee.vsubs.s16.st.incp':
          case 'ee.vmin.s16.st.incp':
          case 'ee.vmax.s16.st.incp':
          case 'ee.vmul.s16.st.incp': {
            const address = a[y.n] & ~15
            if (op.includes('.st.')) {
              this.memoryTouch(address, 16, true)
              new Uint8Array(view.buffer).set(this.q[x.n], address)
            }
            this.arithmetic(op.slice(0, -8), z.n, args[3].n, args[4].n)
            if (op.includes('.ld.')) this.load(x.n, address)
            a[y.n] += 16
            ready[y.n] = issue + 1
            break
          }
          case 'ee.vld.l.64.ip':
          case 'ee.vld.h.64.ip': {
            const address = a[y.n] & ~7
            this.memoryTouch(address, 8, false)
            this.q[x.n].set(new Uint8Array(view.buffer, address, 8), op === 'ee.vld.h.64.ip' ? 8 : 0)
            this.late[x.n] = this.cycles + 1
            a[y.n] += z.n
            ready[y.n] = issue + 1
            break
          }
          // One word from a table, at the index in one 16-bit lane.
          case 'ee.ldxq.32': {
            const lane = new Uint16Array(this.q[y.n].buffer)[args[4].n]
            const address = (a[z.n] + lane * 4) & ~3
            this.memoryTouch(address, 4, false)
            new Uint32Array(this.q[x.n].buffer)[args[3].n] = view.getUint32(address, true)
            this.late[x.n] = this.cycles + 1
            break
          }
          case 'ee.ldqa.s16.128.ip': {
            const address = a[x.n] & ~15
            this.memoryTouch(address, 16, false)
            for (let k = 0; k < 8; k++) this.qacc[k] = view.getInt16(address + k * 2, true)
            this.accumulated = this.cycles + 1
            a[x.n] += y.n
            ready[x.n] = issue + 1
            break
          }
          case 'ee.vst.l.64.ip':
          case 'ee.vst.h.64.ip': {
            const address = a[y.n] & ~7
            const half = op === 'ee.vst.h.64.ip' ? 8 : 0
            this.memoryTouch(address, 8, true)
            new Uint8Array(view.buffer).set(this.q[x.n].subarray(half, half + 8), address)
            a[y.n] += z.n
            ready[y.n] = issue + 1
            break
          }
          // One word to a table, at the index in one 16-bit lane.
          case 'ee.stxq.32': {
            const lane = new Int16Array(this.q[y.n].buffer)[args[4].n]
            const address = (a[z.n] + lane * 4) & ~3
            this.memoryTouch(address, 4, true)
            view.setUint32(address, new Uint32Array(this.q[x.n].buffer)[args[3].n], true)
            break
          }
          // Shifts a pair of registers while the next sixteen bytes load.
          case 'ee.src.q.ld.ip': {
            const [low, high] = [this.q[args[3].n], this.q[args[4].n]]
            const joined = new Uint8Array(32)
            joined.set(low, 0)
            joined.set(high, 16)
            low.set(joined.subarray(this.sarByte, this.sarByte + 16))
            this.load(x.n, a[y.n] & ~15)
            a[y.n] += z.n
            ready[y.n] = issue + 1
            break
          }
          // Scales what is not above zero.
          case 'ee.vrelu.s16': {
            const lanes = new Int16Array(this.q[x.n].buffer)
            for (let k = 0; k < 8; k++) if (lanes[k] <= 0) lanes[k] = Math.imul(lanes[k], (a[y.n] << 16) >> 16) >> (a[z.n] & 31)
            this.late[x.n] = this.cycles + 1
            break
          }
          case 'ee.movi.32.a':
            a[y.n] = new Int32Array(this.q[x.n].buffer)[z.n]
            ready[y.n] = issue + 2
            break
          case 'ee.zero.accx':
            this.accx = 0
            break
          case 'ee.vmulas.s16.accx': {
            const p = new Int16Array(this.q[x.n].buffer)
            const r = new Int16Array(this.q[y.n].buffer)
            for (let k = 0; k < 8; k++) this.accx += p[k] * r[k]
            this.accumulated = this.cycles + 1
            break
          }
          case 'ee.srs.accx': {
            const wait = Math.max(0, this.accumulated - (this.cycles - 1))
            this.cycles += wait
            this.interlocks += wait
            this.accx = Math.floor(this.accx / 2 ** (a[y.n] & 63))
            set(Math.max(-2147483648, Math.min(2147483647, this.accx)), 2)
            break
          }
          case 'ee.vmul.u8': {
            const [p, r, to] = [this.q[y.n], this.q[z.n], this.q[x.n]]
            for (let k = 0; k < 16; k++) to[k] = (p[k] * r[k]) >> this.sar
            this.late[x.n] = this.cycles + 1
            break
          }
          case 'ee.vcmp.gt.s8':
          case 'ee.vcmp.eq.s8': {
            const p = new Int8Array(this.q[y.n].buffer)
            const r = new Int8Array(this.q[z.n].buffer)
            const to = this.q[x.n]
            for (let k = 0; k < 16; k++) to[k] = (op === 'ee.vcmp.gt.s8' ? p[k] > r[k] : p[k] === r[k]) ? 255 : 0
            break
          }
          case 'ee.notq':
            for (let k = 0; k < 16; k++) this.q[x.n][k] = ~this.q[y.n][k]
            break
          case 'ee.vadds.s32':
          case 'ee.vsubs.s32':
          case 'ee.vmin.s32':
          case 'ee.vmax.s32':
          case 'ee.vcmp.gt.s32':
          case 'ee.vcmp.eq.s32':
          case 'ee.vcmp.gt.s16':
          case 'ee.vcmp.eq.s16':
          case 'ee.vadds.s16':
          case 'ee.vsubs.s16':
          case 'ee.vmin.s16':
          case 'ee.vmax.s16':
          case 'ee.vmul.s16':
            this.arithmetic(op, x.n, y.n, z.n)
            break
          case 'ee.vmul.u16':
            this.arithmetic(op, x.n, y.n, z.n)
            break
          case 'ee.vmulas.s16.qacc':
          case 'ee.vsmulas.s16.qacc':
          case 'ee.vmulas.s16.qacc.ld.ip':
          case 'ee.vmulas.s16.qacc.ld.xp':
          case 'ee.vsmulas.s16.qacc.ld.incp': {
            // Plain: qx, qy[, lane]. With a load: qu, as, [step,] qx, qy[, lane].
            const at = op.includes('.ld.') ? (op.endsWith('.incp') ? 2 : 3) : 0
            const p = new Int16Array(this.q[args[at].n].buffer)
            const r = new Int16Array(this.q[args[at + 1].n].buffer)
            const lane = op.startsWith('ee.vsmulas') ? args[at + 2].n : -1
            for (let k = 0; k < 8; k++) this.qacc[k] += p[k] * r[lane < 0 ? k : lane]
            if (at > 0) {
              this.load(x.n, a[y.n] & ~15)
              a[y.n] += op.endsWith('.incp') ? 16 : Z()
              ready[y.n] = issue + 1
            }
            this.accumulated = this.cycles + 1
            break
          }
          case 'ee.srcmb.s16.qacc': {
            const to = new Int16Array(this.q[x.n].buffer)
            const wait = Math.max(0, this.accumulated - (this.cycles - 1))
            this.cycles += wait
            this.interlocks += wait
            for (let k = 0; k < 8; k++) {
              this.qacc[k] = Math.floor(this.qacc[k] / 2 ** (a[y.n] & 63))
              to[k] = Math.max(-32768, Math.min(32767, this.qacc[k]))
            }
            this.late[x.n] = this.cycles + 1
            break
          }
          case 'ee.vzip.8':
          case 'ee.vzip.16':
          case 'ee.vzip.32': {
            const size = Number(op.slice(8)) / 8
            const joined = new Uint8Array(32)
            for (let k = 0; k < 16 / size; k++) {
              joined.set(this.q[x.n].subarray(k * size, k * size + size), k * size * 2)
              joined.set(this.q[y.n].subarray(k * size, k * size + size), k * size * 2 + size)
            }
            this.q[x.n].set(joined.subarray(0, 16))
            this.q[y.n].set(joined.subarray(16))
            break
          }
          case 'ee.vunzip.8':
          case 'ee.vunzip.16':
          case 'ee.vunzip.32': {
            const size = Number(op.slice(10)) / 8
            const joined = new Uint8Array(32)
            joined.set(this.q[x.n], 0)
            joined.set(this.q[y.n], 16)
            for (let k = 0; k < 16; k++) {
              const from = Math.floor(k / size) * size * 2 + (k % size)
              this.q[x.n][k] = joined[from]
              this.q[y.n][k] = joined[from + size]
            }
            break
          }
          case 'wsr.sar':
            this.sar = a[x.n] & 63
            break
          case 'wur.sar_byte':
            this.sarByte = a[x.n] & 15
            break
          case 'rsil':
            set(STATE | this.level)
            this.level = y.n
            break
          case 'wsr.ps':
            if ((a[x.n] & ~15) !== STATE) throw new Error(`${text} with 0x${(a[x.n] >>> 0).toString(16)}, which no rsil gave`)
            this.level = a[x.n] & 15
            if (this.level === 0) this.spoil()
            break
          case 'nop':
          case 'nop.n':
          case 'memw':
          case 'rsync':
            break
          default:
            throw new Error(`unsupported instruction: ${text}`)
        }
      }
      if (loop && pc === loop.end) {
        if (loop.left > 0) {
          loop.left--
          pc = loop.start
        } else loop = null
      }
    }
  }

  /** All lanes at once, eight of 16 bits or four of 32: q[to] = q[from] op q[by]. */
  arithmetic(op, to, from, by) {
    const wide = op.endsWith('.s32')
    const Lanes = wide ? Int32Array : Int16Array
    const least = wide ? -2147483648 : -32768
    const p = new Lanes(this.q[from].buffer)
    const r = new Lanes(this.q[by].buffer)
    const out = new Lanes(this.q[to].buffer)
    const name = op.slice(3, op.lastIndexOf('.'))
    for (let k = 0; k < out.length; k++) {
      if (name === 'vmin') out[k] = Math.min(p[k], r[k])
      else if (name === 'vmax') out[k] = Math.max(p[k], r[k])
      else if (name === 'vcmp.gt') out[k] = p[k] > r[k] ? -1 : 0
      else if (name === 'vcmp.eq') out[k] = p[k] === r[k] ? -1 : 0
      else if (op === 'ee.vmul.s16') out[k] = Math.floor((p[k] * r[k]) / 2 ** this.sar)
      else if (op === 'ee.vmul.u16') out[k] = Math.floor(((p[k] & 65535) * (r[k] & 65535)) / 2 ** this.sar)
      else if (name === 'vadds') out[k] = Math.max(least, Math.min(-1 - least, p[k] + r[k]))
      else if (name === 'vsubs') out[k] = Math.max(least, Math.min(-1 - least, p[k] - r[k]))
      else throw new Error(`no such arithmetic: ${op}`)
    }
    if (name === 'vmul') this.late[to] = this.cycles + 1
  }

  /** Every function that ran: how often, and the cycles it spent itself. */
  profile() {
    const { labels } = this.program
    const starts = [...labels].filter(([name]) => !name.startsWith('.')).sort((x, y) => x[1] - y[1])
    return starts
      .map(([name, from], n) => {
        const to = starts[n + 1]?.[1] ?? this.spent.length
        const cycles = this.spent.subarray(from, to).reduce((sum, value) => sum + value, 0)
        // What of it went to the 128-bit instructions.
        let vector = 0
        for (let at = from; at < to; at++) if (this.program.code[at].text.trimStart().startsWith('ee.')) vector += this.spent[at]
        // `within` counts what a function called as well. An outermost call is
        // missing from it, and a recursive one counts more than once.
        return { name, calls: this.counts[from], cycles, vector, within: this.within.get(name) ?? 0 }
      })
      .filter((entry) => entry.cycles > 0)
      .sort((x, y) => y.cycles - x.cycles)
  }

  /** The executed instructions of `symbol` with their counts divided by `runs`. */
  annotate(symbol, runs = 1, atLeast = 1) {
    const { code, labels } = this.program
    const names = new Map()
    for (const [name, index] of labels) names.set(index, [...(names.get(index) ?? []), name])
    const lines = []
    for (let at = labels.get(symbol); at < code.length; at++) {
      for (const name of names.get(at) ?? []) {
        if (!name.startsWith('.L') && name !== symbol) return lines.join('\n')
        if (this.counts[at] >= atLeast * runs) lines.push(`${name}:`)
      }
      if (this.counts[at] >= atLeast * runs)
        lines.push(`${(this.counts[at] / runs).toFixed(0).padStart(8)}  ${code[at].text.replace(/\t/g, ' ')}`)
    }
    return lines.join('\n')
  }
}
