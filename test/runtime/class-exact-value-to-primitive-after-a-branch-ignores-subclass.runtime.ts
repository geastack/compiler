// A relational operator converts both operands in the block after its right
// operand's branch, while the left operand was constructed or read before
// it. The exact-class proof of that left operand still holds there, so A's
// toString answers and B's valueOf never runs.
class A {
  toString(): string {
    return '5'
  }
}
class B extends A {
  valueOf(): number {
    return 7
  }
}
class C {
  toString(): string {
    return '3'
  }
}
const pick = Math.random() < 2
const a = new A()
const c = new C()
console.log(new A() < (pick ? c : c))
console.log(a > (pick ? c : c))
console.log(a >= (pick ? c : c), new B().valueOf())
//! expect: false
//! expect: true
//! expect: true 7
