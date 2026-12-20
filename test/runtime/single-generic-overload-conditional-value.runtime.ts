//! expect: point true 1
//! expect: scalar 2
//! expect: true
// The public signature relates the two arguments. The actual function
// value has a single concrete body, including when read out of a record.
class Point {
  x = 1
}
type Values = number[] | Point[]
type Kind<T extends Values> = T extends Point[] ? 'point' : 'scalar'
class Batch<T extends Values = Values> {
  values: T
  kind: Kind<Values> | undefined
  constructor(values: T, kind?: Kind<Values>) {
    this.values = values
    this.kind = kind
  }
}
function build<T extends Values>(values: T, kind?: Kind<T>): Batch<T>
function build(values: Values, kind?: Kind<Values>): Batch {
  return new Batch(values, kind)
}
const api = { build }
const { build: make } = api
type Reject<T extends false> = T
export type WrongHint = Reject<typeof make extends (values: Point[], kind: 'scalar') => Batch ? true : false>
const point = new Point()
const points: Batch<Point[]> = make([point], 'point')
console.log(points.kind, points.values[0] === point, points.values.length)
const numbers = make([1, 2], 'scalar')
console.log(numbers.kind, numbers.values.length)
console.log(make<Point[]>([point]).kind === undefined)
