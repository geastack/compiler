//! expect: 1,2,3,4,5 4,2 1,3 1,3,5
//! expect: false true true false
//! expect: 11 22 33 44
//! expect: 1,3,4,5 1,3,4,5
//! expect: primitive false
//! emitted-lacks: gea::Value::box
/// <reference lib="esnext.collection" />

export {}
const primitive = 3 as any
console.log('primitive', primitive instanceof Set)
const left = new Set([1, 2, 3, 4])
const right = new Set([4, 2, 5])
console.log(
  [...left.union(right)].join(','),
  [...left.intersection(right)].join(','),
  [...left.difference(right)].join(','),
  [...left.symmetricDifference(right)].join(',')
)
console.log(left.isSubsetOf(right), left.isSupersetOf(new Set([2, 4])), left.isDisjointFrom(new Set([5])), left.isDisjointFrom(right))
let pairs = ''
for (const [key, value] of left.entries()) pairs += (pairs === '' ? '' : ' ') + key + value
console.log(pairs)
const cursor = left.keys()
left.delete(2)
left.add(5)
console.log([...cursor].join(','), [...left.values()].join(','))

//! expect: empty 4 4 0 0 true false true
const empty = new Set([])
console.log(
  'empty',
  empty.union(left).size,
  left.union(empty).size,
  left.intersection(empty).size,
  empty.intersection(left).size,
  empty.isSubsetOf(left),
  empty.isSupersetOf(left),
  empty.isDisjointFrom(left)
)

//! expect: exhausted false true true
const mutable = new Set([1])
const values = mutable.values()
const first = values.next().done!
const exhausted = values.next().done!
mutable.add(2)
console.log('exhausted', first, exhausted, values.next().done!)
