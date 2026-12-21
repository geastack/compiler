//! expect-refusal: ToNumber of a "class-ref(
// ToNumber of an object is ToNumber of its ToPrimitive answer, here `true`,
// so node prints 1; reading through ToString would give NaN.
class C {
  toString(): boolean {
    return true
  }
}
console.log(Number(new C()))
