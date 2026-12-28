//! expect: undefined undefined undefined undefined undefined
//! expect: 0 4 2 undefined
//! expect: undefined missing 2
//! expect: undefined undefined
//! emitted-has: gea::runtime::string::charAtOrAbsent
//! emitted-has: gea::runtime::string::charAt(
//! emitted-lacks: gea::Value::box

export const pastEnd = '01234'[5]
export const negative = '01234'[-1]
export const far = '01234'[100]
export const nan = '01234'[NaN]
export const empty = ''[0]
console.log(pastEnd, negative, far, nan, empty)

console.log('01234'[0], '01234'[4], '🙂2'[2], '01234'[1.5])
let count = 0
function key() {
  count++
  return 3
}
const absent = 'abc'[key()]
console.log(typeof absent, 'abc'[key()] ?? 'missing', count)
const copied = pastEnd
console.log(copied, typeof copied)
