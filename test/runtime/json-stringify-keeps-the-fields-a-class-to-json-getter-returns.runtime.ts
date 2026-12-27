// A class getter is not part of the instance shape, so the object its
// `toJSON` function returns is reached only through the getter's carrier.
// SerializeJSONProperty (ECMA-262 25.5.2.2) writes that object in place of
// the instance and must see its fields. Expected lines are node's output.
class Payload {
  n = 3
}
class Hook {
  get toJSON() {
    return () => new Payload()
  }
}
class Pair {
  constructor(public n: number) {}
}
class PairHook {
  get toJSON() {
    return () => new Pair(3)
  }
}
const loose: any = new Hook()
const typed: PairHook[] = [new PairHook()]
const pushed: any[] = []
pushed.push(new PairHook())
console.log('root', JSON.stringify(loose))
console.log('element', JSON.stringify([loose]))
console.log('typed', JSON.stringify(typed))
console.log('pushed', JSON.stringify(pushed))
console.log('member', JSON.stringify({ g: new PairHook() }))
//! expect: root {"n":3}
//! expect: element [{"n":3}]
//! expect: typed [{"n":3}]
//! expect: pushed [{"n":3}]
//! expect: member {"g":{"n":3}}
