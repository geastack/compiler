export {}
class Tint {
  red = 1
}
const colors: (Tint | null)[] = [new Tint(), null, new Tint()]
const sparse: Tint[] = []
sparse[2] = new Tint()
const records: { id: number }[] = [{ id: 1 }, { id: 2 }]
console.log(String(colors))
console.log(String(sparse))
console.log(String(records))
console.log(Number(String(colors)), Number(String([] as Tint[])))
class Paint {
  constructor(readonly shade: string) {}
  toString(): string {
    if (this.shade === 'red') paints[1] = new Paint('blue')
    return this.shade
  }
}
const paints = [new Paint('red'), new Paint('green')]
console.log(String(paints))
//! expect: [object Object],,[object Object]
//! expect: ,,[object Object]
//! expect: [object Object],[object Object]
//! expect: NaN 0
//! expect: red,blue
