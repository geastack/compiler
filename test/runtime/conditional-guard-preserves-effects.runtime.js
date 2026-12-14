// @ts-nocheck
export {}

let effects = 0
function compute() {
  effects += 1
  return 3
}

const observed = compute() === 4 ? Reflect.ownKeys(null).length : 7
console.log(observed, effects)

//! expect: 7 1
