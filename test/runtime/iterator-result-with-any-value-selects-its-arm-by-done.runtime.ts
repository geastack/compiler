export {}
const row = (id: number): any => JSON.parse('{"id":' + id + '}')
interface Rows extends Iterable<any> {
  next(): IteratorResult<any, any>
  return(): IteratorResult<any, any>
  [Symbol.iterator](): Rows
}
const rows = (finish: boolean): Rows => {
  let read = 0
  const cursor: Rows = {
    next(): IteratorResult<any, any> {
      read += 1
      const done = read > 3
      if (!finish) return { done, value: done ? null : row(read) }
      if (done) return { done: true, value: null }
      return { done: false, value: row(read) }
    },
    return(): IteratorResult<any, any> {
      return { done: true, value: null }
    },
    [Symbol.iterator](): Rows {
      return cursor
    }
  }
  return cursor
}
console.log('literal', [...rows(true)].length)
console.log('computed', [...rows(false)].length)
let total = 0
for (const entry of rows(true)) total += entry.id as number
console.log('for-of', total)
const cursor = rows(true)
let steps = 0
for (let step = cursor.next(); !step.done; step = cursor.next()) steps += step.value.id as number
console.log('manual', steps)
const last = cursor.next()
console.log('last', last.done, last.value)
//! expect: literal 3
//! expect: computed 3
//! expect: for-of 6
//! expect: manual 6
//! expect: last true null
