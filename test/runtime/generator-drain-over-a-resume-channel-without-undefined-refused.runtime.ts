//! expect-refusal: conversion:undefined->scalar(number)

// `Array.from` steps a generator with no argument, which resumes a paused
// `yield` with `undefined` (ECMA-262 27.5.3.3). A `number` resume channel has
// no `undefined` to hand it, and `0` would answer `a === undefined` with
// false, so the call is refused. A spread over this generator is a type
// error here; without strictNullChecks it reaches the same refusal.

function* g(): Generator<string, void, number> {
  const a = yield 'start'
  yield a === undefined ? 'u' : 'n' + a
}

console.log('from', Array.from(g()).join(','))
