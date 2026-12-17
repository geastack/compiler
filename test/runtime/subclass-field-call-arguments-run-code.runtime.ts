// A call of a field that shadows a base method dispatches through the
// family's member even when its arguments run code, as long as that code
// cannot store the field's key: the value the member reads is the one the
// member read selected. Through the subclass type and through the base type,
// before and after the field is defined.
//! expect: base 11 | child 12 | child 13
//! expect: calls 3
'use strict'
let calls = 0
const next = (x: number): number => {
  calls++
  return x + 10
}
class Base {
  early: string
  constructor() {
    this.early = this.m(next(1))
  }
  m(x: number): string {
    return `base ${x}`
  }
}
class Child extends Base {
  m = (x: number): string => `child ${x}`
}
const c = new Child()
const asBase: Base = c
console.log(c.early, '|', c.m(next(2)), '|', asBase.m(next(3)))
console.log('calls', calls)
