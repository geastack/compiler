// A base constructor that calls a subclass hook reads the subclass's arrow
// field before its initializer has run: JavaScript finds no own property and
// the call throws a TypeError, through a lone-class read and through a union.
// A lazy field's empty slot means "not materialized yet", so materializing
// it there ran the arrow early; a field that can be read before its
// initializer is eager now, and its empty slot throws as JavaScript does.
'use strict'
//! expect: union threw true
//! expect: lone threw true
//! expect: other
//! expect: child
class Other {
  mark = (): string => 'other'
}
const invoke = (f: () => string): string => f()
class Base {
  constructor() {
    this.hook()
  }
  hook(): void {}
}
class Child extends Base {
  mark = (): string => 'child'
  hook(): void {
    const viaUnion: Child | Other = this
    try {
      console.log('union', invoke(viaUnion.mark))
    } catch (error) {
      console.log('union threw', error instanceof TypeError)
    }
    try {
      console.log('lone', invoke(this.mark))
    } catch (error) {
      console.log('lone threw', error instanceof TypeError)
    }
  }
}
const all: (Child | Other)[] = [new Other(), new Child()]
for (const each of all) console.log(invoke(each.mark))
