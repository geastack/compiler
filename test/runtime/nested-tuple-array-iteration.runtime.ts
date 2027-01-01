//! expect: 5,9 14
export {}
const rows = [
  [2, 3],
  [4, 5]
] as const
const answers = rows.map(([x, y]) => x + y)

let sum = 0
rows.forEach(([x, y]) => {
  sum += x + y
})
console.log(answers.join(','), sum)
