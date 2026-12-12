//! expect: cascade 12 12 10 12 12 12 12 20
//! expect: fault 0 0
//! expect: await 12 12
//! expect: control 30

// An inner `while` with a `continue` has two latches and moves a cell read to
// its preheader only when nothing it runs can write the cell. That preheader
// sits inside the outer loop, after a call, an `await` or a getter that writes
// the cell, so an outer loop with one latch must not move the read further on
// main's rules. Each case has its own module cell.
// The tsconfig beside this file turns off `noUncheckedIndexedAccess`: with it
// on, `a[0]!` is a checked read that never leaves the loop.
let forCell = 0
function bumpFor(): void {
  forCell += 1
}
function outerFor(): number {
  forCell = 0
  let s = 0
  for (let k = 0; k < 3; k++) {
    bumpFor()
    let i = 0
    while (i < 2) {
      const v = forCell
      if (i === 0) {
        s += v
        i++
        continue
      }
      s += v
      i++
    }
  }
  return s
}

let whileCell = 0
function bumpWhile(): void {
  whileCell += 1
}
function outerWhile(): number {
  whileCell = 0
  let s = 0
  let k = 0
  while (k < 3) {
    bumpWhile()
    k++
    let i = 0
    while (i < 2) {
      const v = whileCell
      if (i === 0) {
        s += v
        i++
        continue
      }
      s += v
      i++
    }
  }
  return s
}

// The read is the inner loop's bound; it leaves the loop before `a[i]`.
let bound = 0
function grow(): void {
  bound += 1
}
function outerBound(a: number[]): number {
  bound = 0
  let s = 0
  for (let k = 0; k < 3; k++) {
    grow()
    let i = 0
    while (i < 5) {
      const lim = bound
      if (i >= lim) break
      if (i === 0) {
        s += a[i]!
        i++
        continue
      }
      s += a[i]!
      i++
    }
  }
  return s
}

// The cell belongs to the enclosing function, which a sibling writes.
function enclosingCell(): number {
  let cell = 0
  function bump(): void {
    cell += 1
  }
  function inner(): number {
    cell = 0
    let s = 0
    for (let k = 0; k < 3; k++) {
      bump()
      let i = 0
      while (i < 2) {
        const v = cell
        if (i === 0) {
          s += v
          i++
          continue
        }
        s += v
        i++
      }
    }
    return s
  }
  return inner()
}

let getterCell = 0
class Counter {
  get tick(): number {
    getterCell += 1
    return 0
  }
}
function outerGetter(counter: Counter): number {
  getterCell = 0
  let s = 0
  for (let k = 0; k < 3; k++) {
    s += counter.tick
    let i = 0
    while (i < 2) {
      const v = getterCell
      if (i === 0) {
        s += v
        i++
        continue
      }
      s += v
      i++
    }
  }
  return s
}

// The write is in a sibling `continue` loop ahead of the reading one.
let siblingCell = 0
function bumpSibling(): void {
  siblingCell += 1
}
function siblingLoop(): number {
  siblingCell = 0
  let s = 0
  let k = 0
  do {
    let j = 0
    while (j < 2) {
      bumpSibling()
      j++
      if (j === 1) continue
    }
    let i = 0
    while (i < 2) {
      const v = siblingCell
      if (i === 0) {
        s += v
        i++
        continue
      }
      s += v
      i++
    }
    k++
  } while (k < 2)
  return s
}

// Two one-latch loops around the inner one; the call is in the outermost.
let threeCell = 0
function bumpThree(): void {
  threeCell += 1
}
function threeDeep(): number {
  threeCell = 0
  let s = 0
  for (let m = 0; m < 2; m++) {
    bumpThree()
    for (let k = 0; k < 2; k++) {
      let i = 0
      while (i < 2) {
        const v = threeCell
        if (i === 0) {
          s += v
          i++
          continue
        }
        s += v
        i++
      }
    }
  }
  return s
}

// The call is in the middle loop.
let middleCell = 0
function bumpMiddle(): void {
  middleCell += 1
}
function middleCall(): number {
  middleCell = 0
  let s = 0
  for (let m = 0; m < 2; m++) {
    for (let k = 0; k < 2; k++) {
      bumpMiddle()
      let i = 0
      while (i < 2) {
        const v = middleCell
        if (i === 0) {
          s += v
          i++
          continue
        }
        s += v
        i++
      }
    }
  }
  return s
}

// The inner loop proves its own first test, but the outer one can run zero
// times: its header writes the counter, or a call writes it after its seed.
function outerHeaderWrite(a: number[]): number {
  let s = 0
  let k = 0
  while (((k = 5), k < 2)) {
    let i = 0
    while (i < 2) {
      const v = a[0]!
      if (i === 0) {
        s += v
        i++
        continue
      }
      s += v
      i++
    }
    k++
  }
  return s
}

let seed = 0
function setSeed(): void {
  seed = 9
}
function outerSeedCall(a: number[]): number {
  let s = 0
  seed = 0
  setSeed()
  while (seed < 2) {
    let i = 0
    while (i < 2) {
      const v = a[0]!
      if (i === 0) {
        s += v
        i++
        continue
      }
      s += v
      i++
    }
    seed++
  }
  return s
}

let awaitCell = 0
async function tick(): Promise<void> {
  awaitCell += 1
}
async function outerAwait(): Promise<number> {
  awaitCell = 0
  let s = 0
  for (let k = 0; k < 3; k++) {
    await tick()
    let i = 0
    while (i < 2) {
      const v = awaitCell
      if (i === 0) {
        s += v
        i++
        continue
      }
      s += v
      i++
    }
  }
  return s
}

// `LIMIT` is a program constant, but its `var` is written after the first
// `await` hands control back.
async function idle(): Promise<void> {}
async function constAcrossAwait(): Promise<number> {
  let s = 0
  for (let k = 0; k < 2; k++) {
    await idle()
    let i = 0
    while (i < 2) {
      const v = LIMIT
      if (i === 0) {
        s += v
        i++
        continue
      }
      s += v
      i++
    }
  }
  return s
}

// Nothing in the outer loop writes the cell: the right sum either way.
let quietCell = 5
function quietOuter(): number {
  let s = 0
  for (let k = 0; k < 3; k++) {
    let i = 0
    while (i < 2) {
      const v = quietCell
      if (i === 0) {
        s += v
        i++
        continue
      }
      s += v
      i++
    }
  }
  return s
}

console.log(
  [
    'cascade',
    outerFor(),
    outerWhile(),
    outerBound([1, 2, 3, 4, 5]),
    enclosingCell(),
    outerGetter(new Counter()),
    siblingLoop(),
    threeDeep(),
    middleCall()
  ].join(' ')
)
console.log(['fault', outerHeaderWrite([]), outerSeedCall([])].join(' '))
console.log(['control', quietOuter()].join(' '))
const awaited = constAcrossAwait()
var LIMIT = 3
void Promise.all([outerAwait(), awaited]).then(([first, second]) => console.log(['await', first, second].join(' ')))
