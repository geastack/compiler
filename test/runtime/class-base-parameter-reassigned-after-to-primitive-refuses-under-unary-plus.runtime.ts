//! expect-refusal: no ToNumber is installed for class-ref(
// The parameter's later write stores only `new A()`, but the value `+p` reads
// is the caller's argument, and one caller passes a B: node prints `7` then
// `5`, because B's `valueOf` runs before A's `toString`. Only every value the
// read can hold, arguments included, could prove it is an A.
class A {
  toString(): string {
    return '5'
  }
}
class B extends A {
  valueOf(): number {
    return 7
  }
}
function f(p: A): void {
  console.log(+p)
  p = new A()
}
f(new B())
f(new A())
