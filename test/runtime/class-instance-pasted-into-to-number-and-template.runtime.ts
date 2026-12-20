// One class instance read twice in one statement, through ToNumber and through
// a template. The operand's parenthesised text is pasted into both readers and
// then bound once to a name; replacing that text inside
// `toNumber((...))` once left `toNumberv4`, a C++ name that does not exist, so
// the program did not compile.
class Point {
  x = 1
}
const point = new Point()
console.log(+point, `${point}`)
//! expect: NaN [object Object]
