// A recursive reflection walk gets both data objects and live class instances.
// The same declared keys do not imply the same immediate prototype.
export {}
class Swatch {
  red = 1
}
class Gradient extends Swatch {
  green = 2
}
function ordinary(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false
  return Object.getPrototypeOf(value) === Object.prototype
}
function exotic(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false
  return Object.prototype !== Object.getPrototypeOf(value)
}
const color = new Swatch()
const plain = { red: 1 }
const gradient = new Gradient()
const bare: Record<string, number> = Object.create(null)
const dictionary: Record<string, number> = { red: 2 }
console.log(ordinary(plain), ordinary(color), ordinary(gradient), ordinary([1]))
console.log(exotic(plain), exotic(color), exotic(gradient), exotic([1]))
console.log(ordinary(dictionary), ordinary(bare), ordinary(Object.create(null)))
//! expect: true false false false
//! expect: false true true true
//! expect: true false false
