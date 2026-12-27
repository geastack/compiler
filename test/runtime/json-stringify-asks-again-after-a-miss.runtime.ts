// The toJSON probe remembers a miss per type at its one read site. An
// object that gains an own `toJSON` after another of its type was asked and
// answered nothing must still be asked. Each of many class types reaching
// the writer through one dynamic array is asked under its index, and the
// fields of one that answers nothing are the ones the program stored.
class Plain {
  n = 1
}
class A {
  toJSON(): string {
    return 'A'
  }
}
class B {
  x = 2
}
class C {
  toJSON(key: string): string {
    return 'C' + key
  }
}
class D {
  y = 3
}
class E {
  toJSON(): number {
    return 5
  }
}

const before: any = new Plain()
const after: any = new Plain()
console.log('instance-before=' + JSON.stringify([before]))
after.toJSON = () => 'late'
console.log('instance-after=' + JSON.stringify([before, after]))

const list: any = [1]
const other: any = [2]
console.log('array-before=' + JSON.stringify({ l: list }))
other.toJSON = (key: string) => 'array:' + key
console.log('array-after=' + JSON.stringify({ l: list, o: other }))

const parsed: any = JSON.parse('[{"a":1},{"b":2}]')
console.log('parsed-before=' + JSON.stringify(parsed))
parsed[1].toJSON = (key: string) => 'parsed:' + key
console.log('parsed-after=' + JSON.stringify(parsed))

const mixed: any[] = []
for (const item of [new Plain(), new A(), new B(), new C(), new D(), new E(), new A(), new D()] as any[]) mixed.push(item)
console.log('mixed=' + JSON.stringify(mixed))

const holder: any = { d: new Date(0), c: new C() }
const replaced = JSON.stringify(holder, (key: string, value: any) => (key === 'c' ? 'seen:' + String(value) : value))
console.log('replacer=' + replaced)

//! expect: instance-before=[{"n":1}]
//! expect: instance-after=[{"n":1},"late"]
//! expect: array-before={"l":[1]}
//! expect: array-after={"l":[1],"o":"array:o"}
//! expect: parsed-before=[{"a":1},{"b":2}]
//! expect: parsed-after=[{"a":1},"parsed:1"]
//! expect: mixed=[{"n":1},"A",{"x":2},"C3",{"y":3},5,"A",{"y":3}]
//! expect: replacer={"d":"1970-01-01T00:00:00.000Z","c":"seen:Cc"}
