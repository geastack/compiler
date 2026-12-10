// A static block runs when the class is defined, so it constructs the class
// through `this` even when nothing else in the program names the class.
//! expect: un field
//! expect: un ctor
//! expect: end

const log = (s: string): number => {
  console.log(s)
  return 1
}

class Un {
  k = log('un field')
  constructor() {
    console.log('un ctor')
  }
  static {
    Reflect.construct(this, [])
  }
}

console.log('end')
