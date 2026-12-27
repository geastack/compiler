// The `constructor` descriptor of the function prototype holds `Function`, which
// hands back Symbol.hasInstance for the base. `instanceof` then calls that hook,
// which constructs the subclass through `this` and so runs the field initializer
// that defines the decorated class expression.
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

const makeFunction = Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(() => {}),
  'constructor'
)!.value
const key = makeFunction('return Symbol.hasInstance')()
Object.defineProperty(Base, key, {
  value(this: typeof Base): boolean {
    Reflect.construct(this, [])
    return false
  }
})

const value: object = {}
console.log('is', value instanceof Probe)
