export {}

type Point = [number, number]

// Every supplied object includes holes, but omitting the whole parameter
// selects the empty holder. None of the callers supplies curve.
function profile({ holes = [] as Point[][], bevel = 0, curve = 10 } = {}): number {
  let total = 0
  for (const hole of holes) {
    for (const [x, y] of hole) total += x + y
  }
  return total + bevel + curve
}

const shape: Point[] = [
  [1, 2],
  [3, 4]
]
//! expect: 10 10 20 23
console.log(profile(), profile(undefined), profile({ holes: [shape] }), profile({ holes: [shape], bevel: 3 }))

function add({ rows = [] as number[] } = {}): number {
  rows.push(4)
  return rows.length
}
const shared = [2]
//! expect: 1 1 2 4
console.log(add(), add(), add({ rows: shared }), shared[1])

// Optional declarations still admit absence under exactOptionalPropertyTypes.
// Neither explicit null nor a falsey present value should run an initializer.
let calls = 0
function fallback(): string {
  calls++
  return 'default'
}
function label({ text: value = fallback(), count = 4 }: { text?: string | null; count?: number } = {}): string {
  return value + '/' + count
}
//! expect: default/4 default/4 null/0 /2 2
console.log(label(), label({}), label({ text: null, count: 0 }), label({ text: '', count: 2 }), calls)
