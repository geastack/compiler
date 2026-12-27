//! expect: short 2 4 2
//! expect: true false true true
//! expect: wide 4 4 4
//! expect: false true true false
type Typed = Uint16Array | Float32Array
interface TypedConstructor {
  new (length: number): Typed
  new (buffer: ArrayBufferLike, byteOffset?: number, length?: number): Typed
  new (array: ArrayLike<number>): Typed
  readonly BYTES_PER_ELEMENT: number
}

function resize(label: string, array: Typed): void {
  const Kind = array.constructor as TypedConstructor
  const copy = new Kind(4)
  console.log(label, Kind.BYTES_PER_ELEMENT, copy.length, copy.BYTES_PER_ELEMENT)
  const saved = array.constructor
  console.log(array.constructor === Uint16Array, array.constructor !== Uint16Array, array.constructor === Kind, saved === Uint16Array)
}

resize('short', new Uint16Array(2))
resize('wide', new Float32Array(2))
export {}
