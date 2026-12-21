// `new A()` is an A and never a B, so B's `valueOf` cannot answer its
// ToPrimitive: unary `+` reaches A's own `toString` (ECMA-262 7.1.1.1) and node
// prints `5 7`. Only a value that could hold a B has to refuse.
class A {
  toString() {
    return '5'
  }
}
class B extends A {
  valueOf() {
    return 7
  }
}
console.log(+new A(), new B().valueOf())
//! expect: 5 7
