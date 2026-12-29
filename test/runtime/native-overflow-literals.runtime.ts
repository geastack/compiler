export {}

// An overflowing token has the same value as the Number infinity, even
// when the source's sign is a separate unary expression.
function positive(): number {
  return 1e309
}
function negative(): number {
  return -1e309
}
const extrema = [1e309, -1e309]
console.log(positive() === Infinity, negative() === -Infinity)
console.log(String(extrema[0]), String(extrema[1]))
console.log(Number.isFinite(1.7976931348623157e308), 1 / negative() === 0, 'Infinity')

// A reserve hint must not reinterpret an infinite starting index as an
// array capacity. This loop is empty and still evaluates its initializer.
const values: number[] = []
for (let i = 1e309; i < 3; i++) values.push(i)
console.log(values.length)

//! expect: true true
//! expect: Infinity -Infinity
//! expect: true true Infinity
//! expect: 0
