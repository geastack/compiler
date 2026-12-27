// A static block runs with `this` bound to the class, so it constructs the
// class without naming it, even when the program only tests against it.
//! expect: ctor ran
//! expect: is false

class Un {
  constructor() {
    console.log('ctor ran')
  }
  static {
    Reflect.construct(this, [])
  }
}

const value: object = {}
console.log('is', value instanceof Un)
