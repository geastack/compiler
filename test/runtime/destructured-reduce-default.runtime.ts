// Contextually typed array parameters can run past the end even without
// noUncheckedIndexedAccess. The binding itself must survive until the callee
// tests the argument, including when a present string is empty.
export {}
const append = (chunk: string, from: string, to = from + '*skyOpen') => chunk + '[' + to + ']'
const pairs: string[][] = [['sun', 'day'], ['sky'], ['wind', ''], ['moon']]
// The runtime harness checks indexed access. Only the first position is
// present in every row. The binding test covers the same call without it.
console.log(pairs.reduce((chunk, [from, to]) => append(chunk, from!, to), ''))
//! expect: [day][sky*skyOpen][][moon*skyOpen]

function read([, value]: readonly string[]): string {
  return value === undefined ? 'empty' : value
}
function localDefault([first, second = first + '!']: string[]): string {
  return second
}
function tuple([, value]: [string, string]): number {
  return value.length
}
console.log(read(['short']), read(['first', 'ok']))
console.log(localDefault(['short']), localDefault(['first', 'ok']))
console.log(tuple(['first', 'ok']))
//! expect: empty ok
//! expect: short! ok
//! expect: 2
