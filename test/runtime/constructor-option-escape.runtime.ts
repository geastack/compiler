export {}
interface Options {
  value?: number
}
class Keeper {
  saved: Options | undefined
  constructor(options?: Options) {
    this.saved = options
  }
}
class Pair {
  a: Keeper
  b: Keeper
  constructor() {
    this.a = new Keeper({ value: 2 })
    this.b = new Keeper({ value: 5 })
  }
}
const pair = new Pair()
console.log(pair.a.saved?.value, pair.b.saved?.value, pair.a.saved === pair.b.saved)

let calls = 0
class Item {}
function make(): Item {
  calls++
  return new Item()
}
class Target {
  set item(value: Item) {
    console.log('setter', calls, value instanceof Item)
  }
}
const target = new Target()
target.item = make()
//! expect: 2 5 false
//! expect: setter 1 true
