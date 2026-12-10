//! expect-refusal: the class declares `valueOf`, which hint "number" calls first
// `+` runs ToPrimitive with hint "default", which an ordinary object answers
// as "number" (ECMA-262 13.15.3, 7.1.1.1): node prints `n=42` here because
// `valueOf` runs before `toString`. The string fold reads only `toString`, so
// it refuses rather than printing `n=[object Object]`.
class Amount {
  valueOf(): number {
    return 42
  }
}
const amount = new Amount()
const line: string = 'n=' + amount
console.log(line)
