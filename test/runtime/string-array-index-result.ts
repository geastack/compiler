//! expect: x 7 0
//! expect: true true
//! emitted-lacks: gea::Value::box
export {}

function first(value: string | number[]) {
  return value[0]
}

console.log(first('xyz'), first([7]), first([0]))
console.log(first('') === undefined, first([]) === undefined)
