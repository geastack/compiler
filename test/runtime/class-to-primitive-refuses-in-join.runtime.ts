//! expect-refusal: the class declares `[Symbol.toPrimitive]`
// `Array.prototype.join` runs ToString on each element (ECMA-262 23.1.3.18),
// which calls `[Symbol.toPrimitive]` with hint "string", so node prints `str`.
class Reading {
  [Symbol.toPrimitive](hint: string): string | number {
    return hint === 'number' ? 42 : 'str'
  }
}
console.log([new Reading()].join())
