/// <reference lib="esnext" />
//! expect: odd,even 1,3 2,4
//! expect: 0
//! expect: 1,2 3,4
export {}

const values = [1, 2, 3, 4]
const byParity = (rows: number[]) => Object.groupBy(rows, (n) => (n % 2 === 0 ? 'even' : 'odd'))
const groups = byParity(values)
console.log(Object.keys(groups).join(','), groups.odd?.join(','), groups.even?.join(','))
console.log(Object.keys(byParity([])).length)
const indexed = Object.groupBy(values, (_, index) => (index < 2 ? 'first' : 'last'))
console.log(indexed.first?.join(','), indexed.last?.join(','))
