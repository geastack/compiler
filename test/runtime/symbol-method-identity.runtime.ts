export {}
const s = Symbol('value')
console.log(s.toString(), s.valueOf() === s, Symbol(undefined).toString())
console.log(Symbol.iterator.toString(), Symbol('').description === '')
//! expect: Symbol(value) true Symbol()
//! expect: Symbol(Symbol.iterator) true
