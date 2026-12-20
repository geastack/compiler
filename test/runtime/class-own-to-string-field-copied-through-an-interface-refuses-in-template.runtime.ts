//! expect-refusal: may hold an own `toString` some write creates
// `Src`'s `toString` is a field, so each instance holds it as an own key.
// Typed as `Init` it is a record source, and `Object.assign` copies that own
// `toString` onto the Plain: node prints `FIELD`. The printer reads Plain's
// `toString` and would print `p5`.
interface Init {
  a: number
}
class Src {
  a = 5
  toString = (): string => 'FIELD'
}
class Plain {
  a = 0
  toString(): string {
    return 'p' + this.a
  }
}
const s: Init = new Src()
const p = new Plain()
Object.assign(p, s)
console.log(`${p}`)
