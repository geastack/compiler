// A store to a subclass field that shadows a base method defines the own
// property, as the field's initializer does. An earlier initializer that
// assigns the field and then calls it -- through the subclass or the base type
// -- must run the stored function. The dispatch member answered with the base
// method until the initializer had run, because only the initializer raised
// the field's defined flag; the store now raises it too.
'use strict'
//! expect: assigned assigned | init init
class G {
  m(): string {
    return 'base'
  }
}
class H extends G {
  early = this.install()
  m = (): string => 'init'
  install(): string {
    this.m = (): string => 'assigned'
    const asBase: G = this
    return this.m() + ' ' + asBase.m()
  }
}
const h = new H()
const asBase: G = h
console.log(h.early, '|', h.m(), asBase.m())
