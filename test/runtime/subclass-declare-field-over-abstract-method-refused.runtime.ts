// A `declare` field over an abstract method: the abstract declaration
// installs nothing, so the field is the key's only member, and the base's
// `this.m()` reads what the constructor assigned. Treating the field as a
// restatement of the abstract method lowered that read to the abstract
// stub's throw (`m is not a function`); it is refused as it was before.
//! expect-refusal: no executable source implementation
'use strict'
abstract class A {
  abstract m(): string
  run(): string {
    return 'run ' + this.m()
  }
}
class B extends A {
  declare m: () => string
  constructor() {
    super()
    this.m = () => 'assigned'
  }
}
const a: A = new B()
console.log(a.run())
