//! expect: continue 0 6 0
//! expect: control 6 8
//! emitted-has: b0 = (0);\nb1 = (0);\nv0 = gea_arg_0->readElementAtIndex(0);\nblock1:

// Each loop's counter starts at a constant under a constant bound, but the
// first test does not read that start: the header writes the counter ahead of
// the test, a call between the start and the loop writes it, or the inner loop
// leaves its last value to the next entry. Its first test can fail, so the
// element read must not run ahead of it. Only loops with several latches are
// checked here: a loop without the `continue` keeps main's proof.
// The tsconfig beside this file turns off `noUncheckedIndexedAccess`: with it
// on, `a[0]!` is a checked read that never leaves the loop.
let g = 0
function setG(): void {
  g = 5
}

// A `continue` gives each `while` below a second back edge.
function commaContinue(a: number[]): number {
  let i = 0
  let s = 0
  while (((i = 5), i < 2)) {
    const v = a[0]!
    if (i === 0) {
      i = 1
      s += v
      continue
    }
    s += v
    i += 1
  }
  return s
}

function reentryContinue(rows: number[][]): number {
  let i = 0
  let s = 0
  for (let o = 0; o < 2; o++) {
    const b = rows[o]!
    while (i < 2) {
      const v = b[0]!
      if (i === 0) {
        i = 1
        s += v
        continue
      }
      s += v
      i += 1
    }
  }
  return s
}

function callBeforeContinue(a: number[]): number {
  g = 0
  setG()
  let s = 0
  while (g < 2) {
    const v = a[0]!
    if (g === 0) {
      g = 1
      s += v
      continue
    }
    s += v
    g += 1
  }
  return s
}

// The header writes `i` after the test reads it, so the first test reads 0
// and passes: the read still moves.
function writeAfterRead(a: number[]): number {
  let i = 0
  let s = 0
  while (i++ < 2) {
    const v = a[0]!
    if (i === 1) {
      s += v
      continue
    }
    s += v
  }
  return s
}

console.log(['continue', commaContinue([]), reentryContinue([[3], []]), callBeforeContinue([])].join(' '))
console.log(['control', writeAfterRead([3]), writeAfterRead([4])].join(' '))
