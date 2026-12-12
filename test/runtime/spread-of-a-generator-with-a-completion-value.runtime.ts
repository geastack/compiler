// A spread of a generator, or `Array.from` over one, reads only its elements
// and never resumes it with a value, so a cursor that carries a completion
// value (`Generator<T, R>` with a non-void R) drains the same way a
// `Generator<T>` does. A mapped `Array.from` closes the generator when its
// mapper throws, which needs an R that can hold `undefined`.
//! expect: spread a|b from a,b mapped A-B max 2 sum 3

function* named(): Generator<string, string> {
  yield 'a'
  yield 'b'
  return 'end'
}

function* marked(): Generator<string, string | undefined> {
  yield 'a'
  yield 'b'
  return 'end'
}

function* upTo(n: number): Generator<number, number, unknown> {
  for (let i = 0; i < n; i++) yield i
  return n
}

function sum(...values: number[]): number {
  let total = 0
  for (const value of values) total += value
  return total
}

console.log(
  'spread',
  [...named()].join('|'),
  'from',
  Array.from(named()).join(','),
  'mapped',
  Array.from(marked(), (s) => s.toUpperCase()).join('-'),
  'max',
  Math.max(...upTo(3)),
  'sum',
  sum(...upTo(3))
)
