//! expect: 3 5
//! expect: 4 2 1.5 2 2
//! expect: union 3 2 4 2
//! expect: array-like 4 NaN

// A standard typed-array constructor read as a value and stored into a
// construct-signature slot: the slot's entry runs the constructor's own
// overload resolution on the argument it is handed -- a length, a numeric
// Array to copy, or a buffer viewed through an optional offset and length.
type Typed = Float32Array | Uint16Array | Uint32Array
const make = (count: number, Kind: new (length: number) => Typed = Float32Array): Typed => new Kind(count)
console.log(make(3).length, make(5, Uint16Array).length)
const pick = (wide: boolean): new (length: number) => Typed => (wide ? Uint32Array : Uint16Array)
const fromList: new (values: number[]) => Typed = Float32Array
const view: new (buffer: ArrayBuffer, offset?: number, length?: number) => Typed = Uint16Array
const bytes = new Uint8Array([1, 0, 2, 0, 3, 0])
console.log(
  new (pick(true))(4).length,
  new (pick(false))(2).BYTES_PER_ELEMENT,
  new fromList([1.5, 2])[0],
  new view(bytes.buffer, 2).length,
  new view(bytes.buffer, 2, 1)[0]
)
const wide = Math.random() < 2
const either = wide ? Uint32Array : Uint16Array
const byArm: new (length: number) => Typed = either
console.log('union', new byArm(3).length, new (pick(false))(2).length, Float32Array.BYTES_PER_ELEMENT, Uint16Array.BYTES_PER_ELEMENT)
const fromRecord: new (array: ArrayLike<number>) => Float32Array = Float32Array
const made = new fromRecord({ length: 2, 0: 4 })
console.log('array-like', made[0], made[1])
export {}
