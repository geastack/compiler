//! expect-refusal: may hold an own `toString` some write creates
// `const init: Init = wide` is a legal upcast: `Init` does not say the object
// lacks `toString`, and `Object.assign` copies the own `toString` the object
// holds onto the instance. node prints `OWN OWN`; the printer reads Plain's
// `toString` and would print `p3 p3`.
interface Init {
  a: number
}
class Plain {
  a = 0
  toString(): string {
    return 'p' + this.a
  }
}
const wide = { a: 3, toString: (): string => 'OWN' }
const init: Init = wide
const p = new Plain()
Object.assign(p, init)
console.log(`${p}`, String(p))
