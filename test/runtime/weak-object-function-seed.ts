//! expect: true true true true
//! expect: 1 2 3 4
//! expect: true false true false
//! emitted-lacks: gea::Value::box
export {}

const ref = {}
const f = () => {}
const direct = new WeakSet([ref, f])
const wrapped = new WeakSet(new Set([ref, f]))
const map = new WeakMap([
  [ref, 1],
  [f, 2]
])
const copy = new WeakMap(
  new Map([
    [ref, 3],
    [f, 4]
  ])
)
console.log(direct.has(ref), direct.has(f), wrapped.has(ref), wrapped.has(f))
console.log(map.get(ref), map.get(f), copy.get(ref), copy.get(f))
console.log(direct.delete(f), direct.has(f), map.delete(f), map.has(f))
