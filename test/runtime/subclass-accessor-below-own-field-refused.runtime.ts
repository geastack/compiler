// An accessor redeclared below a subclass's own field. The field is an own
// data property on every Middle and Leaf instance, so reads see it and writes
// replace it; Leaf's getter, on the prototype, never answers. Dispatching the
// family let Leaf's getter answer the read slot and its missing setter throw
// on the write, so the family is refused instead.
//! expect-refusal: own field
'use strict'
class Base {
  stored = 'none'
  get m(): string {
    return 'Base.get ' + this.stored
  }
  set m(value: string) {
    this.stored = 'Base.set ' + value
  }
}
class Middle extends Base {
  // @ts-ignore -- a field may redeclare an accessor's key at run time
  m = 'middle-field'
}
class Leaf extends Middle {
  // @ts-ignore -- an accessor below the field never answers at run time
  get m(): string {
    return 'Leaf.get'
  }
}
const family: Base[] = [new Base(), new Middle(), new Leaf()]
for (const each of family) console.log('read', each.m)
for (const each of family) {
  each.m = 'x'
  console.log('wrote', each.m, each.stored)
}
