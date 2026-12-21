// Parentheses around a read do not change which operator converts it: each
// operand below is still ToPrimitive of a binding that only ever holds an A,
// so A's toString answers and B's valueOf never runs.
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
const a = new A()
// prettier-ignore
console.log(+(a), -((a)))
// prettier-ignore
console.log(`${(a)}!`, String((a)), 'n=' + (a), new B().valueOf())
//! expect: 5 -5
//! expect: 5! 5 n=5 7
