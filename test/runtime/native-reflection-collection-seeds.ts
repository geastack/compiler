//! expect: set of array 2 o0
//! expect: set of set o1
//! expect: set of values 2
//! expect: set of maybe 2 0
//! expect: map of map o1
//! expect: map of pairs o0
//! expect: weak map o1
//! expect: weak set true
//! emitted-lacks: gea_readOwnField(

// Each collection is filled by walking its source's own storage. Matched
// against the constructor's `Iterable<T>` formal, each construction published
// the element class and everything reachable from it.
class Owner {
  name: string
  constructor(name: string) {
    this.name = name
  }
}
class Tab {
  id: number
  owner: Owner
  constructor(id: number, owner: Owner) {
    this.id = id
    this.owner = owner
  }
}
const listed: Tab[] = []
const byId = new Map<number, Tab>()
for (let i = 0; i < 2; i++) {
  const tab = new Tab(i, new Owner('o' + i))
  listed.push(tab)
  byId.set(i, tab)
}
const countOf = (tabs?: Tab[]): number => new Set(tabs).size

const kept = new Set(listed)
for (const tab of kept) {
  console.log('set of array', kept.size, tab.owner.name)
  break
}
const copied = new Set(kept)
copied.delete(listed[0]!)
for (const tab of copied) console.log('set of set', tab.owner.name)
console.log('set of values', new Set(byId.values()).size)
console.log('set of maybe', countOf(listed), countOf())
console.log('map of map', new Map(byId).get(1)!.owner.name)
const pairs: [number, Tab][] = listed.map((tab): [number, Tab] => [tab.id, tab])
console.log('map of pairs', new Map(pairs).get(0)!.owner.name)
const owners: [Tab, Owner][] = listed.map((tab): [Tab, Owner] => [tab, tab.owner])
console.log('weak map', new WeakMap(owners).get(listed[1]!)!.name)
console.log('weak set', new WeakSet(listed).has(listed[1]!))
