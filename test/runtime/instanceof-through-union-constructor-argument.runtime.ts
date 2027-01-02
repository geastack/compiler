//! expect: true true false
//! expect: true false false
//! expect: false false true
//! expect: false false false
class Base {
  x = 1
}
class Child extends Base {
  y = 2
}
class Other {
  z = 3
}
function matches<C>(kind: abstract new (...args: never[]) => C, value: unknown): boolean {
  return value instanceof kind
}
function test(v: Base | Other | Base[]) {
  console.log(matches(Base, v), matches(Child, v), matches(Other, v))
}
test(new Child())
test(new Base())
test(new Other())
test([new Child()])
