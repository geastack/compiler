//! expect-abort
//! expect: dense=true
//! expect: Array.prototype.includes reached the hole at index 3

// A number[] has no `undefined` to hand includes at a hole, so the walk refuses
// there. Searching the same array while it is dense must not.
const values: number[] = [1, 2, 3]
console.log('dense=' + values.includes(3))
values[5] = 6
console.log('holey=' + values.includes(4))
