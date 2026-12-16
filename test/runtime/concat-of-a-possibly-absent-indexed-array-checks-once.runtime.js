// An untyped local initialized from an element read keeps that read's own
// optional carrier. Concatenating it checks presence once per call and
// keeps the result an array of the receiver's element.

class Vector2 {
  constructor(x, y) {
    this.x = x
    this.y = y
  }
}

function build(points, holes) {
  let vertices = points
  for (let i = 0, l = holes.length; i < l; i++) {
    const hole = holes[i]
    vertices = vertices.concat(hole)
  }
  return vertices.map((vertex) => vertex.x).join(',')
}

console.log(build([new Vector2(1, 0)], []))
console.log(build([new Vector2(1, 0)], [[new Vector2(2, 0)], [new Vector2(3, 0), new Vector2(4, 0)]]))
