//! expect-refusal: conversion:undefined->string

// A mapped `Array.from` closes its generator source with `return()` and no
// value when the mapper throws, and a held cursor reads that `undefined`
// completion back on its next `next()`. A `string` completion channel has no
// `undefined` to hold, so the call is refused, as a `for`-`of` over the same
// generator is.

function* g(): Generator<number, string> {
  try {
    yield 1
  } finally {
    yield 2
  }
  return 'end'
}

const it = g()
try {
  Array.from(it, (v: number) => {
    throw new Error('boom ' + v)
  })
} catch (e) {
  console.log('caught', (e as Error).message)
}
const step = it.next()
console.log('after', step.value, step.done)
