//! expect-refusal: no ToNumber is installed for class-ref(
// An assertion names a type, not the class of the value: the binding below is
// reassigned a B, so node prints `7 7 7` because B's valueOf runs for every
// wrapped spelling.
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
// prettier-ignore
console.log(+(held as A), +held!, Number((held satisfies A)))
