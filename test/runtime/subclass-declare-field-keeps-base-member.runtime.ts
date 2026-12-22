// A `declare` field restates a key's type and defines no own property, so the
// method or accessor an ancestor installs under the key still answers every
// read of it. Counted as a shadowing field, it made a base's method family
// refuse and a base getter read the subclass's empty slot (`[]` where
// JavaScript prints `[from-getter]`); a read typed as the subclass itself read
// that slot too.
//! expect: from-method from-method
//! expect: [from-getter]
//! expect: [from-getter]
//! expect: [from-getter]
//! expect: [from-getter] from-method
class S {
  label(): string {
    return 'from-method'
  }
  run(): string {
    return this.label()
  }
}
class B extends S {
  declare label: () => string
}
console.log(new B().run(), new S().run())

class G {
  get kind(): string {
    return 'from-getter'
  }
}
class H extends G {
  // @ts-ignore -- a `declare` field may restate an accessor's key at run time
  declare kind: string
}
const g: G = new H()
console.log('[' + g.kind + ']')
const gs: G[] = [new G(), new H()]
for (const each of gs) console.log('[' + each.kind + ']')
const own = new H()
console.log('[' + own.kind + ']', new B().label())
