// A static block runs when the class is defined, whether or not anything
// instantiates the generic, and calling `local` from it defines the decorated
// class.
//! expect-refusal: a decorator is not lowered

function tag(_value: Function, _context: ClassDecoratorContext): void {
  console.log('tagged')
}

class Box<T> {
  value?: T
  static {
    function local(): void {
      @tag
      class Local {}
    }
    local()
  }
}

console.log('end')
