// `fill(value)` over a whole view, and an `f32` stored into an integer view,
// keep the modular ToIntN conversion while computing in integers and floats:
// wraps, negatives, the clamped view's own rule, NaN, and a value past int32.
declare const f32Brand: unique symbol
type f32 = number & { readonly [f32Brand]?: never }
declare const i32Brand: unique symbol
type i32 = number & { readonly [i32Brand]?: never }
const u8 = new Uint8Array(3)
u8.fill(-1)
const i16 = new Int16Array(2)
i16.fill(70000)
const c8 = new Uint8ClampedArray(2)
c8.fill(300)
const f = new Float32Array(2)
f.fill(1.5)
console.log(u8[0], u8[2], i16[1], c8[0], f[1])
function store(values: Float32Array, out: Int8Array, scale: f32): void {
  for (let i: i32 = 0; i < values.length; i++) {
    const v: f32 = values[i]! * scale
    out[i] = v
  }
}
const out = new Int8Array(5)
store(Float32Array.from([130.75, -3.9, NaN, 1e10, -200.5]), out, 1)
console.log(out[0], out[1], out[2], out[3], out[4])
//! expect: 255 255 4464 255 1.5
//! expect: -126 -3 0 0 56
//! emitted-has: setElementFloatAsIntegerAtIndex
//! emitted-has: fillAll(
