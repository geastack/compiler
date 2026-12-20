//! expect: lengths 4 6 2
//! expect: copied 7 8 9 9
//! expect: view 2 513
//! expect: bytes 2 4
//! expect: same true false
type Typed = Uint16Array | Uint32Array | Uint8Array
interface TypedConstructor {
  new (length: number): Typed
  new (buffer: ArrayBufferLike, byteOffset?: number, length?: number): Typed
  new (array: ArrayLike<number>): Typed
  readonly BYTES_PER_ELEMENT: number
}

const pick = (wide: boolean): TypedConstructor => (wide ? Uint32Array : Uint16Array)
const short = pick(false)
const wide = pick(true)
const byLength = new short(4)
const fromArray = new wide([7, 8, 9, 9, 1, 2])
console.log('lengths', byLength.length, fromArray.length, short.BYTES_PER_ELEMENT)
const copied = new short(fromArray)
fromArray[0] = 0
console.log('copied', copied[0], copied[1], copied[2], copied[3])
const bytes = new Uint8Array([0, 0, 1, 2, 0, 0])
const view = new short(bytes.buffer, 2, 2)
console.log('view', view.length, view[0])
console.log('bytes', short.BYTES_PER_ELEMENT, wide.BYTES_PER_ELEMENT)
const alsoShort: TypedConstructor = Uint16Array
console.log('same', short === alsoShort, short === wide)
export {}
