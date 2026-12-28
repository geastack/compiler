export {}
const nested = [1, [[2], [3]], 4]
console.log(JSON.stringify(nested.flat(undefined)))
console.log(JSON.stringify(nested.flat(0)))
console.log(JSON.stringify(nested.flat(Infinity)))
console.log(JSON.stringify([{ a: 1 }, { a: 2 }].flat(undefined)))
//! expect: [1,[2],[3],4]
//! expect: [1,[[2],[3]],4]
//! expect: [1,2,3,4]
//! expect: [{"a":1},{"a":2}]
