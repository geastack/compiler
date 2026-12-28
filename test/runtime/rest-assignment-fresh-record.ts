//! expect: {"x":"x","rest":{"y":"y","z":"z"},"original":{"x":"x","y":"y","z":"z"}}
//! expect: {"x":false,"y":true}
//! expect: {"first":1,"remaining":{"b":false}}
//! emitted-lacks: gea::Value::box
export {}

function copy() {
  let x, rest
  const original = ({ x, ...rest } = { x: 'x', y: 'y', z: 'z' })
  return { x, rest, original }
}

function fallback() {
  const { x, y = true } = { x: false }
  return { x, y }
}

function rename() {
  let first, tail
  ;({ a: first, ...tail } = { a: 1, b: false })
  return { first, remaining: tail }
}

console.log(JSON.stringify(copy()))
console.log(JSON.stringify(fallback()))
console.log(JSON.stringify(rename()))
