export {}
class Item {
  id = 1
  copy(other: Item): this {
    this.id = other.id
    return this
  }
}
function install(target: object, key: string, value: unknown): void {
  Reflect.set(target, key, value)
}
function copy(target: Item | null, source: Item) {
  target?.copy(source)
}
const item = new Item()
const source = new Item()
source.id = 7
copy(item, source)
console.log(item.id)
install(item, 'copy', (other: Item) => {
  item.id += other.id
  return item
})
copy(item, source)
copy(null, source)
console.log(item.id)
class Other {
  id = 0
  copy(other: Item): this {
    this.id = 2 * other.id
    return this
  }
}
const second = new Other()
const targets: (Item | Other)[] = [item, second]
for (const target of targets) target.copy(source)
console.log(item.id, second.id)
//! expect: 7
//! expect: 14
//! expect: 21 14
