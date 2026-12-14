// @ts-nocheck

export {}

;(() => {
  const work = []
  let cursor = 0

  function append(receiver, payload) {
    work[cursor++] = receiver
    work[cursor++] = payload
  }

  function drain() {
    for (let end = cursor, i = (cursor = 0); i < end;) {
      const receiver = work[i]
      work[i++] = null
      const payload = work[i]
      work[i++] = null
      if (receiver !== null && payload !== null) receiver.pending = payload
    }
  }

  const left = { pending: null, channel: 1 }
  const right = { pending: null, channel: 'b' }
  const leftUpdate = { order: 4, next: null }
  const rightUpdate = { time: 7, next: null }
  append(left, { order: 3, next: null, provisional: true })
  append(left, leftUpdate)
  append(right, rightUpdate)
  left.pending = { order: 6, next: null, stamp: true }
  right.pending = { time: 12, next: null, marker: false }
  drain()

  console.log(left.pending === leftUpdate)
  console.log(right.pending === rightUpdate)
  if (left.pending !== null) console.log(left.pending.order)
  if (right.pending !== null) console.log(right.pending.time)
})()
//! expect: true
//! expect: true
//! expect: 4
//! expect: 7
