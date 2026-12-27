// Both specializations share storage and the signatures of length and samples.
// The virtual point read inside samples still depends on the named base copy.
export {}

class Point2 {
  x = 2
}

class Point3 {
  x = 3
  z = 1
}

class Curve<T extends { x: number }, P extends T | null = T> {
  point(t: number, target?: T): P
  point(t: number, target?: T): P | undefined {
    throw new Error('base point called')
  }

  length(): number {
    const values = this.samples()
    return values[values.length - 1]!
  }

  samples(divisions = 2): number[] {
    const p = this.point(0)
    return [p!.x]
  }
}

class Line extends Curve<Point2> {
  override point(t: number, target = new Point2()): Point2 {
    return target
  }
}

class Spline extends Curve<Point3> {
  override point(t: number, target = new Point3()): Point3 {
    return target
  }
}

class Path extends Curve<Point3, Point3 | null> {
  override point(t: number, target = new Point3()): Point3 | null {
    return t > 1 ? null : target
  }
}

function distance(line: Curve<Point2>): number {
  return line.length()
}

function distance3(path: Curve<Point3, Point3 | null> = new Spline()): number {
  return path.length()
}

//! expect: 2 3
console.log(new Line().length(), new Spline().length())
//! expect: 2 3 3
console.log(distance(new Line()), distance3(new Spline()), distance3(new Path()))
