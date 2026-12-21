//! expect: true 80,-3,0,0,2,10,NaN,NaN,90 true true
//! expect: 0,4,10,2 255,4,11,4 true 2
//! expect: 0,2,4,10 false
const source = new Float64Array([80, NaN, 10, 0, -0, -3, NaN, 2, 90])
const view = source.subarray(1, 8)
console.log(view.sort() === view, source.toString(), 1 / view[1]! < 0, 1 / view[2]! > 0)
const bytes = new Uint8Array([0, 3, 10, 2])
const mapped = bytes.map((value, index, input) => {
  if (index === 0) input[1] = 4
  return value + index + 255
})
let visited = 0
console.log(
  bytes.toString(),
  mapped.toString(),
  mapped.some((value) => {
    visited++
    return value === 4
  }),
  visited
)
console.log(
  bytes.sort().toString(),
  new Float32Array(0).some(() => true)
)
export {}
