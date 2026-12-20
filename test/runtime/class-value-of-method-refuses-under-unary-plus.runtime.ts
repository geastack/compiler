//! expect-refusal: no ToNumber is installed for class-ref(
// OrdinaryToPrimitive with hint "number" calls `valueOf` before `toString`
// (ECMA-262 7.1.1.1): node prints `2 10`. ToNumber of a class instance is read
// through its `toString`, which would print `NaN NaN`, so the coercion is not
// installed.
class Money {
  cents: number
  constructor(cents: number) {
    this.cents = cents
  }
  valueOf(): number {
    return this.cents
  }
}
const price = new Money(5)
const discount = new Money(3)
console.log(+price - +discount, +price * 2)
