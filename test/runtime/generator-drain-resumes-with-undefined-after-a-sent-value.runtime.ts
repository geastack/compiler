// A no-argument resumption sends `undefined` into the paused `yield`
// (ECMA-262 27.5.3.3 GeneratorResume with an undefined value), even when an
// earlier `next(v)` sent a value through the same generator. A spread, an
// `Array.from` (mapped or not), a `for...of`, array destructuring and a bare
// `next()` must each resume with `undefined`, not with the value `next(7)` left.
//! expect: spread u,u
//! expect: from u,u
//! expect: mapped u!,u!
//! expect: forof u,u
//! expect: destructure u u
//! expect: bare u u
//! expect: sent 8 u
//! expect: first s u
//! expect: string 2,3
//! expect: union undefined

function show(sent: number | undefined): string {
  return sent === undefined ? 'u' : String(sent)
}

function* echo(): Generator<string, string | undefined, number | undefined> {
  const a = yield 's'
  const b = yield show(a)
  const c = yield show(b)
  yield show(c)
  return 'end'
}

function primed(): Generator<string, string | undefined, number | undefined> {
  const it = echo()
  it.next()
  it.next(7)
  return it
}

console.log('spread', [...primed()].join(','))
console.log('from', Array.from(primed()).join(','))
console.log('mapped', Array.from(primed(), (s) => s + '!').join(','))
const forOf: string[] = []
for (const s of primed()) forOf.push(s)
console.log('forof', forOf.join(','))
const [first, second] = primed()
console.log('destructure', first, second)

const bare = primed()
console.log('bare', bare.next().value, bare.next(undefined).value)

const sentAgain = primed()
console.log('sent', sentAgain.next(8).value, sentAgain.next().value)

// The value a first `next(v)` sends is discarded: no `yield` is paused yet.
const started = echo()
console.log('first', started.next(9).value, started.next().value)

function* words(): Generator<number, void, string | undefined> {
  const a = yield 0
  yield a === undefined ? 1 : a.length
  const b = yield 2
  yield b === undefined ? 3 : b.length
}
const w = words()
w.next()
w.next('abcd')
console.log('string', [...w].join(','))

function* mixed(): Generator<string, void, number | string | undefined> {
  const a = yield 'a'
  const b = yield typeof a
  yield typeof b
}
const m = mixed()
m.next()
m.next('x')
console.log('union', [...m].join(','))
