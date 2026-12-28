// Standalone native smoke benchmark. Use the same compiler/dist and native
// output lock as the runtime suite. Each sample starts a fresh process.
// CPU clock covers only JS entry execution, excluding process startup.
import { createInterface } from 'node:readline'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, statSync, unlinkSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { compile } from '../dist/compiler.js'
import { compilerRuntime, writeIfChanged } from '../dist/cli-runtime.js'
import { buildNative, nativeProgramName } from './native-build-cache.mjs'
import { lockNativeOutput } from './native-output-lock.mjs'
import { nativeHostIncludes } from './native-host-includes.mjs'
const root = resolve(import.meta.dirname, '..')
const out = join(root, 'measurements/cxx')
const runtime = compilerRuntime(root)
const fixtures = resolve(root, '../benchmarks/node/compute/fixtures')
const programs = { array_read: 1000000, array_write: 1000000, closure: 250000, json_stringify_records: 10 }
const entry = join(fixtures, 'compute.ts')
const names = Object.keys(programs)
const source =
  names.map((n) => 'import {main as ' + n + '} from "./' + n + '"').join('\n') +
  '\nconsole.log(' +
  names.map((n) => n + '(' + programs[n] + ')').join(',') +
  ')'
const result = compile({
  rootFileNames: [entry],
  projectFileName: null,
  closedScriptScope: true,
  sourceOverlay: new Map([[entry, source]])
})
if (!result.source || !result.certificate) throw Error(JSON.stringify(result.refusals.slice(-3)))
const hash = (data) => createHash('sha256').update(data).digest('hex')
const fingerprint = hash(source + names.map((n) => readFileSync(join(fixtures, n + '.ts'), 'utf8')).join(''))
const unit = join(out, 'compute.cpp')
const shim = join(out, 'main_shim.cpp')
const binary = join(out, nativeProgramName)
const compare = process.argv[2]
if (compare && (process.platform === 'win32' || !/^[0-9a-f]{7,40}$/.test(compare))) throw Error('Expected a commit hash and a POSIX host')
const build = (revision) => {
  runtime.sync(out)
  if (revision) {
    for (const file of runtime.files()) {
      const relative = file.slice(root.length + 1)
      writeIfChanged(
        join(out, basename(file)),
        execFileSync('git', ['show', revision + ':' + relative], {
          cwd: root,
          encoding: 'utf8',
          maxBuffer: 16000000
        })
      )
    }
  }
  writeIfChanged(unit, result.source)
  writeIfChanged(
    shim,
    (compare
      ? `#include <unistd.h>
#include <sys/wait.h>
`
      : '') +
      `#include <ctime>
#include <cstdio>
extern void __gea_top_level();
int sample() {
  const auto start = std::clock();
  __gea_top_level();
  std::printf("cpu_us %.0f\\n", (std::clock()-start)*1e6/CLOCKS_PER_SEC);
  return 0;
}
` +
      (compare
        ? `int main(){
  std::puts("ready"); std::fflush(stdout);
  while (std::getchar()!=EOF){
    auto pid=fork();
    if(pid<0) return 1;
    if(!pid){int rc=sample(); std::fflush(stdout); _exit(rc);}
    int status=0;
    if(waitpid(pid,&status,0)!=pid || !WIFEXITED(status) || WEXITSTATUS(status)) return 1;
  }
}
`
        : 'int main(){return sample();}\n')
  )
  buildNative({
    out,
    units: [unit, shim],
    includes: ['-I' + out, ...nativeHostIncludes],
    cache: false,
    pch: false,
    runtime: 'single',
    flags: ['-std=c++20', '-O2']
  })
  return statSync(binary).size
}
const workers = []
// Keep both images resident, with only one generated program path. Fork
// from pristine state per sample and reverse order for every other pair.
async function worker(revision) {
  const bytes = build(revision)
  const child = spawn(binary, [], { stdio: ['pipe', 'pipe', 'inherit'] })
  workers.push(child)
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const next = async () => {
    const line = await lines.next()
    if (line.done) throw Error('Native worker exited')
    return line.value
  }
  if ((await next()) !== 'ready') throw Error('Missing ready signal')
  return {
    bytes,
    run: async () => {
      child.stdin.write('x')
      const answer = await next()
      const time = await next()
      if (!/^cpu_us [0-9]+$/.test(time)) throw Error('Missing CPU time ' + time)
      return { answer, us: Number(time.slice(7)) }
    }
  }
}
await lockNativeOutput(out)
try {
  if (compare) {
    const count = Number(process.argv[3] ?? 50)
    if (!Number.isSafeInteger(count) || count < 2 || count % 2) throw Error('Expected a positive even pair count')
    const baseline = await worker(compare)
    unlinkSync(binary)
    const working = await worker()
    const pairs = []
    let expected
    for (let i = 0; i < count + 4; i++) {
      const row = []
      for (const w of i % 2 ? [working, baseline] : [baseline, working]) {
        const sample = await w.run()
        expected ??= sample.answer
        if (!sample.answer || sample.answer !== expected) throw Error('Mismatched output ' + sample.answer)
        row.push(sample.us)
      }
      if (i >= 4) pairs.push(i % 2 ? row.reverse() : row)
    }
    const median = (v) => {
      v.sort((a, b) => a - b)
      return (v[count / 2 - 1] + v[count / 2]) / 2
    }
    console.log(
      JSON.stringify({
        compare,
        fingerprint,
        hash: hash(result.source),
        output: expected,
        bytes: [baseline.bytes, working.bytes],
        medianUs: [0, 1].map((i) => median(pairs.map((p) => p[i]))),
        medianRatio: median(pairs.map((p) => p[1] / p[0])),
        pairs
      })
    )
  } else {
    build(process.env.GEA_MEASURE_REVISION)
    const samples = []
    let output
    for (let i = 0; i < 12; i++) {
      const stdout = execFileSync(binary, [], { encoding: 'utf8', timeout: 30000 })
      const match = stdout.match(/^cpu_us (\d+)$/m)
      if (!match) throw Error(stdout)
      const actual = stdout.slice(0, match.index).trim()
      if (!actual || (output !== undefined && actual !== output)) throw Error('Unstable result ' + stdout)
      output = actual
      if (i) samples.push(Number(match[1]))
    }
    console.log(
      JSON.stringify({
        fingerprint,
        programs,
        output,
        bytes: Buffer.byteLength(result.source),
        hash: hash(result.source),
        binaryBytes: statSync(binary).size,
        medianUs: [...samples].sort((a, b) => a - b)[5],
        samples
      })
    )
  }
} finally {
  for (const child of workers) child.stdin.end()
  runtime.sync(out)
}
