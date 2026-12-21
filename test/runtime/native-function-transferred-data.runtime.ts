//! expect: 3
//! expect: 11
//! expect: 6
//! expect: 14

export {}

function make(initial: number) {
  const values = new Float32Array([initial])
  const step = (increment: number) => {
    values[0] = values[0]! + increment
  }
  step.values = values
  return step
}

type Step = ReturnType<typeof make>

class Runners {
  steps: Step[] = []
  entries: { step: Step }[] = []
  add(initial: number) {
    this.steps.push(make(initial))
    this.entries.push({ step: make(initial + 1) })
  }
  run() {
    for (const step of this.steps) step(2)
    for (const { step } of this.entries) step(4)
  }
}

function optional(skip: boolean) {
  const step = skip ? null : make(7)
  return (amount: number) => {
    if (!skip) step!(amount)
  }
}

const runners = new Runners()
runners.add(1)
runners.add(9)
runners.run()
optional(false)(1)
optional(true)(2)
console.log(runners.steps[0]!.values[0])
console.log(runners.steps[1]!.values[0])
console.log(runners.entries[0]!.step.values[0])
console.log(runners.entries[1]!.step.values[0])
