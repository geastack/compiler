//! expect: [ 'h', 'é', 'y' ] [ 1, 2 ] [ 'x', 'y' ] [ 2, 4 ]
//! expect: [ 1, 2 ] [ [ 1, 2 ] ]
//! expect: closed
//! expect: [ 1, 9, 25 ]
//! expect: closed
//! expect: [ 3, 4 ]
//! expect: closed
//! expect: 6
//! expect: closed
//! expect: closed
//! expect: closed
//! expect: 5 true false
//! expect: closed
//! expect: [ 1, -1, 2 ]
//! expect: 1 0
//! expect: 2 1
//! expect: closed

const text: any = 'héy'
const list: any = [1, 2]
const like: any = { length: 2, 0: 'x', 1: 'y' }
const set: any = new Set([1, 2])
const map: any = new Map([[1, 2]])
console.log(
  Array.from(text),
  Array.from(list),
  Array.from(like),
  Array.from(list, (v: any) => v * 2)
)
console.log(Array.from(set), Array.from(map))
function* count(): Generator<number> {
  try {
    for (let i = 1; ; i++) yield i
  } finally {
    console.log('closed')
  }
}
const through = (value: any): any => value
const numbers = (): any => through(count())
console.log(
  numbers()
    .map((x: number) => x * x)
    .filter((x: number) => x % 2 === 1)
    .take(3)
    .toArray()
)
console.log(numbers().drop(2).take(2).toArray())
console.log(
  numbers()
    .take(3)
    .reduce((p: number, q: number) => p + q)
)
console.log(
  numbers().find((x: number) => x > 4),
  numbers().some((x: number) => x > 2),
  numbers()
    .take(2)
    .every((x: number) => x < 2)
)
console.log(
  numbers()
    .flatMap((x: number) => [x, -x])
    .take(3)
    .toArray()
)
numbers()
  .take(2)
  .forEach((x: number, i: number) => console.log(x, i))
