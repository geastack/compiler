//! expect: 0 2
//! expect: 1 4
//! expect: 2 6
export {}
const list = JSON.parse('[2, 3]')
for (const [index, item] of list.entries()) {
  console.log(index, item)
  if (index === 0) {
    list[1] = 4
    list.push(6)
  }
}
//! expect: 0 undefined
//! expect: 1 5
//! expect: true
const sparse = JSON.parse('[1,5]')
delete sparse[0]
const iterator = sparse.entries()
for (const [index, item] of iterator) console.log(index, item)
sparse.push(8)
console.log(iterator.next().done)
//! expect: 0 42
const numbers: number[] = [42]
const data = JSON.parse('{}')
data.values = numbers
for (const [index, item] of data.values.entries()) console.log(index, item)
