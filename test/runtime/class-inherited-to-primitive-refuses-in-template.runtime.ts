//! expect-refusal: the class declares `[Symbol.toPrimitive]`
// `@@toPrimitive` replaces OrdinaryToPrimitive for every hint (ECMA-262
// 7.1.1), including one inherited from a base class: node prints `tb`. The
// template reads only `toString` and would print `[object Object]`.
class Tagged {
  [Symbol.toPrimitive](): string {
    return 'tb'
  }
}
class Derived extends Tagged {
  z = 1
}
console.log(`${new Derived()}`)
