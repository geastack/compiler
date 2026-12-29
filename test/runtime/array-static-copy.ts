//! expect: 0 1,2 9,2,3
//! expect: ["a","b","c"] [true,false] [10,21,32]
//! expect: 11,34
//! emitted-lacks: gea::Value::box
export {}
const original = [1, 2]
const copy = Array.of(...original, 3)
copy[0] = 9
console.log(Array.of().length, original.join(','), copy.join(','))

// The object literal is dense even when written in a different order.
// Preserve its native element type through a checker-erased input or mapper.
function letters() {
  return Array.from({ 2: 'c', length: 3, 0: 'a', 1: 'b' } as any)
}
function flags() {
  return Array.from({ 0: true, 1: false, length: 2 } as any)
}
function numbers() {
  return Array.from({ length: 3, 0: 10, 1: 20, 2: 30 }, (x: number, i: number) => (x + i) as any)
}
console.log(JSON.stringify(letters()), JSON.stringify(flags()), JSON.stringify(numbers()))

// The mapper sees a fresh pair and may change which entries come next.
const rows = new Map<number, number>()
rows.set(1, 10)
rows.set(2, 20)
const seen = Array.from(rows, ([key, value], i) => {
  if (key === 1) {
    rows.delete(2)
    rows.set(3, 30)
  }
  return key + value + i
})
console.log(seen.join(','))
