// Constructing the class runs its field initializer, which defines the
// decorated class expression and applies its decorator.
//! expect-refusal: a decorator is not lowered

function tag(_value: Function, _context: ClassDecoratorContext): void {
  console.log('tagged')
}

class Un {
  k =
    @tag
    class {}
}

console.log('kinds', typeof Un, typeof new Un().k)
