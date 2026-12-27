//! expect-refusal: may hold an own `toString` some write creates
// `patch['to' + 'String'] = ...` writes a string key, which may be `toString`,
// and `Object.assign` copies whatever own keys `patch` holds onto the
// instance: node prints `9 9`. The printer reads A's `toString` and would
// print `5 5`.
class A {
  toString(): string {
    return '5'
  }
}
const patch: Record<string, unknown> = {}
patch['to' + 'String'] = (): string => '9'
const x = new A()
Object.assign(x, patch)
console.log(`${x}`, String(x))
