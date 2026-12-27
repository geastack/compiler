//! expect-refusal: the class declares `valueOf`, which hint "number" calls first
// A class that extends Error inherits `Error.prototype.toString`, but `+` with
// hint "default" calls the subclass's `valueOf` first, so node prints `e7`.
class Coded extends Error {
  valueOf(): number {
    return 7
  }
}
console.log('e' + new Coded('m'))
