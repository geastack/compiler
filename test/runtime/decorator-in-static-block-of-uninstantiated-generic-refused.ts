// A static block runs when the class is defined, whether or not anything
// instantiates the generic.
//! expect-refusal: a decorator is not lowered

function tag(_value: Function, _context: ClassDecoratorContext): void {
  console.log('tagged')
}

class Box<T> {
  value?: T
  static {
    @tag
    class Local {}
    console.log('local', typeof Local)
  }
}

console.log('end')
