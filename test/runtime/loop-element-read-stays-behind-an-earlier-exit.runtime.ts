//! expect: 0 -1 caught 0 0 0 0 0 0 0
//! expect: 6 6 6 6 6 6 6 0 12 12
//! expect: control 0 6
//! emitted-has: readElementAtIndex(0);\nv1 = gea_arg_0;

// Each loop below starts at a constant under a constant bound, so its first
// test passes. Something can still leave the loop before the element read on
// that first turn, and the read must not run ahead of it.
// The tsconfig beside this file turns off `noUncheckedIndexedAccess`: with it
// on, `a[0]!` is a checked read that never leaves the loop.
function whileBreak(stop: boolean, a: number[]): number {
  let i = 0
  let s = 0
  while (i < 2) {
    if (stop) break
    const v = a[0]!
    s += v
    i += 1
  }
  return s
}

function whileReturn(stop: boolean, a: number[]): number {
  let i = 0
  let s = 0
  while (i < 2) {
    if (stop) return -1
    const v = a[0]!
    s += v
    i += 1
  }
  return s
}

function whileThrow(stop: boolean, a: number[]): number {
  let i = 0
  let s = 0
  while (i < 2) {
    if (stop) throw new Error('stop')
    const v = a[0]!
    s += v
    i += 1
  }
  return s
}

function forBreak(stop: boolean, a: number[]): number {
  let s = 0
  for (let i = 0; i < 2; i++) {
    if (stop) break
    const v = a[0]!
    s += v
  }
  return s
}

function lengthGuard(a: number[]): number {
  let s = 0
  for (let i = 0; i < 2; i++) {
    if (a.length === 0) break
    const v = a[0]!
    s += v
  }
  return s
}

function indexGuard(a: number[], k: number): number {
  let s = 0
  for (let i = 0; i < 2; i++) {
    if (k >= a.length) break
    const v = a[k]!
    s += v
  }
  return s
}

// The second half of the test leaves the loop after the header's half passed.
function shortCircuit(a: number[]): number {
  let i = 0
  let s = 0
  while (i < 2 && a.length > 0) {
    const v = a[0]!
    s += v
    i += 1
  }
  return s
}

// The header's test is the `break` here: passing it leaves the loop.
function testThatLeaves(a: number[]): number {
  let i = 0
  let s = 0
  do {
    if (i < 2) break
    const v = a[0]!
    s += v
    i += 1
  } while (i < 9)
  return s
}

function outerBreak(stop: boolean, a: number[]): number {
  let s = 0
  for (let o = 0; o < 2; o++) {
    if (stop) break
    for (let i = 0; i < 3; i++) {
      const v = a[0]!
      s += v
    }
  }
  return s
}

function labeledBreak(stop: boolean, a: number[]): number {
  let s = 0
  outer: for (let o = 0; o < 2; o++) {
    for (let i = 0; i < 3; i++) {
      if (stop) break outer
      const v = a[0]!
      s += v
    }
  }
  return s
}

// A read ahead of the `break` runs on the first turn whatever `stop` holds,
// so it still moves: the `emitted-has` line pins it ahead of `stop`'s read.
function readFirst(stop: boolean, a: number[]): number {
  let s = 0
  for (let i = 0; i < 2; i++) {
    const v = a[0]!
    if (stop) break
    s += v
  }
  return s
}

let thrown = 'none'
try {
  whileThrow(true, [])
} catch {
  thrown = 'caught'
}
console.log(
  [
    whileBreak(true, []),
    whileReturn(true, []),
    thrown,
    forBreak(true, []),
    lengthGuard([]),
    indexGuard([1, 2], 5),
    shortCircuit([]),
    testThatLeaves([]),
    outerBreak(true, []),
    labeledBreak(true, [])
  ].join(' ')
)
console.log(
  [
    whileBreak(false, [3]),
    whileReturn(false, [3]),
    whileThrow(false, [3]),
    forBreak(false, [3]),
    lengthGuard([3]),
    indexGuard([1, 3], 1),
    shortCircuit([3]),
    testThatLeaves([3]),
    outerBreak(false, [2]),
    labeledBreak(false, [2])
  ].join(' ')
)
console.log(['control', readFirst(true, [4]), readFirst(false, [3])].join(' '))
