//! expect: caught boom 1
//! expect: after undefined true
//! expect: exhausted undefined true

// IteratorClose suspends in finally. The pending return carries undefined
// through the next resume, even though the declared return type is string.

function* g(): Generator<number, string> {
  try {
    yield 1
  } finally {
    yield 2
  }
  return 'end'
}

const it = g()
try {
  Array.from(it, (v: number) => {
    throw new Error('boom ' + v)
  })
} catch (e) {
  console.log('caught', (e as Error).message)
}
const step = it.next()
console.log('after', step.value, step.done)
const exhausted = it.next()
console.log('exhausted', exhausted['value'], exhausted.done)
