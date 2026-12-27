// Reading a property of `this` from a static block runs no code and cannot
// construct the class, so its constructor is never compiled or run.
//! expect: registered Codec
//! expect: kind function

const registry: string[] = []

class Codec {
  static {
    registry.push(this.name)
  }
  constructor() {
    if (new.target === Codec) console.log('direct')
  }
}

console.log('registered', registry.join(','))
console.log('kind', typeof Codec)
