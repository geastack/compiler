// A dense window whose base is two or more loop invariants (`x[a + i * 4 - b]`).
// The preheader checks the terms' sum, but the loop adds them to the counter
// one at a time in Number arithmetic, so a large term can round a partial sum
// and the loop names another element than the one checked. With a = b = 2^60
// the index is 256; with a = b = 2^53 - 1, a + 200 rounds to 2^53 + 200 and the
// index is 201. Both are past the end of x, so Node drops the write. x and y
// share one buffer: a write past x would land in y and show up as a stray.
// a = b = -(2^53 - 1) with a slope never rounds; the check still refuses it,
// and the checked path writes the same elements.
function scaled(x: Int32Array, a: number, b: number, n: number): void {
  for (let i = 0; i < n; i++) x[a + i * 4 - b] = 7
}
function unscaled(x: Int32Array, a: number, b: number, n: number): void {
  for (let i = 0; i < n; i++) x[a + i - b] = 7
}
function nested(x: Int32Array, a: number, b: number, n: number): void {
  for (let i = 0; i < n; i++) x[a - (b - i)] = 7
}
function three(x: Int32Array, a: number, b: number, c: number, n: number): void {
  for (let i = 0; i < n; i++) x[a + i + b - c] = 7
}
function literal(x: Int32Array, a: number, n: number): void {
  for (let i = 0; i < n; i++) x[a + i * 2 - 1] = 7
}
// Called only with whole literals, so the compiler carries a and b as integers;
// its integer sum still rounds past 2^53, as a Number does.
function wholeScaled(x: Int32Array, a: number, b: number, n: number): void {
  for (let i = 0; i < n; i++) x[a + i * 4 - b] = 7
}
function wholeUnscaled(x: Int32Array, a: number, b: number, n: number): void {
  for (let i = 0; i < n; i++) x[a + i - b] = 7
}
function wholeNested(x: Int32Array, a: number, b: number, n: number): void {
  for (let i = 0; i < n; i++) x[a - (b - i)] = 7
}
function wholeThree(x: Int32Array, a: number, b: number, c: number, n: number): void {
  for (let i = 0; i < n; i++) x[a + i + b - c] = 7
}
function report(x: Int32Array, y: Int32Array): string {
  let set = 0
  for (let k = 0; k < x.length; k++) if (x[k] === 7) set++
  let stray = 0
  for (let k = 0; k < y.length; k++) if (y[k] !== 0) stray++
  return `${set} ${stray}`
}

const inputs = new Float64Array([1152921504606846976, 9007199254740991, 4503599627370496, 4503599627370495])
const huge = inputs[0]!
const safe = inputs[1]!
const half = inputs[2]!
const rest = inputs[3]!
const results: string[] = []
for (let round = 0; round < 21; round++) {
  const buffer = new ArrayBuffer(2 * 201 * 4)
  const x = new Int32Array(buffer, 0, 201)
  const y = new Int32Array(buffer, 201 * 4, 201)
  if (round === 0) scaled(x, huge, huge, 51)
  if (round === 1) unscaled(x, huge, huge, 201)
  if (round === 2) scaled(x, safe, safe, 51)
  if (round === 3) unscaled(x, safe, safe, 201)
  if (round === 4) nested(x, -safe, -safe, 201)
  if (round === 5) three(x, half, rest, safe, 201)
  if (round === 6) scaled(x, -safe, -safe, 51)
  // In range: each window keeps its fast path and writes every element.
  if (round === 7) scaled(x, 5, 5, 51)
  if (round === 8) unscaled(x, 3, 3, 201)
  if (round === 9) nested(x, 4, 4, 201)
  if (round === 10) three(x, 6, 1, 7, 201)
  if (round === 11) literal(x, 1, 101)
  if (round === 12) unscaled(x, 3, 3, 0)
  if (round === 13) wholeScaled(x, 9007199254740991, 9007199254740991, 51)
  if (round === 14) wholeUnscaled(x, 9007199254740991, 9007199254740991, 201)
  if (round === 15) wholeScaled(x, 5, 5, 51)
  if (round === 16) wholeUnscaled(x, 3, 3, 201)
  if (round === 17) wholeNested(x, -9007199254740991, -9007199254740991, 201)
  if (round === 18) wholeThree(x, 4503599627370496, 4503599627370495, 9007199254740991, 201)
  if (round === 19) wholeNested(x, 4, 4, 201)
  if (round === 20) wholeThree(x, 6, 1, 7, 201)
  results.push(report(x, y))
}
console.log(results.join(' | '))
//! expect: 1 0 | 1 0 | 50 0 | 101 0 | 101 0 | 101 0 | 51 0 | 51 0 | 201 0 | 201 0 | 201 0 | 101 0 | 0 0 | 50 0 | 101 0 | 51 0 | 201 0 | 101 0 | 101 0 | 201 0 | 201 0
//! emitted-has: gea::denseBaseReach(
