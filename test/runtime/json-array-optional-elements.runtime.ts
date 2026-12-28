//! expect: [3,2]
//! expect: [null,0]
export {}
function take(values: number[]) {
  const value = values.pop()
  return JSON.stringify([value, values.length])
}
console.log(take([1, 2, 3]))
console.log(take([]))
