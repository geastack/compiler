//! expect: 1,4,8
export {}
const eb = new Uint8Array([2, 3])
const out = new Uint16Array(3)
for (let i = 0; i < 3; i++) out[i] = 1 << eb[i - 1]!
console.log(Array.from(out).join(','))
//! expect: 0 -1 8 7 0 4294967295
//! emitted-has: ->elementForBitwise(
const bits = new Uint32Array([0xffffffff])
function at(key: number) {
  return bits[key]! | 0
}
console.log(at(0.5), ~bits[4]!, bits[-1]! ^ 8, bits[8]! | 7, bits[2]! & 11, bits[0]! >>> 0)
//! expect: 3 6
function shift(view: Uint8Array, index: number) {
  return 3 << view[index]!
}
console.log(shift(eb, -1), shift(new Uint8Array([33]), 0))
