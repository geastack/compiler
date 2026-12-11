// A mapped `Array.from` whose mapper throws closes its generator source with
// `return()` and no value (IfAbruptCloseIterator, ECMA-262 23.1.2.1). When the
// generator's `finally` yields, the close stops there, and the caller's next
// `next()` finishes the generator with that `undefined` completion -- not the
// channel's default-constructed value (`null` for a class `Ref`).
//! expect: optional caught s1 undefined:true
//! expect: union caught u1 undefined:true
//! expect: class caught b1 true:true
//! expect: drained 10,20

class Box {
  n: number
  constructor(n: number) {
    this.n = n
  }
}

function* optional(): Generator<number, string | void> {
  try {
    yield 1
  } finally {
    yield 2
  }
  return 'end'
}

function* union(): Generator<number, number | null | undefined> {
  try {
    yield 1
  } finally {
    yield 2
  }
  return null
}

function* boxed(): Generator<number, Box> {
  try {
    yield 1
  } finally {
    yield 2
  }
  return new Box(3)
}

const o = optional()
try {
  Array.from(o, (v: number) => {
    throw new Error('s' + v)
  })
} catch (e) {
  const step = o.next()
  console.log('optional', 'caught', (e as Error).message, `${step.value}:${step.done}`)
}

const u = union()
try {
  Array.from(u, (v: number) => {
    throw new Error('u' + v)
  })
} catch (e) {
  const step = u.next()
  console.log('union', 'caught', (e as Error).message, `${step.value}:${step.done}`)
}

const b = boxed()
try {
  Array.from(b, (v: number) => {
    throw new Error('b' + v)
  })
} catch (e) {
  const step = b.next()
  console.log('class', 'caught', (e as Error).message, `${step.value === undefined}:${step.done}`)
}

console.log('drained', Array.from(optional(), (v: number) => v * 10).join(','))
