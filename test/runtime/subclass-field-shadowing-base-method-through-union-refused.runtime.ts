// A read of the key through a union arm whose class a subclass's own field
// shadows must not select the arm's prototype method for that subclass's
// instance. A union arm's method is selected at the read, never dispatched
// (`subclass-field-shadows-base-method` dispatches a base-typed call), so it
// is refused by name.
//! expect-refusal: own field shadows it with a value no prototype selection holds
class S {
  mark(a: number) {
    console.log('method', a)
  }
}
class B extends S {
  mark = (a: number) => console.log('field', a)
}
class Other {
  mark(a: number) {
    console.log('other', a)
  }
}
const mixed: (S | Other)[] = [new B(), new Other(), new S()]
for (const each of mixed) each.mark(3)
