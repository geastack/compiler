//! expect: third=0.3333333432674408
//! expect: tenth=1.0000001192092896
//! expect: cube=1.3310000896453857 double=1.3310000000000004
//! expect: scaled=2.75
//! expect: half=2.5
//! emitted-has: gea::float32Product
// A binding annotated `f32` (the branded Number `@geastack/core` declares) is
// held in a C++ `float`: the program accepted single precision for it, as `i32`
// accepts integer semantics. A store rounds to float32 (`third`); arithmetic
// among float32 values an `f32` reaches computes in single precision whatever
// its uses (`cube` is two rounded multiplies where the unannotated Number keeps
// every digit), taking a literal at float32 (`tenth`'s `0.1`, `scaled`'s `2.5`);
// and an `f32` cell holding only integers for a while is still a float cell,
// never the integer census's (`half`).
declare const f32Brand: unique symbol
type f32 = number & { readonly [f32Brand]?: never }

const third = (): number => {
  const value: f32 = 1 / 3
  return value
}

const tenth = (): number => {
  let sum: f32 = 0
  for (let turn = 0; turn < 10; turn++) sum = sum + 0.1
  return sum
}

const cube = (seed: number): number => {
  const side: f32 = seed
  const volume: f32 = side * side * side
  return volume
}

const scaled = (seed: number): number => {
  const side: f32 = seed
  const result = side * 2.5
  return result
}

const half = (): number => {
  let count: f32 = 0
  for (let turn = 0; turn < 5; turn++) count = count + 1
  count = count / 2
  return count
}

console.log(`third=${third()}`)
console.log(`tenth=${tenth()}`)
console.log(`cube=${cube(1.1)} double=${1.1 * 1.1 * 1.1}`)
console.log(`scaled=${scaled(1.1)}`)
console.log(`half=${half()}`)
