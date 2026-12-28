//! expect: [object Object] child:1 child:2
export {}

class Base {}
class Child extends Base {
  constructor(readonly value: number) {
    super()
  }
  toString() {
    return 'child:' + this.value
  }
}
class Grandchild extends Child {}

function describe(item: Base) {
  return item.toString()
}

console.log(describe(new Base()), describe(new Child(1)), describe(new Grandchild(2)))
