//! expect: 6 6 6 6 9 6
//! expect: 0 0 7 9
//! expect: control 20
//! emitted-has: v1 = b3;\nv2 = b3;\nblock1:\nif (!((b1) < v1)) goto block4;

// Each loop has a second back edge from its `continue`, and a call in it
// writes the cell the loop reads: a module cell, an outer function's cell, or
// a module cell written by the caller of a generator or around an `await`,
// or a cell of its own frame that a getter of its own object literal writes.
// No write of that cell is in the loop's own blocks, so it is read again on
// every turn.
let viaCall = 0
function bumpViaCall(): number {
  viaCall += 1
  return 0
}
function readsAfterCall(): number {
  viaCall = 0
  let s = 0
  let i = 0
  while (i < 3) {
    bumpViaCall()
    const v = viaCall
    if (i === 1) {
      s += v
      i++
      continue
    }
    s += v
    i++
  }
  return s
}

let viaGetter = 0
const getterHolder = {
  get bump(): number {
    viaGetter += 1
    return 0
  }
}
function readsAfterGetter(): number {
  viaGetter = 0
  let s = 0
  let i = 0
  while (i < 3) {
    s += getterHolder.bump
    const v = viaGetter
    if (i === 1) {
      s += v
      i++
      continue
    }
    s += v
    i++
  }
  return s
}

function outer(): number {
  let shared = 0
  function inner(): number {
    shared = 0
    let s = 0
    let i = 0
    while (i < 3) {
      bumpShared()
      const v = shared
      if (i === 1) {
        s += v
        i++
        continue
      }
      s += v
      i++
    }
    return s
  }
  function bumpShared(): void {
    shared += 1
  }
  return inner()
}

let viaAwait = 0
async function bumpViaAwait(): Promise<void> {
  viaAwait += 1
}
async function readsAfterAwait(): Promise<number> {
  viaAwait = 0
  let s = 0
  let i = 0
  while (i < 3) {
    await bumpViaAwait()
    const v = viaAwait
    if (i === 1) {
      s += v
      i++
      continue
    }
    s += v
    i++
  }
  return s
}

let viaYield = 0
function* readsAfterYield(): Generator<number> {
  viaYield = 0
  let i = 0
  while (i < 3) {
    yield 0
    const v = viaYield
    if (i === 1) {
      i++
      yield v
      continue
    }
    i++
    yield v
  }
}
function sumYielded(): number {
  let s = 0
  for (const v of readsAfterYield()) {
    s += v
    viaYield += 1
  }
  return s
}

// A cell of the reading function's own frame, written by a getter of an
// object literal that function makes.
function readsAfterOwnGetter(): number {
  let count = 0
  const holder = {
    get bump(): number {
      count += 1
      return 0
    }
  }
  count = 0
  let s = 0
  let i = 0
  while (i < 3) {
    s += holder.bump
    const v = count
    if (i === 1) {
      s += v
      i++
      continue
    }
    s += v
    i++
  }
  return s
}

// The bound is a `var` the program writes once, but the loop runs before that
// write: its first test reads 0, so the element read must not run.
function outerVar(a: number[]): number {
  const r = innerVar()
  var limit = 3
  return r + limit - 3
  function innerVar(): number {
    let i = 1
    let s = 0
    while (i < limit) {
      const v = a[0]
      if (i === 1) {
        i = 5
        s += v
        continue
      }
      i = 5
      s += v
    }
    return s
  }
}

function readsEarlyVar(a: number[]): number {
  let i = 1
  let s = 0
  while (i < moduleLimit) {
    const v = a[0]
    if (i === 1) {
      i = 5
      s += v
      continue
    }
    i = 5
    s += v
  }
  return s
}
const early = readsEarlyVar([])
var moduleLimit = 3

// The program writes `lateLimit` once, while the loop waits at its `await`.
async function tick(): Promise<void> {}
async function readsLateVar(): Promise<number> {
  let s = 0
  let i = 0
  while (i < 3) {
    await tick()
    const v = lateLimit
    if (i === 1) {
      s += v
      i++
      continue
    }
    s += v
    i++
  }
  return s
}
const late = readsLateVar()
var lateLimit = 3

// A cell of the reading function's own frame: only that function writes it,
// so the call in the loop does not keep the read inside.
function one(): number {
  return 1
}
function readsOwnCell(text: string): number {
  let s = 0
  let i = 0
  let width = 0
  width = text.length
  while (i < width) {
    s += one()
    const v = width
    if (i === 1) {
      s += v
      i++
      continue
    }
    s += v
    i++
  }
  return s
}

Promise.all([readsAfterAwait(), late]).then(([awaited, lateSum]) => {
  console.log(readsAfterCall(), readsAfterGetter(), outer(), awaited, sumYielded(), readsAfterOwnGetter())
  console.log(outerVar([]), early, readsEarlyVar([7]), lateSum)
  console.log('control', readsOwnCell('abcd'))
})
