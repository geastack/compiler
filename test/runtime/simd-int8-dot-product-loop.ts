// A dot product of two Int8Array windows into an i32 accumulator, the inner
// loop of an int8 convolution or dense layer.
declare const i32Brand: unique symbol
type i32 = number & { readonly [i32Brand]?: never }
function dot(a: Int8Array, ao: i32, b: Int8Array, bo: i32, n: i32): i32 {
  let acc: i32 = 0
  for (let i: i32 = 0; i < n; i++) acc = acc + a[ao + i]! * b[bo + i]!
  return acc
}
const a = new Int8Array(64)
const b = new Int8Array(64)
for (let i = 0; i < 64; i++) {
  a[i] = ((i * 7) % 255) - 127
  b[i] = ((i * 13) % 255) - 127
}
console.log(dot(a, 0, b, 0, 64), dot(a, 16, b, 32, 32), dot(a, 3, b, 5, 17), dot(a, 1, b, 2, 61), dot(a, 9, b, 9, 0))
//! expect: 72475 -33476 153 73765 0
//! emitted-has: gea::denseDotInt8
