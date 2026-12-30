//! expect: filter 2 o2
//! expect: filter by index 1
//! expect: filter by truth 3
//! expect: some true false
//! expect: every true
//! expect: find o2 none
//! expect: findIndex 3 -1
//! expect: flatMap 4
//! emitted-lacks: gea_readOwnField(

// The library declares each predicate's answer as `unknown`. None of these
// calls boxes an element, so neither class needs its fields readable by name.
class Owner {
  name: string
  constructor(name: string) {
    this.name = name
  }
}
class Item {
  id: number
  owner: Owner
  constructor(id: number, owner: Owner) {
    this.id = id
    this.owner = owner
  }
}
const items: Item[] = []
for (let i = 0; i < 4; i++) items.push(new Item(i, new Owner('o' + i)))

const late = items.filter((item) => item.id > 1)
console.log('filter', late.length, late[0]?.owner.name)
console.log('filter by index', items.filter((item, index, all) => index === all.length - 1 && item.id === 3).length)
console.log('filter by truth', items.filter((item) => item.id).length)
console.log(
  'some',
  items.some((item) => item.owner.name === 'o3'),
  items.some((item) => item.id > 9)
)
console.log(
  'every',
  items.every((item) => item.id >= 0)
)
const found = items.find((item) => item.id === 2)
const missing = items.find((item) => item.id === 20)
console.log('find', found === undefined ? 'none' : found.owner.name, missing === undefined ? 'none' : missing.owner.name)
console.log(
  'findIndex',
  items.findIndex((item) => item.id === 3),
  items.findIndex((item) => item.id === 20)
)
console.log('flatMap', items.flatMap((item) => [item.owner]).length)
