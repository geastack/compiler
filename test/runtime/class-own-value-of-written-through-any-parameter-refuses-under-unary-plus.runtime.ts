//! expect-refusal: no ToNumber is installed for class-ref(
// A writes no `valueOf`, but `patch` stores one as an own property of the
// instance through an `any` receiver. ToPrimitive reads an own property before
// the prototype, so node prints `7`; the printer answers from A's `toString`
// alone and would print `5`.
class A {
  toString(): string {
    return '5'
  }
}
function patch(o: any): void {
  o.valueOf = (): number => 7
}
const x = new A()
patch(x)
console.log(+x)
