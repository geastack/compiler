// A no-argument resumption sends `undefined` into the paused `yield`
// (ECMA-262 27.5.3.3). A resume type such as `Box | null | void` is a union
// whose `undefined` arm need not come first, so a drain and a bare `next()`
// must hand the yield that arm, not the union's default one (`null` here).
//! expect: box u
//! expect: box-fresh s,u,u
//! expect: number u
//! expect: number-bare u
//! expect: number-forof s,u,u
//! expect: number-from s,u,u

class Box {
  n = 1
}

function show(v: unknown): string {
  return v === undefined ? 'u' : v === null ? 'null' : v instanceof Box ? 'box' : typeof v + ':' + String(v)
}

function* boxes(): Generator<string, void, Box | null | void> {
  const a = yield 's'
  const b = yield show(a)
  yield show(b)
}
const primed = boxes()
primed.next()
primed.next(new Box())
console.log('box', [...primed].join(','))
console.log('box-fresh', [...boxes()].join(','))

function* numbers(): Generator<string, void, number | null | void> {
  const a = yield 's'
  const b = yield show(a)
  yield show(b)
}
const sentNull = numbers()
sentNull.next()
sentNull.next(null)
console.log('number', [...sentNull].join(','))
const bare = numbers()
bare.next()
bare.next(3)
console.log('number-bare', bare.next().value)
const forOf: string[] = []
for (const s of numbers()) forOf.push(s)
console.log('number-forof', forOf.join(','))
console.log('number-from', Array.from(numbers()).join(','))
