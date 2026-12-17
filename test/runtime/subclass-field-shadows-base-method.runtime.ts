// A subclass's field initializer defines an own data property, which shadows
// a method its base declares for every call of the key -- including one
// through a receiver typed as the base, which used to run the base's method
// for the subclass's instance (`method 1` where JavaScript prints `field 1`).
// The call now dispatches through the method family's virtual member, which
// the field implements on the subclass -- also off a receiver narrowed from
// `optional`, which would otherwise select a prototype method at the read. Until the field's initializer has run
// the property is not there yet, so a base constructor reaching the key still
// finds the inherited method. The base's own instances keep their method.
//! expect: field 1
//! expect: method 2
//! expect: field 2
//! expect: method run
//! expect: field run
//! expect: method early 3
//! expect: field late 4
//! expect: result 14 7
//! expect: narrowed 16 8
class S {
  mark(a: number) {
    console.log('method', a)
  }
  run() {
    this.mark2('run')
  }
  mark2(tag: string) {
    console.log('method', tag)
  }
}
class B extends S {
  mark = (a: number) => console.log('field', a)
  mark2 = (tag: string) => console.log('field', tag)
}
const s: S = new B()
s.mark(1)
const family: S[] = [new S(), new B()]
for (const each of family) each.mark(2)
for (const each of family) each.run()

class Early {
  constructor() {
    this.hook('early', 3)
  }
  hook(tag: string, a: number) {
    console.log('method', tag, a)
  }
}
class Late extends Early {
  hook = (tag: string, a: number) => console.log('field', tag, a)
}
const late: Early = new Late()
late.hook('late', 4)

class Scale {
  times(a: number): number {
    return a
  }
}
class Double extends Scale {
  times = (a: number): number => a * 2
}
const scales: Scale[] = [new Double(), new Scale()]
console.log('result', scales[0]!.times(7), scales[1]!.times(7))
const [doubled, kept] = scales
if (doubled && kept) console.log('narrowed', doubled.times(8), kept.times(8))
