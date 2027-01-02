//! expect: [ 1, 'x' ] []
//! expect: { list: [ 2 ] } { list: [] }
//! expect: [ 1, 2 ]

const options: any = { start: () => [], nested: () => ({ list: [] }) }
const first = options.start()
first.push(1)
first.push('x')
console.log(first, options.start())
const nested = options.nested()
nested.list.push(2)
console.log(nested, options.nested())
const reduce = (o: { start: any; step: (acc: any, v: any) => any }): any => {
  let acc = o.start()
  for (const v of [1, 2]) acc = o.step(acc, v)
  return acc
}
console.log(
  reduce({
    start: () => [],
    step: (acc, v) => {
      acc.push(v)
      return acc
    }
  })
)
