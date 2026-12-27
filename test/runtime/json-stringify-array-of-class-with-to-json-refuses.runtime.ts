//! expect-refusal: JSON.stringify cannot serialize this argument natively
// SerializeJSONProperty calls each element's toJSON, so node prints
// ["43","43"]; walking the boxed array would print the fields instead.
class D {
  n = 1
  toJSON(): string {
    return String(42 + this.n)
  }
}
console.log(JSON.stringify([new D(), new D()]))
