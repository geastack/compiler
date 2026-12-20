//! expect-refusal: the class declares a `toString` that is not a prototype method
// A write to `p.toString` puts an own property in front of the prototype
// method, and ToPrimitive (ECMA-262 7.1.1.1) finds the own property first, so
// node prints `z`. The template calls the prototype method and would print `p`.
class Plate {
  toString(): string {
    return 'p'
  }
}
const plate = new Plate()
plate.toString = (): string => 'z'
console.log(`${plate}`)
