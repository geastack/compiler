// An invalid write throws before changing length, indexed values or aliases.
const values = [1, 2, 3]
const alias = values
let rejected = 0
for (const length of [-1, -7, 0.1, NaN, Infinity, -Infinity, 4294967296]) {
  try {
    values.length = length
  } catch (error) {
    if (error instanceof RangeError && error.message === 'Invalid array length' && alias.length === 3 && alias[2] === 3) rejected++
  }
}
console.log(rejected, values.join(','))
values.length = 5
console.log(values.length, 4 in values)
values.length = -0
console.log(values.length)

// Array destructuring writes the selected element or undefined on exhaustion.
const target = [0, 1, 2]
;[target.length] = [1]
const empty: number[] = []
try {
  ;[(target as { length: number | undefined }).length] = empty
} catch (error) {
  console.log(error instanceof RangeError, target.length, target[0])
}
//! expect: 7 1,2,3
//! expect: 5 false
//! expect: 0
//! expect: true 1 0
