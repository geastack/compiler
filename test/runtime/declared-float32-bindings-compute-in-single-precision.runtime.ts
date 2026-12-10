//! expect: escape=500 total=81681
//! expect: rounded=true
//! expect: acc=99.9990463256836
//! expect: mixed=1.5 4.5
//! expect: coords=-169.5
//! expect: dot=-1.520900011062622
//! expect: pun=10 1.5
//! emitted-has: static_cast<float>(static_cast<std::int32_t>(
//! emitted-has: float b
//! emitted-has: float gea_arg_
//! emitted-has: setElementFloatAtIndex(
//! emitted-has: elementFloatAtIndex(
//! emitted-lacks: wrappingMultiply<std::int32_t>
// A binding annotated `f32` (the branded Number `@geastack/core` declares) is
// held in a `float`, and arithmetic derived from one computes in single
// precision: the program accepted float32 semantics for it, as `int` accepts
// wrapping. `escapeCount` is a Mandelbrot iteration whose every operation rounds to
// float32 -- the expected counts are Node's answer with `Math.fround` around
// each operator, which is what the annotation promises -- and `acc` drifts the
// way a float32 accumulator does. `rounded` is a store's rounding.
//
// `mixed` is the case that used to miscompile: an `i32` operand does not make
// a product with a fractional Number an integer product. `3 * 0.5` is 1.5.
// `coords` is the other half of that: an `i32` coordinate times an `f32` step
// is a float32 operand of single-precision arithmetic, as an `int` is in C.
declare const f32Brand: unique symbol
type f32 = number & { readonly [f32Brand]?: never }
declare const i32Brand: unique symbol
type i32 = number & { readonly [i32Brand]?: never }

const escapeCount = (cr: f32, ci: f32): number => {
  let zr: f32 = 0
  let zi: f32 = 0
  let n = 0
  while (n < 500 && zr * zr + zi * zi < 4) {
    const t: f32 = zr * zr - zi * zi + cr
    zi = 2 * zr * zi + ci
    zr = t
    n++
  }
  return n
}

let total = 0
for (let y = 0; y < 24; y++) for (let x = 0; x < 32; x++) total += escapeCount(-2.2 + x * 0.1, -1.2 + y * 0.1)
console.log(`escape=${escapeCount(-0.743643887, 0.131825904)} total=${total}`)

const tenth: f32 = 0.1
console.log(`rounded=${tenth === Math.fround(0.1)}`)

let acc: f32 = 0
for (let i = 0; i < 1000; i++) acc = acc + tenth
console.log(`acc=${acc}`)

let step = 0.5
const scaled = (k: i32): number => k * step
const scaledBy = (k: i32, by: number): number => k * by
console.log(`mixed=${scaled(3)} ${scaledBy(3, 1.5)}`)
step = 0.25

const coordinate = (x: i32, x0: f32, step: f32): f32 => x0 + x * step
let coords: f32 = 0
for (let x = 0; x < 240; x++) coords = coords + coordinate(x, -2.2, 0.0125)
console.log(`coords=${coords}`)

// An int8 dot product scaled back to a float, the shape of a quantized layer:
// the `i32` accumulator is a float32 operand of the `f32` scale.
const dot = (a: Int32Array, w: Int8Array, k: f32, b: f32): f32 => {
  let acc: i32 = 0
  for (let i = 0; i < a.length; i++) acc = acc + a[i]! * w[i]!
  const v: f32 = acc * k + b
  return v
}
const activations = new Int32Array(64)
const weights = new Int8Array(64)
for (let i = 0; i < 64; i++) {
  activations[i] = i * 3 - 50
  weights[i] = ((i * 7) % 11) - 5
}
console.log(`dot=${dot(activations, weights, 0.0123, -0.5)}`)

// Reading a float's bits through an Int32Array over the same buffer: the `f32`
// value is stored into, and read back out of, the float32 view as a `float`.
const punBits = new Float32Array(1)
const punInt = new Int32Array(punBits.buffer)
const exponentOf = (v: f32): i32 => {
  punBits[0] = v
  return ((punInt[0]! >> 23) & 255) - 127
}
const mantissaOf = (v: f32): f32 => {
  punBits[0] = v
  punInt[0] = (punInt[0]! & 0x007fffff) | 0x3f800000
  const m: f32 = punBits[0]!
  return m
}
console.log(`pun=${exponentOf(1024)} ${mantissaOf(6)}`)
