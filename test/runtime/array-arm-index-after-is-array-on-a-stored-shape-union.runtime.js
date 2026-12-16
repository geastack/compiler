// A parameter that takes one shape or an array of them is stored on the
// instance and later handed to a plain function. There `Array.isArray`
// narrows it to the array arm, and indexing that arm reads an element.

class Shape {
  constructor(uuid) {
    this.uuid = uuid
  }
}

class Geometry {
  /**
   * @param {Shape|Array<Shape>} [shapes]
   */
  constructor(shapes = new Shape('default')) {
    this.parameters = { shapes: shapes }
  }

  toJSON() {
    const data = { shapes: /** @type {string[]} */ ([]) }
    const shapes = this.parameters.shapes
    return toJSON(shapes, data)
  }
}

function toJSON(shapes, data) {
  data.shapes = /** @type {string[]} */ ([])
  if (Array.isArray(shapes)) {
    for (let i = 0, l = shapes.length; i < l; i++) {
      const shape = shapes[i]
      data.shapes.push(shape.uuid)
    }
  } else {
    data.shapes.push(shapes.uuid)
  }
  return data
}

console.log(new Geometry().toJSON().shapes.join(','))
console.log(new Geometry(new Shape('one')).toJSON().shapes.join(','))
console.log(new Geometry([new Shape('a'), new Shape('b')]).toJSON().shapes.join(','))
