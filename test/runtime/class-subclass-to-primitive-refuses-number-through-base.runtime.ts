//! expect-refusal: needs ToPrimitive, which can call user code
// `Number(x)` calls a class's own `valueOf` directly, but only when nothing the
// carrier may hold declares `[Symbol.toPrimitive]`. Here a subclass does, and
// node prints `2 1`. Calling the base's `valueOf` for both would print `1 1`.
class Base {
  valueOf(): number {
    return 1
  }
}
class Hinted extends Base {
  [Symbol.toPrimitive](): number {
    return 2
  }
}
const pick = (hinted: boolean): Base => (hinted ? new Hinted() : new Base())
console.log(Number(pick(true)), Number(pick(false)))
