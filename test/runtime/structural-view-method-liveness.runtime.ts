//! expect: 1
// The retained conversion binds both methods. Only the unused function
// below names the optional method directly, and its body may be discarded.
type Entry = {
  read(): number
  extra?(): number
}
class Counter {
  read(): number {
    return 1
  }
  extra(): number {
    return 2
  }
}
class Derived extends Counter {
  override extra(): number {
    return 3
  }
}
function asEntry(value: Counter): Entry {
  return value
}
console.log(asEntry(new Derived()).read())
export function unused(value: Counter): number {
  return value.extra()
}
