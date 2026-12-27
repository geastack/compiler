//! expect-refusal: no ToNumber is installed for class-ref(
// A parameter typed as the base class may hold a subclass instance, and that
// subclass's `valueOf` is what hint "number" calls first: node prints `5 7`.
// Reading ToNumber through the base's `toString` would print `5 5`.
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
function toNumber(a: A): number {
  return +a
}
console.log(toNumber(new A()), toNumber(new B()))
