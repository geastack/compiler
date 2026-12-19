//! expect: drawn 1 kinds 1
//! expect: drawn 11 kinds 3
// `new Made()` through an alias of the class is a construction the domain
// cannot place, yet it runs the constructor. That constructor builds the
// objects whose member is the only caller of `visit`. Taken as never entered,
// `visit` had no callers: `shape` and `paint` held only their `null`
// initializers, the guard over them folded to false and the block was dropped.
class Shape {
  readonly faces = [0]
}
class Paint {
  visible = true
}
class Item {
  visible = true
  cast = true
  readonly children: Item[] = []
  add(child: Item): Item {
    this.children.push(child)
    return this
  }
}
class Solid extends Item {
  constructor(
    readonly shape: Shape,
    readonly paint: Paint | Paint[]
  ) {
    super()
  }
}
class Dots extends Item {
  shape = new Shape()
  paint: Paint | Paint[] = [new Paint(), new Paint()]
}
class Visitor {
  drawn = 0
  kinds = 0
  run(root: Item): void {
    this.visit(root)
  }
  private visit(item: Item): void {
    if (item.visible === false) return
    let shape: Shape | null = null
    let paint: Paint | Paint[] | null = null
    if (item instanceof Solid) {
      shape = item.shape
      paint = item.paint
      this.kinds |= 1
    } else if (item instanceof Dots) {
      shape = item.shape
      paint = item.paint
      this.kinds |= 2
    }
    if (shape !== null && paint !== null && item.cast) {
      if (Array.isArray(paint)) {
        for (const each of paint) if (each.visible) this.drawn += 5 * shape.faces.length
      } else if (paint.visible) this.drawn += shape.faces.length
    }
    const children = item.children
    for (let i = 0; i < children.length; i++) this.visit(children[i] as Item)
  }
}
class Holder {
  readonly visitor: Visitor
  constructor() {
    this.visitor = new Visitor()
  }
}
class Front {
  readonly holder: Holder
  private readonly visitor: Visitor
  constructor() {
    this.holder = new Holder()
    this.visitor = this.holder.visitor
  }
  run(root: Item): string {
    this.visitor.run(root)
    return 'drawn ' + this.visitor.drawn + ' kinds ' + this.visitor.kinds
  }
}
const Made: typeof Front = Front
const root = new Item().add(new Solid(new Shape(), new Paint()))
console.log(new Made().run(root))
root.add(new Item().add(new Dots()))
console.log(new Made().run(root))
