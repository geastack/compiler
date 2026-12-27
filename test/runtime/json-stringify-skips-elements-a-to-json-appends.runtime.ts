//! expect: items ["a","b"]
//! expect: 66 ["b","extra0","extra1"] "extra63"
//! expect: growers ["a","b"]
//! expect: 66 ["b","late0"]
// SerializeJSONArray (ECMA-262 25.5.2.5) reads the length once, so elements
// an element's toJSON appends are not written. Appending can also move the
// array's storage, and the array writer kept reading the elements from where
// they were before the first toJSON ran. Expected lines are node's output.
const items: unknown[] = []
items.push(
  {
    toJSON() {
      for (let index = 0; index < 64; index++) items.push('extra' + index)
      return 'a'
    }
  },
  'b'
)
console.log('items', JSON.stringify(items))
console.log(items.length, JSON.stringify(items.slice(1, 4)), JSON.stringify(items[65]))

class Grower {
  constructor(
    readonly name: string,
    readonly owner: Grower[]
  ) {}
  toJSON(): string {
    if (this.name === 'a') for (let index = 0; index < 64; index++) this.owner.push(new Grower('late' + index, this.owner))
    return this.name
  }
}
const growers: Grower[] = []
growers.push(new Grower('a', growers), new Grower('b', growers))
console.log('growers', JSON.stringify(growers))
console.log(growers.length, JSON.stringify(growers.slice(1, 3)))
