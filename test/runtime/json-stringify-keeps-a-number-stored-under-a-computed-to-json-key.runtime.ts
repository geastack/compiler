// A number stored under a computed key that spells `toJSON` is not callable,
// so JSON.stringify writes it as data and the program keeps the writer that
// never asks.
const key = ['to', 'JSON'].join('')
const counts: Record<string, number> = { a: 1 }
counts[key] = 2
console.log(JSON.stringify([counts, { b: 3 }]))

//! expect: [{"a":1,"toJSON":2},{"b":3}]
