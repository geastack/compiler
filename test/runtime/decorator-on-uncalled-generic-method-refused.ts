// Defining the class applies the decorator of a generic method that nothing
// calls, so no copy of the method has to exist for it to run.
//! expect-refusal: a decorator is not lowered

function traced(method: <T>(value: T) => T, _context: ClassMethodDecoratorContext): <T>(value: T) => T {
  console.log('decorated')
  return method
}

class Store {
  size = 1
  @traced
  echo<T>(value: T): T {
    return value
  }
}

console.log(new Store().size)
