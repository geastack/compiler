//! expect: fn true true
//! expect: other 3
//! expect: refused true

// `Function.prototype.toString.call(value)` reads a callable's source text
// whatever the receiver's static type says, as a cache key fingerprinting
// the functions it is handed does. A receiver that is not callable is the
// borrowed algorithm's TypeError, never another object's own `toString`.
const fingerprint = (value: unknown): string => {
  switch (typeof value) {
    case 'function':
      return Function.prototype.toString.call(value)
    case 'number':
      return 'other ' + value
    default:
      return 'none'
  }
}
function double(x: number): number {
  return x * 2
}
const text = fingerprint(double)
console.log('fn', text.includes('double'), text.includes('x * 2'))
console.log(fingerprint(3))
const strict = (value: unknown): string => Function.prototype.toString.call(value)
try {
  console.log('read', strict({ toString: () => 'not a function' }))
} catch (error) {
  console.log('refused', error instanceof TypeError)
}
export {}
