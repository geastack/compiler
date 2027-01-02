type Listener = (left: number, right: number) => void

const listeners: Listener[] = []
const seen: string[] = []
const listen = (listener: Listener): void => {
  listeners.push(listener)
}

listen(async (left) => {
  seen.push(`async ${left}`)
})
listen((left) => {
  seen.push(`sync ${left}`)
})
for (const listener of listeners) listener(1, 2)
console.log(seen.join(' '))

//! expect: async 1 sync 1
//! emitted-has: gea::detail::watchDiscardedResult(
