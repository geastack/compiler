// Number() of a class with no valueOf reads its toString's string, but a
// `C | null` holding null is no object: ToNumber(null) is 0, not the NaN of
// the text "null".
class C {
  toString(): string {
    return '42'
  }
}
function held(present: boolean): C | null {
  return present ? new C() : null
}
console.log(Number(held(true)), Number(held(false)))
//! expect: 42 0
