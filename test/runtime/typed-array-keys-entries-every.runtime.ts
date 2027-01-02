//! expect: 0,1,2
//! expect: 0 1
//! expect: 1 7
//! expect: 2 3
//! expect: false 2
//! expect: false
const view = new Float32Array([1, 2, 3])
console.log([...view.keys()].join(','))
for (const [i, n] of view.entries()) {
  console.log(i, n)
  if (i === 0) view[1] = 7
}
let calls = 0
console.log(
  view.every((n) => {
    calls++
    return n < 5
  }),
  calls
)
console.log(view.every(Number.isNaN))
