// A subclass field shadowing a base method is not there until its own
// initializer runs: a base constructor calling a hook, or an earlier
// initializer, that reads the key through a receiver typed as the subclass
// finds the base's method. The call read the subclass's slot directly, and
// the empty callable aborted ("Value is not callable"); it now goes through
// the family's member, which answers with the base method until the field
// is defined.
//! expect: init sees G.m | G.m | H.m | H.m
//! expect: H.m init sees H.m
'use strict'
class G {
  seen: string
  constructor() {
    this.seen = this.init()
  }
  init(): string {
    return 'G.init'
  }
  m(): string {
    return 'G.m'
  }
}
class H extends G {
  early = this.peek()
  m = (): string => 'H.m'
  late = this.peek()
  init(): string {
    return 'init sees ' + this.m()
  }
  peek(): string {
    return this.m()
  }
}
const h = new H()
console.log(h.seen, '|', h.early, '|', h.late, '|', h.m())
const g: G = h
console.log(g.m(), g.init())
