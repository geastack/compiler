//! expect: loop=two\one\
//! expect: forms=a-p <ama> as a.sa cac f-a
// A template assigned to the string it reads, past its head:
// `tail = `${part.slice(1)}\\${tail}`` (a Windows path resolver building its
// tail one segment at a time). Building in place adopted the head into `tail`
// and then appended the overwritten `tail`, so every iteration doubled the
// newest segment instead of prepending it. The `join` head of
// string-store-reads-its-own-target.runtime.js is the same store spelled
// through an array; this pins the template and `+` spellings, in a loop and
// straight-line, including the target as the head (a pure append) and inside
// a compound assignment.

function build(parts: string[]): string {
  let tail = ''
  for (const part of parts) tail = `${part.slice(1)}\\${tail}`
  return tail
}
console.log('loop=' + build(['xone', 'xtwo']))

function forms(x: string): string {
  let plain = 'p'
  plain = `${x}-${plain}`
  let middle = 'm'
  middle = `<${x}${middle}${x}>`
  let sum = 's'
  sum = x + sum
  let mixed = 's'
  mixed = x + '.' + mixed + x
  let compound = 'c'
  compound += `${x}${compound}`
  let head = 'f'
  head = `${head}-${x}`
  return [plain, middle, sum, mixed, compound, head].join(' ')
}
console.log('forms=' + forms('a'))
