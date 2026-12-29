//! expect: {"bar":{"value":true,"writable":true,"enumerable":true,"configurable":true}}
//! emitted-lacks: gea::Value::box
export {}

function inspect() {
  const item = { bar: true }
  Object.defineProperty(item, 'bar', {})
  return Object.getOwnPropertyDescriptors(item)
}

console.log(JSON.stringify(inspect()))
