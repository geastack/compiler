//! expect: {"writable":false,"enumerable":false,"configurable":false}
//! expect: 42 true
//! emitted-lacks: gea::Value::box
export {}

function missingValue() {
  const o = {}
  Object.defineProperty(o, 'item', {})
  return Object.getOwnPropertyDescriptor(o, 'item')
}
function dataValue() {
  const o = { item: 42 }
  return Object.getOwnPropertyDescriptor(o, 'item')
}
console.log(JSON.stringify(missingValue()))
const data = dataValue()
console.log(data?.value, data?.writable)
