//! expect-refusal: the value is not proven an instance of its own class
// A's constructor re-classes the new object onto B, so `new A()` is a B by the
// time unary `+` reads it and node prints `7 7`: B's `valueOf` runs before
// A's `toString`. A direct construction is no proof of its class here.
class A {
  constructor() {
    Object.setPrototypeOf(this, B.prototype)
  }
  toString(): string {
    return '5'
  }
}
class B extends A {
  valueOf(): number {
    return 7
  }
}
console.log(+new A(), new B().valueOf())
