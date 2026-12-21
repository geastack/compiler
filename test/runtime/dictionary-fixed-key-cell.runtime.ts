//! expect: true 7

class Vector {
  x = 7
}

class VectorCell {
  value = new Vector()
}

interface Cell {
  value: boolean | Vector | { n: number }
}

interface Table {
  [key: string]: Cell
}

// Retain the identity of both cells. A write through the first key
// cannot reach the second cell's narrower physical storage.
function toggle(table: Table): void {
  table.enabled!.value = false
}

const original = new VectorCell()
const table: Table = { enabled: { value: true }, direction: original }
toggle(table)
console.log(table.enabled!.value === false, original.value.x)
export {}
