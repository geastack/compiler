//! expect: sized 4 0
//! expect: copied 3 7
//! expect: windowed 2 5

// A constructor interface stating several construction forms -- a length,
// a source with an optional window, an array of values -- is one value with
// one frame: whatever a cell of it holds satisfies every form, so its
// [[Construct]] takes the union of what each form passes at a position, and a
// position only some forms declare is optional in all of them. The typed
// array constructors are what such interfaces describe; these classes stand
// in for them.
class Sequence {
  values: number[] = []
}

interface SequenceConstructor {
  new (length: number): Sequence
  new (source: Sequence, offset?: number, length?: number): Sequence
  new (values: number[]): Sequence
}

class Narrow extends Sequence {
  constructor(from: number | Sequence | number[], offset?: number, length?: number) {
    super()
    if (typeof from === 'number') this.values = new Array<number>(from).fill(0)
    else if (Array.isArray(from)) this.values = from.slice()
    else this.values = from.values.slice(offset ?? 0, length === undefined ? undefined : (offset ?? 0) + length)
  }
}

class Wide extends Sequence {
  constructor(from: number | Sequence | number[], offset?: number, length?: number) {
    super()
    if (typeof from === 'number') this.values = new Array<number>(from * 2).fill(0)
    else if (Array.isArray(from)) this.values = from.concat(from)
    else this.values = from.values.slice(offset ?? 0, length === undefined ? undefined : (offset ?? 0) + length)
  }
}

const pick = (wide: boolean): SequenceConstructor => (wide ? Wide : Narrow)

const narrow = pick(false)
const wide = pick(true)
const sized = new narrow(4)
console.log('sized', sized.values.length, sized.values[3])
const copied = new wide([7, 8, 9])
const back = new narrow(copied)
console.log('copied', back.values.length / 2, back.values[3])
const windowed = new narrow(new narrow([1, 3, 5, 9]), 1, 2)
console.log('windowed', windowed.values.length, windowed.values[1])
export {}
