// Under `experimentalDecorators` defining the class applies a parameter
// decorator, even on a static method that nothing names.
//! expect-refusal: a decorator is not lowered

function mark(_target: object, key: string | symbol | undefined, index: number): void {
  console.log('mark', String(key), index)
}

class Point {
  x = 1
  static scaled(@mark factor: number): number {
    return factor
  }
}

console.log(new Point().x)
