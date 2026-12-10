// A static getter runs with `this` bound to the class, so reading it from the
// static block constructs the class the program only reads with `typeof`.
//! expect: init k
//! expect: ctor ran
//! expect: made 7
//! expect: kind function

class Un {
  k: number = (console.log('init k'), 7)
  constructor() {
    console.log('ctor ran')
  }
  static get made(): Un {
    return Reflect.construct(this, [])
  }
  static {
    console.log('made', this.made.k)
  }
}

console.log('kind', typeof Un)
