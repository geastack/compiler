export {}
class Reader {
  pos = 0
  view = new DataView(new Uint8Array([5, 6]).buffer)
  take() {
    const n = this.view.getUint8(this.pos)
    this.pos++
    return n
  }
}
type Index = Uint32Array | Uint16Array | Int16Array | Int32Array
function copy<T extends Index>(input: T): T {
  const fresh = input.slice()
  return fresh.slice(0, 1) as T
}
const r = new Reader()
console.log(r.take(), r.take())
console.log(copy(new Uint32Array([7, 5]))[0])
console.log(copy(new Uint16Array([8, 5]))[0])
function take(source: Uint8Array, start?: number, end?: number) {
  return source.subarray(start, end).length
}
const b = new Uint8Array([5, 6, 7])
console.log(take(b), take(b, 1), take(b, 0, 1))
function cut(input: number[] | Uint32Array | Int16Array) {
  return input.slice(1, 3)
}
console.log(cut([1, 2, 3])[0], cut(new Uint32Array([3, 5]))[0], cut(new Int16Array([0, -2]))[0])
//! expect: 5 6
//! expect: 7
//! expect: 8
//! expect: 3 2 1
//! expect: 2 5 -2
