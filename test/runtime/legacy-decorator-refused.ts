// Under `experimentalDecorators` a method decorator rewrites the property
// descriptor in place.
//! expect-refusal: a decorator is not lowered

function logged(_target: object, key: string, descriptor: PropertyDescriptor): void {
  const method = descriptor.value as (step: number) => number
  descriptor.value = function (this: unknown, step: number): number {
    console.log('call', key)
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
