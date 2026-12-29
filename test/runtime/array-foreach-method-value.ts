//! expect: true forEach 1
//! expect: 14 true
//! emitted-lacks: gea::Value::box
export {}

function readMethod() {
  return [1, 2].forEach
}

const visit = readMethod()
console.log(visit === [3]['forEach'], visit.name, visit.length)
const values = [6, 7]
let total = 0
function collect(value: number, index: number, owner: number[]) {
  if (owner === values) total += value + index
}
visit.call(values, collect)
let detached = false
try {
  visit(collect)
} catch (error) {
  detached = error instanceof TypeError
}
console.log(total, detached)
