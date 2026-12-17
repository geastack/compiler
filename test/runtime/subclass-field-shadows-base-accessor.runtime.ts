// A subclass's field initializer defines an own data property, which shadows
// an accessor its base declares for every read of the key -- including one
// typed as the base, which used to call the base's getter for the subclass's
// instance. The read now dispatches through the accessor family's virtual
// getter, which the field implements on the subclass.
//! expect: field 1
//! expect: getter 2
//! expect: field 2
//! expect: field 3
//! expect: other 3
//! expect: getter 3
//! expect: eager num 20 10
//! expect: field 4
//! expect: field 5
const pick =
  (tag: string): ((a: number) => void) =>
  (a: number) =>
    console.log(tag, a)

class G {
  get mark(): (a: number) => void {
    return (a) => console.log('getter', a)
  }
}
class H extends G {
  // @ts-ignore -- TypeScript rejects a property over an accessor; JavaScript defines it.
  mark = (a: number) => console.log('field', a)
}
class Other {
  get mark(): (a: number) => void {
    return (a) => console.log('other', a)
  }
}

const g: G = new H()
g.mark(1)
const family: G[] = [new G(), new H()]
for (const each of family) each.mark(2)
const mixed: (G | Other)[] = [new H(), new Other(), new G()]
for (const each of mixed) each.mark(3)

class Counter {
  get num(): number {
    return 10
  }
  get fn(): (a: number) => void {
    return pick('getter')
  }
}
class Stored extends Counter {
  // @ts-ignore
  num = 20
  // @ts-ignore
  fn = pick('field')
}
const counter: Counter = new Stored()
console.log('eager num', counter.num, new Counter().num)
counter.fn(4)
const own = new H()
own.mark(5)
