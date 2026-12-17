// Two reads of a lazily materialized arrow field that bypassed its plan.
// A subclass that restates the key (`declare mark`) shares the base's storage,
// and a read typed as that subclass found no plan of its own and called the
// empty slot ("Value is not callable"); the base's field now stays eager. A
// spread copied the slot raw, before any read filled it, and handed the new
// object an empty callable; it now copies what the field's first read yields.
//! expect: S 1 s
//! expect: S 2 s
//! expect: S 3 s
//! expect: S 3 s
//! expect: left 7 L
//! expect: left 4 L
class S {
  tag = 's'
  mark = (a: number) => console.log('S', a, this.tag)
}
class B extends S {
  declare mark: (a: number) => void
  tag2 = 'b'
}
const b = new B()
b.mark(1)
const s: S = new B()
s.mark(2)
const xs: (B | S)[] = [new B(), new S()]
for (const x of xs) x.mark(3)

class Left {
  tag = 'L'
  mark = (a: number) => console.log('left', a, this.tag)
}
const spread = { ...new Left() }
spread.mark(7)
const rec: Left | { mark: (a: number) => void } = Math.random() > 2 ? { mark: (a: number) => console.log('rec', a) } : new Left()
rec.mark(4)
