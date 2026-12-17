// `object.key(...)` passes the object as `this` whatever the field holds. A
// field shadowing a base method may hold a function that reads `this` -- here
// a borrowed prototype method -- and its call through the base type went
// through the family member, which called the field without a receiver:
// "Cannot read properties of undefined" where the direct call through the
// field, and JavaScript, read the instance.
//! expect: direct describe b 1
//! expect: through base S 2
//! expect: through base describe b 2
'use strict'
class S {
  tag = 's'
  mark(a: number): string {
    return 'S ' + a
  }
  describe(a: number): string {
    return 'describe ' + this.tag + ' ' + a
  }
}
class B extends S {
  tag = 'b'
  mark: (a: number) => string = S.prototype.describe
}
const b = new B()
console.log('direct', b.mark(1))
const family: S[] = [new S(), b]
for (const each of family) console.log('through base', each.mark(2))
