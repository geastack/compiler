// A generic decorator resolves through a signature with no source declaration.
//! expect-refusal: a decorator is not lowered

function keep<T>(value: T, _context: ClassDecoratorContext): T {
  return value
}

@keep
class Item {
  id = 1
}

console.log(new Item().id)
