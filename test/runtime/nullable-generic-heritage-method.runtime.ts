//! expect: null
//! expect: 10 10
//! expect: x
//! expect: true 0
// The same Source<T, T | null> copy must back the indexed receiver,
// the generic subclass's heritage and the method invoked through the base.
class Source<T, R extends T | null = T> {
  read(t: number, target?: T): R
  read(t: number, target?: T): R | undefined {
    return undefined
  }
}
class Alt extends Source<string> {
  override read(t: number, target?: string): string {
    return target ?? 'x'
  }
}
class Entry extends Source<number> {
  override read(t: number, target?: number): number {
    return t + (target ?? 2)
  }
}
class Path<T> extends Source<T, T | null> {
  children: Source<T, T | null>[] = []
  override read(t: number, target?: T): T | null {
    if (!this.children.length) return null
    return this.children[0]!.read(t, target)
  }
}
class Composite extends Path<number> {}
function sample(source: Source<number, number | null>): number | null {
  return source.read(1, 9)
}
const path = new Composite()
console.log(sample(path))
path.children.push(new Entry())
console.log(sample(path), sample(new Entry()))
console.log(new Alt().read(1))
const absent: Source<number, number | null>[] = []
let effects = 0
try {
  absent[0]!.read(++effects)
} catch (error) {
  console.log(error instanceof TypeError, effects)
}
export {}
