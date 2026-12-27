//! expect: 4 9 true
//! expect: 3 true

interface ValueCell {
  value: number
}

class Table {
  cells: Record<string, ValueCell>

  constructor() {
    this.cells = {}
  }
}

function install<T extends object, U extends object>(owner: { cells: T }, patch: U): void {
  Object.assign(owner.cells, patch)
}

function update(table: Table, patch: Record<string, ValueCell>): void {
  Object.assign(table.cells, patch)
}

const table = new Table()
const shared = { value: 1 }
const added = { value: 9 }
install(table, { left: shared })
update(table, { right: added })
shared.value = 4
console.log(table.cells.left!.value, table.cells.right!.value, table.cells.left === shared)

interface Options {
  count?: number
  enabled?: boolean
}

const variants: { bit: number; options: Options }[] = [
  { bit: 1, options: { count: 3 } },
  { bit: 2, options: { enabled: true } }
]

function select(code: number): Options {
  const options: Options = {}
  for (const variant of variants) if (code & variant.bit) Object.assign(options, variant.options)
  return options
}

const result = select(3)
console.log(result.count, result.enabled)
export {}
