// @ts-nocheck
let rendering = null
let current = null
let pending = null

function update() {
  if (current === null) {
    var cursor = rendering.alternate
    cursor = cursor !== null ? cursor.state : null
  } else cursor = current.next

  const existing = pending === null ? rendering.state : pending.next
  if (existing !== null) {
    pending = existing
    current = cursor
  } else {
    if (cursor === null) throw Error('missing current state')
    current = cursor
    cursor = { count: current.count + 1, next: null }
    if (pending === null) rendering.state = pending = cursor
    else pending = pending.next = cursor
  }
  return pending
}

function render(frame, replay) {
  rendering = frame
  pending = current = null
  if (!replay) frame.state = null
  return update().count
}

const prior = { state: { count: 1, next: null }, alternate: null }
const frame = { state: { count: 7, next: null }, alternate: prior }
//! expect: 2 2
console.log(render(frame, false), render(frame, true))

export {}
