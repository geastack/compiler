//! expect: {"a":1,"b":2}
//! expect: {"z":0,"a":1,"b":2}
//! expect: {"a":1} 1
export {}

console.log(JSON.stringify(Object.assign({ a: 1 }, false, { b: 2 })))
console.log(JSON.stringify(Object.assign({ z: 0 }, null, { a: 1 }, undefined, { b: 2 })))
let calls = 0
function skip(): null {
  calls++
  return null
}
console.log(JSON.stringify(Object.assign({}, skip(), { a: 1 })), calls)
