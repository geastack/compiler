// A lazy arrow field (`censusLazyArrowFields`) is filled on its first read,
// and only the class the object was BUILT as knows which arrow fills it. Each
// shape below read a receiver typed as something else -- a base class, or a
// union of unrelated classes -- and got the wrong arrow or an empty slot.

// A subclass re-initializes a field its base initializes. Through `Base` the
// call ran the base's arrow: `base 2`.
class Base {
  mark: (a: number) => void = (a) => console.log('base', a)
}
class Override extends Base {
  mark = (a: number) => {
    console.log('override', a)
  }
}
const built = new Override()
built.mark(1)
const asBase: Base = built
asBase.mark(2)
//! expect: override 1
//! expect: override 2

// The base declares the field without initializing it; each subclass
// initializes its own. Through `Declared` the slot was read empty: "Value is
// not callable".
abstract class Declared {
  abstract draw(): number
  mark!: (a: number) => void
}
class First extends Declared {
  draw() {
    return 1
  }
  mark = (a: number) => {
    console.log('first', a)
  }
}
class Second extends Declared {
  draw() {
    return 2
  }
  mark = (a: number) => {
    console.log('second', a)
  }
}
const declared: Declared[] = [new First(), new Second()]
for (const item of declared) item.mark(item.draw())
//! expect: first 1
//! expect: second 2

// Unrelated classes read through a union. Each arm read its raw slot, empty
// until a read typed as that class alone had filled it.
class Left {
  draw() {
    return 3
  }
  mark = (a: number) => {
    console.log('left', a)
  }
}
class Right {
  draw() {
    return 4
  }
  mark = (a: number) => {
    console.log('right', a)
  }
}
const sides: Array<Left | Right> = [new Left(), new Right()]
for (const side of sides) side.mark(side.draw())
//! expect: left 3
//! expect: right 4

// Re-initialized two levels down, past a class that does not mention the
// field. Through `Root` or `Middle` the call ran `Root`'s arrow.
class Root {
  mark: (a: number) => void = (a) => console.log('root', a)
}
class Middle extends Root {}
class Leaf extends Middle {
  mark = (a: number) => {
    console.log('leaf', a)
  }
}
const roots: Root[] = [new Root(), new Middle(), new Leaf()]
for (const [index, item] of roots.entries()) item.mark(10 + index)
const middles: Middle[] = [new Leaf()]
for (const item of middles) item.mark(13)
//! expect: root 10
//! expect: root 11
//! expect: leaf 12
//! expect: leaf 13

// The ancestor stays eager too: a base constructor calling an override that
// reads the field typed as the subclass, before the subclass's own
// initializer has run, must find the ancestor's arrow, not an empty slot.
class Early {
  mark = (a: number) => console.log('early', a)
  constructor() {
    this.hook()
  }
  hook() {}
}
class Late extends Early {
  mark = (a: number) => console.log('late', a)
  hook() {
    this.mark(14)
  }
}
new Late().mark(15)
//! expect: early 14
//! expect: late 15

// A union arm whose lazy field is inherited: the plan lives on the class that
// declares the field, not on the arm's own class.
class Inherits extends Left {}
const mixed: Array<Inherits | Right> = [new Inherits(), new Right()]
for (const side of mixed) {
  const mark = side.mark
  mark(side.draw() + 13)
}
//! expect: left 16
//! expect: right 17
