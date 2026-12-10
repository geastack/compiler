// The base is written as a cast, so its type hides the static getter that the
// static block reads. The getter constructs the class through `this`, which
// runs the field initializer that defines the decorated class expression.
//! expect-refusal: a decorator is not lowered

function tag(_value: Function, _context: ClassDecoratorContext): void {
  console.log('tagged')
}

class Base {
  static get made(): number {
    Reflect.construct(this, [])
    return 1
  }
}

type Made = { made: number; new (): object }

class Un extends (Base as Made) {
  k =
    @tag
    class {}
  static {
    console.log('made', this.made)
  }
}

console.log('kind', typeof Un)
