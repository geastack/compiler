// Every value that reaches the parameter `a` and the cell `held` is a
// `new A()`, so B's `valueOf` cannot answer their ToPrimitive: unary `+` and
// the template reach A's own `toString` and node prints `5 5 5 7`. A type of A
// alone would leave a B open; the closed set of allocations does not.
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
let held: A = new A()
if (Math.random() < 2) held = new A()
console.log(toNumber(new A()), +held, `${held}`, new B().valueOf())
//! expect: 5 5 5 7
