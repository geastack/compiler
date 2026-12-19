// A class intersected with an interface that extends it (`Base & Variable`,
// and the polymorphic `this & Variable` receiver TSL's `xxxAssign` methods
// declare) holds exactly the implementers of the interface. The intersection
// carried the class instead, so `assign` -- declared only by the interface --
// was read through the dynamic-property sidecar and the call aborted at run
// time ("a dynamic call omitted argument 0"). It now carries the interface's
// own carrier: one implementer, and a union of two.
class Base {
  readonly value: number
  constructor(value: number) {
    this.value = value
  }
  scaleAssign(this: this & Variable, factor: number): this {
    return this.assign(new Base(this.value * factor))
  }
}
interface Variable extends Base {
  assign(value: Base): this
}
class Slot extends Base implements Variable {
  current: number
  constructor(value: number) {
    super(value)
    this.current = value
  }
  assign(value: Base): this {
    this.current = value.value
    return this
  }
}
const use = (variable: Base & Variable, value: number): void => {
  variable.assign(new Base(value))
}
const slot = new Slot(3)
use(slot, 6)
console.log(slot.current, new Slot(4).scaleAssign(2).current)

class Plain {
  readonly size: number
  constructor(size: number) {
    this.size = size
  }
  grow(this: this & Growing, by: number): number {
    return this.resize(this.size + by)
  }
}
interface Growing extends Plain {
  resize(size: number): number
}
class Twice extends Plain implements Growing {
  resize(size: number): number {
    return size * 2
  }
}
class Thrice extends Plain implements Growing {
  resize(size: number): number {
    return size * 3
  }
}
const growers: (Plain & Growing)[] = [new Twice(1), new Thrice(1)]
console.log(growers.map((grower) => grower.grow(1)).join(','), new Twice(5).grow(0))
//! expect: 6 8
//! expect: 4,6 10
export {}
