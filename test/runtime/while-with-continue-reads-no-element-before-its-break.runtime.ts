//! expect: 0 7
//! expect: 8 8

// A `continue` gives this `while` a second back edge, and the hoister judges
// both as one loop. The `break` or `return` ahead of the read still runs first
// on the first turn, so `a[0]` must not be read before the loop.
// The tsconfig beside this file turns off `noUncheckedIndexedAccess`, so
// `a[0]!` is the plain read that can move.
function breakFirst(stop: boolean, a: number[]): number {
  let i = 0
  let s = 0
  while (i < 2) {
    if (stop) break
    const v = a[0]!
    if (i === 0) {
      i = 5
      s += v
      continue
    }
    i = 5
    s += v
  }
  return s
}

function returnFirst(stop: boolean, a: number[]): number {
  let i = 0
  let s = 0
  while (i < 2) {
    if (stop) return 7
    const v = a[0]!
    if (i === 0) {
      i = 1
      s += v
      continue
    }
    i = 5
    s += v
  }
  return s
}

console.log([breakFirst(true, []), returnFirst(true, [])].join(' '))
console.log([breakFirst(false, [8]), returnFirst(false, [4])].join(' '))
