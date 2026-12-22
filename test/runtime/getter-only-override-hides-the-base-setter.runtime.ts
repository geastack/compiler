// A subclass that redeclares an accessor with only a getter hides the base's
// setter: OrdinarySet finds the subclass's accessor first, its [[Set]] is
// undefined, and in strict code the assignment throws a TypeError. Writing
// through a receiver typed as the base used to bind the base's setter
// directly, which stored the value on an instance whose own class refuses it.
//! expect: base: Base.get 1 assigned 0 assigned 0
//! expect: leaf: TypeError Leaf.get 2 none
//! expect: below leaf: TypeError Leaf.get 3 none
//! expect: setter again: Again.get 4 again assigned 0 again assigned 0
//! expect: mid: Base.get 5 assigned 0 assigned 0
class Base {
  stored = 'none'
  get m(): (a: number) => string {
    return (a: number) => 'Base.get ' + a + ' ' + this.stored
  }
  set m(value: (a: number) => string) {
    this.stored = value(0)
  }
}
class Mid extends Base {}
class Leaf extends Mid {
  get m(): (a: number) => string {
    return (a: number) => 'Leaf.get ' + a
  }
}
class BelowLeaf extends Leaf {}
class Again extends Leaf {
  get m(): (a: number) => string {
    return (a: number) => 'Again.get ' + a + ' ' + this.stored
  }
  set m(value: (a: number) => string) {
    this.stored = 'again ' + value(0)
  }
}

const assign = (label: string, target: Base, probe: number): void => {
  let outcome = ''
  try {
    target.m = (a: number) => 'assigned ' + a
  } catch (error) {
    outcome = error instanceof TypeError ? 'TypeError ' : 'other '
  }
  console.log(label + ': ' + outcome + target.m(probe) + ' ' + target.stored)
}

assign('base', new Base(), 1)
assign('leaf', new Leaf(), 2)
assign('below leaf', new BelowLeaf(), 3)
assign('setter again', new Again(), 4)
assign('mid', new Mid(), 5)
