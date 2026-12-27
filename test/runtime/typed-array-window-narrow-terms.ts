// A dense window whose base has `float` or `i32` terms. The preheader checks
// the terms' sum, and C++ adds two `float` terms, or a `float` and a whole
// Number, in `float`, and two `i32` terms in `int`. The loop adds each term as
// a Number. With a = b = 2^30 read from a Float32Array and k = 63, the check's
// `float` a + k rounds to 2^30, its base is 0 and the window [0, 201) passes,
// while the loop indexes from 63 and writes 63 elements past x. An `i32`
// difference of 2^31 - 1 and -1 overflows `int` in the check, and `-k` with
// k = -2^31 does too. x and y share one buffer: a write past x would land in y
// and show up as a stray.
declare const i32Brand: unique symbol
type i32 = number & { readonly [i32Brand]?: never }

function floats(x: Int32Array, f: Float32Array, k: number, n: number): void {
  const a = f[0]!
  const b = f[1]!
  for (let i = 0; i < n; i++) x[a + i + k - b] = 7
}
function floatCounter(x: Int32Array, f: Float32Array, s: number, n: number): void {
  const a = f[0]!
  const b = f[1]!
  for (let i = s; i < n; i++) x[a + i - b] = 7
}
function floatScaled(x: Int32Array, f: Float32Array, k: number, s: number, n: number): void {
  const a = f[0]!
  for (let i = s; i < n; i++) x[a + i * 2 - k] = 7
}
function narrow(x: Int32Array, a: i32, b: i32, s: number, n: number): void {
  for (let i = s; i < n; i++) x[a + i - b] = 7
}
function negated(x: Int32Array, k: i32, s: number, n: number): void {
  for (let i = s; i < n; i++) x[i - k] = 7
}
// An `i32` counter and `i32` terms: the loop's partial sums wrap at 2^31, but
// modulo 2^32 they agree with the exact base, so a window inside 2^31 keeps
// the fast path with terms this large (`gea::denseWrapped`).
function narrowCounter(x: Int32Array, a: i32, b: i32, n: i32): void {
  for (let i: i32 = 0; i < n; i++) x[a + i - b] = 7
}
function report(x: Int32Array, y: Int32Array): string {
  let set = 0
  for (let k = 0; k < x.length; k++) if (x[k] === 7) set++
  let stray = 0
  for (let k = 0; k < y.length; k++) if (y[k] !== 0) stray++
  return `${set} ${stray}`
}

const halfway = new Float32Array([1073741824, 1073741824])
const below = new Float32Array([1073741824, -63])
const small = new Float32Array([5, 5])
const most: i32 = 2147483647
const least: i32 = -2147483648
const minusOne: i32 = -1
const three: i32 = 3
const results: string[] = []
for (let round = 0; round < 14; round++) {
  const buffer = new ArrayBuffer(2 * 201 * 4)
  const x = new Int32Array(buffer, 0, 201)
  const y = new Int32Array(buffer, 201 * 4, 201)
  if (round === 0) floats(x, halfway, 63, 201)
  if (round === 1) floatCounter(x, below, -1073741824, -1073741824 + 201)
  if (round === 2) floatScaled(x, halfway, -63, -536870912, -536870912 + 100)
  if (round === 3) narrow(x, most, minusOne, 2147483648, 2147483648 + 201)
  if (round === 4) negated(x, least, 2147483648, 2147483648 + 201)
  if (round === 5) narrowCounter(x, most, most, 201)
  // In range: each window keeps its fast path and writes every element.
  if (round === 6) floats(x, small, 0, 201)
  if (round === 7) floatCounter(x, small, 0, 201)
  if (round === 8) floatScaled(x, small, 5, 0, 101)
  if (round === 9) narrow(x, three, three, 0, 201)
  if (round === 10) negated(x, three, 3, 204)
  if (round === 11) narrowCounter(x, three, three, 201)
  if (round === 12) negated(x, minusOne, -1, 200)
  if (round === 13) floats(x, small, 0, 0)
  results.push(report(x, y))
}
console.log(results.join(' | '))
//! expect: 138 0 | 138 0 | 69 0 | 0 0 | 0 0 | 201 0 | 201 0 | 201 0 | 101 0 | 201 0 | 201 0 | 201 0 | 201 0 | 0 0
//! emitted-has: gea::denseTerm(
//! emitted-has: gea::denseWrapped)
