// The int8 matrix-vector nest written inline in a convolution, under the loops
// over pixels and blocks of sixteen output channels: each block's nest is still
// one product, taken at that nest's own preheader.
declare const i32Brand: unique symbol
type i32 = number & { readonly [i32Brand]?: never }
function conv(input: Int8Array, pixels: i32, taps: i32, w: Int8Array, outC: i32, acc: Int32Array, out: Int32Array): void {
  for (let p: i32 = 0; p < pixels; p++) {
    acc.fill(0)
    const at: i32 = p * 7
    for (let b: i32 = 0; b < outC; b += 16) {
      const wo: i32 = b * taps
      for (let t: i32 = 0; t < taps; t++) {
        const v: i32 = input[at + t]!
        const r: i32 = wo + t * 16
        for (let o: i32 = 0; o < 16; o++) acc[b + o] = acc[b + o]! + v * w[r + o]!
      }
    }
    let s: i32 = 0
    for (let o: i32 = 0; o < outC; o++) s = (s * 31 + acc[o]!) | 0
    out[p] = s
  }
}
const input = new Int8Array(400)
const w = new Int8Array(64 * 72)
for (let i = 0; i < input.length; i++) input[i] = ((i * 37) % 255) - 127
for (let i = 0; i < w.length; i++) w[i] = ((i * 53) % 251) - 125
const acc = new Int32Array(64)
const out = new Int32Array(9)
conv(input, 9, 72, w, 64, acc, out)
let sum = 0
for (let i = 0; i < out.length; i++) sum = (sum * 31 + out[i]!) | 0
console.log(out[0], out[4], out[8], sum)
//! emitted-has: gea::denseGemvGuarded
//! expect: 1506776826 -1768561289 -1277856738 788084695
