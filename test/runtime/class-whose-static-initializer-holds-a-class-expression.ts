// A class expression in a static initializer reads no `this` of the outer class,
// and nothing constructs either class, so neither field initializer runs.
//! expect: outer defined
//! expect: kind function

const seen: string[] = []

class Outer {
  store: object = Object.setPrototypeOf({}, null)
  static Inner = class {
    v = (seen.push('inner constructed'), 1)
  }
  static {
    seen.push('outer defined')
  }
}

console.log(seen.join(','))
console.log('kind', typeof Outer)
