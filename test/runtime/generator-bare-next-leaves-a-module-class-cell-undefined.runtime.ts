// A no-argument resumption sends `undefined` into the paused `yield`
// (ECMA-262 27.5.3.3) even where `TNext` is a bare class, and a module
// variable assigned it holds `undefined` (ECMA-262 6.1.1): a read inside the
// generator, a read after the resumption returned and a `!` read each see it.
//! expect: read u u
//! expect: asserted u u

class Box {
  n = 1
}
function show(v: Box | null | undefined): string {
  return v === undefined ? 'u' : v === null ? 'null' : 'box'
}
function bare(v: Box): string {
  return v === undefined ? 'u' : v === null ? 'null' : 'box'
}

let held: Box | null | undefined
function* holds(): Generator<string, void, Box> {
  held = yield 'start'
  yield show(held)
}
const holding = holds()
holding.next()
console.log('read', holding.next().value, show(held))

let asserted: Box | undefined
function* asserts(): Generator<string, void, Box> {
  asserted = yield 'start'
  yield bare(asserted!)
}
const asserting = asserts()
asserting.next()
console.log('asserted', asserting.next().value, bare(asserted!))
