// A getter-only Middle between a Base accessor pair and a Leaf whose own
// field redeclares the key. Middle's getter hides Base's setter, so a write
// through Base on a Middle throws; a Leaf answers with its own field once
// initialized, but a write from Base's constructor, before Leaf's field
// exists, reaches Middle's accessor and throws too. Leaf's field member
// therefore falls back to Middle's throwing set member, not Base's setter.
//! expect: wrote Base.get Base.set x Base.set x
//! expect: wrote x threw TypeError
//! expect: wrote x none
//! expect: threw TypeError Middle.get none
'use strict'
class Base {
  stored = 'none'
  constructor(write: boolean) {
    if (write) {
      try {
        this.m = 'ctor'
      } catch (error) {
        this.stored = 'threw ' + (error as Error).name
      }
    }
  }
  get m(): string {
    return 'Base.get ' + this.stored
  }
  set m(value: string) {
    this.stored = 'Base.set ' + value
  }
}
class Middle extends Base {
  // @ts-ignore -- a getter-only accessor hides the inherited setter at run time
  get m(): string {
    return 'Middle.get'
  }
}
class Leaf extends Middle {
  // @ts-ignore -- a field may redeclare an accessor's key at run time
  m = 'leaf-field'
}
const family: Base[] = [new Base(true), new Leaf(true), new Leaf(false), new Middle(false)]
for (const each of family) {
  try {
    each.m = 'x'
    console.log('wrote', each.m, each.stored)
  } catch (error) {
    console.log('threw', (error as Error).name, each.m, each.stored)
  }
}
