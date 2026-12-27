// A cast to a union hides the static getter behind a property the checker
// synthesises, but the getter still runs with `this` bound to the class.
//! expect: init k
//! expect: ctor ran
//! expect: made 7
//! expect: kind function function

class Other {
  static made: { k: number } = { k: 0 }
}

class Un {
  k: number = (console.log('init k'), 7)
  constructor() {
    console.log('ctor ran')
  }
  static get made(): Un {
    return Reflect.construct(this, [])
  }
  static {
    console.log('made', (this as typeof Un | typeof Other).made.k)
  }
}

console.log('kind', typeof Un, typeof Other)
