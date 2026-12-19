//! expect: a t {"k":1,"l":[true,null,"s",{"m":-2.5}]}
//! expect: {"name":"a","extras":{"title":"t","ext":{"k":1,"l":[true,null,"s",{"m":-2.5}]}}}
// A document typed by an interface that declares an open JSON field decodes
// that field natively: `JsonValue` is a union of JSON's own kinds, read by the
// token the document holds next. Expected lines are node's output.
type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject
interface JsonObject {
  [key: string]: JsonValue
}
interface Extras {
  title?: string
}
interface UserData extends Extras {
  ext?: JsonObject
}
interface Definition {
  name?: string
  extras?: UserData
}
const text: string = '{"name":"a","extras":{"title":"t","ext":{"k":1,"l":[true,null,"s",{"m":-2.5}]}}}'
const definition = JSON.parse(text) as Definition
console.log(definition.name, definition.extras?.title, JSON.stringify(definition.extras?.ext))
console.log(JSON.stringify(definition))
