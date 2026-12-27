//! expect: ["first",null]
//! expect: ["a",null,null]
//! expect: ["a","late"]
//! expect: ["first",null,"third"]
//! expect: [["i",null],"k"]
//! expect: [{"name":"a","v":"va"},null]
//! expect: 1
// SerializeJSONArray (ECMA-262 25.5.2.5) reads the length once and then Gets
// each index afresh, so an element's toJSON that deletes, truncates or
// replaces a later element is seen by the elements after it. The array writer
// read its storage once before the loop: a truncated array still wrote the
// elements it had lost, and one emptied or grown under it crashed. Expected
// lines are node's output.
const items: unknown[] = []
const itemsView: any = items
items.push(
  {
    toJSON() {
      delete itemsView[1]
      return 'first'
    }
  },
  'second'
)
console.log(JSON.stringify(items))

const shrinking: unknown[] = []
shrinking.push(
  {
    toJSON() {
      shrinking.length = 1
      return 'a'
    }
  },
  'b',
  'c'
)
console.log(JSON.stringify(shrinking))

const replaced: unknown[] = []
replaced.push(
  {
    toJSON() {
      replaced[1] = {
        toJSON() {
          return 'late'
        }
      }
      return 'a'
    }
  },
  'b'
)
console.log(JSON.stringify(replaced))

class Entry {
  constructor(
    readonly name: string,
    readonly owner: Entry[]
  ) {}
  toJSON(): string {
    const view: any = this.owner
    if (this.name === 'first') delete view[1]
    return this.name
  }
}
const entries: Entry[] = []
entries.push(new Entry('first', entries), new Entry('second', entries), new Entry('third', entries))
console.log(JSON.stringify(entries))

const inner: unknown[] = []
const outer: unknown[] = []
outer.push(inner, 'k')
inner.push(
  {
    toJSON() {
      inner.length = 0
      outer.push('ignored')
      return 'i'
    }
  },
  'j'
)
console.log(JSON.stringify(outer))

interface Row {
  name: string
  v: any
}
const rows: Row[] = []
rows.push({
  name: 'a',
  v: {
    toJSON() {
      for (let index = 0; index < 64; index++) rows.push({ name: 'x' + index, v: index })
      rows.length = 1
      return 'va'
    }
  }
})
rows.push({ name: 'b', v: 2 })
console.log(JSON.stringify(rows))
console.log(rows.length)
