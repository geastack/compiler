// JavaScript selects a method call's callee at the member read, before the
// arguments run. A field that shadows a base method is called through the
// family's member, which reads the field when it runs, after the arguments:
// an argument that replaces the field was called in place of the value read
// before it (`1002 1002` where Node prints `3 1002`, `2003 2003` for `4 2003`).
// Such a call is refused by name; a call whose arguments cannot store the key
// still dispatches (`subclass-field-call-arguments-run-code.runtime.ts`).
//! expect-refusal: has arguments that may store "m"
'use strict'
class Base {
  m(x: number): number {
    return x
  }
}
class Child extends Base {
  m = (x: number): number => x + 1
}
const c = new Child()
function changeChild(): number {
  c.m = (x: number): number => x + 1000
  return 2
}
console.log(c.m(changeChild()), c.m(2))
class Holder {
  child = new Child()
  replace(): number {
    this.child.m = (x: number): number => x + 2000
    return 3
  }
  run(): string {
    return `${this.child.m(this.replace())} ${this.child.m(3)}`
  }
}
const h = new Holder()
h.child.m = (x: number): number => x + 1
console.log(h.run())
