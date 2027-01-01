//! expect: 5 7 3
function read([x, y, z = y]: readonly [number, number, number?]) {
  return x + y + z
}
const a = [1, 2] as const
const b = [1, 2, 4] as const
const c = [1, 2, 0] as const
console.log(read(a), read(b), read(c))
