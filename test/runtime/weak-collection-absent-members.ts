//! expect: undefined undefined
//! expect: 2 1
export {}

console.log(typeof (new WeakSet() as any).size, typeof (new WeakMap() as any).size)
let errors = 0
let calls = 0
try {
  ;(new WeakMap() as any).clear()
} catch {
  errors++
}
try {
  ;(new WeakSet() as any).forEach(calls++)
} catch {
  errors++
}
console.log(errors, calls)
