//! expect-refusal: the class declares a `toString` that is not a prototype method
// An instance field named `toString` is the property ToPrimitive finds
// (ECMA-262 7.1.1.1), so node prints `gee`. The template builds its call from
// the class's prototype methods and would print `[object Object]`.
class Greeting {
  toString = (): string => 'gee'
}
console.log(`${new Greeting()}`)
