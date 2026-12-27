// Reduced from gea-threejs TSL: `ShaderMatrix.transformDirection(this: ShaderMatrix<3 | 4>, ...)`
// against `Node.transformDirection`, read through `transformDirectionAssign(this: this & ShaderVariable)`.
// `Matrix<4>` is reached first; its member `turn` has a type that does not depend on N, and walking
// it reaches `Matrix<3 | 4>` through its `this:` parameter. That body's inherited `turnAssign` receiver
// `Matrix<3 | 4> & Variable` carries `turn` as an intersection of two pure callables, one of them the
// method type still being walked, so it re-enters, unwinds and retries under an anchor that is open
// while the join reads it. Joining must decline on an open anchor (the ordinary intersection merge
// takes it) instead of reading the half-built type ("structural type ... was referenced before it was
// interned", which stopped the Copper Hollow build). `turnAssign` is declared, not called: calling a
// method whose `this:` parameter is `this & Variable` is a separate defect (a dynamic call omits
// argument 0).
const dimensionOf = (matrix: Matrix<4>): number => matrix.dimension
class Base {
  readonly value: number
  constructor(value: number) {
    this.value = value
  }
  turn(matrix: Matrix<4>): Base {
    return new Base(this.value * matrix.value)
  }
  turnAssign(this: this & Variable, matrix: Matrix<4>): this {
    return this.assign(new Base(this.value * matrix.value))
  }
}
interface Variable extends Base {
  assign(value: Base): this
}
interface Matrix<N extends 2 | 3 | 4> extends Base {
  readonly dimension: N
  turn(this: Matrix<3 | 4>, direction: Base): Base
}
class Scale<N extends 2 | 3 | 4> extends Base implements Matrix<N> {
  readonly dimension: N
  constructor(dimension: N, scale: number) {
    super(scale)
    this.dimension = dimension
  }
  override turn(direction: Base): Base {
    return new Base(direction.value * this.value)
  }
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
const slot = new Slot(3)
console.log(slot.assign(new Base(6)).current, new Base(5).turn(new Scale(4, 3)).value, dimensionOf(new Scale(4, 1)))
//! expect: 6 15 4
export {}
