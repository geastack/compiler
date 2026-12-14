// @ts-nocheck

export {}

function record(values) {
  console.log(values.length)
  console.log(typeof values[0])
}

function forward(value) {
  record([value])
}

record(['direct', 'literal'])
forward(42)
record('split words'.split(' '))
//! expect: 2
//! expect: string
//! expect: 1
//! expect: number
//! expect: 2
//! expect: string
//! emitted-has: appendRangeConvertedReleasing
