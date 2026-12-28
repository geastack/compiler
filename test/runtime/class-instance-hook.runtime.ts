/// <reference lib="esnext" />
export {}
function membership() {
  let observations = 0
  class Brand {
    static [Symbol.hasInstance](candidate: unknown) {
      observations++
      return false
    }
  }
  const value = new Brand()
  const first = value instanceof Brand
  Brand[Symbol.hasInstance] = () => true
  const second = value instanceof Brand
  console.log(first, second, observations)
}
membership()
//! expect: false true 1
