//! expect: 25594 8
//! emitted-has: gea_dense_0 = v22->cells.data();
//! emitted-has: gea::denseIndexWindow(v22->cells.size(), b0, 0, (16), 1, false, false);\nblock20:

// A module body's loops read `rows` and `width`, which the same body writes
// once with a constant before the loops. Each row is read once per outer
// turn, ahead of the inner loop, and the inner loop indexes it through its own
// dense window.
// The tsconfig beside this file turns off `noUncheckedIndexedAccess`: with it
// on, `grid[r][k]` is a checked read that never leaves the loop.
const rows = 200
const width = 16
const grid: number[][] = []
for (let i = 0; i < rows; i++) {
  const row: number[] = []
  for (let j = 0; j < width; j++) row.push((i * 31 + j) % 17)
  grid.push(row)
}
let total = 0
let reps = 0
while (reps < 8) {
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < width; k++) total += grid[r][k]
  }
  reps++
}
console.log(total / reps, reps)
