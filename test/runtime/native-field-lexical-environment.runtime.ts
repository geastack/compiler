//! expect: b e

export {}

function evaluate() {
  function pick(...args: string[]) {
    return args[1]
  }
  function test(...args: string[]) {
    const C = class Foo {
      field = pick(...args)
    }
    return new C().field
  }
  console.log(test('a', 'b', 'c'), test('d', 'e', 'f'))
}
evaluate()
