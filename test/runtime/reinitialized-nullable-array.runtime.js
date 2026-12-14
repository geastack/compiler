// @ts-nocheck

let held = null
function append(value) {
  if (held === null) held = []
  held.push(value)
}

function take() {
  const previous = held
  held = null
  return previous
}

append(7)
append(9)
console.log(take()?.length)
console.log(take() === null)
append(11)
console.log(take()?.length)
//! expect: 2
//! expect: true
//! expect: 1
