// A present `T | undefined` is written through T's own writer, but a class
// that declares `toJSON` must be asked first, so the call is refused rather
// than written as its fields.
class Point {
  x = 1
  toJSON() {
    return { px: this.x }
  }
}
function pick(present: boolean): Point | undefined {
  return present ? new Point() : undefined
}
console.log(JSON.stringify(pick(true)))

//! expect-refusal: where the class declares toJSON()
