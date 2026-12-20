//! expect: {"name":"a","extras":{"title":"t","count":2},"meta":{"k":{"m":"s"},"n":1}}
//! expect: absent true
//! expect: {"s":"stamp[s]","d":{"name":"a","extras":{"title":"t","count":2},"meta":{"k":{"m":"s"},"n":1}}}
// A program whose JSON writer asks for toJSON still writes a decoded record
// without the fields its decode left out, beside a recursive JSON value:
// `Extras` shares its layout with `UserData`, whose `ext` has no JSON decode
// and which a document typed as `Extras` never carries. Expected lines are
// node's output.
type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject
interface JsonObject {
  [key: string]: JsonValue
}
interface Extras {
  title?: string
  count?: number
}
interface UserData extends Extras {
  ext?: Map<string, number>
}
interface Definition {
  name?: string
  extras?: Extras
  meta?: JsonObject
}
class Stamp {
  toJSON(key: string): string {
    return 'stamp[' + key + ']'
  }
}
const text: string = '{"name":"a","extras":{"title":"t","count":2},"meta":{"k":{"m":"s"},"n":1}}'
const definition = JSON.parse(text) as Definition
console.log(JSON.stringify(definition))
const data: UserData | undefined = definition.extras
console.log('absent', data?.ext === undefined)
console.log(JSON.stringify({ s: new Stamp() as any, d: JSON.parse(text) as any }))
