//! expect: 3,5 2,2
//! expect: 5,7 4,4
export {}
function copy(src: Uint8Array | Float32Array) {
  const a = Array.from(src, (v, i) => v + i + 1)
  const b = Float32Array.from(src, (v, i) => v - i)
  console.log(a.join(','), Array.from(b).join(','))
}
copy(new Uint8Array([2, 3]))
copy(new Float32Array([4, 5]))
