//! expect: phase0
//! expect: 1 0 0 Second
//! expect: A C 0 1 1

declare const enum Phase {
  First,
  Label = 'phase'
}
console.log(Phase['Label'] + Phase.First)

function read() {
  enum State {
    A,
    B,
    C = 1
  }
  const values: any = {}
  for (const key in State) values[key] = (State as any)[key]
  return values
}
const values = read()
console.log(values['0'], values['1'], values.A, values.B, values.C)

function alias() {
  let n = 0
  enum Sequence {
    First = n++,
    Second = First
  }
  console.log(n, Sequence.First, Sequence.Second, Sequence[0])
}
alias()
