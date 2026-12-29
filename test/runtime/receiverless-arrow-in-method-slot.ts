//! expect: foobar/bazqux

interface Endpoints {
  func(this: void, value: string): string
  method(this: this, value: string): string
}

function run() {
  const first: Endpoints = { func: (s) => s, method: (s) => s }
  let second: Endpoints
  second = { func: (s) => s, method: (s) => s }
  return first.method('foo') + first.func('bar') + '/' + second.method('baz') + second.func('qux')
}

console.log(run())
