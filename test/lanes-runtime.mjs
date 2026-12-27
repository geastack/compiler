// Runs `runtime/gea_lanes.h` against a reference in JavaScript: programs over
// runs of 16-bit lanes, written by hand and at random, first as the scalar code
// every other machine gets, then as the asm loops of the ESP32-S3 and the
// ESP32-S31, instruction by instruction. That half needs the compilers of an
// ESP-IDF installation.
//
//   node test/lanes-runtime.mjs [--chip=ESP32-S31] [--listing] [--costs]
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { RiscvMachine } from '../scripts/riscv-machine.mjs'
import { Machine, parseAssembly } from '../scripts/xtensa-cycles.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const runtime = path.join(here, '../src/targets/cpp/runtime')
const SIZE = 1 << 15

let seed = 7
const random = (n) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) | 0
  return (seed >>> 8) % n
}

const load = (value) => ({ op: 'load', value })
const constant = (value) => ({ op: 'constant', value })
const splat = (value) => ({ op: 'splat', value })
const two = (op, a, b, value = 0) => ({ op, a, b, value })
const sum = (value, ...terms) => ({ op: 'sum', terms, value })
const store = (value, a) => ({ op: 'store', value, a })
const both = (value, a, b) => ({ op: 'both', value, a, b })
const second = (a) => ({ op: 'second', a })
const stream = (element, start, written = false, stride = 1) => ({ element, start, written, stride, every: 1 })
// Groups of eight with room for others between them.
const groups = (start, every, written = true) => ({ element: 'i16', start, written, stride: 1, every })
const pairs = (start, written = false) => stream('i16', start, written, 2)
const i16 = (start) => stream('i16', start)

// Each: nodes, streams (starts in elements), scalars, tables, turns.
const programs = [
  // One row of a pressure sweep: five loads, a weighted sum, two saturated adds.
  {
    name: 'sweep',
    nodes: [
      load(0),
      load(1),
      load(2),
      load(3),
      load(4),
      sum(7, [1, -1, 55], [0, -1, -55], [3, -1, 55], [2, -1, -55], [4, -1, -55]),
      two('add', 0, 5),
      store(5, 6),
      two('sub', 1, 5),
      store(6, 8)
    ],
    streams: [i16(0), i16(1032), i16(2064), i16(3096), i16(4128), stream('i16', 0, true), stream('i16', 1032, true)],
    scalars: [],
    tables: [],
    count: 83
  },
  // The neighbour to the right is never on the boundary.
  {
    name: 'neighbours',
    nodes: [load(0), load(1), two('sub', 1, 0), constant(3), two('product', 2, 3, 2), store(2, 4)],
    streams: [i16(80), i16(81), stream('i16', 2000, true)],
    scalars: [],
    tables: [],
    count: 400
  },
  {
    name: 'bytes',
    nodes: [load(0), splat(0), two('product', 0, 1, 6), constant(255), two('min', 2, 3), store(1, 4)],
    streams: [stream('u8', 24), stream('u8', 4096, true)],
    scalars: [77],
    tables: [],
    count: 131
  },
  {
    name: 'table',
    nodes: [
      load(0),
      constant(1023),
      two('bitAnd', 0, 1),
      { op: 'gather', a: 2, c: 1023, value: 0 },
      load(1),
      two('add', 3, 4),
      store(2, 5)
    ],
    streams: [i16(8), i16(808), stream('i16', 1608, true)],
    scalars: [],
    tables: [{ element: 'i16', start: 6000, size: 1024 }],
    count: 90
  },
  {
    name: 'choice',
    nodes: [load(0), load(1), two('greater', 0, 1), constant(100), { op: 'select', a: 2, b: 0, c: 3 }, store(2, 4)],
    streams: [i16(8), i16(808), stream('i16', 1608, true)],
    scalars: [],
    tables: [],
    count: 90
  },
  // A store the next turn reads: eight at once would see something else.
  {
    name: 'chain',
    nodes: [load(0), constant(1), two('add', 0, 1), store(1, 2)],
    streams: [i16(8), stream('i16', 9, true)],
    scalars: [],
    tables: [],
    count: 60
  },
  // Weight and momentum of one corner, side by side, and read back.
  {
    name: 'packed',
    nodes: [load(0), load(1), sum(5, [0, 1, 1]), both(2, 0, 2)],
    streams: [i16(8), i16(808), pairs(1600, true)],
    scalars: [],
    tables: [],
    count: 256
  },
  {
    name: 'unpacked',
    nodes: [{ op: 'first', value: 0 }, second(0), sum(3, [0, 1, 1]), store(1, 2)],
    streams: [pairs(1600), stream('i16', 3200, true)],
    scalars: [],
    tables: [],
    count: 256
  },
  // Swapped in place: what was read first must not see the store.
  {
    name: 'swap',
    nodes: [load(0), load(1), store(2, 1), store(3, 0)],
    streams: [i16(8), i16(808), stream('i16', 8, true), stream('i16', 808, true)],
    scalars: [],
    tables: [],
    count: 70
  },
  // Three values from each one read, close together, and read back that way.
  {
    name: 'spread',
    nodes: [
      load(0),
      load(1),
      two('add', 0, 1),
      constant(3),
      two('product', 2, 3, 2),
      store(2, 2),
      store(3, 0),
      store(4, 4),
      load(5),
      store(6, 8)
    ],
    streams: [i16(8), i16(9), groups(2000, 3), groups(2008, 3), groups(2016, 3), groups(800, 5, false), groups(4000, 2)],
    scalars: [],
    tables: [],
    count: 91,
    together: true
  },
  // Not in the order they lie in, and one of them missing; the bases are apart.
  {
    name: 'scattered',
    nodes: [load(0), load(1), store(2, 0), store(3, 1), two('sub', 0, 1), store(4, 4)],
    streams: [i16(8), stream('u8', 9000), groups(2024, 4), groups(2000, 4), groups(2016, 4)],
    scalars: [],
    tables: [],
    count: 77
  },
  {
    name: 'scattered together',
    nodes: [load(0), load(1), store(2, 0), store(3, 1), two('sub', 0, 1), store(4, 4)],
    streams: [i16(8), stream('u8', 9000), groups(2024, 4), groups(2000, 4), groups(2016, 4)],
    scalars: [],
    tables: [],
    count: 77,
    together: true
  }
]

// The last ones hold more values and weights at once than there are registers.
for (let n = 0; n < 56; n++) {
  const crowded = n >= 36
  const loads = crowded ? 5 + random(2) : 1 + random(5)
  const nodes = []
  const streams = []
  // Runs of pairs among the loads, and a store of one.
  const paired = n % 3 === 0
  for (let k = 0; k < loads; k++) {
    streams.push(
      random(4) === 0
        ? stream('u8', 12288 + k * 640 + (random(2) ? random(3) * 8 : random(9)))
        : i16(k * 1000 + (random(3) ? 8 : random(12)))
    )
    nodes.push(load(k))
  }
  if (paired) {
    streams.push(pairs(6200 + (random(2) ? 0 : random(9))))
    nodes.push({ op: 'first', value: streams.length - 1 }, second(nodes.length))
  }
  const scalars = [random(4000) - 2000, random(200)]
  nodes.push(splat(0), constant(random(3000) - 1500), splat(1))
  const any = () => random(nodes.length)
  for (let k = crowded ? 14 + random(14) : 2 + random(9); k > 0; k--) {
    const kind = random(9)
    if (kind < 5) nodes.push(two(['add', 'sub', 'min', 'max', 'greater'][kind], any(), any()))
    else if (kind === 5) nodes.push(two(['bitAnd', 'bitOr', 'bitXor'][random(3)], any(), any()))
    else if (kind === 6) nodes.push(two('product', any(), any(), 16))
    else if (kind === 7) nodes.push({ op: 'select', a: nodes.push(two('greater', any(), any())) - 1, b: any(), c: any() })
    else
      nodes.push(
        sum(random(18), ...Array.from({ length: 1 + random(5) }, () => (random(2) ? [any(), any(), 1] : [any(), -1, random(400) - 200])))
      )
  }
  for (let k = 1 + random(2); k > 0; k--) {
    streams.push(stream('i16', 5000 + k * 500 + (random(8) ? 0 : 3), true))
    nodes.push(store(streams.length - 1, nodes.length - 1 - random(2)))
    if (nodes[nodes.length - 1].a < 0 || nodes[nodes[nodes.length - 1].a].op === 'store') nodes[nodes.length - 1].a = 0
  }
  if (paired) {
    streams.push(pairs(7200, true))
    nodes.push(both(streams.length - 1, nodes[nodes.length - 1].a, random(4) ? nodes[nodes.length - 1].a - 1 : nodes[nodes.length - 1].a))
    const last = nodes[nodes.length - 1]
    for (const half of ['a', 'b']) if (last[half] < 0 || nodes[last[half]].op === 'store') last[half] = 0
  }
  programs.push({ name: `random${n}`, nodes, streams, scalars, tables: [], count: 1 + random(220), together: n % 2 === 0 })
}

// Nothing in the loop but a table, whose numbers come as they are.
for (const start of [6000, 6001])
  programs.push({
    name: `bare table at ${start}`,
    nodes: [load(0), { op: 'gather', a: 0, c: 255, value: 0 }, store(1, 1)],
    streams: [stream('u8', 9000), stream('i16', 5000, true)],
    scalars: [],
    tables: [{ element: 'i16', start, size: 256 }],
    count: 90
  })

// Tables that start anywhere, read up to their ends, beside products that shift
// by something of their own, or by nothing.
for (let n = 0; n < 24; n++) {
  const last = [255, 1023, 2047][n % 3]
  const elements = [['i16'], ['i16', 'i16'], ['i16', 'u8'], ['i16', 'i16', 'i16']][(n >> 1) & 3]
  const nodes = [load(0), load(1), constant(last), two('bitAnd', 0, 2), two('bitAnd', 1, 2)]
  nodes.push(constant(77))
  if (n % 4 === 1) nodes.push(two('product', 0, 5, 7 + random(9)))
  const read = elements.map((_, value) => nodes.push({ op: 'gather', a: 3 + (value & 1), c: last, value }) - 1)
  if (n % 4 > 1) nodes.push(two('product', read[0], 5, 7 + random(9)))
  for (const at of read.slice(1)) nodes.push(two('bitXor', nodes.length - 1, at))
  // One of the numbers is wanted again afterwards.
  nodes.push(two('add', nodes.length - 1, 3), store(2, nodes.length))
  programs.push({
    name: `tables${n}`,
    nodes,
    streams: [i16(8 + random(9)), i16(1000), stream('i16', 5000, true)],
    scalars: [],
    tables: elements.map((element, k) => ({
      element,
      start: (element === 'u8' ? 22000 : 6000) + k * 2100 + ((n + k) % 5),
      size: last + 1
    })),
    count: 8 + random(200)
  })
}

// Sums left in a table of pairs wherever a lane says, one half or both. Turns
// that name the same pair add up, and a sum stops at the ends of 16 bits.
const scatter = (a, b, c, table, most) => ({ op: 'scatter', a, b, c, value: table + 16 * most })
for (let n = 0; n < 12; n++) {
  // Few pairs make many turns meet in one.
  const last = [3, 63, 1023][n % 3]
  const nodes = [load(0), load(1), constant(last), two('bitAnd', 0, 2), two('bitAnd', 1, 2), load(2), constant(n % 2 ? 5 : 77)]
  nodes.push(two('product', 5, 6, n % 2 ? 3 : 7))
  nodes.push(scatter(3, 5, 7, 0, last))
  if (n % 4 > 1) nodes.push(scatter(4, n % 4 === 2 ? -1 : 7, n % 4 === 2 ? 5 : -1, 0, last))
  if (n >= 6) nodes.push(scatter(4, 7, 7, 1, last), scatter(3, 3, -1, 1, last))
  // What a turn adds is wanted again afterwards, and so is where.
  if (n % 3 === 0) nodes.push(two('add', 7, 3), store(3, nodes.length))
  programs.push({
    name: `sums${n}`,
    nodes,
    streams: [i16(8 + (n % 5)), i16(1000), i16(2000), stream('i16', 5000, true)].slice(0, n % 3 === 0 ? 4 : 3),
    scalars: [],
    tables: [
      { element: 'i16', start: 6000, size: 2 * last + 2 },
      { element: 'i16', start: 9000, size: 2 * last + 2 }
    ].slice(0, n >= 6 ? 2 : 1),
    count: 8 + random(300)
  })
}

// The corners around a cell: four tables in one array, one lane for all of them.
// With rows of no cells two of the tables are one, and that takes the long way.
for (const [row, last] of [
  [40, 255],
  [1, 255],
  [0, 63],
  [40, 3]
]) {
  const nodes = [load(0), constant(last), two('bitAnd', 0, 1), load(1), load(2), constant(7), two('product', 3, 5, 3)]
  nodes.push(scatter(2, 6, 4, 0, last), scatter(2, 4, 3, 1, last), scatter(2, 3, 6, 2, last), scatter(2, 6, 6, 3, last))
  programs.push({
    name: `corners of rows of ${row}, ${last + 1} cells`,
    nodes,
    streams: [i16(8), i16(1000), i16(2003)],
    scalars: [],
    tables: [0, 1, row, row + 1].map((cell) => ({ element: 'i16', start: 6000 + cell * 2, size: 2 * last + 2 })),
    count: 8 + random(300)
  })
}

// And as water does it: eight sums of weights first, so that every register is
// in use where the corners are reached.
{
  const nodes = [load(0), constant(255), two('bitAnd', 0, 1), load(1), constant(7), two('bitAnd', 3, 4), two('bitAnd', 0, 4), load(2)]
  // 8: r * s, then what the other three corners weigh.
  nodes.push(sum(0, [5, 6, 1]), sum(0, [5, -1, 8], [8, -1, -1]), sum(0, [6, -1, 8], [8, -1, -1]))
  nodes.push(sum(0, [5, -1, -8], [10, -1, -1]), constant(64), two('add', 11, 12))
  for (const weight of [13, 9, 10, 8]) nodes.push(sum(5, [7, weight, 1]))
  nodes.push(scatter(2, 13, 14, 0, 255), scatter(2, 9, 15, 1, 255), scatter(2, 10, 16, 2, 255), scatter(2, 8, 17, 3, 255))
  programs.push({
    name: 'corners with weights of their own',
    nodes,
    streams: [i16(8), i16(1000), i16(2003)],
    scalars: [],
    tables: [0, 1, 40, 41].map((cell) => ({ element: 'i16', start: 6000 + cell * 2, size: 512 })),
    count: 8 + random(300)
  })
}

// Streams of one element share a base in every other program: how far apart they
// are is a constant then, and only known on the way in otherwise.
const basesOf = ({ streams, together = false }) => {
  const bases = []
  const of = streams.map(({ element, start }) => {
    const known = together ? bases.findIndex((base) => base.element === element) : -1
    return known < 0 ? bases.push({ element, start: start & ~7 }) - 1 : known
  })
  return { bases, of }
}

const program = ({ nodes, streams, scalars, tables, together }) => {
  const terms = []
  const listed = nodes.map(({ op, a = -1, b = -1, c = -1, value = 0, terms: own }) => {
    if (own) {
      const at = terms.length
      terms.push(...own)
      return `{Op::sum, ${at}, ${own.length}, -1, ${value}}`
    }
    return `{Op::${op}, ${a}, ${b}, ${c}, ${value}}`
  })
  const { bases, of } = basesOf({ streams, together })
  return `Program<${nodes.length}, ${terms.length}, ${streams.length}, ${scalars.length}, ${tables.length}, ${bases.length}>{{${listed.join(', ')}}, {${terms
    .map((term) => `{${term.join(', ')}}`)
    .join(', ')}}, {${streams
    .map((s, k) => `{Element::${s.element}, ${s.written}, ${s.start - bases[of[k]].start}, ${s.stride}, ${s.every}, ${of[k]}}`)
    .join(', ')}}, {${tables.map((t) => `Element::${t.element}`).join(', ')}}}`
}

// Whole groups that start on a boundary take a shorter way in.
for (const p of [...programs])
  if (p.count >= 8) {
    const streams = p.streams.map((stream) => ({ ...stream, start: stream.start & -8 }))
    programs.push({ ...p, name: `${p.name}, whole groups`, count: p.count & -8 })
    if (p.together) programs.push({ ...p, name: `${p.name}, on a boundary`, streams, count: p.count & -8 })
  }

const bytesOf = (element) => (element.endsWith('16') ? 2 : 1)
const source = `#include "gea_lanes.h"
using namespace gea::lanes;
extern "C" {
${programs
  .map((p, n) => {
    const windows = basesOf(p).bases.map((base) => `Window{memory, ${SIZE / bytesOf(base.element)}, ${base.start}}`)
    const tables = p.tables.map((t) => `Table{memory + ${t.start * bytesOf(t.element)}, ${t.size}}`)
    return `int test_${n}(char *memory) { return run<${program(p)}>(0, ${p.count}, {${windows.join(', ')}}, {${p.scalars.join(', ')}}, {${tables.join(', ')}}); }`
  })
  .join('\n')}
}
`

const saturate = (v) => Math.max(-32768, Math.min(32767, v))
const isPlaced = (op) => op === 'load' || op === 'store'
const views = (memory) => ({ i16: new Int16Array(memory), u16: new Uint16Array(memory), u8: new Uint8Array(memory) })

function reference(p, memory) {
  const at = views(memory)
  for (let i = 0; i < p.count; i++) {
    const v = []
    for (const { op, a, b, c, value, terms } of p.nodes) {
      const [x, y] = [v[a], v[b]]
      const place = isPlaced(op) ? p.streams[value].start + i + (i & -8) * (p.streams[value].every - 1) : 0
      if (op === 'load') v.push(at[p.streams[value].element][place])
      else if (op === 'first') v.push(at.i16[p.streams[value].start + i * 2])
      else if (op === 'second') v.push(at.i16[p.streams[p.nodes[a].value].start + i * 2 + 1])
      else if (op === 'both') {
        at.i16[p.streams[value].start + i * 2] = x
        at.i16[p.streams[value].start + i * 2 + 1] = y
        v.push(0)
      } else if (op === 'splat') v.push(p.scalars[value])
      else if (op === 'constant') v.push(value)
      else if (op === 'add') v.push(saturate(x + y))
      else if (op === 'sub') v.push(saturate(x - y))
      else if (op === 'min') v.push(Math.min(x, y))
      else if (op === 'max') v.push(Math.max(x, y))
      else if (op === 'greater') v.push(x > y ? -1 : 0)
      else if (op === 'bitAnd') v.push(x & y)
      else if (op === 'bitOr') v.push(x | y)
      else if (op === 'bitXor') v.push(x ^ y)
      else if (op === 'product') v.push((x * y) >> value)
      else if (op === 'select') v.push(x ? y : v[c])
      else if (op === 'gather') v.push(at[p.tables[value].element][p.tables[value].start + x])
      else if (op === 'scatter') {
        const pair = p.tables[value & 15].start + x * 2
        if (b >= 0) at.i16[pair] = saturate(at.i16[pair] + y)
        if (c >= 0) at.i16[pair + 1] = saturate(at.i16[pair + 1] + v[c])
        v.push(0)
      } else if (op === 'sum')
        v.push(saturate(Math.floor(terms.reduce((all, [s, t, w]) => all + v[s] * (t < 0 ? w : v[t]), 0) / 2 ** value)))
      else {
        at[p.streams[value].element][place] = x
        v.push(0)
      }
    }
  }
}

const compile = (compiler, args, input) => {
  const result = spawnSync(compiler, args, { input, encoding: 'utf8', maxBuffer: 1 << 26 })
  assert.equal(result.status, 0, (result.stderr.match(/^.*error:.*$/gm) ?? [result.stderr]).slice(0, 12).join('\n').slice(0, 6000))
  return result.stdout
}

const before = new ArrayBuffer(SIZE)
const filled = new Int16Array(before)
for (let i = 0; i < filled.length; i++) filled[i] = random(9) === 0 ? [32767, -32768, 0, -1][random(4)] : random(65536) - 32768
const expected = programs.map((p) => {
  const memory = before.slice(0)
  reference(p, memory)
  return Buffer.from(memory)
})

const build = path.join(here, '../../core/packages/core/test/.build')
// One name per run: two runs at once would delete each other's program.
const host = path.join(build, `lanes-runtime-${process.pid}`)
fs.mkdirSync(build, { recursive: true })
compile(
  process.env.CXX || 'clang++',
  [
    '-std=c++20',
    '-O1',
    '-Wall',
    '-Wno-unused',
    '-DGEA_LANES=1',
    `-I${runtime}`,
    '-fsanitize=address,undefined',
    '-fno-sanitize-recover=all',
    '-x',
    'c++',
    '-',
    '-o',
    host
  ],
  `${source}
#include <cstdio>
#include <cstring>
#include <vector>
int main() {
  alignas(16) static char start[${SIZE}], memory[${SIZE}];
  if (std::fread(start, 1, ${SIZE}, stdin) != ${SIZE}) return 1;
  int (*const all[])(char *) = {${programs.map((_, n) => `test_${n}`).join(', ')}};
  for (auto *test : all) {
    std::memcpy(memory, start, ${SIZE});
    if (!test(memory)) return 2;
    std::fwrite(memory, 1, ${SIZE}, stdout);
  }
}
`
)
const answers = spawnSync(host, { input: Buffer.from(before), maxBuffer: 1 << 27 })
fs.rmSync(host, { force: true })
assert.equal(answers.status, 0, String(answers.stderr))
const compare = (got, p, n, how) => {
  const wrong = got.findIndex((byte, i) => byte !== expected[n][i])
  const all = [...got.keys()].filter((i) => got[i] !== expected[n][i])
  assert.equal(
    wrong,
    -1,
    `${how} ${p.name}: byte ${wrong} is ${got[wrong]}, not ${expected[n][wrong]}; ${all.length} differ: ${all.slice(0, 12)}\n${JSON.stringify(p)}`
  )
}
programs.forEach((p, n) => compare(answers.stdout.subarray(n * SIZE, (n + 1) * SIZE), p, n, 'scalar'))
console.log(`${programs.length} programs agree with the reference as scalar code`)

// The newest compiler of an installation that has one.
const compilerOf = (tools, bin) => {
  const installed = path.join(os.homedir(), '.espressif/tools', tools)
  return (fs.existsSync(installed) ? fs.readdirSync(installed).sort().reverse() : [])
    .map((version) => path.join(installed, version, tools, 'bin', bin))
    .find((file) => fs.existsSync(file))
}

const chips = [
  {
    chip: 'ESP32-S3',
    compiler: compilerOf('xtensa-esp-elf', 'xtensa-esp32s3-elf-g++'),
    machine: ['-mlongcalls'],
    define: '-DCONFIG_IDF_TARGET_ESP32S3=1',
    simulate: (listing) => new Machine(parseAssembly(listing), { bytes: 1 << 20 })
  },
  {
    chip: 'ESP32-S31',
    compiler: compilerOf('riscv32-esp-elf', 'riscv32-esp-elf-g++'),
    machine: ['-march=rv32imafcb_zicsr_zifencei_zcb_zcmp_zcmt_xesploop_xespv', '-mabi=ilp32f', '-mno-cm-popret'],
    define: '-DCONFIG_IDF_TARGET_ESP32S31=1',
    simulate: (listing) => new RiscvMachine(listing, { bytes: 1 << 20 })
  }
]
const only = process.argv.find((argument) => argument.startsWith('--chip='))?.slice(7)

for (const { chip, compiler, machine: options, define, simulate } of chips) {
  if (only && only !== chip) continue
  if (!compiler) {
    console.log(`skipped the ${chip}: no compiler for it`)
    continue
  }
  const flags = ['-std=gnu++20', '-O2', ...options, '-fno-exceptions', '-fno-rtti', `-I${runtime}`, define, '-x', 'c++']
  // A program that found no room among the registers would quietly run turn by turn.
  const listing = compile(
    compiler,
    [...flags, '-S', '-o', '-', '-'],
    source + programs.map((p) => `static_assert(pie::bodyOf<${program(p)}, 0u>().ok, "${p.name} fits no vector registers");`).join('\n')
  )
  if (process.argv.includes('--listing')) {
    await new Promise((done) => process.stdout.write(listing, done))
    continue
  }
  compile(compiler, [...options, '-c', '-x', 'assembler', '-o', '/dev/null', '-'], listing)
  const machine = simulate(listing)
  programs.forEach((p, n) => {
    new Uint8Array(machine.view.buffer, 0x20000, SIZE).set(new Uint8Array(before))
    machine.cycles = 0
    assert.equal(machine.call(`test_${n}`, [0x20000], 0xf000) ?? 1, 1)
    const got = Buffer.from(machine.view.buffer, 0x20000, SIZE)
    compare(got, p, n, chip)
    if (process.argv.includes('--costs'))
      console.log(
        `${String(machine.cycles).padStart(7)} cycles  ${(machine.cycles / p.count).toFixed(1).padStart(6)} a turn  ${p.name} (${p.count})`
      )
  })
  const vectors = (listing.match(/# gea lanes:/g) ?? []).length
  assert.ok(vectors >= programs.length / 2, `${vectors} vector loops`)
  console.log(`${programs.length} programs agree with the reference on the ${chip}, ${vectors} vector loops`)
}
