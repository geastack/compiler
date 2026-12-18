// The sloppy-code half of `getter-only-override-hides-the-base-setter`: a
// script without `alwaysStrict` discards the failed write to `Leaf`'s
// getter-only accessor instead of throwing. The dispatched setter member is
// shared with strict callers and throws, so this write is refused by name.
//! expect-refusal: sloppy-mode write of "m"
class Base {
  stored = 'none'
  get m(): string {
    return 'Base.get ' + this.stored
  }
  set m(value: string) {
    this.stored = value
  }
}
class Leaf extends Base {
  get m(): string {
    return 'Leaf.get'
  }
}
const asBase: Base = new Leaf()
asBase.m = 'assigned'
console.log(asBase.m, asBase.stored)
