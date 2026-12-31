//! expect: rows 2 a0
//! expect: pressed a1
//! expect: swapped 1 other
//! expect: literal 1 fixed
//! expect: either 2 a0
//! expect: either 1 fixed
//! emitted-lacks: return false; gea_out =

// A class that never says `implements`, kept behind an interface. One method
// leaves out a parameter it does not use, which is valid TypeScript. An object
// literal enters the same slot, so the slot is the interface's own record and
// the class is viewed as it. Nothing here reads a field through a name, so
// nothing may be kept readable by name.
class Entry {
  id: number
  label: string
  constructor(id: number, label: string) {
    this.id = id
    this.label = label
  }
}
interface Source {
  count(): number
  row(index: number): Entry
  press(index: number, what: number): void
}
class Entries {
  held: Entry[] = []
  last = ''
  add(label: string): void {
    this.held.push(new Entry(this.held.length, label))
  }
  count(): number {
    return this.held.length
  }
  row(index: number): Entry {
    return this.held[index]!
  }
  press(index: number): void {
    this.last = this.held[index]!.label
  }
}
class List {
  source: Source
  constructor(source: Source) {
    this.source = source
  }
}
const entries = new Entries()
entries.add('a0')
entries.add('a1')
const list = new List(entries)
console.log('rows', list.source.count(), list.source.row(0).label)
list.source.press(1, 7)
console.log('pressed', entries.last)
const other = new Entries()
other.add('other')
list.source = other
console.log('swapped', list.source.count(), list.source.row(0).label)
const only = new Entry(0, 'fixed')
const fixed = [only]
const literal: Source = { count: () => fixed.length, row: () => only, press: () => {} }
list.source = literal
console.log('literal', list.source.count(), list.source.row(0).label)
// A union of the class and the interface's record, dispatched into the slot.
for (const held of [entries, literal]) {
  const either: Entries | Source = held
  list.source = either
  console.log('either', list.source.count(), list.source.row(0).label)
}
