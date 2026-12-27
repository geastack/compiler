// One override makes at() virtual. Its two inherited bodies have the same
// physical result, but only Path's copy calls the nullable point() hook.
export {}

class Point {
  x = 3
}

class Curve<T, P extends T | null = T> {
  point(t: number, target?: T): P
  point(_t: number, _target?: T): P | undefined {
    throw new Error('base point called')
  }

  at(t: number, target?: T): P {
    return this.point(t, target)
  }
}

class Spline extends Curve<Point> {
  override point(_t: number, target: Point = new Point()): Point {
    return target
  }
}

class Offset extends Curve<Point> {
  override point(_t: number, target: Point = new Point()): Point {
    target.x += 10
    return target
  }

  override at(t: number, target: Point = new Point()): Point {
    target.x += 20
    return this.point(t, target)
  }
}

class Path extends Curve<Point, Point | null> {
  override point(t: number, target: Point = new Point()): Point | null {
    return t > 1 ? null : target
  }
}

function sample(path: Curve<Point, Point | null> = new Spline(), t: number = 1): number {
  const point = path.at(t, new Point())
  return point === null ? -1 : point.x
}

//! expect: 3 33 3 -1
console.log(sample(), sample(new Offset()), sample(new Path()), sample(new Path(), 2))
