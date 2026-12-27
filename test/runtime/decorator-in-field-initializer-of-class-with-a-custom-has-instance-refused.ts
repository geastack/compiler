// `instanceof` calls the class's own Symbol.hasInstance, which constructs the
// class through `this` and so runs the field initializer that defines the
// decorated class expression.
//! expect-refusal: a decorator is not lowered

function tag(_value: Function, _context: ClassDecoratorContext): void {
  console.log('tagged')
}

class Probe {
  k =
    @tag
    class {}
  static [Symbol.hasInstance](_value: unknown): boolean {
    Reflect.construct(this, [])
    return false
  }
}

const value: object = {}
console.log('is', value instanceof Probe)
