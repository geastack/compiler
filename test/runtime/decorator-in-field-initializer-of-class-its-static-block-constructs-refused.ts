// The static block constructs the class through `this`, which runs the field
// initializer that defines the decorated class expression, so the program is
// refused even though it only reads the class with `typeof`.
//! expect-refusal: a decorator is not lowered

function tag(_value: Function, _context: ClassDecoratorContext): void {
  console.log('tagged')
}

class Un {
  k =
    @tag
    class {}
  static {
    Reflect.construct(this, [])
  }
}

console.log('kind', typeof Un)
