// Defining the generic class runs its static block, which constructs it. The
// field initializer then calls a method whose body defines the decorated
// class. No copy of the class exists, but the decorator still applies.
//! expect-refusal: a decorator is not lowered

function tag(_value: Function, _context: ClassDecoratorContext): void {
  console.log('tagged')
}

class Box<T> {
  static {
    Reflect.construct(this, [])
  }
  x = this.m()
  m(): number {
    @tag
    class Local {}
    return 1
  }
}

console.log('kind', typeof Box)
