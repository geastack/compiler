// A number key is spelled "0", "1", ... by ToPropertyKey, never `toString` or
// `valueOf`, so neither `this[this.length] = v` under a numeric index signature
// nor `target[i] = ...` through an `any` receiver creates an own ToPrimitive
// member: each template and `String(x)` calls the class's own `toString`.
class Vec {
  [i: number]: number
  length = 0
  push(v: number): void {
    this[this.length] = v
    this.length++
  }
  toString(): string {
    return 'Vec(' + this.length + ')'
  }
}
class Cell {
  v = 1
  toString(): string {
    return 'c' + this.v
  }
}
function fill(target: any, n: number): void {
  for (let i = 0; i < n; i++) target[i] = new Cell()
}
const v = new Vec()
v.push(4)
v.push(5)
const cells: Cell[] = []
fill(cells, 2)
const c = new Cell()
console.log(`${v}`, String(v), v[1], `${c}`, String(c), cells.length)
//! expect: Vec(2) Vec(2) 5 c1 c1 2
