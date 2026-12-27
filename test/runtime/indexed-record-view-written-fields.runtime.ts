// A spread literal converted to an indexed interface spills its extra
// fields into that index. Later named writes must be visible to subsequent
// copies as well as direct reads, in the order the keys were created.
//! expect: true 8 3 6
//! expect: precision,lights,instances,fog,enabled,count,stride
//! expect: true 8 3 6
//! expect: lights,instances,fog,enabled,count,stride
//! expect: true 8 3 6
//! expect: precision,lights,instances,fog,enabled,count,stride
//! expect: true 8 3 6
//! expect: lights,instances,fog,enabled,count,stride
//! expect: 9 lights,fog undefined

export {}

interface Options {
  precision?: string
  lights?: number
  count?: number
  stride?: number
  [key: string]: string | boolean | number | undefined
}

interface Resolved extends Options {
  precision: string
  lights: number
}

function defaults(): Options {
  return { lights: 1 }
}

function configure(base: Options): Options {
  return { ...base, lights: 7, fog: true }
}

function apply(options: Options, direct: boolean) {
  const feature: Options = { enabled: true }
  Object.assign(options, feature)
  if (direct) {
    options.count = 8
    options.stride = 3
    options.lights = 6
  } else {
    Object.assign(options, { count: 8, stride: 3, lights: 6 })
  }
}

function copy(input: { options?: Options }) {
  const resolved: Resolved = { precision: 'highp', lights: 0, ...(input.options || {}) }
  console.log(resolved.enabled, resolved.count, resolved.stride, resolved.lights)
  console.log(Object.keys(resolved).join(','))
  const target: Options = {}
  Object.assign(target, input.options || {})
  console.log(target.enabled, target.count, target.stride, target.lights)
  console.log(Object.keys(target).join(','))
}

function run(direct: boolean) {
  const base: Options = { ...defaults(), instances: true }
  const options = configure(base)
  apply(options, direct)
  copy({ options })
}

run(false)
run(true)

// A declared source descriptor can differ from an ordinary assignment.
// The projection must not turn a non-enumerable field into a copied one.
function hidden(): Options {
  const row = { ...defaults(), lights: 7, fog: true, count: 8 }
  Object.defineProperty(row, 'count', { value: 9, enumerable: false, writable: true, configurable: true })
  return row
}

const row = hidden()
const snapshot = { ...row }
console.log(row.count, Object.keys(row).join(','), snapshot.count)
