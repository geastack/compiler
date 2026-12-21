//! expect-refusal: no ToNumber is installed for class-ref(
// A binding initialized with `new A()` but typed as `A` can be reassigned a
// subclass instance, so its first construction does not fix its class: node
// prints `7` because B's `valueOf` runs before A's `toString`.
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
let held: A = new A()
if (Math.random() < 2) held = new B()
console.log(+held)
