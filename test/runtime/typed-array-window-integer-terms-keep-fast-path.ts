// A dense window whose base is two loop invariants the compiler carries as
// integers inside 2^53 (every call passes small whole literals). The loop adds
// them in plain integer arithmetic, which cannot round, so the window needs no
// reach check and keeps the check it had before.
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
function count(x: Int32Array): number {
  let set = 0
  for (let k = 0; k < x.length; k++) if (x[k] === 7) set++
  return set
}

const results: number[] = []
for (let round = 0; round < 6; round++) {
  const x = new Int32Array(201)
  if (round === 0) scaled(x, 5, 5, 51)
  if (round === 1) unscaled(x, 3, 3, 201)
  if (round === 2) nested(x, 4, 4, 201)
  if (round === 3) three(x, 6, 1, 7, 201)
  // Past the end: the window refuses and the checked path drops the writes.
  if (round === 4) unscaled(x, 300, 3, 201)
  if (round === 5) scaled(x, 0, 2, 51)
  results.push(count(x))
}
console.log(results.join(' '))
//! expect: 51 201 201 201 0 50
//! emitted-has: gea::denseScaledIndexWindow(
//! emitted-has: gea::denseIndexWindow(
//! emitted-lacks: gea::denseBaseReach(
//! emitted-lacks: faithfulInteger
