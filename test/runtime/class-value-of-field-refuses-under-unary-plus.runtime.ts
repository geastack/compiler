//! expect-refusal: no ToNumber is installed for class-ref(
// Unary `+` is ToNumber, ToPrimitive with hint "number" (ECMA-262 7.1.4): node
// calls the instance's own `valueOf` property and prints 7. ToNumber of a
// class instance is read through its `toString`, which would print NaN, so
// the coercion is not installed.
class Seven {
  valueOf = (): number => 7
}
const seven = new Seven()
console.log(+seven)
