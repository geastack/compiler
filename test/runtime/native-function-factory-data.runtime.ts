//! expect: 4
//! expect: 8
//! expect: 11
//! expect: 8

export {}

function make(initial: number) {
  const handler = (by: number) => (initial += by)
  handler.pixels = new Float32Array([initial, initial + 1])
  handler.enabled = () => initial > 0
  handler.reset = (value: number) => {
    initial = value
  }
  return handler
}

function advance(handler: ReturnType<typeof make>) {
  if (handler.enabled()) handler.reset(handler.pixels[0]!)
  return handler(1)
}

// The two results have the same source identity, but independent own tables.
const first = make(3)
const second = make(7)
console.log(advance(first))
console.log(advance(second))
first.pixels[0] = 10
console.log(advance(first))
console.log(advance(second))
