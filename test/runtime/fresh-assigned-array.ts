//! expect: {"label":"abc","visible":true,"first":8,"length":2}
//! emitted-lacks: gea::Value::box
export {}

function inspect() {
  const list = Object.assign([8, 12], { label: 'abc', visible: true })
  return { label: list.label, visible: list.visible, first: list[0], length: list.length }
}
console.log(JSON.stringify(inspect()))
