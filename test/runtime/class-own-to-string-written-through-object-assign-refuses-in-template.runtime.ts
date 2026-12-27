//! expect-refusal: may hold an own `toString` some write creates
// `Object.assign` copies the source's `toString` onto the instance as an own
// property, which a template and `String(x)` call before A's prototype method:
// node prints `9 9`. The printer reads A's `toString` and would print `5 5`.
// The only ToPrimitive key an object here is created with is the literal's
// `toString`, so that is the key the refusal names.
class A {
  toString(): string {
    return '5'
  }
}
const x = new A()
Object.assign(x, { toString: (): string => '9' })
console.log(`${x}`, String(x))
