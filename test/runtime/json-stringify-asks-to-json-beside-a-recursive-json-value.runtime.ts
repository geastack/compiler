//! expect: {"1":{"z":{"y":[["q"],{}]}},"b":1,"a":[1.5,null,"q"]}
//! expect: [1,{"z":2},["w",false],null]
//! expect: {"name":"n","extras":{"1":{"z":{"y":[["q"],{}]}},"b":1,"a":[1.5,null,"q"]},"rows":[1,{"z":2},["w",false],null],"stamp":"stamp[stamp]"}
//! expect: ["stamp[0]","stamp[1]"]
//! expect: {"k":[1,"s",true,null,{"x":{"y":[2]}}],"m":-300}
// A program that asks for toJSON writes its records through the asking
// writers, and the overloads of a recursive JSON value union and its wrapper
// containers have to compile and write beside them. Expected lines are node's
// output.
type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject
interface JsonObject {
  [key: string]: JsonValue
}
class Stamp {
  toJSON(key: string): string {
    return 'stamp[' + key + ']'
  }
}
interface Holder {
  name: string
  extras?: JsonObject
  rows: JsonValue[]
  stamp: any
}
const ext: JsonObject = { b: 1, a: [1.5, null, 'q'], '1': { z: { y: [['q'], {}] } } }
const rows: JsonValue[] = [1, { z: 2 }, ['w', false], null]
const holder: Holder = { name: 'n', extras: ext, rows, stamp: new Stamp() }
console.log(JSON.stringify(ext))
console.log(JSON.stringify(rows))
console.log(JSON.stringify(holder))
console.log(JSON.stringify([new Stamp(), new Stamp()]))
const parsed = JSON.parse('{"k":[1,"s",true,null,{"x":{"y":[2]}}],"m":-3e2}') as JsonObject
console.log(JSON.stringify(parsed))
