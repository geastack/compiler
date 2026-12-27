//! expect: {"a":"A","b":"B-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxx","c":"C-wwwwwwwwwwwwwwwwwwwwwwwwwwwwww"}
//! expect: {"a":"A","b":"old-yyyyyyyyyyyyyyyyyyyyyyyyyyyyyy","c":"old-cccccccccccccccccccccccccccccc"}
//! expect: {"m":{"a":"A","b":"B-qqqqqqqqqqqqqqqqqqqqqqqqqqqqqq","c":"C-rrrrrrrrrrrrrrrrrrrrrrrrrrrrrr"},"tail":"T"}
//! expect: {"a":"A","b":"B-zzzzzzzzzzzzzzzzzzzzzzzzzzzzzz","c":[1,2,3]}
//! expect: {"t":"T","r":{"a":"A","b":"old-ssssssssssssssssssssssssssssss"}}
//! expect: {"x":{"a":"A","b":"bx"},"y":{"a":1,"b":"by-kkkkkkkkkkkkkkkkkkkkkkkkkkkkkk"}}
// A toJSON can reassign the variable or field holding the object whose
// members are being written, dropping its last other reference. JSON.stringify
// goes on reading the object it started with. The writers borrowed the
// object through the variable instead: a record was read after it was freed,
// a table read its later keys as undefined and dropped them, and an `any`
// root threw on the null it was reassigned to. Expected lines are node's output.
let table: Record<string, unknown> = {}
function fillTable(): void {
  const fresh: Record<string, unknown> = {}
  fresh['a'] = {
    toJSON() {
      table = { z: 'Z' }
      return 'A'
    }
  }
  fresh['b'] = 'B-' + 'x'.repeat(30)
  fresh['c'] = 'C-' + 'w'.repeat(30)
  table = fresh
}
function showTable(): void {
  console.log(JSON.stringify(table))
}
fillTable()
showTable()

interface Row {
  a: unknown
  b: string
  c: unknown
}
let row: Row = { a: null, b: 'none', c: null }
function fillRow(): void {
  row = {
    a: {
      toJSON() {
        row = { a: 1, b: 'new', c: 'new-c' }
        return 'A'
      }
    },
    b: 'old-' + 'y'.repeat(30),
    c: 'old-' + 'c'.repeat(30)
  }
}
function showRow(): void {
  console.log(JSON.stringify(row))
}
fillRow()
showRow()

interface TableHolder {
  m: Record<string, unknown>
  tail: string
}
const tableHolder: TableHolder = { m: {}, tail: 'T' }
function fillTableHolder(): void {
  const fresh: Record<string, unknown> = {}
  fresh['a'] = {
    toJSON() {
      tableHolder.m = { z: 1 }
      return 'A'
    }
  }
  fresh['b'] = 'B-' + 'q'.repeat(30)
  fresh['c'] = 'C-' + 'r'.repeat(30)
  tableHolder.m = fresh
}
function showTableHolder(): void {
  console.log(JSON.stringify(tableHolder))
}
fillTableHolder()
showTableHolder()

let dynamic: any = null
function fillDynamic(): void {
  const fresh: any = {}
  fresh.a = {
    toJSON() {
      dynamic = null
      return 'A'
    }
  }
  fresh.b = 'B-' + 'z'.repeat(30)
  fresh.c = [1, 2, 3]
  dynamic = fresh
}
function showDynamic(): void {
  console.log(JSON.stringify(dynamic))
}
fillDynamic()
showDynamic()

interface Pair {
  a: unknown
  b: string
}
interface PairHolder {
  r?: Pair
  t: string
}
const pairHolder: PairHolder = { t: 'T' }
function fillPairHolder(): void {
  pairHolder.r = {
    a: {
      toJSON() {
        pairHolder.r = undefined
        return 'A'
      }
    },
    b: 'old-' + 's'.repeat(30)
  }
}
function showPairHolder(): void {
  console.log(JSON.stringify(pairHolder))
}
fillPairHolder()
showPairHolder()

let pairs: Record<string, Pair> = {}
function fillPairs(): void {
  const fresh: Record<string, Pair> = {}
  fresh['x'] = {
    a: {
      toJSON() {
        pairs = {}
        return 'A'
      }
    },
    b: 'bx'
  }
  fresh['y'] = { a: 1, b: 'by-' + 'k'.repeat(30) }
  pairs = fresh
}
function showPairs(): void {
  console.log(JSON.stringify(pairs))
}
fillPairs()
showPairs()
