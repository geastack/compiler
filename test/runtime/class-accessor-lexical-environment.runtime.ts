//! expect: first:base:derived:value
//! expect: second:base:derived:value
//! expect: 5
//! expect: nested:late
//! expect: 4 5 4

export {}

function run(prefix: string) {
  let result = 'unset'
  class Parent {
    set label(value: string) {
      result = prefix + ':base:' + value
    }
    get current() {
      return result
    }
  }
  class Child extends Parent {
    override set label(value: string) {
      super.label = 'derived:' + value
    }
  }
  const child = new Child()
  child.label = 'value'
  return child.current
}
console.log(run('first'))
console.log(run('second'))

function throughView() {
  class Counter {
    n = 0
    set value(n: number) {
      this.n = n
    }
  }
  interface View {
    n: number
    value: number
  }
  const view: View = new Counter()
  view.value = 5
  return view.n
}
console.log(throughView())

// The intermediate function must relay the outer cell, and the getter
// must see the value installed after class evaluation.
function nested(prefix: string) {
  function inner() {
    class Later {
      get value() {
        return prefix + suffix
      }
    }
    const suffix = 'late'
    return new Later().value
  }
  return inner()
}
console.log(nested('nested:'))

// Two evaluations of one declaration retain independent environments even
// after the outer calls return and the receivers flow into a record view.
interface ReadableCell {
  readonly value: number
}
function read(cell: ReadableCell) {
  return cell.value
}
function makeCell(seed: number) {
  class Cell {
    get value() {
      return seed
    }
  }
  return new Cell()
}
const first = makeCell(4)
const second = makeCell(5)
console.log(read(first), read(second), read(first))
