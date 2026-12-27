//! expect: 1135
//! emitted-has: gea_dense_ok_0 = gea_dense_ok_1 && v8->hasOrdinaryDenseStorage()
//! emitted-lacks: gea::denseRowAt(

// Neither loop has a `continue`, so the plan is main's: the outer loop reads
// its row once and the inner loop walks it through a dense window. The float
// bound and the call ahead of the loops must not change that.
// The tsconfig beside this file turns off `noUncheckedIndexedAccess`: with it
// on, `grid[r]![c]!` is a checked read that never leaves the loop.
function note(): number {
  return 1
}
function rows(grid: number[][], h: number): number {
  let s = 0
  const lim = 63.5
  s += note()
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < lim; c++) s += grid[r]![c]!
  }
  return s
}
const grid: number[][] = []
for (let r = 0; r < 64; r++) {
  const row: number[] = []
  for (let c = 0; c < 64; c++) row.push((r * c) % 7)
  grid.push(row)
}
console.log(rows(grid, 8))
