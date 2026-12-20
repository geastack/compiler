// `Object.assign(this, init)` copies the own keys the object in `init` holds,
// and no object in this program is created holding an own `valueOf`,
// `toString` or well-known symbol member (`Sub`'s `valueOf` is a prototype
// method), so no write here creates one on a `Plain`: the template and
// `String(p)` call Plain's `toString`. `Sub`'s
// `valueOf` is called directly and never reaches a ToPrimitive of `Base`
// through a hint "string" template.
class Base {
  a = 0
  toString(): string {
    return 'base'
  }
}
class Sub extends Base {
  valueOf(): number {
    return 3
  }
}
class Plain {
  a = 0
  b = ''
  constructor(init: { a: number; b: string }) {
    Object.assign(this, init)
  }
  toString(): string {
    return 'p' + this.a
  }
}
const p = new Plain({ a: 1, b: 'x' })
console.log(`${p}`, String(p), new Sub().valueOf(), `${new Base()}`)
//! expect: p1 p1 3 base
