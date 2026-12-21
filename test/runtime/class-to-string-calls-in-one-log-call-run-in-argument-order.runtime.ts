// `+c` and `${c}` each call toString once, left to right, and each `calls`
// read sees the calls made before it: both conversions print the same text,
// but one is not the other's copy.
let calls = 0
class C {
  toString(): string {
    calls++
    return '5'
  }
}
const c = new C()
console.log(calls, +c, calls, `${c}`, calls)
console.log(`${c}`, `${c}`, calls)
//! expect: 0 5 1 5 2
//! expect: 5 5 4
