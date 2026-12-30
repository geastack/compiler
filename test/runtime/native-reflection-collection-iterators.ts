//! expect: map values 0 o0
//! expect: map values 2 o2
//! expect: map entries 1 o1
//! expect: map keys 2
//! expect: set values o1
//! expect: array values o2
//! expect: array entries 0 o0
//! expect: first match 1
//! emitted-lacks: gea_readOwnField(

// `values()`, `keys()` and `entries()` answer the library's own cursors, which
// step native storage. Carried as a written generator, each loop published the
// element class and everything reachable from it.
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
class Tabs {
  readonly byId = new Map<number, Tab>()
}
const tabs = new Tabs()
const listed: Tab[] = []
const kept = new Set<Tab>()
for (let i = 0; i < 3; i++) {
  const tab = new Tab(i, new Owner('o' + i))
  tabs.byId.set(i, tab)
  listed.push(tab)
  kept.add(tab)
}
const firstNamed = (name: string): number => {
  for (const tab of tabs.byId.values()) {
    if (tab.owner.name !== name) continue
    return tab.id
  }
  return -1
}

for (const tab of tabs.byId.values()) console.log('map values', tab.id, tab.owner.name)
for (const [id, tab] of tabs.byId.entries()) console.log('map entries', id, tab.owner.name)
for (const id of tabs.byId.keys()) console.log('map keys', id)
for (const tab of kept.values()) console.log('set values', tab.owner.name)
for (const tab of listed.values()) console.log('array values', tab.owner.name)
for (const [index, tab] of listed.entries()) console.log('array entries', index, tab.owner.name)
console.log('first match', firstNamed('o1'))
