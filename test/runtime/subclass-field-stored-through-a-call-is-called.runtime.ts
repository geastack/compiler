// The store that defines a shadowing field raises its flag on the object it
// wrote, whatever the receiver is: a parameter, or the result of a call that
// runs once.
'use strict'
//! expect: stored through a parameter | init init
//! expect: 1 stored through a call stored through a call
class G {
  m(): string {
    return 'base'
  }
}
class H extends G {
  early = this.install(this)
  m = (): string => 'init'
  install(target: H): string {
    target.m = (): string => 'stored through a parameter'
    return this.m()
  }
}
const h = new H()
const asBase: G = h
console.log(h.early, '|', h.m(), asBase.m())

let made = 0
const make = (): H => {
  made++
  return h
}
make().m = (): string => 'stored through a call'
console.log(made, h.m(), asBase.m())
