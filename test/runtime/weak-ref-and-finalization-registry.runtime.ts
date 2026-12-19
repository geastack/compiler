//! expect: alive true
//! expect: tracked 2
//! expect: same true
//! expect: tracked after delete 1

// three.js r187's renderer caches (`Textures`, `Lighting`, `Geometries`) hold a
// `WeakRef` per tracked object in a `Set`, and register each with a
// `FinalizationRegistry` whose cleanup deletes the ref from that set.
class Resource {
  name: string
  constructor(name: string) {
    this.name = name
  }
}

class Tracker {
  tracked: Set<WeakRef<Resource>> = new Set()
  registry: FinalizationRegistry<WeakRef<Resource>>
  constructor() {
    this.registry = new FinalizationRegistry((ref) => this.tracked.delete(ref))
  }
  track(resource: Resource): WeakRef<Resource> {
    const ref = new WeakRef(resource)
    this.tracked.add(ref)
    this.registry.register(resource, ref)
    return ref
  }
}

const tracker = new Tracker()
const a = new Resource('a')
const b = new Resource('b')
const refA = tracker.track(a)
tracker.track(b)
console.log('alive', refA.deref() !== undefined)
console.log('tracked', tracker.tracked.size)
console.log('same', refA.deref() === a)
tracker.tracked.delete(refA)
console.log('tracked after delete', tracker.tracked.size)
