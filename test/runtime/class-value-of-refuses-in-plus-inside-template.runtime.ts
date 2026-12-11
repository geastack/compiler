//! expect-refusal: the class declares `valueOf`, which hint "number" calls first
// The `+` inside the substitution runs with hint "default" before the template
// sees its string, so node prints `a42`: the substitution's own hint "string"
// does not reach the instance.
class Amount {
  valueOf(): number {
    return 42
  }
  toString(): string {
    return 'A'
  }
}
const amount = new Amount()
console.log(`${'a' + amount}`)
