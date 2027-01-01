//! expect: 0 6 3
//! emitted-has: ->elementIntegerAtIndex(
//! emitted-has: ->elementForBitwise(
export {}
function sample(v: Uint8Array, i: number) {
  const x = v[i]!
  return (x | 1) + x
}
function masked(v: Uint8Array, i: number) {
  return v[i & 255]! | 0
}
const a = new Uint8Array([3])
console.log(masked(a, 4), sample(a, 0), masked(a, 0))
