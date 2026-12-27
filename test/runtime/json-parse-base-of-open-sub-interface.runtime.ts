//! expect: a t 2
//! expect: absent true
// A base interface shares one native layout with every interface extending it,
// so `Extras`'s struct also holds `UserData.ext`, an open JSON value with no
// native decode. A document typed as `Extras` never carries `ext`: the decode
// leaves it absent instead of refusing the whole assertion.
type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject
interface JsonObject {
  [key: string]: JsonValue
}
interface Extras {
  title?: string
  count?: number
}
interface UserData extends Extras {
  ext?: JsonObject
}
interface Definition {
  name?: string
  extras?: Extras
}
const text: string = '{"name":"a","extras":{"title":"t","count":2}}'
const definition = JSON.parse(text) as Definition
const extras = definition.extras
console.log(definition.name, extras?.title, extras?.count)
const data: UserData | undefined = extras
console.log('absent', data?.ext === undefined)
