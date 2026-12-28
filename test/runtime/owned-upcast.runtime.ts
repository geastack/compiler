//! expect: triple 3
//! expect: x,y 13 7
//! expect: caught 13
class Base {
  x = 7
}
class Empty extends Base {}
class Leaf extends Empty {
  y = 6
}
class Triple {
  constructor(
    public a = 0,
    public b = 0,
    public c = 0
  ) {}
}
class Holder {
  point = new Triple(1, 1, 1)
}
function read(base: Base) {
  return base.x
}
function fail(base: Base) {
  throw base.x + 6
}
function test() {
  const holder = new Holder()
  console.log('triple', holder.point.a + holder.point.b + holder.point.c)
  const live = new Leaf()
  console.log(Object.keys(live).join(','), read(live) + live.y, read(new Empty()))
  fail(new Leaf())
}
try {
  test()
} catch (e) {
  console.log('caught', e)
}
