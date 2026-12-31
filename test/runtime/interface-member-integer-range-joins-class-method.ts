// A literal and a class that does not declare the interface answer one member
// call. Read off the literal alone the result is the integer 1, and the class's
// 2 and 2.5 aborted a correct program.
interface Rows {
  count(): number
}

class Table {
  size: number
  constructor(size: number) {
    this.size = size
  }
  count(): number {
    return this.size
  }
}

let slot: Rows = { count: () => 1 }
const show = (): void => console.log(slot.count() * 2)
show()
slot = new Table(2)
show()
slot = new Table(2.5)
show()
//! expect: 2
//! expect: 4
//! expect: 5
//! emitted-lacks: gea::requireIntegralCallResult(
