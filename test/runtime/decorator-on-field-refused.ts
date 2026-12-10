// A field decorator's return value wraps the field's initializer.
//! expect-refusal: a decorator is not lowered

function doubled(_value: undefined, _context: ClassFieldDecoratorContext): (initial: number) => number {
  return (initial) => initial * 2
}

class Box {
  @doubled size = 4
}

console.log(new Box().size)
