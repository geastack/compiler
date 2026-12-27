//! expect: true
//! expect: 14
//! expect: 4 4
// The inherited method runs over both eligible subclasses. Reading it
// from one of them must still project its checked return to that class.
interface Assignable extends Expr {
  assign(value: Input): this
  double(): number
}
type Input = number | Expr
class Expr {
  value = 0
  increment(this: this & Assignable): this {
    return this.assign(this.value + 1)
  }
  assign(this: this & Assignable, value: Input): this {
    this.value = typeof value === 'number' ? value : value.value
    return this
  }
}
class Variable extends Expr implements Assignable {
  double(): number {
    return this.value * 2
  }
}
class Lane extends Expr implements Assignable {
  override assign(this: this & Assignable, value: Input): this {
    return super.assign(value)
  }
  double(): number {
    return this.value * 2
  }
}
const lane = new Lane()
const variable = new Variable()
const saved = variable.assign
console.log(saved === variable.assign)
console.log(saved.call(variable, 7).double())
variable.assign(4)
lane.assign(3)
console.log(lane.assign(2).double(), variable.assign(lane).double())
export {}
