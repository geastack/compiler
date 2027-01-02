// A present list has a discriminated element union. The fallback is a
// contextually typed empty list. Both arms must project to a live point list.
const markers = [
  { kind: 'first' as const, x: 7, z: 2 },
  { kind: 'second' as const, x: 8, z: 3 }
]
interface Point {
  x: number
  z: number
}
class Route {
  points: Point[] = []
  load(data: { markers?: typeof markers }): void {
    this.points = data.markers ?? []
  }
  total(): number {
    let n = 0
    for (let i = 0; i < this.points.length; ++i) {
      const point = this.points[i]!
      n += point.x + point.z
    }
    return n
  }
}
const route = new Route()
route.load({ markers })
//! expect: total=20
console.log('total=' + route.total())
markers[0]!.x = 10
//! expect: updated=23
console.log('updated=' + route.total())
route.load({})
//! expect: empty=0
console.log('empty=' + route.total())
