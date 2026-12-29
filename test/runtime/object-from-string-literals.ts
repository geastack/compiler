//! expect: {} {"left":4,"right":3}
//! emitted-lacks: gea::Value::box
export {}
const result = Object.fromEntries([
  ['left', 2],
  ['right', 3],
  ['left', 4]
])
console.log(JSON.stringify(Object.fromEntries([])), JSON.stringify(result))

// A discarded result still consumes each entry.
//! expect: true
const prices = new Map<string, number>()
prices.set('one', 1)
const entries = prices.entries()
Object.fromEntries(entries)
console.log(entries.next().done)
