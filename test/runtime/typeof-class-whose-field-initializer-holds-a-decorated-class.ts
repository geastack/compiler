// A field initializer runs only when an instance is constructed, and reading
// the constructor with typeof constructs nothing, so the decorated class
// expression inside it is never defined.
//! expect: kind function tagged false

let tagged = false

function tag(_value: Function, _context: ClassDecoratorContext): void {
  tagged = true
}

class Un {
  k =
    @tag
    class {}
}

console.log('kind', typeof Un, 'tagged', tagged)
