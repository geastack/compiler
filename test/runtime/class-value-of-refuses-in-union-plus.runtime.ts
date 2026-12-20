//! expect-refusal: the class declares `valueOf`, which hint "number" calls first
// A union arm that holds a class instance takes the same hint "default" as a
// bare instance: node prints `x42`, because `valueOf` runs before `toString`.
class Amount {
  valueOf(): number {
    return 42
  }
}
const pick = (instance: boolean): Amount | string => (instance ? new Amount() : 'text')
console.log('x' + pick(true))
