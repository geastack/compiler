//! expect-refusal: has a subclass that declares its own `toString`
// The template twin of class-reparented-construction-to-number-refuses: A's
// constructor re-classes the object onto B, whose own `toString` answers the
// substitution, so node prints `B!`, never A's inherited `[object Object]`.
class A {
  constructor() {
    Object.setPrototypeOf(this, B.prototype)
  }
}
class B extends A {
  toString(): string {
    return 'B!'
  }
}
console.log(`${new A()}`, String(new B()))
