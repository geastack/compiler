//! expect: sum 8 1.5 2.5
//! expect: bytes 345 255
//! expect: live 1 2 9
//! expect: pattern 7 9 2
//! emitted-lacks: gea::Value::box

// A typed array is iterable (ECMA-262 23.2.3.37): `for`-`of` and an array
// binding pattern walk it one Number per index, whatever the element width,
// re-reading the index each step, so a write ahead of the cursor is seen.
const values = new Float32Array([1.5, 2.5, 4])
let sum = 0
for (const value of values) sum += value
const [first, second] = values
console.log('sum', sum, first, second)

const bytes = new Uint8Array([3, 4, 5, 255])
let joined = ''
let last = 0
for (const byte of bytes) {
  if (byte < 10) joined += byte
  last = byte
}
console.log('bytes', joined, last)

const ints = new Int32Array([1, 2, 3])
const seen: number[] = []
for (const value of ints) {
  if (value === 2) ints[2] = 9
  seen.push(value)
}
console.log('live', seen[0], seen[1], seen[2])

const [, a, , b, ...rest] = new Uint16Array([5, 7, 8, 9, 10, 11])
console.log('pattern', a, b, rest.length)
export {}
