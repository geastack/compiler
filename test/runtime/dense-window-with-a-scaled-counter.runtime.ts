// An index that multiplies the loop counter by a literal (`col[dst + x * 9]`,
// an im2col gather) is still a straight line the preheader can bound: the
// stores run through the raw pointer, and a window that would run past the
// view falls back to the checked form, which drops the out-of-range writes.
declare const i32Brand: unique symbol
type i32 = number & { readonly [i32Brand]?: never }
function gather(src: Int8Array, col: Int8Array, width: i32, taps: i32, at: i32): void {
  for (let k: i32 = 0; k < taps; k++) {
    for (let x: i32 = 0; x < width; x++) col[at + k + x * 3] = src[k + x]!
  }
}
const src = new Int8Array(8)
for (let i: i32 = 0; i < 8; i++) src[i] = i * 10 - 30
const col = new Int8Array(18)
gather(src, col, 6, 3, 0)
let line = ''
for (let i: i32 = 0; i < 18; i++) line += `${col[i]} `
console.log(line.trim())
const short = new Int8Array(10)
gather(src, short, 6, 3, 1)
let tail = ''
for (let i: i32 = 0; i < 10; i++) tail += `${short[i]} `
console.log(tail.trim())
const wide = new Float32Array(12)
for (let x: i32 = 0; x < 4; x++) wide[x * 3 + 2] = x + 0.5
console.log(wide[2], wide[5], wide[11], wide[0])
// The same gather nested under the row and tap loops, the bases bound in them.
function windows(q: Int8Array, col: Int8Array): void {
  for (let k: i32 = 0; k < 9; k++) {
    const shift: i32 = ((k / 3) | 0) * 4 + (k % 3)
    for (let y: i32 = 0; y < 2; y++) {
      const src: i32 = y * 4 + shift
      const dst: i32 = y * 2 * 9 + k
      for (let x: i32 = 0; x < 2; x++) col[dst + x * 9] = q[src + x]!
    }
  }
}
const padded = new Int8Array(16)
for (let i: i32 = 0; i < 16; i++) padded[i] = i
const windowed = new Int8Array(36)
windows(padded, windowed)
let rows = ''
for (let i: i32 = 0; i < 36; i++) rows += `${windowed[i]}${i % 9 === 8 ? '|' : ' '}`
console.log(rows)
const plain = new Array<number>(9).fill(0)
for (let x: i32 = 0; x < 3; x++) plain[x * 4] = x + 1
console.log(plain.join(','))

//! expect: -30 -20 -10 -20 -10 0 -10 0 10 0 10 20 10 20 30 20 30 40
//! expect: 0 -30 -20 -10 -20 -10 0 -10 0 10
//! expect: 0.5 1.5 3.5 0
//! expect: 0 1 2 4 5 6 8 9 10|1 2 3 5 6 7 9 10 11|4 5 6 8 9 10 12 13 14|5 6 7 9 10 11 13 14 15|
//! expect: 1,0,0,0,2,0,0,0,3
//! emitted-has: denseScaledIndexWindow
