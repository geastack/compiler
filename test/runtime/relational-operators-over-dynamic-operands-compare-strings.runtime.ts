//! expect: true false true false true true
//! expect: abc
//! expect: true false

const row: any = JSON.parse('{"day":"2020-01-01","kind":"b","n":5}')
console.log(row.day < '2021', row.day >= '2021', row.kind > 'a', row.kind <= 'a', row.n > 3, row.n < '10')
const rows: any[] = JSON.parse('[{"s":"b"},{"s":"a"},{"s":"c"}]')
console.log(
  rows
    .sort((x, y) => (x.s < y.s ? -1 : x.s > y.s ? 1 : 0))
    .map((r) => r.s)
    .join('')
)
const mixed: (string | number)[] = ['10', 9, '9']
console.log(mixed[0]! < mixed[2]!, mixed[0]! < mixed[1]!)
