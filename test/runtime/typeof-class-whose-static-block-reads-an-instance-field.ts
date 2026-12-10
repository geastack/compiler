// The static block constructs the class through `this` and reads the field its
// initializer stored, so the initializer must run.
//! expect: init k
//! expect: made 7
//! expect: kind function

class Un {
  k: number = (console.log('init k'), 7)
  static {
    const made = Reflect.construct(this, []) as Un
    console.log('made', made.k)
  }
}

console.log('kind', typeof Un)
