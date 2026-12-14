import { writeHeapSnapshot } from 'v8'
import { join } from 'path'
import { Session } from 'node:inspector'
import { Worker } from 'node:worker_threads'

/**
 * `GEA_PROGRESS=1` prints a timestamped line as each phase, census round and
 * round step starts and finishes, the moment it happens. `GEA_STAGE_TIMING`
 * and `GEA_FRONTEND_TIMING` report only once a stage ends, so a compile that
 * stays inside one stage for an hour says nothing about where it is.
 */
export const progress = (label: string): void => {
  if (process.env['GEA_PROGRESS'] !== '1') return
  const heap = (process.memoryUsage().heapUsed / 1073741824).toFixed(2)
  process.stderr.write(`[PROGRESS +${process.uptime().toFixed(1)}s heap ${heap}GB] ${label}\n`)
}

/** In-process sampling exposes JavaScript frames without a debugger port or a profile file. */
const profilePhase = <T>(label: string, action: () => T): T => {
  const session = new Session()
  session.connect()
  session.post('Profiler.enable')
  session.post('Profiler.start')
  try {
    return action()
  } finally {
    try {
      session.post('Profiler.stop', (error, result) => {
        if (error || !result) {
          process.stderr.write(`[CPU-PROFILE] ${label}: ${error?.message ?? 'no profile'}\n`)
          return
        }
        const hits = new Map<string, number>()
        for (const { callFrame, hitCount } of result.profile.nodes) {
          if (!hitCount) continue
          const { functionName, url, lineNumber } = callFrame
          const frame = `${functionName || '(anonymous)'}${url ? ` ${url}:${lineNumber + 1}` : ''}`
          hits.set(frame, (hits.get(frame) ?? 0) + hitCount)
        }
        const hottest = [...hits].sort((a, b) => b[1] - a[1]).slice(0, 15)
        process.stderr.write(`[CPU-PROFILE] ${label} ${JSON.stringify({ samples: result.profile.samples?.length ?? 0, hottest })}\n`)
      })
    } finally {
      session.disconnect()
    }
  }
}

// Worker stderr normally forwards through the main thread's event loop.
// Write to the original descriptor so a synchronous phase cannot delay the sample.
const liveProfileWorker = String.raw`
const { Session } = require('node:inspector')
const { writeSync } = require('node:fs')
const { parentPort, workerData: { label, milliseconds, delay } } = require('node:worker_threads')
const session = new Session()
let closed = false
let start
let sample
let watchdog
const finish = (message) => {
  if (closed) return
  closed = true
  clearTimeout(start)
  clearTimeout(sample)
  clearTimeout(watchdog)
  session.disconnect()
  parentPort.close()
  if (message) {
    try { writeSync(2, '[CPU-PROFILE] ' + label + ' ' + message + '\n') } catch {}
  }
}
parentPort.once('message', () => finish())
watchdog = setTimeout(() => finish('live sample timed out'), delay + milliseconds + 5000)
start = setTimeout(() => {
  try {
    session.connectToMainThread()
    session.post('Profiler.enable', (error) => {
      if (error || closed) return finish(error?.message)
      session.post('Profiler.start', (error) => {
        if (error || closed) return finish(error?.message)
        sample = setTimeout(() => {
          session.post('Profiler.stop', (error, result) => {
            if (error || !result) return finish(error?.message ?? 'no live profile')
            const hits = new Map()
            for (const { callFrame, hitCount } of result.profile.nodes) {
              if (!hitCount) continue
              const { functionName, url, lineNumber } = callFrame
              const frame = (functionName || '(anonymous)') + (url ? ' ' + url + ':' + (lineNumber + 1) : '')
              hits.set(frame, (hits.get(frame) ?? 0) + hitCount)
            }
            const hottest = [...hits].sort((a, b) => b[1] - a[1]).slice(0, 15)
            finish(JSON.stringify({ live: true, samples: result.profile.samples?.length ?? 0, hottest }))
          })
        }, milliseconds)
      })
    })
  } catch (error) {
    finish(error.message)
  }
}, delay)
`

const liveProfilePhase = <T>(label: string, milliseconds: number, delay: number, action: () => T): T => {
  let worker: Worker
  const reportFailure = (error: Error) => process.stderr.write(`[CPU-PROFILE] ${label}: ${error.message}\n`)
  try {
    worker = new Worker(liveProfileWorker, { eval: true, execArgv: [], workerData: { label, milliseconds, delay } })
  } catch (error) {
    reportFailure(error instanceof Error ? error : new Error(String(error)))
    return action()
  }
  worker.on('error', reportFailure)
  worker.unref()
  try {
    return action()
  } finally {
    worker.postMessage(null)
  }
}

const profileSelectedPhase = <T>(label: string, action: () => T): T => {
  const window = process.env['GEA_PROFILE_PHASE_WINDOW_MS']
  if (window === undefined) return profilePhase(label, action)
  const milliseconds = Number(window)
  const delay = Number(process.env['GEA_PROFILE_PHASE_DELAY_MS'] ?? 0)
  if (
    Number.isSafeInteger(milliseconds) &&
    milliseconds > 0 &&
    Number.isSafeInteger(delay) &&
    delay >= 0 &&
    delay + milliseconds <= 2147483647 - 5000
  )
    return liveProfilePhase(label, milliseconds, delay, action)
  process.stderr.write(`[CPU-PROFILE] ${label}: invalid live profile window or delay\n`)
  return action()
}

/** Runs `action` between a start and a finish progress line carrying its duration. */
export const progressed = <T>(label: string, action: () => T): T => {
  const watched = process.env['GEA_PROFILE_PHASE']
  const profile = watched !== undefined && watched === label.trim()
  if (process.env['GEA_PROGRESS'] !== '1') return profile ? profileSelectedPhase(label, action) : action()
  const start = performance.now()
  const cpu = process.cpuUsage()
  progress(`${label} ...`)
  try {
    return profile ? profileSelectedPhase(label, action) : action()
  } finally {
    const used = process.cpuUsage(cpu)
    progress(`${label} done in ${((performance.now() - start) / 1000).toFixed(1)}s (cpu ${((used.user + used.system) / 1e6).toFixed(1)}s)`)
  }
}

/**
 * A class rather than an object of closures: `measure` is generic, and a
 * property holds one value where a generic function is one body per
 * instantiation -- a method is copied per instantiation instead.
 */
export class FrontendTiming {
  readonly #scope: string
  readonly #enabled = process.env.GEA_FRONTEND_TIMING === '1'
  readonly #rows = new Map<string, { calls: number; milliseconds: number }>()
  #checkpoint: number

  constructor(scope: string) {
    this.#scope = scope
    this.#checkpoint = this.#enabled ? performance.now() : 0
  }

  #add(name: string, milliseconds: number): void {
    const row = this.#rows.get(name) ?? { calls: 0, milliseconds: 0 }
    row.calls++
    row.milliseconds += milliseconds
    this.#rows.set(name, row)
  }

  measure<T>(name: string, action: () => T): T {
    if (!this.#enabled) {
      if (process.env['GEA_PROGRESS'] !== '1') return action()
      // Per-file measures (the source transforms) run thousands of times:
      // only a slow call is worth a line.
      const begun = performance.now()
      try {
        return action()
      } finally {
        const seconds = (performance.now() - begun) / 1000
        if (seconds >= 1) progress(`${this.#scope}:${name} took ${seconds.toFixed(1)}s`)
      }
    }
    const start = performance.now()
    try {
      return action()
    } finally {
      this.#add(name, performance.now() - start)
    }
  }

  mark(name: string): void {
    progress(`${this.#scope}:${name} finished`)
    // The compiler's stage hooks one level finer: `GEA_STAGE_TIMING=gc` prints
    // what the frontend retains after each phase, and
    // `GEA_HEAP_SNAPSHOT_AFTER=frontend:<phase>` snapshots it and
    // `GEA_STOP_AFTER_STAGE=frontend:<phase>` exits there (so `--heap-prof`
    // records what the phase left live) -- the frontend's
    // live peak is inside these phases, not at the stage boundary.
    const collect = (globalThis as { gc?: () => void }).gc
    if (process.env['GEA_STAGE_TIMING'] === 'gc' && collect) {
      collect()
      process.stderr.write(`[STAGE]   ${this.#scope}:${name} heap ${(process.memoryUsage().heapUsed / 1073741824).toFixed(2)}GB\n`)
    }
    if (process.env['GEA_HEAP_SNAPSHOT_AFTER'] === `frontend:${name}`) {
      const directory = process.env['GEA_HEAP_SNAPSHOT_DIR'] ?? process.cwd()
      process.stderr.write(`[STAGE] heap snapshot ${writeHeapSnapshot(join(directory, `after-frontend-${name}.heapsnapshot`))}\n`)
    }
    if (process.env['GEA_STOP_AFTER_STAGE'] === `frontend:${name}`) process.exit(0)
    if (!this.#enabled) return
    const now = performance.now()
    this.#add(name, now - this.#checkpoint)
    this.#checkpoint = now
  }

  report(): void {
    if (this.#enabled) process.stderr.write(`[FRONTEND] ${this.#scope} ${JSON.stringify(Object.fromEntries(this.#rows))}\n`)
  }
}

export const createFrontendTiming = (scope: string): FrontendTiming => new FrontendTiming(scope)
