//! expect-refusal: the class declares `[Symbol.toStringTag]`
// With no `toString` of its own, a class instance converts through
// `Object.prototype.toString`, which reads `@@toStringTag` (ECMA-262
// 20.1.3.6): node prints `[object Ex]`, not `[object Object]`.
class Example {
  get [Symbol.toStringTag](): string {
    return 'Ex'
  }
}
console.log(`${new Example()}`)
