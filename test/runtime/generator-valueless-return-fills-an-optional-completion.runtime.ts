// A generator whose TReturn admits `undefined` (`R | void`) completes with
// `undefined` when it falls off its end or runs a bare `return`. The C++
// promise type of such a cursor has `return_value` only, so every valueless
// exit -- and the unreachable one after a `throw` -- hands the completion slot
// its absent value instead of a bare `co_return;`.
//! expect: range 0:false 1:false undefined:true
//! expect: early 1:false undefined:true
//! expect: late 1:false 2:false 7:true
//! expect: returned 0:false 9:true
//! expect: spread 0,1,2 from 0,1,2 mapped 0,2,4 sum 3
//! expect: union true record true text undefined:true
//! expect: method 4:false undefined:true
//! expect: finally 1:false undefined:true cleanup
//! expect: thrown bad only void 2:true
//! expect: never 1:false caught stop
//! expect: mixed undefined:true 3:true big:true
//! expect: generic x:false undefined:true 4:false 4:true
//! expect: override 1:false undefined:true 2:false undefined:true
//! expect: parked 1:false 99:false undefined:true | 1:false 99:false 5:true | 1:false 99:false undefined:true f0 f1 f2

function steps(cursor: Iterator<unknown, unknown, unknown>): string {
  const out: string[] = []
  for (;;) {
    const step = cursor.next()
    out.push(`${step.value}:${step.done}`)
    if (step.done) return out.join(' ')
  }
}

function* range(n: number): Generator<number, number | void, unknown> {
  for (let i = 0; i < n; i++) yield i
}
console.log('range', steps(range(2)))

function* bare(stop: boolean): Generator<number, number | void> {
  yield 1
  if (stop) return
  yield 2
  return 7
}
console.log('early', steps(bare(true)))
console.log('late', steps(bare(false)))

const opened = range(3)
const first = opened.next()
const ended = opened.return(9)
console.log('returned', `${first.value}:${first.done}`, `${ended.value}:${ended.done}`)

let sum = 0
for (const value of range(3)) sum += value as number
console.log(
  'spread',
  [...range(3)].join(','),
  'from',
  Array.from(range(3)).join(','),
  'mapped',
  Array.from(range(3), (x) => (x as number) * 2).join(','),
  'sum',
  sum
)

function* union(): Generator<number, number | null | void> {
  yield 1
}
class Box {
  size = 1
}
function* boxes(): Generator<number, Box | void> {
  yield 1
}
function* text(): Generator<string, string | void> {
  yield 'x'
}
const u = union()
u.next()
const b = boxes()
b.next()
const t = text()
t.next()
console.log('union', u.next().value === undefined, 'record', b.next().value === undefined, 'text', steps(t))

class Counter {
  *count(): Generator<number, number | void> {
    yield this.start
  }
  start = 4
}
console.log('method', steps(new Counter().count()))

const log: string[] = []
function* guarded(): Generator<number, number | void> {
  try {
    yield 1
    return
  } finally {
    log.push('cleanup')
  }
}
console.log('finally', steps(guarded()), log.join(' '))

function* failing(fail: boolean): Generator<number, number> {
  if (fail) throw new Error('bad')
  return 2
}
function* onlyThrows(): Generator<number, number | void> {
  throw new Error('only')
}
const thrown: string[] = []
try {
  failing(true).next()
} catch (e) {
  thrown.push((e as Error).message)
}
try {
  onlyThrows().next()
} catch (e) {
  thrown.push((e as Error).message)
}
const done = failing(false).next()
console.log('thrown', thrown.join(' '), 'void', `${done.value}:${done.done}`)

function stop(): never {
  throw new Error('stop')
}
function* halts(): Generator<number, number> {
  yield 1
  stop()
}
const h = halts()
const before = h.next()
try {
  h.next()
  console.log('never', 'no throw')
} catch (e) {
  console.log('never', `${before.value}:${before.done}`, 'caught', (e as Error).message)
}

function* mixed(n: number): Generator<number, string | number | void> {
  yield 1
  if (n > 1) return 'big'
  if (n > 0) return 3
}
const tails: string[] = []
for (const n of [0, 1, 2]) {
  const cursor = mixed(n)
  cursor.next()
  const end = cursor.next()
  tails.push(`${end.value}:${end.done}`)
}
console.log('mixed', tails.join(' '))

function* echo<T>(x: T, stop: boolean): Generator<T, T | void> {
  yield x
  if (stop) return
  return x
}
console.log('generic', steps(echo('x', true)), steps(echo(4, false)))

class Shape {
  *corners(): Generator<number, number | void> {
    yield 1
  }
}
class Square extends Shape {
  override *corners(): Generator<number, number | void> {
    yield 2
    return
  }
}
const shapes: Shape[] = [new Shape(), new Square()]
console.log('override', shapes.map((shape) => steps(shape.corners())).join(' '))

const parked: string[] = []
function* yieldsInFinally(x: number): Generator<number, number | void> {
  try {
    yield 1
    if (x === 0) return
    if (x === 1) return 5
  } finally {
    yield 99
    parked.push(`f${x}`)
  }
}
console.log('parked', [0, 1, 2].map((x) => steps(yieldsInFinally(x))).join(' | '), parked.join(' '))
