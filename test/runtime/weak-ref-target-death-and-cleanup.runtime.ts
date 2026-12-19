//! expect: before alive
//! expect: after alive
//! expect: next job gone
//! expect: union arm b
//! expect: cleaned temp
//! expect: cleanups 1
//! expect: unregistered true
//! expect: unregistered again false
//! emitted-has: gea::JsWeakRef<
//! emitted-has: gea::FinalizationRegistry<

// ECMA-262 keeps a WeakRef's target alive until the current job ends (9.10.3
// AddToKeptObjects, from `new WeakRef` and every `deref`), so dropping the last
// owner shows only in a later job. Objects here die as soon as that job is over
// and nothing else holds them; a registry runs the cleanup for a dead target the
// next time it is used -- 26.2 promises neither when nor whether one runs.
class Texture {
  name: string
  constructor(name: string) {
    this.name = name
  }
}
class RenderTarget {
  label: string
  constructor(label: string) {
    this.label = label
  }
}

let cleanups = 0
const registry = new FinalizationRegistry<string>((held) => {
  cleanups++
  console.log('cleaned', held)
})

const observe = (): WeakRef<Texture> => {
  let temporary: Texture | null = new Texture('temp')
  const watch = new WeakRef(temporary)
  registry.register(temporary, 'temp')
  console.log('before', watch.deref() === undefined ? 'gone' : 'alive')
  temporary = null
  console.log('after', watch.deref() === undefined ? 'gone' : 'alive')
  return watch
}
const watch = observe()

const target = new RenderTarget('b')
const either = new WeakRef<Texture | RenderTarget>(target)
const seen = either.deref()
console.log('union arm', seen instanceof RenderTarget ? seen.label : 'other')

await Promise.resolve()
console.log('next job', watch.deref() === undefined ? 'gone' : 'alive')

const kept = new Texture('kept')
const token = { id: 1 }
registry.register(kept, 'kept', token)
console.log('cleanups', cleanups)
console.log('unregistered', registry.unregister(token))
console.log('unregistered again', registry.unregister(token))
