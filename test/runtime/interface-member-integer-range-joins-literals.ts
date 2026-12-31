// Several literals behind one interface: a wider integer widens the checked
// bound of the call, and a fractional answer leaves its call a double.
interface Rows {
  count(): number
  ratio(): number
}

const rows: Rows[] = [
  { count: () => 1, ratio: () => 1 },
  { count: () => 40, ratio: () => 2.5 },
  { count: () => -7, ratio: () => 3 }
]

let index = 0
let sum = 0
for (const row of rows) {
  index += row.count()
  sum += row.ratio()
}
console.log(index, sum)
//! expect: 34 6.5
//! emitted-has: , 40LL)
//! emitted-lacks: , 1LL)
