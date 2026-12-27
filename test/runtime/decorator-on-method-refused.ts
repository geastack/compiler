// A method decorator's return value replaces the method on the prototype.
//! expect-refusal: a decorator is not lowered

function logged(
  method: (this: Counter, step: number) => number,
  _context: ClassMethodDecoratorContext
): (this: Counter, step: number) => number {
  return function (this: Counter, step: number): number {
    console.log('call')
    return method.call(this, step)
  }
}

class Counter {
  @logged
  next(step: number): number {
    return step + 1
  }
}

console.log(new Counter().next(1))
