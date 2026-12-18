// A write through a structural view of a class whose accessor some subclass
// redeclares getter-only. The view refused outright, although a plain Base
// behind it runs the setter (as it did before the getter-only fix): it now
// tests the instance's own class, answers the failed [[Set]] for one that
// finds the getter-only accessor (strict code throws), and dispatches the
// rest.
//! expect: wrote 7
//! expect: threw TypeError 100
//! expect: threw TypeError 100
'use strict'
class Base {
  stored = 0
  get v(): number {
    return this.stored
  }
  set v(x: number) {
    this.stored = x
  }
}
class Leaf extends Base {
  get v(): number {
    return 100 + this.stored
  }
}
class Deeper extends Leaf {}
interface HasV {
  v: number
}
const views: HasV[] = [new Base(), new Leaf(), new Deeper()]
for (const view of views) {
  try {
    view.v = 7
    console.log('wrote', view.v)
  } catch (error) {
    console.log('threw', (error as Error).name, view.v)
  }
}
