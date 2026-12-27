// A `toJSON` reached below the top level of a statically typed value: as an
// array element, an interface field, a union arm, a dictionary value, an
// inherited method, or a member of a field typed `any`. Nothing in this
// program spells `toJSON` or stringifies a dynamic value, so every method the
// serializer calls has to be kept alive by the call itself.
class Tagged {
  toJSON(key: string): string {
    return 'tagged[' + key + ']'
  }
}
class Base {
  n = 1
  toJSON(): string {
    return 'base' + this.n
  }
}
class Derived extends Base {
  m = 2
}
interface Holder {
  tagged: Tagged
  n: number
}
interface Loose {
  tagged: any
  n: number
}

const tags: Tagged[] = [new Tagged(), new Tagged()]
console.log('array=' + JSON.stringify(tags))
const holder: Holder = { tagged: new Tagged(), n: 1 }
console.log('interface-field=' + JSON.stringify(holder))
const either: Tagged | number = tags.length > 5 ? 1 : new Tagged()
console.log('union-arm=' + JSON.stringify({ either }))
const table: Record<string, Tagged> = { a: new Tagged() }
console.log('dictionary-value=' + JSON.stringify(table))
console.log('inherited=' + JSON.stringify(new Derived()))
const loose: Loose = { tagged: new Tagged(), n: 2 }
console.log('any-field=' + JSON.stringify(loose))
const dated: { when: Date } = { when: new Date(0) }
console.log('date-field=' + JSON.stringify(dated))

//! expect: array=["tagged[0]","tagged[1]"]
//! expect: interface-field={"tagged":"tagged[tagged]","n":1}
//! expect: union-arm={"either":"tagged[either]"}
//! expect: dictionary-value={"a":"tagged[a]"}
//! expect: inherited="base1"
//! expect: any-field={"tagged":"tagged[tagged]","n":2}
//! expect: date-field={"when":"1970-01-01T00:00:00.000Z"}
