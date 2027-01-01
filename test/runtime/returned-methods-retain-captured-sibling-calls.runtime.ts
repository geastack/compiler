function makeCounter(initial: number) {
  let count = initial
  function record() {
    count++
    console.log(count)
  }
  function reset() {
    record()
    count = initial
  }
  function advance(dt: number) {
    record()
    if (dt > 2) reset()
  }
  return { advance, reset }
}

export function makeStep() {
  const left = makeCounter(1),
    right = makeCounter(8)
  return (dt: number) => {
    if (dt < 0) {
      left.reset()
      right.reset()
    } else {
      left.advance(dt)
      right.advance(dt)
    }
  }
}

const step = makeStep()
step(-1)
step(1)
step(3)

//! expect: 2
//! expect: 9
//! expect: 2
//! expect: 9
//! expect: 3
//! expect: 4
//! expect: 10
//! expect: 11
