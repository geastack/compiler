//! expect: 8 17
//! expect: 8
//! expect: x
// The overload implementation is closed by the indexed receiver's class
// copy. The two arms in sample agree only after substituting its parameter.
class Source<T, R extends T | null = T> {
  readonly value: R
  constructor(value: R) {
    this.value = value
  }
  read(t: number, target?: T): R
  read(t: number, target?: T): R | undefined {
    return this.value
  }
}
function sample<T>(receiver: Source<T, T | null> | Source<number, number | null>): T | number | null {
  return receiver.read(1)
}
class Path<T> {
  children: Source<T, T | null>[] = []
  show(): void {
    console.log(this.children[0]!.read(0), this.children[this.children.length - 1]!.read(1))
  }
}
class Composite extends Path<number> {}
const path = new Composite()
const item = new Source<number, number | null>(8)
path.children.push(item, new Source<number, number | null>(17))
path.show()
console.log(sample<number>(item))
console.log(new Source<string>('x').read(1))
export {}
