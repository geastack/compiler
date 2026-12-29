//! expect: 9,10,1 1,10,9 1,9,10 1,10,9
//! expect: 9,42,1 9,31,32,1 9 false,true
//! expect: 9,10,44 9,10,1
//! expect: true 9,10,1
//! expect: false,true,true
//! expect: 0,1,2 0,1,2 0,1
//! emitted-lacks: gea::Value::box
/// <reference lib="es2023.array" />
export {}
const original = [9, 10, 1]
const reversed = original.toReversed()
const strings = original.toSorted()
const numbers = original.toSorted((a, b) => a - b)
console.log(original.join(','), reversed.join(','), numbers.join(','), strings.join(','))
console.log(
  original.with(1.7, 42).join(','),
  original.toSpliced(1, 1, 31, 32).join(','),
  original.toSpliced(-2).join(','),
  [true, false, true].toSpliced(0, 1).join(',')
)
console.log(original.with(-1.7, 44).join(','), original.join(','))
try {
  original.with(Infinity, 99)
} catch (error) {
  console.log(error instanceof RangeError, original.join(','))
}
console.log([true, false, true].toSorted().join(','))
// Retained holes turn into present undefined properties on the copy.
const sparse = [1, 2, 3]
delete sparse[1]
console.log(
  Object.keys(sparse.toReversed()).join(','),
  Object.keys(sparse.toSorted()).join(','),
  Object.keys(sparse.toSpliced(0, 1)).join(',')
)
