//! expect-refusal: may hold an own `valueOf` some write creates
// The source object is created with an own `valueOf`, so the copy puts an
// own `valueOf` on the instance and hint "number" calls it before A's
// `toString`: node prints `n=7`. The printer reads A's `toString` and would
// print `n=5`.
interface Patch {
  label: string
  valueOf: () => number
}
class A {
  label = ''
  toString(): string {
    return '5'
  }
}
const patch: Patch = { label: 'p', valueOf: (): number => 7 }
const x = new A()
Object.assign(x, patch)
console.log('n=' + x)
