// `toJSON` receives the key its value is serialized under. A field typed `any`
// has its key escaped when the program is compiled, and an element's index is
// spelled only when a method is there to receive it; both must still reach the
// method as the key the program wrote.
class Keyed {
  n: number
  constructor(n: number) {
    this.n = n
  }
  toJSON(key: string): string {
    return `k${this.n}@${key}`
  }
}
const typed: Keyed[] = [new Keyed(1), new Keyed(2)]
const list: any[] = []
list.push(7)
list.push(new Keyed(5))
const fields: { plain: any; 'q"k\n': any; list: any[] } = { plain: new Keyed(3), 'q"k\n': new Keyed(4), list }
const loose: { [key: string]: any } = { x: new Keyed(6), 'e\t': new Keyed(7), gone: { toJSON: () => undefined }, d: new Date(0) }
console.log(JSON.stringify(typed))
console.log(JSON.stringify(fields))
console.log(JSON.stringify(loose))
console.log(JSON.stringify([fields.list, loose.x] as any[]))
//! expect: ["k1@0","k2@1"]
//! expect: {"plain":"k3@plain","q\"k\n":"k4@q\"k\n","list":[7,"k5@1"]}
//! expect: {"x":"k6@x","e\t":"k7@e\t","d":"1970-01-01T00:00:00.000Z"}
//! expect: [[7,"k5@1"],"k6@1"]
