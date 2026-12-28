export {}

// Each member has a distinct key so a string read cannot accidentally
// keep the body needed by a numeric read alive.
function numericCall() {
  class Example {
    public 1(): number {
      return 4
    }
  }
  const instance = new Example()
  return instance[1]()
}
class Counter {
  value = 2
  16(step: number) {
    this.value += step
    return this.value
  }
  32(step: number) {
    this.value += step
    return this.value
  }
  get 7() {
    return this.value
  }
}
const counter = new Counter()
const key = 32
console.log(numericCall(), counter[0x10](3), counter[key](6), counter[7])

//! expect: 4 5 11 11
