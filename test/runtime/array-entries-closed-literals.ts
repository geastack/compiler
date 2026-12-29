//! expect: [[0,"a"],[1,"b"]]
//! expect: [[0,{"foo":"foo"}],[1,{"bar":"bar"}]]
//! emitted-lacks: gea::Value::box
export {}

function names() {
  const values: any[] = ['a', 'b']
  const result = []
  for (const [index, value] of values.entries()) result.push([index, value])
  return result
}

function records() {
  const values: any[] = [{ foo: 'foo' }, { bar: 'bar' }]
  const result = []
  for (const [index, value] of values.entries()) result.push([index, value])
  return result
}

console.log(JSON.stringify(names()))
console.log(JSON.stringify(records()))
