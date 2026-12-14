// @ts-nocheck
export {}
const storage = JSON.parse('[]')
let index = -1
function pop(cursor) {
  cursor.current = storage[index]
  storage[index--] = null
}
function push(cursor, input) {
  storage[++index] = cursor.current
  cursor.current = input
}
const a = { current: null },
  b = { current: null }
push(a, JSON.parse('1'))
push(b, JSON.parse('"second"'))
console.log(a.current, b.current)
pop(b)
pop(a)
console.log(a.current, b.current)
//! expect: 1 second
//! expect: null null
