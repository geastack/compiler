//! expect: particle=2.1000001430511475
//! expect: length=2.459674835205078
//! expect: scaled=3.3000001907348633
//! expect: sum=0.6000000238418579
//! expect: mixed=3.6300002098083497
//! expect: literal=3.630000352859497
//! emitted-has: std::sqrt(static_cast<float>
//! emitted-has: float px
//! emitted-has: gea::float32Product
// `f32` is a carrier, not only a local's storage: a class field, an interface
// field, a parameter, a return and an array element annotated `f32` are each a
// C++ `float`, and a value crossing into one rounds to float32 there
// (`scaled`'s `1.1` and `3` round as they are passed). Arithmetic among them
// stays single precision (`particle`, `magnitude`'s sum of squares) and takes a
// literal at float32 (`literal`'s `* 1.1`); a Number variable meeting an `f32` is
// double arithmetic again (`mixed`).
declare const f32Brand: unique symbol
type f32 = number & { readonly [f32Brand]?: never }

class Particle {
  px: f32 = 0.1
  vx: f32 = 0.2
  step(): void {
    this.px = this.px + this.vx
  }
}

interface Point {
  x: f32
  y: f32
}

const magnitude = (point: Point): f32 => Math.sqrt(point.x * point.x + point.y * point.y)

const scale = (value: f32, factor: f32): f32 => value * factor

const ratio = (tenths: number): number => tenths / 10

const total = (values: f32[]): f32 => {
  let sum: f32 = 0
  for (const value of values) sum = sum + value
  return sum
}

const particle = new Particle()
for (let turn = 0; turn < 10; turn++) particle.step()
const values: f32[] = [0.1, 0.2, 0.3]

console.log(`particle=${particle.px}`)
console.log(`length=${magnitude({ x: 1.1, y: 2.2 })}`)
console.log(`scaled=${scale(1.1, 3)}`)
console.log(`sum=${total(values)}`)
console.log(`mixed=${scale(1.1, 3) * ratio(11)}`)
console.log(`literal=${scale(1.1, 3) * 1.1}`)
