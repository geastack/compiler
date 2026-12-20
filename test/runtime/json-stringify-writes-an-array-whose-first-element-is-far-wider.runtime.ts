// The writer sizes an array's output from its first element. A first element
// far wider than the rest must not size the rest by its width: a megabyte
// ahead of a million numbers would ask for a terabyte.
class Wide {
  toJSON(): string {
    return 'x'.repeat(1_000_000)
  }
}
const asked: any[] = []
asked.push(new Wide())
const plain: string[] = ['x'.repeat(1_000_000)]
for (let index = 0; index < 1_000_000; index++) {
  asked.push(1)
  plain.push('a')
}
console.log(JSON.stringify(asked).length)
console.log(JSON.stringify(plain).length)
//! expect: 3000004
//! expect: 5000004
