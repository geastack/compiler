// TypeScript erases parentheses, `as`, `!`, `satisfies` and `<A>` before the
// program runs, so each operand below is still ToPrimitive of a binding that
// only ever holds an A: A's toString answers and B's valueOf never runs.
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
const probe = new A()
// prettier-ignore
console.log(+(probe), Number((probe)), new B().valueOf())
// prettier-ignore
console.log(+(probe as A), +probe!, -(probe satisfies A), +(<A>probe), `${probe as A}`, String(probe!))
//! expect: 5 5 7
//! expect: 5 5 -5 5 5 5
