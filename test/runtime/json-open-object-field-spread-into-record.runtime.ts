//! expect: t a,b,c true true true
//! expect: nested true
// A recursive open JSON object type (`JsonObject` holding `JsonValue`, which
// holds `JsonObject` again) is closed by a native wrapper struct. A spread into
// a record reads each field back through the spread's dynamic key path, and
// that unbox named the wrapper as its result while building a bare dictionary,
// which did not compile. The spread keeps the same object.
type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject
interface JsonObject {
  [key: string]: JsonValue
}
interface Extras {
  title?: string
  ext?: JsonObject
}
interface UserData {
  title?: string
  ext?: JsonObject
}
const extras: Extras = { title: 't', ext: { a: 1, b: [true, 'x'], c: { d: 'e' } } }
const data: UserData = { ...extras }
const ext = data.ext!
const list = ext['b'] as JsonValue[]
console.log(data.title, Object.keys(ext).join(','), ext['a'] === 1, list[1] === 'x', ext === extras.ext)
const nested = ext['c'] as JsonObject
console.log('nested', nested['d'] === 'e')
