//! expect: 6
//! expect: 3
//! expect: 1 4
class Item {
  value: number
  constructor(value: number) {
    this.value = value
  }
}
class Other {
  other = 0
}
interface Row {
  item: Item
}
class Table {
  rows = [
    { item: new Item(2), key: 'first' },
    { item: new Item(3), key: 'second' }
  ]
  items = [new Item(1), new Item(3)]
  run() {
    console.log(sum(this.rows))
    const values = read(this.items)
    console.log(values[0], values[1])
  }
}
function sum(rows: readonly Row[]) {
  let total = 0
  for (const [index, row] of rows.entries()) total += index + row.item.value
  return total
}
function read(items: readonly (Item | Other)[]) {
  const found = items.find((item) => item instanceof Item && item.value === 3)
  console.log(found instanceof Item ? found.value : 0)
  return items.map((item, index) => (item instanceof Item ? item.value : item.other) + index)
}
new Table().run()
