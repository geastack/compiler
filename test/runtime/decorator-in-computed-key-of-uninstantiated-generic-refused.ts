// A computed key is evaluated when the class is defined, whether or not
// anything instantiates the generic.
//! expect-refusal: a decorator is not lowered

function tag(_value: Function, _context: ClassDecoratorContext): void {
  console.log('tagged')
}

function keyOf(made: Function): string {
  return made.name
}

class Box<T> {
  value?: T;
  [keyOf(
    @tag
    class Key {}
  )](): T | undefined {
    return this.value
  }
}

console.log('end')
