//! expect-refusal: host-member-call:JSON.parse
// The counterpart of `json-parse-base-of-open-sub-interface.runtime.ts`: here
// the asserted type itself declares the field with no JSON decode (a Map), so
// a document typed as it may carry one, and leaving it absent would drop data
// the program reads.
interface Extras {
  title?: string
}
interface UserData extends Extras {
  ext?: Map<string, number>
}
interface Definition {
  name?: string
  extras?: UserData
}
const text: string = '{"name":"a","extras":{"title":"t","ext":{"k":1}}}'
const definition = JSON.parse(text) as Definition
console.log(definition.name, definition.extras?.title, definition.extras?.ext?.size)
