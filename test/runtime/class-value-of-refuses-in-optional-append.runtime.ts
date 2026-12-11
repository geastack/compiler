//! expect-refusal: the class declares `valueOf`, which hint "number" calls first
// `s += m` is `s = s + m`, whose ToPrimitive runs with hint "default", so node
// calls the `valueOf` of the instance an optional holds and prints `x42`. The
// string fold reads the optional's payload through `toString` alone, so it
// refuses rather than printing `x[object Object]`.
class Amount {
  valueOf(): number {
    return 42
  }
}
const pick = (present: boolean): Amount | undefined => (present ? new Amount() : undefined)
let line = 'x'
line += pick(true)
console.log(line)
