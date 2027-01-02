//! expect: 7:0
//! expect: 7,0,9,9
//! expect: 2
export {}
let calls = 0
function fallback() {
  calls++
  return 9
}
interface Options {
  values: readonly [first: number, second: number]
}
function reader({ values }: Options) {
  // Calling an Array method keeps the tuple in its shared Array storage.
  console.log(values.join(':'))
  return (count: number) => {
    const result: number[] = []
    for (let i = 0; i < count; i++) result.push(values[i] ?? fallback())
    return result
  }
}
console.log(reader({ values: [7, 0] })(4).join(','))
console.log(calls)
