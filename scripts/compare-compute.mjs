// Times the benchmarks repo's compute fixtures with the compiler built at two commits, and with Node:
//
//   node scripts/compare-compute.mjs <base> [--head <ref>] [--only <regex>] [--rounds <n>]
//
// measure-native-compute.mjs compiles one emission against two runtimes, which cannot measure a change
// to both. Here each commit is checked out clean, builds its own dist/, and compiles against its own
// headers. The base is timed twice: `base again / base` is what this machine reports for no change.
// Commit first: uncommitted edits are not measured. Needs ../benchmarks and a C++20 compiler (CXX).
import { execFile, execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { cpus, loadavg, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs, promisify } from 'node:util'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    head: { type: 'string', default: 'HEAD' },
    only: { type: 'string', default: '^json_' },
    rounds: { type: 'string', default: '11' }
  }
})
const rounds = Number(values.rounds)
if (positionals.length !== 1 || !Number.isSafeInteger(rounds) || rounds < 1)
  throw new Error('usage: compare-compute.mjs <base> [--head <ref>] [--only <regex>] [--rounds <n>]')

const root = resolve(import.meta.dirname, '..')
const compute = [process.env.GEA_BENCHMARKS_DIR, join(root, '../benchmarks')]
  .filter(Boolean)
  .map((dir) => resolve(dir, 'node/compute'))
  .find((dir) => existsSync(dir))
if (!compute) throw new Error('Clone geastack/benchmarks beside this checkout, or set GEA_BENCHMARKS_DIR')

const cxx = process.env.CXX ?? 'clang++'
const cxxVersion = execFileSync(cxx, ['--version'], { encoding: 'utf8' }).split('\n')[0]
// The compute suite's own flags (benchmarks/node/compute/bench-npm.mjs).
const flags = ['-std=gnu++20', '-O3', '-march=native', '-DNDEBUG', '-ffp-contract=off']
if (cxxVersion.includes('clang')) flags.push('-mllvm', '-force-ordered-reductions=true')

const iterations = JSON.parse(readFileSync(join(compute, 'iterations.json'), 'utf8'))
const fixtures = Object.keys(iterations)
  .filter((name) => new RegExp(values.only).test(name))
  .sort()
if (!fixtures.length) throw new Error('No fixture matches --only ' + values.only)

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
const work = realpathSync(mkdtempSync(join(tmpdir(), 'gea-compare-')))
const checkouts = []
const execFileAsync = promisify(execFile)

const checkout = async (side, ref) => {
  const commit = git('rev-parse', '--verify', ref + '^{commit}')
  const dir = join(work, side)
  git('worktree', 'add', '--detach', dir, commit)
  checkouts.push(dir)
  symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'), 'junction')
  await execFileAsync(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.json'], { cwd: dir })
  return { dir, commit }
}

const hosts = new Map([
  ['__bench_argv_number', 'gea::bench::argvNumber'],
  ['__bench_now', 'gea::bench::now'],
  ['__bench_report', 'gea::bench::report']
])
const entrySource = (name) => `import { main } from './${name}'
declare function __bench_argv_number(): number
declare function __bench_now(): number
declare function __bench_report(ms: number, result: number): void
const n = __bench_argv_number()
const t = __bench_now()
const r = main(n)
__bench_report(__bench_now() - t, r)
`

// Compiles only; the caller runs the queued native builds, several at once.
const emitNative = async (side, dir, builds) => {
  const { compile } = await import(pathToFileURL(join(dir, 'dist/compiler.js')).href)
  const { noPluginCapabilities } = await import(pathToFileURL(join(dir, 'dist/plugins/model.js')).href)
  const hostPreambles = new Map([...hosts.values()].map((name) => [name, ['#include "gea_bench.hpp"']]))
  const capabilities = { ...noPluginCapabilities, hostFunctions: hosts, hostPreambles }
  const plugin = { name: 'bench', instantiate: () => ({ producers: () => [], lower: () => false, capabilities }) }
  const binaries = new Map()
  for (const name of fixtures) {
    const out = join(work, 'out', side, name)
    mkdirSync(out, { recursive: true })
    const fixture = join(out, name + '.ts')
    const entry = join(out, name + '-entry.ts')
    const project = join(out, 'tsconfig.json')
    copyFileSync(join(compute, 'fixtures', name + '.ts'), fixture)
    writeFileSync(entry, entrySource(name))
    const compilerOptions = {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      strict: true,
      skipLibCheck: true,
      lib: ['ES2022'],
      types: []
    }
    writeFileSync(project, JSON.stringify({ compilerOptions, files: [entry, fixture] }))
    const emitted = compile({
      rootFileNames: [entry],
      projectFileName: project,
      plugins: [plugin],
      entrySymbol: '__gea_top_level',
      translationUnits: 'single',
      unitBaseName: name + '-unit'
    })
    if (!emitted.units.length) throw new Error(`${side} refused ${name}: ${JSON.stringify(emitted.emissionRefusals)}`)
    for (const unit of emitted.units) writeFileSync(join(out, unit.fileName), unit.source + '\n')
    const units = emitted.units.map((unit) => join(out, unit.fileName)).filter((file) => file.endsWith('.cpp'))
    const binary = join(out, 'bench')
    const includes = ['-I' + join(dir, 'src/targets/cpp/runtime'), '-I' + join(compute, 'support')]
    builds.push([...flags, ...includes, ...units, '-o', binary])
    binaries.set(name, [binary])
  }
  return binaries
}

const runBuilds = async (builds) => {
  const jobs = Math.max(1, Math.min(4, cpus().length >> 1))
  const next = async () => {
    for (let build = builds.pop(); build; build = builds.pop()) await execFileAsync(cxx, build)
  }
  await Promise.all(Array.from({ length: jobs }, next))
}

const buildNode = async () => {
  const { default: ts } = await import(pathToFileURL(join(root, 'node_modules/typescript/lib/typescript.js')).href)
  const out = join(work, 'out/node')
  mkdirSync(out, { recursive: true })
  const compilerOptions = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 }
  return new Map(
    fixtures.map((name) => {
      const source = readFileSync(join(compute, 'fixtures', name + '.ts'), 'utf8')
      writeFileSync(join(out, name + '.mjs'), ts.transpileModule(source, { compilerOptions }).outputText)
      const runner = join(out, name + '-run.mjs')
      writeFileSync(
        runner,
        `import { main } from './${name}.mjs'
const n = Number(process.argv[2])
const t = performance.now()
const r = main(n)
console.log('__bench_ms__ ' + (performance.now() - t))
console.log(String(r))
`
      )
      return [name, [process.execPath, runner]]
    })
  )
}

const sample = ([exe, ...args], name) => {
  const env = { ...process.env, GEATSC_BENCH_TIMING: '1' }
  const run = spawnSync(exe, [...args, String(iterations[name])], { encoding: 'utf8', env })
  const [, ms, output] = /^__bench_ms__ (\S+)\n([^]*)$/.exec(run.stdout ?? '') ?? []
  if (run.status !== 0 || ms === undefined) throw new Error(`${exe} ${name}: ${run.signal ?? run.status}\n${run.stderr}`)
  return { ms: Number(ms), output: output.trim() }
}

const median = (list) => {
  const sorted = [...list].sort((a, b) => a - b)
  return (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2
}
const geomean = (list) => Math.exp(list.reduce((sum, value) => sum + Math.log(value), 0) / list.length)

try {
  const sides = await Promise.allSettled([checkout('base', positionals[0]), checkout('head', values.head)])
  const failed = sides.find((side) => side.status === 'rejected')
  if (failed) throw new Error(failed.reason.stdout || failed.reason.message)
  const [base, head] = sides.map((side) => side.value)
  console.error('building fixtures')
  const builds = []
  const baseBinaries = await emitNative('base', base.dir, builds)
  const headBinaries = await emitNative('head', head.dir, builds)
  await runBuilds(builds)
  const columns = { base: baseBinaries, 'base again': baseBinaries, head: headBinaries, node: await buildNode() }
  const labels = Object.keys(columns)
  const times = new Map(fixtures.map((name) => [name, Object.fromEntries(labels.map((label) => [label, []]))]))
  const load = loadavg()[0].toFixed(1)
  console.error('timing')
  for (let round = 0; round < rounds; round++) {
    for (const name of fixtures) {
      // Rotate who goes first, so no column always runs on the hotter or colder machine.
      const order = labels.map((_, i) => labels[(i + round) % labels.length])
      const outputs = order.map((label) => {
        const { ms, output } = sample(columns[label].get(name), name)
        times.get(name)[label].push(ms)
        return output
      })
      if (new Set(outputs).size !== 1) throw new Error(`${name}: outputs differ: ${order.map((l, i) => l + '=' + outputs[i]).join(' ')}`)
    }
  }
  const rows = fixtures.map((name) => ({ name, ...Object.fromEntries(labels.map((label) => [label, median(times.get(name)[label])])) }))
  const ratio = (over, under) => geomean(rows.map((row) => row[over] / row[under])).toFixed(2)
  const lines = [
    `${cpus()[0].model}, ${process.platform} ${process.arch}, Node ${process.version}, ${cxxVersion}, load ${load}`,
    `base ${base.commit.slice(0, 8)}, head ${head.commit.slice(0, 8)}, median of ${rounds} rounds, every output equal to Node's`,
    '',
    '| fixture | Node ms | base ms | head ms | base / head | base again / base |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
    ...rows.map((row) => {
      const speedup = (row.base / row.head).toFixed(2)
      const noise = (row['base again'] / row.base).toFixed(2)
      return `| ${row.name} | ${row.node.toFixed(1)} | ${row.base.toFixed(1)} | ${row.head.toFixed(1)} | ${speedup}x | ${noise}x |`
    }),
    `| **geometric mean** | | | | **${ratio('base', 'head')}x** | ${ratio('base again', 'base')}x |`
  ]
  console.log(lines.join('\n'))
} finally {
  for (const dir of checkouts) git('worktree', 'remove', '--force', dir)
  rmSync(work, { recursive: true, force: true })
}
