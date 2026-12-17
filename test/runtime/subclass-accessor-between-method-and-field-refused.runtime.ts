// A method family whose root declares `m` as a method, with a class below it
// that redeclares the key as a getter and one below that as a field. The
// field made the family dispatchable, and the getter's class -- in neither the
// family's implementors nor its field implementors -- inherited the root's
// dispatch member, so `new Middle()` read through `Base` ran Base's method
// where JavaScript runs Middle's getter. The family is refused instead, as it
// is without the field.
//! expect-refusal: needs dynamic dispatch
class Base {
  m(a: number): string {
    return 'Base.method ' + a
  }
}
class Middle extends Base {
  // @ts-ignore -- an accessor may redeclare a method's key at run time
  get m(): (a: number) => string {
    return (a: number) => 'Middle.get ' + a
  }
}
class Leaf extends Middle {
  // @ts-ignore -- a field may redeclare an accessor's key at run time
  m = (a: number): string => 'Leaf.arrow ' + a
}
const family: Base[] = [new Base(), new Leaf(), new Middle()]
for (const each of family) console.log('loop', each.m(4))
