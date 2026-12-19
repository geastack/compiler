//! expect: direct {"1":{"z":{"y":[["q"],{}]}},"2":"two","b":1,"a":[1.5,0,null,"q\"\n"]}
//! expect: list [1,{"z":2},["w",false],null]
//! expect: field {"1":{"z":{"y":[["q"],{}]}},"2":"two","b":1,"a":[1.5,0,null,"q\"\n"]}
//! expect: holder {"name":"n","extras":{"1":{"z":{"y":[["q"],{}]}},"2":"two","b":1,"a":[1.5,0,null,"q\"\n"]},"rows":[1,{"z":2},["w",false],null]}
//! expect: indent {| "k": {|  "a": [|   true|  ]| }|}
//! expect: parsed {"k":[1,"s",true,null,{"x":{"y":[2]}}],"m":-300}
//! expect: round {"name":"n","extras":{"1":{"z":{"y":[["q"],{}]}},"2":"two","b":1,"a":[1.5,0,null,"q\"\n"]},"rows":[1,{"z":2},["w",false],null]} n
//! expect: value [1,{"a":"b"},[true]]
// `JsonObject`/`JsonValue` close over themselves, so their native carriers are
// recursive wrapper structs, and the values are a union of JSON's own kinds.
// JSON.stringify printed `{}` for every such object (its box exposed no keys),
// and a record holding one had no native writer at all. Each value now has a
// native overload pair: the union writes its live arm and reads the arm the
// document's next token names. Expected lines are node's output.
type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject
interface JsonObject {
  [key: string]: JsonValue
}
const ext: JsonObject = { b: 1, '2': 'two', a: [1.5, -0, null, 'q"\n'], '1': { z: { y: [['q'], {}] } } }
console.log('direct', JSON.stringify(ext))
const list: JsonValue[] = [1, { z: 2 }, ['w', false], null]
console.log('list', JSON.stringify(list))
interface Holder {
  name: string
  extras?: JsonObject
  rows: JsonValue[]
}
const holder: Holder = { name: 'n', extras: ext, rows: list }
console.log('field', JSON.stringify(holder.extras))
console.log('holder', JSON.stringify(holder))
console.log(
  'indent',
  JSON.stringify({ k: { a: [true] } } as JsonObject, null, 1)
    .split('\n')
    .join('|')
)
const parsed = JSON.parse('{"k":[1,"s",true,null,{"x":{"y":[2]}}],"m":-3e2}') as JsonObject
console.log('parsed', JSON.stringify(parsed))
const back = JSON.parse(JSON.stringify(holder)) as Holder
console.log('round', JSON.stringify(back), back.name)
const value = JSON.parse('[1,{"a":"b"},[true]]') as JsonValue
console.log('value', JSON.stringify(value))
