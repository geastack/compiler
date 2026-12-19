//! expect-refusal: the `arguments` object of a function whose signature carries no implicit rest frame

// A TypeScript function's signature has no implicit rest frame for
// `arguments` (only a JavaScript one does), so its callers pass the declared
// parameters and nothing records the list -- or the count -- they passed.
// `arguments[i]` is that list before any default applies, so it is refused by
// name rather than read as an undeclared cell.
class Pair {
  last: number
  constructor(first: number, second: number = 0) {
    this.last = arguments.length > 1 ? (arguments[arguments.length - 1] as number) : first + second
  }
}
console.log('last', new Pair(1, 7).last, new Pair(4).last)
export {}
