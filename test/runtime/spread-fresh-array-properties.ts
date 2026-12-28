//! expect: {"0":0,"2":1,"a":0,"b":2} 3
//! expect: true false true
export {}

let i = 0
const literal: Record<string, unknown> = { a: i, ...[i++, , i++], b: i++ }
console.log(JSON.stringify(literal), i)
const present: Record<string, unknown> = { a: 1, ...[undefined, , 4] }
console.log(Object.hasOwn(present, '0'), Object.hasOwn(present, '1'), Object.hasOwn(present, '2'))
