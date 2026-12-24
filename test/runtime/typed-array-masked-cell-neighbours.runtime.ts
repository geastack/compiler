// Spreading a particle over the four cells around it, as a grid solver does.
// The mask proves all four in one window, and a neighbour is a fixed distance
// from the first, so it is reached from that cell's address: worked out from
// the start of the array, every one of the four costs its own shift and add.
// A grid SHORTER than the reach keeps the checked path and drops what lies past
// its end, and a cell written twice in a turn is not one address to start from.
//! emitted-has: InBounds(gea::cellBeside<9>(gea_dense_1 + static_cast<std::size_t>(b1)), 0
//! expect: spread 73:1163779845:312:1785
//! expect: gather 10063401
//! expect: moved 2485427
//! expect: short 40:510985484:312:3258
declare const i32Brand: unique symbol
type i32 = number & { readonly [i32Brand]?: never }

const N: i32 = 8
const inside: i32 = 63

function spread(cells: Int16Array, sums: Int32Array, count: i32): void {
  for (let i: i32 = 0; i < count; i++) {
    const a: i32 = cells[i]! & inside
    sums[a] = sums[a]! + i
    sums[a + 1] = sums[a + 1]! + 2 * i
    sums[a + N] = sums[a + N]! + 3 * i
    sums[a + N + 1] = sums[a + N + 1]! + 5 * i
  }
}

function gather(cells: Int16Array, sums: Int32Array, count: i32): number {
  let total: i32 = 0
  for (let i: i32 = 0; i < count; i++) {
    const a: i32 = cells[i]! & inside
    total = (total + sums[a]! * 7 + sums[1 + a]! * 5 + sums[a + N]! * 3 + sums[a + N + 1]!) | 0
  }
  return total
}

function moved(cells: Int16Array, sums: Int32Array, count: i32): number {
  let total: i32 = 0
  for (let i: i32 = 0; i < count; i++) {
    let a: i32 = cells[i]! & inside
    total = (total + sums[a + 1]!) | 0
    a = (a + 3) & inside
    total = (total + sums[a + 1]! * 3) | 0
  }
  return total
}

function digest(values: Int32Array): string {
  let mixed = 7
  for (let i = 0; i < values.length; i++) mixed = (Math.imul(mixed, 31) + values[i]!) | 0
  return `${values.length}:${mixed}:${values[0]}:${values[values.length - 1]}`
}

const cells = new Int16Array(200)
for (let i = 0; i < 200; i++) cells[i] = i * 977 - 9000
const whole = new Int32Array(73)
spread(cells, whole, 200)
console.log('spread', digest(whole))
console.log('gather', gather(cells, whole, 200))
console.log('moved', moved(cells, whole, 200))
const short = new Int32Array(40)
spread(cells, short, 200)
console.log('short', digest(short))
