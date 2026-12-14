// @ts-nocheck

export {}

const fiber = { state: null }

function mount() {
  fiber.state = { queue: { pending: 8 } }
}

function pending() {
  const snapshot = fiber.state
  if (snapshot === null) throw Error('unmounted')
  return snapshot.queue.pending
}

try {
  pending()
} catch {
  console.log('unmounted')
}
mount()
console.log(pending())
//! expect: unmounted
//! expect: 8
