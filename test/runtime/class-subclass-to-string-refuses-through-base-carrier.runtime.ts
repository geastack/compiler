//! expect-refusal: the class has a subclass that declares its own `toString`
// A value typed as the base class may hold a subclass instance, and that
// subclass's own `toString` is what ToPrimitive calls: node prints
// `[object Object]` and then `d`. With no `toString` on the base's chain to
// dispatch through, the template would print `[object Object]` twice.
class Shape {
  n = 1
}
class Dot extends Shape {
  toString(): string {
    return 'd'
  }
}
function show(shape: Shape): void {
  console.log(`${shape}`)
}
show(new Shape())
show(new Dot())
