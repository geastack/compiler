//! expect: sized=4:3:0
//! expect: filled=4:2:3
//! expect: typed=1:2:3
//! expect: plain=1:3:18
//! expect: null=1:null
// A function that builds and returns its own `f32[]` local hands back an
// array no other reference holds (`unsharedFunctionArrayResult`). Passed
// straight to a parameter typed as a buffer union -- typed arrays, `number[]`
// and `null` -- it enters through the union's one Array arm: rebuilt once at
// that arm's double elements, then injected. The float32 array and the
// `number[]` arm are different carriers, and a copy between two mutable arrays
// is otherwise refused because it would lose writes through the other alias;
// here there is none.

declare const floatBrand: unique symbol
type f32 = number & { readonly [floatBrand]?: never }

type BufferSourceLike = Float32Array | Int32Array | Uint8Array | number[] | null | undefined

function zeroFloats(length: number): f32[] {
  const out: f32[] = []
  for (let index = 0; index < length; index++) out.push(0 as f32)
  return out
}

function halves(length: number): f32[] {
  const out: f32[] = []
  for (let index = 0; index < length; index++) out.push((index + 1) as f32)
  return out
}

function describe(typeCode: number, values: BufferSourceLike): string {
  if (values === null) return `${typeCode}:null`
  if (values === undefined) return `${typeCode}:undefined`
  let sum = 0
  for (let index = 0; index < values.length; index++) sum += values[index]!
  return `${typeCode}:${values.length}:${sum}`
}

function bufferData(dataOrSize: BufferSourceLike | number): string {
  if (typeof dataOrSize === 'number') return describe(4, zeroFloats(dataOrSize))
  return describe(1, dataOrSize)
}

console.log(`sized=${bufferData(3)}`)
console.log(`filled=${describe(4, halves(2))}`)
console.log(`typed=${bufferData(new Float32Array([1, 2]))}`)
console.log(`plain=${bufferData([5, 6, 7])}`)
console.log(`null=${bufferData(null)}`)
