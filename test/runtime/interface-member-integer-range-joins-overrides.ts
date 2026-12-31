// The class reaches the slot only as a union arm, and the override that answers
// is one the declared class does not name.
interface Rows {
  count(): number
}

class Table {
  count(): number {
    return 3
  }
}

class Wide extends Table {
  override count(): number {
    return 4000
  }
}

class Half extends Table {
  override count(): number {
    return 0.5
  }
}

const literal: Rows = { count: () => 1 }
const pick = (n: number): Rows | Table => (n === 0 ? literal : n === 1 ? new Table() : n === 2 ? new Wide() : new Half())
let total = 0
for (let n = 0; n < 4; n++) {
  const slot: Rows = pick(n)
  total += slot.count()
}
console.log(total)
//! expect: 4004.5
