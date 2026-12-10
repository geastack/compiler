// A matrix-vector product of int8 inputs and weights into an Int32Array, the
// output-channel-parallel form of an int8 convolution: each input tap scales
// one weight row and is added into every output's accumulator.
declare const i32Brand: unique symbol
type i32 = number & { readonly [i32Brand]?: never }
function gemv(x: Int8Array, xo: i32, w: Int8Array, wo: i32, stride: i32, taps: i32, acc: Int32Array, ao: i32, n: i32): void {
  for (let t: i32 = 0; t < taps; t++) {
    const v: i32 = x[xo + t]!
    const row: i32 = wo + t * stride
    for (let o: i32 = 0; o < n; o++) acc[ao + o] = acc[ao + o]! + v * w[row + o]!
  }
}
const x = new Int8Array(300)
const w = new Int8Array(300 * 70)
for (let i = 0; i < x.length; i++) x[i] = ((i * 37) % 255) - 127
for (let i = 0; i < w.length; i++) w[i] = ((i * 53) % 251) - 125
const acc = new Int32Array(80)
gemv(x, 0, w, 0, 64, 288, acc, 0, 64)
gemv(x, 5, w, 3, 70, 33, acc, 64, 13)
gemv(x, 1, w, 0, 64, 0, acc, 0, 64)
let sum = 0
for (let i = 0; i < acc.length; i++) sum = (sum * 31 + acc[i]!) | 0
console.log(acc[0], acc[17], acc[63], acc[64], acc[76], sum)
//! expect: 36037 -42321 5215 -52 3181 -1497333749
//! emitted-has: gea::denseGemvGuarded
