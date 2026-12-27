//! expect: true 80,1,1,2,3,4,90
//! expect: 80,1,2,3,4,4,90
//! expect: 80,1,2,3,4,1,90
//! expect: 80,1,2,3,4,1,90
//! expect: 2,3,4,4 6,7,8,8
export {}
const bytes = new Uint16Array([80, 1, 2, 3, 4, 5, 90])
const view = bytes.subarray(1, 6)
console.log(view.copyWithin(1, 0) === view, bytes.toString())
view.copyWithin(-5, 1, Infinity)
console.log(bytes.toString())
view.copyWithin(-1.9, NaN, 3)
console.log(bytes.toString())
view.copyWithin(0, 3, 1)
view.copyWithin(Infinity, 0)
console.log(bytes.toString())

function shift(indices: Uint16Array | Uint32Array) {
  indices.copyWithin(0, 1, 4)
}
const short = new Uint16Array([1, 2, 3, 4])
const wide = new Uint32Array([5, 6, 7, 8])
shift(short)
shift(wide)
console.log(short.toString(), wide.toString())
