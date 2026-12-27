//! expect: present a,b
//! expect: absent 0
//! expect: same true {}
// `ext ?? {}` where `ext` is a recursive `JsonObject`: the empty literal is a
// record recast into the dictionary, and that recast built a bare
// `Dictionary<V>` where the program's type is the wrapper struct closing
// `JsonObject` over `JsonValue`, which did not compile.
type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject
interface JsonObject {
  [key: string]: JsonValue
}
interface Extras {
  title?: string
  ext?: JsonObject
}
const extras: Extras = { title: 't', ext: { a: 1, b: [true, 'x'] } }
console.log('present', Object.keys(extras.ext ?? {}).join(','))
const none: Extras = {}
console.log('absent', Object.keys(none.ext ?? {}).length)
const kept = extras.ext ?? {}
console.log('same', kept === extras.ext, JSON.stringify(none.ext ?? {}))
