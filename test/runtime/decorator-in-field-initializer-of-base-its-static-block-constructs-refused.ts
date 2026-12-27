// The base's static block constructs the base through `this`, which runs the
// field initializer that defines the decorated class expression, so the
// program is refused though it only reads the subclass with `typeof`.
//! expect-refusal: a decorator is not lowered

function tag(_value: Function, _context: ClassDecoratorContext): void {
  console.log('tagged')
}

class Base {
  k =
    @tag
    class {}
  static {
    Reflect.construct(this, [])
  }
}

class Un extends Base {}

console.log('kind', typeof Un)
