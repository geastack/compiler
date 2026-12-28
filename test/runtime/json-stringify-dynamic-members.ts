//! expect: undefined true
//! expect: {"err":true,"empty":null}
//! expect: {"empty":null}
//! expect: [null,null]
//! expect: {"last":1}
//! expect: {"kept":false}
//! emitted-lacks: gea::Value::box(gea::Value::Tag::Boolean
//! emitted-lacks: gea::Value::box(gea::Value::Tag::Number
export {}

const source: any = JSON.parse('{"empty":null}')
console.log(typeof source.missing, source.empty === null)
console.log(JSON.stringify({ prop: source.missing, err: true, extra: source.missing, empty: source.empty }))
class Message {
  prop: any = source.missing
  empty: any = source.empty
}
console.log(JSON.stringify(new Message()))
console.log(JSON.stringify([source.missing, source.empty]))

// Parsing in reverse layout order exercises the runtime member writer.
const reordered = JSON.parse('{"last":1,"first":null}') as { first: any; last: number }
reordered.first = source.missing
console.log(JSON.stringify(reordered))
function dynamicFields(symbol: any, fn: any) {
  return JSON.stringify({ symbol, fn, kept: false })
}
console.log(dynamicFields(Symbol('id'), () => 1))
