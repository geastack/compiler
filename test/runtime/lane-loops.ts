// Integer loops over 16- and 8-bit runs, the shape `ir/lane-loops.ts` hands to
// the vector unit of a chip that has one. The answers are the plain loop's.
declare const i32Brand: unique symbol
type i32 = number & { readonly [i32Brand]?: never }

const LOW: i32 = -32768
const HIGH: i32 = 32767

function sweep(u: Int16Array, v: Int16Array, width: i32, from: i32, to: i32) {
  const below: i32 = from + width

  for (let i: i32 = 0; i < to; i++) {
    const left: i32 = u[from + i]!
    const right: i32 = u[from + i + 1]!
    const top: i32 = v[from + i]!
    const bottom: i32 = v[below + i]!
    const push: i32 = ((right - left + bottom - top) * 55 + 64) >> 7

    u[from + i] = Math.max(LOW, Math.min(HIGH, left + push))
    v[from + i] = Math.max(LOW, Math.min(HIGH, top + push))
  }
}

function shade(out: Uint8Array, lanes: Int16Array, table: Int16Array, gain: i32, n: i32) {
  for (let i: i32 = 0; i < n; i++) {
    const lit: i32 = (table[lanes[i]! & 255]! * gain) >> 8

    out[i] = Math.min(255, Math.max(0, lit + 40))
  }
}

function choose(out: Int16Array, a: Int16Array, b: Uint8Array, least: i32, n: i32) {
  for (let i: i32 = 0; i < n; i++) {
    const x: i32 = a[i]!
    const y: i32 = b[i]!

    out[i] = x > least ? (x * y) >> 9 : y - 5
  }
}

// The place alone may be far more than fits 16 bits.
function look(out: Int16Array, table: Int16Array, lanes: Int16Array, place: i32, n: i32) {
  for (let i: i32 = 0; i < n; i++) {
    const one: i32 = table[place + (lanes[i]! & 1023) + 3]!
    const two: i32 = table[(lanes[i]! & 255) + place]!

    out[i] = (one & -2048) ^ two
  }
}

// Elements side by side, and a product that is taken away.
function turn(pairs: Int16Array, sine: i32, n: i32) {
  for (let i: i32 = 0; i < n; i++) {
    const x: i32 = pairs[i * 2]! >> 1
    const y: i32 = pairs[i * 2 + 1]! >> 1

    pairs[i * 2] = Math.max(LOW, Math.min(HIGH, x - ((y * (sine & 255)) >> 8)))
    pairs[i * 2 + 1] = Math.max(LOW, Math.min(HIGH, y + ((x * (sine & 255)) >> 8)))
  }
}

// Two runs faded into each other, by an invariant only the low bits of which
// count, and a constant with too many bits for one factor.
function fade(out: Int16Array, a: Int16Array, b: Int16Array, by: i32, n: i32) {
  for (let i: i32 = 0; i < n; i++) {
    const one: i32 = by & 63
    const mixed: i32 = (a[i]! >> 9) * one + (b[i]! >> 9) * ((64 - by) & 63)

    out[i] = Math.max(-9000, 26100 - (((mixed & 4095) * 1501) >> 8))
  }
}

// Nine values between four neighbours, close together. A loop that starts within
// a group of eight, or stores off the boundary, takes the same turns one by one.
function between(out: Int16Array, to: i32, a: Int16Array, at: i32, from: i32, n: i32) {
  for (let i: i32 = from; i < n; i++) {
    const ul: i32 = a[at + i]! & 255
    const ur: i32 = a[at + 1 + i]! & 255
    const ll: i32 = a[at + 96 + i]! & 255
    const lr: i32 = a[at + 97 + i]! & 255
    const upper: i32 = ul + ur
    const lower: i32 = ll + lr
    const right: i32 = ur - ul
    const turn: i32 = lr - ll
    const middle: i32 = (upper + lower) * 9
    const across: i32 = (right + turn) * 6
    const down: i32 = (lower - upper) * 6
    const twist: i32 = (turn - right) * 4
    const first: i32 = middle - across
    const last: i32 = middle + across
    const place: i32 = to + (i >> 3) * 72 + (i & 7)

    out[place] = first - down + twist
    out[place + 8] = first
    out[place + 16] = first + down - twist
    out[place + 24] = middle - down
    out[place + 32] = middle
    out[place + 40] = middle + down
    out[place + 48] = last - down - twist
    out[place + 56] = last
    out[place + 64] = last + down + twist
  }
}

// Each turn reads what the one before it wrote.
function chain(a: Int16Array, n: i32) {
  for (let i: i32 = 0; i < n; i++) a[i + 1] = (a[i]! * 3 + a[i + 1]!) >> 2
}

// What each turn leaves around a cell of a grid of pairs: a weight and its share
// of a speed. Many turns name the same cell, and the sums stop at 16 bits.
function leave(sums: Int16Array, x: Int16Array, speed: Int16Array, row: i32, n: i32) {
  const below: i32 = row * 2

  for (let i: i32 = 0; i < n; i++) {
    const at: i32 = (x[i]! & 255) * 2
    const r: i32 = x[i]! & 7
    const w: i32 = speed[i]!
    const near: i32 = 8 - r

    sums[at] = Math.max(LOW, Math.min(HIGH, sums[at]! + near))
    sums[at + 1] = Math.max(LOW, Math.min(HIGH, sums[at + 1]! + ((w * near) >> 3)))
    sums[at + 2] = Math.max(LOW, Math.min(HIGH, sums[at + 2]! + r))
    sums[at + 3] = Math.max(LOW, Math.min(HIGH, sums[at + 3]! + ((w * r) >> 3)))
    sums[at + below] = Math.max(LOW, Math.min(HIGH, sums[at + below]! + near * 2))
    sums[at + below + 1] = Math.max(LOW, Math.min(HIGH, sums[at + below + 1]! + ((w * near) >> 4)))
    sums[at + below + 2] = Math.max(LOW, Math.min(HIGH, sums[at + below + 2]! + r * 2))
    sums[at + below + 3] = Math.max(LOW, Math.min(HIGH, sums[at + below + 3]! + ((w * r) >> 4)))
  }
}

// One half of each pair, and a table the loop also reads: that one stays a loop.
function tally(counts: Int16Array, x: Int16Array, n: i32) {
  for (let i: i32 = 0; i < n; i++) {
    const at: i32 = (x[i]! & 63) * 2

    counts[at + 1] = Math.max(LOW, Math.min(HIGH, counts[at + 1]! + (x[i]! >> 4)))
  }
}

function echo(counts: Int16Array, x: Int16Array, n: i32) {
  for (let i: i32 = 0; i < n; i++) {
    const at: i32 = (x[i]! & 63) * 2

    counts[at] = Math.max(LOW, Math.min(HIGH, counts[at]! + counts[at + 1]!))
  }
}

const sumOf = (list: Int16Array | Uint8Array): number => {
  let sum = 0

  for (let i = 0; i < list.length; i++) sum = (sum * 31 + list[i]! + 40000) % 1000003

  return sum
}

const a = new Int16Array(2000)
const b = new Int16Array(2000)
const bytes = new Uint8Array(500)
const out = new Int16Array(500)

for (let i = 0; i < 2000; i++) {
  a[i] = ((i * 7919) % 65536) - 32768
  b[i] = ((i * 104729) % 65536) - 32768
}

sweep(a, b, 80, 83, 1200)
sweep(a, b, 83, 1, 7)
console.log(sumOf(a), sumOf(b))
shade(bytes, a, b, 91, 500)
console.log(sumOf(bytes))
choose(out, b, bytes, -300, 499)
choose(out, a, bytes, 40000, 3)
console.log(sumOf(out))
chain(a, 1500)
console.log(sumOf(a))
const wide = new Int16Array(70000)

for (let i = 0; i < 70000; i++) wide[i] = ((i * 40503) % 65536) - 32768
look(out, wide, b, 66000, 500)
console.log(sumOf(out))
// Index 1023 would be outside the table, though no lane asks for it: the loop
// itself has to run.
for (let i = 0; i < 500; i++) b[i] = i % 100
look(out, wide, b, 69800, 500)
console.log(sumOf(out))
turn(a, 97, 990)
console.log(sumOf(a))
fade(out, a, wide, 1042, 499)
console.log(sumOf(out))
const spread = new Int16Array(1024)

for (const [to, at, from, n] of [
  [0, 8, 0, 77],
  [16, 8, 3, 80],
  [5, 9, 0, 80]
]) {
  spread.fill(0)
  between(spread, to!, a, at!, from!, n!)
  console.log(sumOf(spread))
}
const cells = new Int16Array(700)

leave(cells, a, wide, 40, 1999)
console.log(sumOf(cells))
// Rows of no cells: the corners below are the corners above.
leave(cells, b, wide, 0, 500)
console.log(sumOf(cells))
tally(cells, a, 1500)
echo(cells, wide, 300)
console.log(sumOf(cells))
//! emitted-has: gea::lanes::run<
//! expect: 725459 830457
//! expect: 572730
//! expect: 978160
//! expect: 455758
//! expect: 419962
//! expect: 259705
//! expect: 173143
//! expect: 861428
//! expect: 211558
//! expect: 181428
//! expect: 632745
//! expect: 168762
//! expect: 166668
//! expect: 29790
