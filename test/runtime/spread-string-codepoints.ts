//! expect: [0,"a","😀",0]
//! expect: [1,"a","😀","z",2]
//! expect: ["a","😀","b"]
export {}

function args(...values: unknown[]) {
  return values
}
let i = 0
console.log(JSON.stringify([i, ...'a😀', i++]))
console.log(JSON.stringify(args(i++, ...'a😀', ...'z', i)))
console.log(JSON.stringify(((...items: any[]) => items)(...'a😀', ...'', ...'b')))
