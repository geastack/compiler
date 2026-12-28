//! expect: true false 12 false
//! expect: false true false
//! expect: 2 false false
/// <reference lib="es2023.collection" />

export {}
const first = Symbol('entry')
const alias = first
const second = Symbol('entry')
const keys = new WeakSet<symbol>()
const values = new WeakMap<symbol, number>()
keys.add(first)
values.set(first, 12)
console.log(keys.has(alias), keys.has(second), values.get(alias), values.has(second))
keys.delete(alias)
console.log(keys.has(first), values.delete(first), values.has(alias))
const registered = Symbol.for('entry')
let errors = 0
try {
  keys.add(registered)
} catch {
  errors++
}
try {
  values.set(registered, 20)
} catch {
  errors++
}
console.log(errors, keys.has(registered), values.has(registered))
