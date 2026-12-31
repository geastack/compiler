// The JSON writer keeps a cursor into the destination's own buffer, so what can
// go wrong is a boundary: a value that ends where the buffer does, an escape on
// either side of the short-string limit, a digit count one past the word a
// number is stored as, a shorter document written over a longer one. Every
// document here is compared with Node's byte for byte.
interface Row {
  id: number
  name: string
  ok: boolean
  tags: string[]
}

let last = ''
let total = 0
const keep = (text: string): void => {
  last = text
  total = (total * 31 + text.length) % 1000003
  for (let at = 0; at < text.length; at++) total = (total * 31 + text.charCodeAt(at)) % 1000003
}

const escapes = ['"', '\\', '\n', '\t', '\b', '\f', '\r', '\u0000', '\u001f', '\u007f', 'é', '€', '😀']
for (let length = 0; length <= 40; length++) {
  const clean = 'abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz'.slice(0, length)
  keep(JSON.stringify(clean))
  keep(JSON.stringify([clean, clean]))
  for (const escape of escapes) {
    for (let at = 0; at <= length; at++) keep(JSON.stringify([clean.slice(0, at) + escape + clean.slice(at)]))
  }
}
console.log('strings', total)

const numbers: number[] = [0, -0, NaN, Infinity, -Infinity, 0.1, -0.5, 1.5e300, 5e-324, 1e21, 1e-7, 123456.789]
for (let power = 1; power <= 1e17; power *= 10) numbers.push(power - 1, power, power + 1, -power, power / 8)
numbers.push(99999999, 100000000, 4294967295, 4294967296, 9007199254740991, 9007199254740992, -9007199254740992)
console.log(JSON.stringify(numbers))
// Every length up to four digits has its own store, and past them the word.
for (let value = 0; value < 11000; value++) keep(JSON.stringify([value, value * 9973]))
console.log('integers', total)

for (let count = 0; count <= 70; count++) {
  const flags: boolean[] = []
  for (let at = 0; at < count; at++) flags.push(at % 3 === 0)
  keep(JSON.stringify(flags))
}
console.log('flags', total)

// Each row is wider than the first, so the width estimate is always short, and
// every inner array asks for room of its own.
const rows: Row[] = []
for (let id = 0; id < 300; id++) {
  const tags: string[] = []
  for (let at = 0; at < id % 7; at++) tags.push('t'.repeat(id % 23))
  rows.push({ id: id * 7919, name: 'n'.repeat(id), ok: id % 2 === 0, tags })
}
keep(JSON.stringify(rows))
console.log('rows', last.length, total)

// One cell, written over by longer and shorter documents in turn.
let text = JSON.stringify(rows)
for (let round = 0; round < 6; round++) {
  text = JSON.stringify(round % 2 === 0 ? rows.slice(0, round) : rows)
  console.log(text.length, text.slice(0, 40), text.slice(-20))
}
const small = { a: 1 }
text = JSON.stringify(small)
console.log(text, text + '!')

const dictionary: Record<string, number[]> = {}
for (let at = 0; at < 50; at++) dictionary['key ' + at + '"'] = [at, at / 2]
keep(JSON.stringify(dictionary))
console.log('dictionary', last.length, total)
console.log(JSON.stringify(rows.slice(5, 8), null, 2))
