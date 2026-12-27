//! expect: true
//! expect: 2
//! expect: 9
//! expect: true

export {}

class Target {
  amount: number
  constructor(amount: number) {
    this.amount = amount
  }
}
interface Action {
  (change: number): void
  initial: { amount: number }
  active: Target | false
}

const actions = new WeakMap<Target, Action>()

function action(target: Target): Action {
  if (actions.has(target)) return actions.get(target)!
  const active = target.amount > 0 && target
  const run = (change: number) => {
    target.amount += change
  }
  run.initial = { amount: target.amount }
  run.active = active
  actions.set(target, run)
  return run
}

const first = new Target(2)
const second = new Target(-3)
const held = action(first)
const other = action(second)
const cached = action(first)
cached(7)
console.log(cached === held)
console.log(cached.initial.amount)
console.log(held.active && held.active.amount)
console.log(other.active === false)
