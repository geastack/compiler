//! expect: 0 0 0 0 0 0 0
//! expect: continue 0 0 0
//! expect: control 8 3
//! expect: continue control 8 3
//! emitted-has: v2 = gea_arg_0->readElementAtIndex(0);\nblock1:\nif (!((b1) < v1)) goto block4;
//! emitted-has: b0 = (1.5);\nb1 = (0);\nv0 = gea_arg_0->readElementAtIndex(0);\nblock1:\ngea_global_decl_

// Each loop's counter starts at a constant under the bound's value, but the
// first test does not read that value: the loop writes the bound only after
// the first test, or a call between the write and the loop writes it again.
// Its first test fails, so the element read must not run ahead of it.
// Each case has its own module cell, read by one call.
// The tsconfig beside this file turns off `noUncheckedIndexedAccess`: with it
// on, `a[0]!` is a checked read that never leaves the loop.
let inBody = 0.5
function writtenInBody(a: number[]): number {
  let i = 1.5
  let s = 0
  while (i < inBody) {
    s += a[0]!
    inBody = 2.5
    i = 5.5
  }
  return s
}

let inUpdate = 0.5
function writtenInUpdate(a: number[]): number {
  let s = 0
  for (let i = 1.5; i < inUpdate; inUpdate = 2.5, i = 5.5) {
    s += a[0]!
  }
  return s
}

let afterLoop = 0.5
function writtenAfterLoop(a: number[]): number {
  let i = 1.5
  let s = 0
  while (i < afterLoop) {
    s += a[0]!
    i = 5.5
  }
  afterLoop = 2.5
  return s
}

// The second entry reads 2.5, but the first reads 0.5 and skips `rows[0]`.
let afterInner = 0.5
function writtenAfterInnerLoop(rows: number[][]): number {
  let s = 0
  for (let o = 0; o < 2; o++) {
    const b = rows[o]!
    let i = 1.5
    while (i < afterInner) {
      s += b[0]!
      i = 5.5
    }
    afterInner = 2.5
  }
  return s - 7
}

let reset = 0.5
function resetBound(): void {
  reset = 0.5
}
function callAfterWrite(a: number[]): number {
  reset = 2.5
  resetBound()
  let i = 1.5
  let s = 0
  while (i < reset) {
    s += a[0]!
    i = 5.5
  }
  return s
}

let atMost = 0.5
function atMostWrittenInBody(a: number[]): number {
  let i = 1.5
  let s = 0
  while (i <= atMost) {
    s += a[0]!
    atMost = 2.5
    i = 5.5
  }
  return s
}

let above = 9.5
function descendingWrittenInBody(a: number[]): number {
  let i = 1.5
  let s = 0
  while (i > above) {
    s += a[0]!
    above = 0.5
    i = -5.5
  }
  return s
}

// A `continue` gives each `while` below a second back edge.
let inBodyContinue = 0.5
function writtenInBodyContinue(a: number[]): number {
  let i = 1.5
  let s = 0
  while (i < inBodyContinue) {
    const v = a[0]!
    inBodyContinue = 2.5
    if (i === 1.5) {
      i = 5.5
      s += v
      continue
    }
    i = 5.5
    s += v
  }
  return s
}

let resetContinue = 0.5
function resetBoundContinue(): void {
  resetContinue = 0.5
}
function callAfterWriteContinue(a: number[]): number {
  resetContinue = 2.5
  resetBoundContinue()
  let i = 1.5
  let s = 0
  while (i < resetContinue) {
    const v = a[0]!
    if (i === 1.5) {
      i = 5.5
      s += v
      continue
    }
    i = 5.5
    s += v
  }
  return s
}

let atMostContinue = 0.5
function atMostWrittenInBodyContinue(a: number[]): number {
  let i = 1.5
  let s = 0
  while (i <= atMostContinue) {
    const v = a[0]!
    atMostContinue = 2.5
    if (i === 1.5) {
      i = 5.5
      s += v
      continue
    }
    i = 5.5
    s += v
  }
  return s
}

// The bound's last write before the first test is a constant the test
// passes, in the preheader or in the header: the read still moves.
function seededBound(a: number[], k: number): number {
  let n = k
  n = 3
  let i = 1
  let s = 0
  while (i < n) {
    s += a[0]!
    i += 1
  }
  return s
}

let inHeader = 0.5
function writtenInHeader(a: number[]): number {
  let i = 1.5
  let s = 0
  while (((inHeader = 2.5), i < inHeader)) {
    s += a[0]!
    i = 5.5
  }
  return s
}

function seededBoundContinue(a: number[], k: number): number {
  let n = k
  n = 3
  let i = 1
  let s = 0
  while (i < n) {
    const v = a[0]!
    if (i === 1) {
      i += 1
      s += v
      continue
    }
    s += v
    i += 1
  }
  return s
}

let inHeaderContinue = 0.5
function writtenInHeaderContinue(a: number[]): number {
  let i = 1.5
  let s = 0
  while (((inHeaderContinue = 2.5), i < inHeaderContinue)) {
    const v = a[0]!
    if (i === 1.5) {
      i = 5.5
      s += v
      continue
    }
    s += v
    i = 5.5
  }
  return s
}

console.log(
  [
    writtenInBody([]),
    writtenInUpdate([]),
    writtenAfterLoop([]),
    writtenAfterInnerLoop([[], [7]]),
    callAfterWrite([]),
    atMostWrittenInBody([]),
    descendingWrittenInBody([])
  ].join(' ')
)
console.log(['continue', writtenInBodyContinue([]), callAfterWriteContinue([]), atMostWrittenInBodyContinue([])].join(' '))
console.log(['control', seededBound([4], 0), writtenInHeader([3])].join(' '))
console.log(['continue control', seededBoundContinue([4], 0), writtenInHeaderContinue([3])].join(' '))
