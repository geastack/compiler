//! expect: field 1
//! expect: root field 2
//! expect: plain 3

// An arrow field that captures at most `this` is materialized at its first
// read rather than at construction (`censusLazyArrowFields`), and its slot
// is left empty at the initializer's point. That is only equivalent when the
// slot is still empty there. Code that runs before the initializer -- a base
// constructor calling an overridden method, or an earlier initializer of the
// same class -- may store into it, and the language's initializer then
// overwrites that store. Skipping the initializer let the earlier store
// survive: these printed `init 1` and `setup 2`.
//
// `Plain` is the shape the laziness exists for, with nothing before the
// initializer, and must still be built from its own literal.

class Base {
  constructor() {
    this.init()
  }
  init(): void {}
}

class Sub extends Base {
  mark = (a: number): void => console.log('field', a)
  init(): void {
    this.mark = (a: number): void => console.log('init', a)
  }
}

new Sub().mark(1)

class Root {
  x = this.setup()
  mark = (a: number): void => console.log('root field', a)
  setup(): number {
    this.mark = (a: number): void => console.log('setup', a)
    return 1
  }
}

new Root().mark(2)

class Plain {
  mark = (a: number): void => console.log('plain', a)
}

new Plain().mark(3)
