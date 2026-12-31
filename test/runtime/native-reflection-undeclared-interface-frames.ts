//! expect: narrower parameter 5 seen
//! expect: narrower result 7
//! expect: optional parameter 3
//! expect: rest parameter 2
//! expect: override 10 deeper
//! expect: literal 1
//! emitted-lacks: return false; gea_out =

// Methods whose own frame differs from the interface's. What each call converts
// is its argument or its result, so those answers must stay right; the class
// that holds them is not part of any conversion.
class Item {
  id: number
  label: string
  constructor(id: number, label: string) {
    this.id = id
    this.label = label
  }
}
class Unreached {
  secret: number
  constructor(secret: number) {
    this.secret = secret
  }
}
interface Store {
  note(item: Item): string
  find(id: number): { id: number }
  pad(count: number): number
  join(first: string, second: string): number
}
class Items {
  unreached = new Unreached(3)
  base = 5
  note(item: { label: string }): string {
    return this.base + ' ' + item.label
  }
  find(id: number): Item {
    return new Item(id, 'found')
  }
  pad(count: number, by?: number): number {
    return count + (by === undefined ? 1 : by)
  }
  join(...parts: string[]): number {
    return parts.length
  }
}
class Deeper extends Items {
  note(item: { label: string }): string {
    return this.base * 2 + ' ' + item.label
  }
}
class Holder {
  store: Store
  constructor(store: Store) {
    this.store = store
  }
}
const holder = new Holder(new Items())
console.log('narrower parameter', holder.store.note(new Item(1, 'seen')))
console.log('narrower result', holder.store.find(7).id)
console.log('optional parameter', holder.store.pad(2))
console.log('rest parameter', holder.store.join('a', 'b'))
holder.store = new Deeper()
console.log('override', holder.store.note(new Item(1, 'deeper')))
const counted = [1]
holder.store = { note: () => '', find: () => ({ id: 0 }), pad: () => counted.length, join: () => counted.length }
console.log('literal', holder.store.pad(4))
