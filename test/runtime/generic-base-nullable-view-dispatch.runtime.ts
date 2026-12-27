//! expect: 7 null
// Both calls use the wider base slot. A narrower override still owns
// the runtime property named by a call through the widened reference.
class Source<T> {
  read(): T | undefined {
    return undefined
  }
}
class Entry extends Source<number> {
  override read(): number {
    return 7
  }
}
class Missing extends Source<number | null> {
  override read(): null {
    return null
  }
}
function sample(source: Source<number | null>): number | null | undefined {
  return source.read()
}
const value = sample(new Entry())
console.log(value, sample(new Missing()))
export {}
