// `super` inside an arrow binds to the home object's base statically
// (13.3.7), as it does in a method. An arrow declares no receiver, so the
// frame-class comparison that finds `super` in a method found nothing there:
// a field arrow wrapping `super.mark()` dispatched back into its own field
// and recursed until the stack overflowed, and so did an arrow inside an
// overriding method.
//! expect: ctor S.mark 0
//! expect: ctor S.mark 0
//! expect: S.mark 1 | S.describe 2 | 3 3
//! expect: S.mark 1 via B | S.describe 2 via B.describe | 106 6
'use strict'
class S {
  stored = 0
  constructor() {
    console.log('ctor', this.mark(0))
  }
  mark(a: number): string {
    return 'S.mark ' + a
  }
  describe(a: number): string {
    return 'S.describe ' + a
  }
  get level(): number {
    return this.stored
  }
  set level(value: number) {
    this.stored = value
  }
}
class B extends S {
  mark = (a: number): string => super.mark(a) + ' via B'
  describe(a: number): string {
    const inner = (): string => super.describe(a) + ' via B.describe'
    return inner()
  }
  get level(): number {
    const read = (): number => super.level + 100
    return read()
  }
  set level(value: number) {
    const write = (): void => {
      super.level = value * 2
    }
    write()
  }
}
const list: S[] = [new S(), new B()]
for (const each of list) {
  each.level = 3
  console.log(each.mark(1), '|', each.describe(2), '|', each.level, each.stored)
}
