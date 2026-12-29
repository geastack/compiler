//! expect: 3 2 23 true
//! expect: true 1
//! expect: 3
//! expect: 0 -7 false 4294967296

console?.log(Number?.('3'), Math?.max(1, 2), String?.(23), Array?.isArray([]))
console.log(Boolean?.(1), JSON?.stringify(1))
console.log?.(3)
console.log(JSON.stringify(0), JSON.stringify(-7), JSON.stringify(false), JSON.stringify(4294967296))
