//! expect: 5 7 9
// The two allocations name one source constructor and distinct physical layouts.
abstract class Value {
  abstract read(): number
}
class Cell<T> extends Value {
  readonly value: T
  readonly score: number
  constructor(value: T, score: number) {
    super()
    this.value = value
    this.score = score
  }
  read(): number {
    return this.score
  }
}
class Alternate {
  read(): number {
    return 9
  }
}
function read(cell: Value | Alternate): number {
  return cell.read()
}
console.log(read(new Cell(3, 5)), read(new Cell('x', 7)), read(new Alternate()))
export {}
