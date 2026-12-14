// @ts-nocheck

let evaluations = 0
function increment(value) {
  return value + 1
}
const bound = increment.bind(null, 2, ++evaluations, ++evaluations)
console.log(bound(), evaluations, increment(3))
//! expect: 3 2 4
