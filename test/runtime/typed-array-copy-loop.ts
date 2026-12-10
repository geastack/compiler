// A typed-array run copied element by element is one memmove -- where its
// placement and bounds make that the same thing as the loop.
declare const i32Brand: unique symbol
type i32 = number & { readonly [i32Brand]?: never }
function copy8(to: Int8Array, ti: i32, from: Int8Array, fi: i32, start: i32, end: i32): void {
  for (let i: i32 = start; i < end; i++) to[ti + i] = from[fi + i]!
}
function copyF(to: Float32Array, ti: i32, from: Float32Array, fi: i32, n: i32): void {
  for (let i: i32 = 0; i < n; i++) to[ti + i] = from[fi + i]!
}
function copy32(to: Int32Array, from: Int32Array, n: i32): i32 {
  let i: i32 = 0
  for (i = 0; i < n; i++) to[i] = from[i + 3]!
  return i
}
const RUN = 24
// Runs taken at offsets an outer loop computes, against a constant bound: the
// tap-major windows of a convolution.
function windows(q: Int8Array, col: Int8Array): void {
  for (let k: i32 = 0; k < 2; k++) {
    const shift: i32 = ((k / 2) | 0) * 7 + (k % 2)
    const dst: i32 = k * RUN
    for (let i: i32 = 0; i < RUN; i++) col[dst + i] = q[shift + i]!
  }
}
function windowsLiteral(q: Int8Array, col: Int8Array): void {
  for (let k: i32 = 0; k < 2; k++) {
    const shift: i32 = k * 7
    for (let i: i32 = 0; i < 24; i++) col[k * 24 + i] = q[shift + i]!
  }
}
function windowsFlat(q: Int8Array, col: Int8Array, run: i32): void {
  for (let i: i32 = 0; i < run; i++) col[i] = q[i + 7]!
}
const hash = (values: Int8Array): number => {
  let h = 0
  for (let i = 0; i < values.length; i++) h = (h * 31 + values[i]! * 16) | 0
  return h
}
const hashF = (values: Float32Array): number => {
  let h = 0
  for (let i = 0; i < values.length; i++) h = (h * 31 + Math.round(values[i]! * 16)) | 0
  return h
}
const hash32 = (values: Int32Array): number => {
  let h = 0
  for (let i = 0; i < values.length; i++) h = (h * 31 + values[i]! * 16) | 0
  return h
}
const a = new Int8Array(64)
const b = new Int8Array(64)
for (let i = 0; i < 64; i++) a[i] = ((i * 37) % 255) - 127
copy8(b, 5, a, 1, 2, 40)
console.log(hash(b), b[7], b[44])
// The destination after the source inside one array: the loop smears.
const c = Int8Array.from(a)
copy8(c, 3, c, 0, 0, 20)
console.log(hash(c), c[3], c[6], c[22])
// The destination before the source: the same as memmove.
const d = Int8Array.from(a)
copy8(d, 0, d, 4, 0, 30)
console.log(hash(d), d[0], d[29])
// Past the destination's end: the loop's own stores, which drop.
const e = new Int8Array(16)
copy8(e, 10, a, 40, 0, 12)
console.log(hash(e), e[10], e[13], e[15])
const f = new Float32Array(20)
const g = new Float32Array(20)
for (let i = 0; i < 20; i++) g[i] = i * 0.37 - 2.5
copyF(f, 2, g, 1, 15)
console.log(hashF(f), f[2], f[16])
const h = new Int32Array(10)
const k = new Int32Array(16)
for (let i = 0; i < 16; i++) k[i] = i * 100003 - 700000
console.log(copy32(h, k, 10), hash32(h), h[9])
const col = new Int8Array(2 * RUN)
windows(a, col)
windowsLiteral(a, col)
windowsFlat(a, col, RUN)
console.log(hash(col), col[0], col[RUN + 1])
//! expect: 477455344 -16 78
//! expect: 1862469424 -127 -127 -90
//! expect: 1622342224 21 74
//! expect: -1276371216 78 -66 8
//! expect: -699557095 -2.130000114440918 3.049999952316284
//! expect: 10 579595504 500036
//! expect: -600000576 -123 -86
//! emitted-has: gea::denseCopyGuarded
