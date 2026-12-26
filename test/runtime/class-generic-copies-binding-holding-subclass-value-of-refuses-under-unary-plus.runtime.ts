//! expect-refusal: no ToNumber is installed for class-ref(
// `A<number>` and `A<string>` are two copies of one class. `n` may hold a B,
// and B's `valueOf` is what hint "number" calls first: node prints `7 x`.
// Reading ToNumber through A's `toString` would print `5 x`.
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
const n: A<number> = Date.now() > 0 ? new B(2) : new A<number>(1)
const s = new A<string>('x')
console.log(+n, s.v)
