// The base's static block constructs the base through `this` when the base is
// defined, though the program only tests against the subclass.
//! expect: base field
//! expect: base ctor
//! expect: is false

const log = (s: string): number => {
  console.log(s)
  return 1
}

class Base {
  k = log('base field')
  constructor() {
    console.log('base ctor')
  }
  static {
    Reflect.construct(this, [])
  }
}

class Un extends Base {}

const value: object = {}
console.log('is', value instanceof Un)
