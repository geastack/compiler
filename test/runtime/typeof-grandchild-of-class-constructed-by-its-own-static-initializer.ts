// The static initializer two classes up stores an instance of its own class,
// so that class's field initializer and constructor must run though the
// program only reads the last subclass.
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
  static made: object = Reflect.construct(this, [])
}

class Mid extends Base {}
class Un extends Mid {}

console.log('kind', typeof Un)
