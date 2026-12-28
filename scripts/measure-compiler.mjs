// Fixed inputs for comparing successive builds of the shared compiler.
// Run serially. The first pass warms TypeScript and V8. Forced GC and
// hashing are outside the measured compile interval.
import { compile } from '../dist/compiler.js'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { loadavg } from 'node:os'
import { readFileSync } from 'node:fs'

if (!global.gc) throw Error('Run node --expose-gc scripts/measure-compiler.mjs')
const rounds = Number(process.argv[2] ?? 5)
if (!Number.isSafeInteger(rounds) || rounds < 1) throw Error('Expected positive round count')
const cases = [
  'lane-loops.ts',
  'literal-table-of-short-rows-in-one-body.runtime.ts',
  'wide-optional-options-spread-prefix-keys.runtime.ts',
  'typed-custom-iterator-close.ts',
  'closure-frame-on-data-shape.runtime.ts'
]
const hash = (data) => createHash('sha256').update(data).digest('hex')
const inputs = cases.map((name) => resolve(import.meta.dirname, '../test/runtime', name))
const fingerprint = hash(inputs.map((p) => hash(readFileSync(p))).join(''))
const rows = new Map()
const runs = []
function measure(entry) {
  const before = process.cpuUsage()
  const start = performance.now()
  const result = compile({ rootFileNames: [entry], projectFileName: null, closedScriptScope: true })
  const wall = performance.now() - start
  const { user, system } = process.cpuUsage(before)
  if (!result.source || !result.certificate) throw Error(entry + ' ' + JSON.stringify(result.refusals.at(-1)))
  return { cpu: (user + system) / 1000, wall, bytes: Buffer.byteLength(result.source), hash: hash(result.source) }
}
for (let round = 0; round <= rounds; round++) {
  global.gc()
  let cpu = 0,
    wall = 0
  for (const [i, entry] of inputs.entries()) {
    const s = measure(entry)
    const name = cases[i]
    if (!rows.has(name)) rows.set(name, { name, hash: s.hash, bytes: s.bytes, cpu: [], wall: [] })
    const row = rows.get(name)
    if (s.hash !== row.hash) throw Error('Unstable output for ' + name)
    if (round) {
      row.cpu.push(s.cpu)
      row.wall.push(s.wall)
    }
    cpu += s.cpu
    wall += s.wall
  }
  global.gc()
  if (round) runs.push({ cpu, wall, heap: process.memoryUsage().heapUsed, load: loadavg()[0] })
}
function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  return Math.round((sorted[Math.floor((values.length - 1) / 2)] + sorted[Math.floor(values.length / 2)]) / 2)
}
console.log(
  JSON.stringify({
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    fingerprint,
    rounds,
    cpuMs: median(runs.map((r) => r.cpu)),
    wallMs: median(runs.map((r) => r.wall)),
    retainedBytes: median(runs.map((r) => r.heap)),
    peakRssBytes: process.resourceUsage().maxRSS * 1024,
    runs,
    cases: [...rows.values()].map(({ cpu, wall, ...r }) => ({ ...r, cpuMs: median(cpu), wallMs: median(wall) }))
  })
)
