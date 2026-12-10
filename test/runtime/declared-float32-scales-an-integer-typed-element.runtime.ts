// An `Int32Array` element scaled by an `f32` is an int operand of a float
// product, as in C: the requantize step after an int8 layer computes in
// single precision, never through a double product.
declare const f32Brand: unique symbol
type f32 = number & { readonly [f32Brand]?: never }
declare const i32Brand: unique symbol
type i32 = number & { readonly [i32Brand]?: never }
function requantize(acc: Int32Array, scale: f32, scales: Float32Array, bias: Float32Array, out: Float32Array): void {
  for (let o: i32 = 0; o < acc.length; o++) {
    const v: f32 = acc[o]! * scale * scales[o]! + bias[o]!
    out[o] = v > 0 ? v : 0
  }
}
const acc = Int32Array.from([1200, -350, 77, 40000])
const out = new Float32Array(4)
requantize(acc, 0.03125, Float32Array.from([0.5, 2, 0.25, 0.125]), Float32Array.from([1, 3, -0.5, 0.75]), out)
console.log(out[0], out[1], out[2], out[3])
// A mutable `i32` cell is the same int operand: the largest of a pool window's
// sums, scaled.
function pooled(acc: Int32Array, scale: f32): f32 {
  let m: i32 = acc[0]!
  for (let i: i32 = 1; i < acc.length; i++) {
    const v: i32 = acc[i]!
    if (v > m) m = v
  }
  const r: f32 = m * scale + 0.5
  return r
}
console.log(pooled(acc, 0.1))
function pooled4(acc: Int32Array, n: i32, ks: Float32Array, out: Float32Array): void {
  for (let o: i32 = 0; o < n; o++) {
    let m: i32 = acc[o]!
    const b: i32 = acc[n + o]!
    if (b > m) m = b
    const k: f32 = ks[o]!
    const v: f32 = m * k + 0.25
    out[o] = v > 0 ? v : 0
  }
}
const pooledOut = new Float32Array(2)
pooled4(acc, 2, Float32Array.from([0.5, 0.25]), pooledOut)
console.log(pooledOut[0], pooledOut[1])
//! expect: 19.75 0 0.1015625 157
//! expect: 4000.5
//! expect: 600.25 10000.25
//! emitted-lacks: float64Product
