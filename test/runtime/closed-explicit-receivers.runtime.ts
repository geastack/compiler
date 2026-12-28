//! expect: 7
//! expect: 3
//! expect: 4
//! expect: null

export {}
function applyReceiver() {
  const f: (...args: any) => any = function (this: number) {
    return this + 3
  }
  return f.apply(4)
}
console.log(applyReceiver())

namespace Counter {
  export let n = 1
  export function value(this: typeof Counter, by: number) {
    return this.n + by
  }
  export function increment() {
    n++
  }
}
console.log(Counter.value(2))
Counter.increment()
console.log(Counter.value(2))

function readNull(value = null) {
  return value
}
const absent = readNull()
console.log(typeof absent === 'number' ? String(absent) : JSON.stringify(absent))
