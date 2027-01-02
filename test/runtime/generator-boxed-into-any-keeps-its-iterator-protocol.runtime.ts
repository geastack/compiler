//! expect: 3 undefined
//! expect: fin
//! expect: 1 false true
//! expect: fin
//! expect: 7 true
//! expect: true
//! expect: caught x
//! expect: 9
//! expect: fin
//! expect: true

interface Options {
  rows: (...args: any[]) => any
}
const first = (options: Options): any => {
  const rows: any = options.rows
  return rows(3)
}
const typed = first({
  *rows(n) {
    try {
      yield [n]
    } finally {
      console.log('fin')
    }
  }
})
const head = typed.next()
console.log(head.value[0], head.value[1])
typed.return()

const keep = (...values: any[]): any => values[0]
const boxed: any = keep(function* (): Generator<any> {
  try {
    yield 1
    yield 2
  } catch (error) {
    console.log('caught', error)
    yield 9
  } finally {
    console.log('fin')
  }
})
const returned = boxed()
const step = returned.next()
console.log(step.value, step.done, returned[Symbol.iterator]() === returned)
const finished = returned.return(7)
console.log(finished.value, finished.done)
console.log(returned.next().done)
const thrown = boxed()
thrown.next()
console.log(thrown.throw('x').value)
console.log(thrown.next().done)
