//! expect: {"x":{"a":"A","b":"bx"},"z":{"a":2,"b":"bz"}}
//! expect: ["x","z","w"]
// SerializeJSONObject (ECMA-262 25.5.2.4) lists the keys once and Gets each
// afresh, so a key an earlier member's toJSON deleted is omitted and a key it
// added is not written. A table of records wrote the deleted key as an empty
// record. Expected lines are node's output.
interface Row {
  a: unknown
  b: string
}
const table: Record<string, Row> = {}
table['x'] = {
  a: {
    toJSON() {
      delete table['y']
      table['w'] = { a: 0, b: 'added' }
      return 'A'
    }
  },
  b: 'bx'
}
table['y'] = { a: 1, b: 'by-' + 'k'.repeat(30) }
table['z'] = { a: 2, b: 'bz' }
console.log(JSON.stringify(table))
console.log(JSON.stringify(Object.keys(table)))
