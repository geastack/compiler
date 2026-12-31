//! expect: either 2 a0
//! expect: either 1 fixed
//! emitted-lacks: return false; gea_out =

// A union of a class and the interface's own record, stored into a slot typed
// by the interface. Every method has exactly the interface's frame: the union
// alone must not make the class, or what it reaches, readable by name.
class Entry {
  label: string
  constructor(label: string) {
    this.label = label
  }
}
interface Source {
  count(): number
  row(index: number): Entry
}
class Entries {
  held: Entry[] = []
  add(label: string): void {
    this.held.push(new Entry(label))
  }
  count(): number {
    return this.held.length
  }
  row(index: number): Entry {
    return this.held[index]!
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
const fixed = [new Entry('fixed')]
const literal: Source = { count: () => fixed.length, row: (index: number) => fixed[index]! }
const list = new List(literal)
for (const held of [entries, literal]) {
  const either: Entries | Source = held
  list.source = either
  console.log('either', list.source.count(), list.source.row(0).label)
}
