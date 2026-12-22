// A `declare` field over a base method defines nothing, but assigning the
// key creates an own data property that shadows the method from then on,
// for reads typed as either class. The read through the subclass found the
// base's method (the declaration was skipped), while the write still went to
// the field's slot, which nothing read: `S.m` where JavaScript says
// `assigned`. The write now lands in the method's own-shadow slot, which
// every read of the key consults.
//! expect: assigned S.m
//! expect: through base S.m
//! expect: through base assigned
//! expect: through base S.m
'use strict'
class S {
  m(): string {
    return 'S.m'
  }
}
class B extends S {
  declare m: () => string
  constructor(assign: boolean) {
    super()
    if (assign) this.m = () => 'assigned'
  }
}
const assigned = new B(true)
const plain = new B(false)
console.log(assigned.m(), plain.m())
const family: S[] = [new S(), assigned, plain]
for (const each of family) console.log('through base', each.m())
