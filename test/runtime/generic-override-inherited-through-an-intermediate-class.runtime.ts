export {}

class Point {
  x = 1
}

class Sink {
  write(chunk: string): string {
    return `sink:${chunk}`
  }

  end(chunk: string): string {
    return this.write(chunk)
  }
}

class PointSink<P extends Point | null = Point> extends Sink {
  pick(far: boolean): P
  pick(far: boolean): P | undefined {
    throw new Error('base pick called')
  }

  override write(chunk: string, encoding?: string): string {
    const near = this.pick(false)
    const far = this.pick(true)
    return `${near!.x}:${far === null ? 'none' : far!.x}:${chunk}:${encoding ?? 'utf8'}`
  }
}

class Middle<P extends Point | null> extends PointSink<P> {}

class NearSink extends Middle<Point> {
  override pick(far: boolean): Point {
    const point = new Point()
    point.x = far ? 2 : 1
    return point
  }
}

class OptionalSink extends Middle<Point | null> {
  override pick(far: boolean): Point | null {
    return far ? null : new Point()
  }
}

const finish = (sink: Sink): string => `${sink.end('end')} ${sink.write('write')}`

//! expect: sink:end sink:write
console.log(finish(new Sink()))
//! expect: 1:2:end:utf8 1:2:write:utf8
console.log(finish(new NearSink()))
//! expect: 1:none:end:utf8 1:none:write:utf8
console.log(finish(new OptionalSink()))
//! expect: 1:none:direct:hex
console.log(new OptionalSink().write('direct', 'hex'))
