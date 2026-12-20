//! expect: true
//! expect: true
//! expect: true
// The recursive alias has a declared anchor. Its null arm must stay
// distinguishable from undefined when a read adds the second absence.
type Value = number | null | string | Value[]
class Cell {
  value: Value
  constructor(value: Value) {
    this.value = value
  }
  clone(): Cell {
    const value = this.value
    if (value === null) throw new TypeError('Null')
    return new Cell(value)
  }
}
console.log(new Cell(2).clone().value === 2)
console.log(new Cell(null).value === null)
console.log(new Cell(null).value !== undefined)
export {}
