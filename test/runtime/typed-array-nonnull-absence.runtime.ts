//! expect: true true false false NaN
//! expect: false true true true 1
//! expect: guarded 1
//! expect: undefined
//! emitted-lacks: ->elementForNumber(
export {}

const values = new Uint8Array([0])

function mixed(index: number): void {
  // The assertion is erased. A missing element remains undefined until a
  // particular operator converts it, including after storage in a local.
  const value = values[index]!
  console.log(value === undefined, value === value, value === 0, value < 1, (value | 1) + value)
  if (value !== undefined) console.log('guarded', value + 1)
}

mixed(1)
mixed(0)

function stringify(index: number): void {
  const value = values[index]!
  console.log(String(value))
}

stringify(1)
