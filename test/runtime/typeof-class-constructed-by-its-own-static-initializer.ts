// A static initializer runs with `this` bound to the class and stores the
// instance it constructs, so the field initializer and constructor must run.
//! expect: init k
//! expect: ctor ran
//! expect: kind function

class Un {
  k: number = (console.log('init k'), 7)
  constructor() {
    console.log('ctor ran')
  }
  static made: Un = Reflect.construct(this, [])
}

console.log('kind', typeof Un)
