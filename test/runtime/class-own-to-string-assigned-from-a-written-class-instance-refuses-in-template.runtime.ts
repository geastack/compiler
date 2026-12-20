//! expect-refusal: may hold an own `toString` some write creates
// `Object.assign(x, b)` copies b's own keys: its field `n`, and the own
// `toString` the write through `any` gave it. That copy reaches A's instance
// and a template calls it before A's prototype method: node prints `9`. The
// printer reads A's `toString` and would print `5`.
class B {
  n = 1
}
class A {
  n = 0
  toString(): string {
    return '5'
  }
}
const b = new B()
;(b as any).toString = (): string => '9'
const x = new A()
Object.assign(x, b)
console.log(`${x}`)
