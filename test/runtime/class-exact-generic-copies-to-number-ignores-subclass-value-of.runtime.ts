// `A<number>` and `A<string>` are two copies of one class, so `n` is carried
// by a copy rather than by `A` itself. `n` still only ever holds `new A()`, so
// B's `valueOf` cannot answer its ToPrimitive: unary `+` reaches A's own
// `toString` and node prints `5 7 x`.
class A<T> {
  constructor(readonly v: T) {}
  toString() {
    return '5'
  }
}
class B extends A<number> {
  valueOf() {
    return 7
  }
}
const n = new A<number>(1)
const s = new A<string>('x')
console.log(+n, new B(2).valueOf(), s.v)
//! expect: 5 7 x
