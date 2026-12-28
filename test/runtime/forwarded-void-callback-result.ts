//! expect: direct
//! expect: indirect
//! expect: 42
//! emitted-lacks: gea::Value::box

function direct() {
  function invoke<A extends any[]>(fn: (...args: A) => void, ...args: A) {
    return fn(...args)
  }
  return invoke((value: string) => value, 'direct')
}

function indirect() {
  function invoke<A extends any[]>(source: { run: (...args: A) => void }, ...args: A) {
    const fn = source.run
    return fn(...args)
  }
  return invoke({ run: (value: string) => value }, 'indirect')
}

function numeric() {
  function invoke(fn: (n: number) => void, n: number) {
    return fn(n)
  }
  return invoke((value: number) => value + 1, 41)
}

const first = direct()
const second = indirect()
console.log(first)
console.log(second)
console.log(numeric())

export {}
