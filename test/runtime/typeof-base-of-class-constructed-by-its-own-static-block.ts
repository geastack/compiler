// The subclass's static block constructs the subclass through `this`, which
// runs the base's field initializer and constructor, while the program only
// reads the base with `typeof`.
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
}

class Sub extends Base {
  static {
    Reflect.construct(this, [])
  }
}

console.log('kind', typeof Base)
