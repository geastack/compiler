//! expect-refusal: needs ToPrimitive, which can call user code
// An own `[Symbol.toPrimitive]` written through `any` replaces
// OrdinaryToPrimitive, so `Number(x)` never calls A's `valueOf`: node prints
// `9`. A direct call to A's `valueOf` would print `5`.
class A {
  valueOf(): number {
    return 5
  }
}
const x = new A()
;(x as any)[Symbol.toPrimitive] = (): number => 9
console.log(Number(x))
