// `Error` is a host constructor whose static type the default library
// declares, so reading `this.name` through it runs no code and cannot construct
// the class: the decorated class expression in the field initializer is never
// defined.
//! expect: kind function names Failure tagged false

const names: string[] = []
let tagged = false

function tag(_value: Function, _context: ClassDecoratorContext): void {
  tagged = true
}

class Failure extends Error {
  k =
    @tag
    class {}
  static {
    names.push(this.name)
  }
}

console.log('kind', typeof Failure, 'names', names.join(','), 'tagged', tagged)
