// The static block hands `this` to a static method, which constructs the class
// that the program only reads with `typeof`.
//! expect: ctor ran
//! expect: kind function

class Un {
  constructor() {
    console.log('ctor ran')
  }
  static make(): void {
    Reflect.construct(this, [])
  }
  static {
    this.make()
  }
}

console.log('kind', typeof Un)
