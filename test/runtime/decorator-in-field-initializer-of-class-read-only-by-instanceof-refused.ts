// `instanceof` calls Symbol.hasInstance before it walks the prototype chain,
// and a hook installed at run time may construct the class through `this`. So
// the program is refused, though here no hook exists and the decorated class
// expression in the field initializer is never defined.
//! expect-refusal: a decorator is not lowered

function tag(_value: Function, _context: ClassDecoratorContext): void {
  console.log('tagged')
}

class Un {
  k =
    @tag
    class {}
}

const value: object = {}
console.log('is', value instanceof Un)
