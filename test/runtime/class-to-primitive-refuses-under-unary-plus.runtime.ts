//! expect-refusal: no ToNumber is installed for class-ref(
// Unary `+` runs ToPrimitive with hint "number", and a class's own
// `[Symbol.toPrimitive]` answers it (ECMA-262 7.1.1): node prints 42. ToNumber
// of a class instance is read through its `toString`, which would print NaN,
// so the coercion is not installed.
class Temperature {
  [Symbol.toPrimitive](hint: string): number | string {
    return hint === 'number' ? 42 : 'warm'
  }
}
const reading = new Temperature()
console.log(+reading)
