//! expect: 1 one
//! expect: 2 two
//! expect: 4 expanded
// The active arm selects a Function object with its own mutable metadata.
type Callback = ((a: number) => number) | ((a: number, b: number) => number)
function inspect(callback: Callback): void {
  console.log(callback.length, callback.name)
}
function one(a: number): number {
  return a
}
function two(a: number, b: number): number {
  return a + b
}
inspect(one)
inspect(two)
Object.defineProperty(two, 'length', { value: 4 })
Object.defineProperty(two, 'name', { value: 'expanded' })
inspect(two)
export {}
