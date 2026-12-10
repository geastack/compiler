// Under `experimentalDecorators` defining a class applies the decorators on its
// constructor's parameters, even when nothing constructs it.
//! expect-refusal: a decorator is not lowered

function mark(_target: object, key: string | symbol | undefined, index: number): void {
  console.log('mark', String(key), index)
}

class Unused {
  constructor(@mark readonly size: number) {}
}

console.log('end')
