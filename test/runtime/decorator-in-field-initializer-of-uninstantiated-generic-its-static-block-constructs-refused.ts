// Defining the generic class runs its static block, which constructs it and so
// runs the field initializer that defines the decorated class expression. No
// copy of the class exists, but the decorator still applies.
//! expect-refusal: a decorator is not lowered

function tag(_value: Function, _context: ClassDecoratorContext): void {
  console.log('tagged')
}

class Box<T> {
  k =
    @tag
    class {}
  static {
    Reflect.construct(this, [])
  }
}

console.log('kind', typeof Box)
