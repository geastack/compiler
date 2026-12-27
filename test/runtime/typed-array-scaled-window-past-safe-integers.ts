// A scaled dense window (`a[base + i * scale]`) whose counter is a large
// Number. The preheader check must refuse the fast path when an end product
// leaves the safe integers: 2^48 * 2^16 wraps int64 to 0, and 3002399751580333
// * 3 rounds up by one in the loop's own Number arithmetic. Every such index is
// past the end, so the checked path drops the write. Only in-range elements are
// read back: a read past the end is undefined, which a double cannot carry.
function fill(a: Int32Array, base: number, seed: number, bound: number): void {
  for (let i = seed; i < bound; i++) a[base + i * 65536] = 7
}
function sum(a: Int32Array, base: number, seed: number, bound: number): number {
  let s = 0
  for (let i = seed; i < bound; i++) s += a[base + i * 65536]!
  return s
}
function fillThirds(a: Int32Array, base: number, seed: number, bound: number): void {
  for (let i = seed; i < bound; i++) a[base + i * 3] = 9
}
function bytes(a: Int8Array, base: number, seed: number, bound: number): void {
  for (let i = seed; i < bound; i++) a[base + i * 4096] = 5
}

const wide = new Int32Array(4)
let seed = 1
for (let k = 0; k < 48; k++) seed *= 2
fill(wide, 0, 0, 1)
fill(wide, 0, seed, seed + 1)
console.log(wide.toString(), sum(wide, 0, 0, 1))

const small = new Int8Array(64)
const huge = seed * 16
bytes(small, 1, 0, 1)
bytes(small, 1, huge, huge + 1)
console.log(small[0], small[1], small[2])

const thirds = new Int32Array(16)
const inputs = new Float64Array([3002399751580333, -9007199254740984])
fillThirds(thirds, 0, 0, 1)
fillThirds(thirds, inputs[1]!, inputs[0]!, inputs[0]! + 1)
console.log(thirds[0], thirds[15], thirds.length)
//! expect: 7,0,0,0 7
//! expect: 0 5 0
//! expect: 9 0 16
//! emitted-has: gea::denseScaledIndexWindow
