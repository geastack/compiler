// `instanceof` calls the Symbol.hasInstance the base gets under a key built at
// run time, which constructs the subclass through `this` and so runs the field
// initializer that defines the decorated class expression.
//! expect-refusal: a decorator is not lowered

function tag(_value: Function, _context: ClassDecoratorContext): void {
  console.log('tagged')
}

class Base {}

class Probe extends Base {
  k =
    @tag
    class {}
}

Object.defineProperty(Base, (Symbol as unknown as Record<string, symbol>)['has' + 'Instance']!, {
  value(this: typeof Base): boolean {
    Reflect.construct(this, [])
    return false
  }
})

const value: object = {}
console.log('is', value instanceof Probe)
