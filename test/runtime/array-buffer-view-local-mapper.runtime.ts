//! expect: 8
//! expect: 6
//! expect: 4
function pack(a: Float32Array, b: Uint16Array, c: Uint32Array) {
  const bytes = (view: ArrayBufferView) => new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice().buffer
  return [a, b, c].map(bytes)
}
for (const value of pack(new Float32Array(2), new Uint16Array(3), new Uint32Array(1))) console.log(value.byteLength)
