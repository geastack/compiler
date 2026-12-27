// A class decorator runs when the class is defined, and what it returns can
// replace the class.
//! expect-refusal: a decorator is not lowered

function tag(value: typeof Point, _context: ClassDecoratorContext): typeof Point {
  console.log('tagged')
  return value
}

@tag
class Point {
  x = 1
}

console.log(new Point().x)
