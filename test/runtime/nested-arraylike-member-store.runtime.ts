//! expect: 7
class A {
  x = 1
}
class B {
  y = 2
}
interface Cover {
  position: A | B
  index: ArrayLike<number>
}
type Index = Uint8Array | Uint16Array | Float32Array
class Part {
  position: A | B = new A()
  index: Index = new Uint16Array([1, 2])
}
function take(covers: readonly Cover[]) {
  covers[0]!.index = { length: 1, 0: 7 }
  let n = 0
  for (const { position, index } of covers) for (let i = 0; i < index.length; i++) n += index[i]!
  return n
}
function processParts(parts: Part[]) {
  return take(parts.filter((p) => p.index.length > 0).map((p) => ({ position: p.position, index: p.index })))
}
console.log(processParts([new Part()]))
