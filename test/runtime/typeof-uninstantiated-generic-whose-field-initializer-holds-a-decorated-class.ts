// Nothing constructs the generic class, so its field initializer never runs
// and the decorated class expression inside it is never defined.
//! expect: kind function tagged false

let tagged = false

function tag(_value: Function, _context: ClassDecoratorContext): void {
  tagged = true
}

class Box<T> {
  k =
    @tag
    class {}
}

console.log('kind', typeof Box, 'tagged', tagged)
