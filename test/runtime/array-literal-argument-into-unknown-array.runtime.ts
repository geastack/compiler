//! expect: 3 p,q,3
//! expect: 3 1,a,b
//! expect: same true 2
//! expect: kept 4 p,q,3,added

// An array literal written in an argument list is the only reference to that
// array, so a formal of another element carrier (`unknown[]` here, whose calls
// disagree about the element) can take it rebuilt at its own element: the
// callee's writes, and anything it keeps, land in the one array there is. Each
// element still crosses by identity -- a boxed object is the same object.
class Token {
  readonly text: string
  constructor(text: string) {
    this.text = text
  }
}

let kept: unknown[] = []
function count(values: unknown[]): number {
  kept = values
  return values.length
}

function describe(values: unknown[]): string {
  return values.map((value) => (value instanceof Token ? value.text : String(value))).join(',')
}

const letters: string[] = ['a', 'b']
console.log(count(['p', 'q', 3]), describe(kept))
kept.push('added')
const first = kept
console.log(count([1, ...letters]), describe(kept))
const token = new Token('t')
console.log('same', count([token, 'x']) === 2 && kept[0] === token, kept.length)
console.log('kept', first.length, describe(first))
export {}
