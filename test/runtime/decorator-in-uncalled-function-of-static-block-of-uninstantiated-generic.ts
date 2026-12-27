// A static block runs when the class is defined, but a function it declares
// runs only when called, and nothing calls `never`, so the decorated class
// inside it is never defined.
//! expect: kind function tagged false

let tagged = false

function tag(_value: Function, _context: ClassDecoratorContext): void {
  tagged = true
}

class Box<T> {
  static {
    function never(): void {
      @tag
      class Local {}
    }
  }
}

console.log('kind', typeof Box, 'tagged', tagged)
