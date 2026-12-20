// A no-argument resumption sends `undefined` into the paused `yield`
// (ECMA-262 27.5.3.3). Without strictNullChecks a class or record resume type
// is a bare reference, whose empty value is `null`, so a spread, an
// `Array.from` (mapped or not), a `for...of`, array destructuring and a bare
// `next()` must each hand the yield `undefined` rather than that `null`, and a
// module variable assigned that `undefined` must still read it back.
//! expect: spread u
//! expect: fresh start,u,u
//! expect: bare u undefined
//! expect: null u
//! expect: sent box null
//! expect: from start,u,u
//! expect: forof start,u,u
//! expect: destructure start u u
//! expect: shape u
//! expect: mapped start!,u!,u!
//! expect: shape-sent k3 k4
//! expect: counter 0,100,1,100,2,100
//! expect: counter-sent 300 1,100,2,100
//! expect: finally t1,try:u,f1,fin:u
//! expect: method h,hu
//! expect: module u
//! expect: module-read u
//! expect: module-spread start,u
//! expect: module-spread-read u
//! expect: module-from start,u

class Box {
  n = 1
}
interface Shape {
  k: number
}

function show(v: Box): string {
  return v === undefined ? 'u' : v === null ? 'null' : 'box'
}

function* boxes(): Generator<string, void, Box> {
  const a = yield 'start'
  const b = yield show(a)
  yield show(b)
}

const primed = boxes()
primed.next()
primed.next(new Box())
console.log('spread', [...primed].join(','))
console.log('fresh', [...boxes()].join(','))
const bare = boxes()
bare.next()
bare.next(new Box())
console.log('bare', bare.next().value, bare.next().value)
const sentNull = boxes()
sentNull.next()
sentNull.next(null)
console.log('null', sentNull.next().value)
const sent = boxes()
sent.next()
console.log('sent', sent.next(new Box()).value, sent.next(null).value)
console.log('from', Array.from(boxes()).join(','))
const forOf: string[] = []
for (const s of boxes()) forOf.push(s)
console.log('forof', forOf.join(','))
const [d1, d2, d3] = boxes()
console.log('destructure', d1, d2, d3)

function* shapes(): Generator<string, void, Shape> {
  const a = yield 'start'
  const b = yield a === undefined ? 'u' : 'k' + a.k
  yield b === undefined ? 'u' : 'k' + b.k
}
const shaped = shapes()
shaped.next()
shaped.next({ k: 2 })
console.log('shape', [...shaped].join(','))
console.log('mapped', Array.from(shapes(), (s) => s + '!').join(','))
const shapeSent = shapes()
shapeSent.next()
console.log('shape-sent', shapeSent.next({ k: 3 }).value, shapeSent.next({ k: 4 }).value)

function* counter(): Generator<number, void, Box> {
  for (let i = 0; i < 3; i++) {
    const r = yield i
    yield r === undefined ? 100 : r === null ? 200 : 300
  }
}
console.log('counter', [...counter()].join(','))
const counted = counter()
counted.next()
console.log('counter-sent', counted.next(new Box()).value, [...counted].join(','))

function* guarded(): Generator<string, void, Box> {
  try {
    const a = yield 't1'
    yield 'try:' + show(a)
  } finally {
    const b = yield 'f1'
    yield 'fin:' + show(b)
  }
}
console.log('finally', [...guarded()].join(','))

class Host {
  tag = 'h';
  *gen(): Generator<string, void, Box> {
    const a = yield this.tag
    yield this.tag + show(a)
  }
}
console.log('method', [...new Host().gen()].join(','))

let held: Box | null | undefined
function showHeld(v: Box | null | undefined): string {
  return v === undefined ? 'u' : v === null ? 'null' : 'box'
}
function* holds(): Generator<string, void, Box> {
  held = yield 'start'
  yield showHeld(held)
}
const holding = holds()
holding.next()
console.log('module', holding.next().value)
console.log('module-read', showHeld(held))
held = new Box()
console.log('module-spread', [...holds()].join(','))
console.log('module-spread-read', showHeld(held))
held = new Box()
console.log('module-from', Array.from(holds()).join(','))
