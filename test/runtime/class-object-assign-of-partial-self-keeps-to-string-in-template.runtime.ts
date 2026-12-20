// `Partial<Point>` names `toString`, but the copy walks the object, and no
// object in this program is created holding an own `toString`: the only
// source is `{ x: 1, y: 2 }`. So the template, `String(p)` and the string +
// call Point's `toString`.
class Point {
  x = 0
  y = 0
  constructor(init?: Partial<Point>) {
    Object.assign(this, init)
  }
  toString(): string {
    return `(${this.x},${this.y})`
  }
}
const p = new Point({ x: 1, y: 2 })
console.log(`${p}`, String(p), 'p=' + p)
//! expect: (1,2) (1,2) p=(1,2)
