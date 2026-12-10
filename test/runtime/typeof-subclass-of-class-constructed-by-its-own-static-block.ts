// The base's static block constructs the base through `this` when the base is
// defined, and defining the subclass defines the base, so the base's field
// initializer and constructor run though the program only reads the subclass.
//! expect: base field
//! expect: base ctor
//! expect: kind function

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

console.log('kind', typeof Un)
