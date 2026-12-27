//! expect: numeric 2 3 19
//! expect: record 1 11 11
//! expect: distinct 3 0 1
//! expect: empty 0 1 3
//! expect: holes 2 false false
//! expect: sparse 3 false false true 23
//! expect: ignored 1
interface Entry {
  marker: number
}

type Values = number[] | Entry[]

function clone(values: Values): Values {
  return values.slice()
}

function range(values: Values, start: number, end?: number): Values {
  return values.slice(start, end)
}

function ignore(values: Values): void {
  values.slice(++calls)
}

const numbers = [3, 5]
const numeric = clone(numbers) as number[]
numeric[0] = 19
console.log('numeric', numeric.length, numbers[0], numeric[0])

const entries: Entry[] = [{ marker: 7 }]
const records = clone(entries) as Entry[]
records[0]!.marker = 11
console.log('record', records.length, entries[0]!.marker, records[0]!.marker)

const tail = range(numbers, -2, 1) as number[]
numbers[0] = 29
const removed = range(entries, 0) as Entry[]
removed.length = 0
console.log('distinct', tail[0], removed.length, entries.length)

const blank: Entry[] = []
const fresh = clone(blank) as Entry[]
fresh.push({ marker: 3 })
console.log('empty', blank.length, fresh.length, fresh[0]!.marker)

const sparse: Entry[] = []
sparse[2] = { marker: 23 }
const holes = range(sparse, 0, 2) as Entry[]
console.log('holes', holes.length, 0 in holes, 1 in holes)
const copied = clone(sparse) as Entry[]
console.log('sparse', copied.length, 0 in copied, 1 in copied, 2 in copied, copied[2]!.marker)

let calls = 0
ignore(entries)
console.log('ignored', calls)
export {}
