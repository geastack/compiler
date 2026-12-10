// Defining the generic class runs its static block, which calls a static
// method through `this`. That method defines the decorated class. No copy of
// the class exists, but the decorator still applies.
//! expect-refusal: a decorator is not lowered

function tag(_value: Function, _context: ClassDecoratorContext): void {
  console.log('tagged')
}

class Box<T> {
  static {
    this.s()
  }
  static s(): void {
    @tag
    class Local {}
  }
}

console.log('kind', typeof Box)
