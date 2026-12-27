// `function updateKey(reference: unknown): object` returns its parameter once
// a guard has narrowed it. The return census reads that parameter back as its
// declared `unknown` and used to publish it in place of the vacuous `object`
// annotation, while every call kept the checker's `object`: the producer
// refused each call ("invocation result ... disagrees with selected return
// type"), as at gea-threejs NodeFrame's `updateKey( node.updateReference( this ) )`.
// A census answer that says less than the annotation now leaves the
// annotation in place.
// The key is held at `object`, a view over the instance, so the WeakMap
// also has to key by the viewed object, as `Map` and `===` do.
class Ref {
  constructor(public id: number) {}
}
class Holder {
  ref: Ref = new Ref(3)
  updateReference(_state: Holder): unknown {
    return this
  }
}
class Pointing extends Holder {
  override updateReference(state: Holder): object | null {
    return state.ref
  }
}
function updateKey(reference: unknown): object {
  if ((typeof reference !== 'object' && typeof reference !== 'function') || reference === null) throw new TypeError('bad key')
  return reference
}
const seen = new WeakMap<object, number>()
const pointing = new Pointing()
const nodes: Holder[] = [new Holder(), pointing, pointing]
for (const node of nodes) {
  const key = updateKey(node.updateReference(node))
  seen.set(key, (seen.get(key) ?? 0) + 1)
}
console.log(seen.get(nodes[0]!), seen.get(pointing.ref), seen.has(pointing))
try {
  updateKey(7)
} catch (error) {
  console.log(error instanceof TypeError ? error.message : 'other')
}
export {}
//! expect: 1 2 false
//! expect: bad key
