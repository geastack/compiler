// SerializeJSONProperty (ECMA-262 25.5.2.2) writes what `toJSON` returns in
// place of the object, so the fields of that result are read as much as the
// object's own. Nothing else reads them here, and their initializers must
// still run. Expected lines are node's output.
class Payload {
  n = 7
  label = 'p'
}
class Hook {
  toJSON(): Payload {
    return new Payload()
  }
}
class Loose {
  count = 3
}
class LooseHook {
  toJSON(): any {
    return new Loose()
  }
}
class Arrowed {
  n = 7
}
class ArrowHook {
  toJSON = () => new Arrowed()
}
class Gotten {
  u = 17
}
const getterHook = {
  get toJSON() {
    return () => new Gotten()
  }
}
console.log('root', JSON.stringify(new Hook()))
console.log('element', JSON.stringify([new Hook()]))
console.log('dynamic', JSON.stringify({ h: new LooseHook() }))
console.log('arrow field', JSON.stringify([new ArrowHook()]))
console.log('getter root', JSON.stringify(getterHook))
console.log('getter member', JSON.stringify({ getterHook }))
//! expect: root {"n":7,"label":"p"}
//! expect: element [{"n":7,"label":"p"}]
//! expect: dynamic {"h":{"count":3}}
//! expect: arrow field [{"n":7}]
//! expect: getter root {"u":17}
//! expect: getter member {"getterHook":{"u":17}}
