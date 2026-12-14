// @ts-nocheck

let held = null
function append(value) {
  if (held === null) held = []
  held.push(value)
}

function appendPrevious(value) {
  const previous = held
  held = null
  append(value)
  held.push.apply(held, previous)
  return held
}

console.log(appendPrevious(4)?.length)
console.log(appendPrevious(5)?.length)
console.log(appendPrevious(6)?.length)
//! expect: 1
//! expect: 2
//! expect: 3
