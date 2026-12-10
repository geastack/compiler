// An immediately invoked arrow function runs with the static block that holds
// it.
//! expect-refusal: a decorator is not lowered

function tag(_value: Function, _context: ClassDecoratorContext): void {
  console.log('tagged')
}

class Box<T> {
  value?: T
  static {
    ;(() => {
      @tag
      class Local {}
    })()
  }
}

console.log('end')
