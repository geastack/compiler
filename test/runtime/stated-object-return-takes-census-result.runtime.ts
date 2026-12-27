// A return annotation that states nothing (`object`, `object | null`) is one
// the return census replaces on the signature side, with what the body
// returns. The call's own checker type is that same vacuous annotation, so the
// call and its signature were published disagreeing and the producer refused
// ("invocation result ... disagrees with selected return type"), as at
// gea-threejs WebGLBackend's `handle( gl.createTexture(), ... )` and
// `binding( gl, key )`. The call now takes the census answer, as it does for
// an `any` return.
class Box {
  readonly id: number
  constructor(id: number) {
    this.id = id
  }
}
let next = 0
const make = (): Box | null => (next++ % 3 === 2 ? null : new Box(next))
function handle(result: object | null, kind: string): object {
  if (!result) throw new Error('could not allocate ' + kind)
  return result
}
function binding(value: unknown): object | null {
  return value !== null && typeof value === 'object' ? value : null
}
const first = handle(make(), 'box')
const second = binding(make())
const third = binding(make())
console.log(first instanceof Box, second instanceof Box, third === null)
try {
  handle(null, 'nothing')
} catch (error) {
  console.log(error instanceof Error ? error.message : 'unknown')
}
//! expect: true true true
//! expect: could not allocate nothing
export {}
