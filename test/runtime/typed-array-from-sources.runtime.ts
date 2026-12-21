//! expect: 1 4 9 3
//! expect: 0 1 2
//! expect: 9 2 4 0
//! expect: 255 3 65535 3
//! expect: 6 8 9
let calls = 0
const random = () => {
  ++calls
  return calls * calls
}
const sequence = Float32Array.from({ length: 3.8 }, random)
console.log(sequence[0], sequence[1], sequence[2], calls)
const positions = Int32Array.from({ length: 3 }, (value, i) => (value === undefined ? i : -1))
console.log(positions[0], positions[1], positions[2])
const keys = new Map<number, string>()
keys.set(9, 'a')
keys.set(2, 'b')
keys.set(4, 'c')
const iterator = keys.keys()
const ids = Uint32Array.from(iterator)
const remaining = Uint32Array.from(iterator)
keys.clear()
console.log(ids[0], ids[1], ids[2], remaining.length)

function copy(source: Uint8Array | Int16Array): Uint16Array {
  return Uint16Array.from(source)
}
const bytes = new Uint8Array([0, 255, 3])
const byteResult = copy(bytes.subarray(1))
bytes[1] = 0
const signedResult = copy(new Int16Array([-1, 3]))
console.log(byteResult[0], byteResult[1], signedResult[0], signedResult[1])

function values(source: Float32Array | Uint16Array): Float32Array {
  return Float32Array.from(source)
}
const floats = values(new Float32Array([6, 8]))
const shorts = values(new Uint16Array([9]))
console.log(floats[0], floats[1], shorts[0])
export {}
