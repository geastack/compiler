// The selected overload names one callback alias inside the implementation
// union. Its argument must survive the return through a rest frame.
class Value {
  x = 1
}
type Named<T> = (args: T) => Value
type Positional = (args: Value[]) => Value

function create(body: Positional): (...args: Value[]) => Value
function create<T extends { [K in keyof T]: Value }>(body: Named<T>): Named<T>
function create<T extends object = never>(body: Positional | Named<T>): (...args: (Value | T)[]) => Value {
  return (...args: (Value | T)[]): Value => {
    const first = args[0]
    if (args.length === 1 && first !== undefined && !(first instanceof Value)) return (body as Named<T>)(first)
    return (body as Positional)(args.map((value) => (value instanceof Value ? value : new Value())))
  }
}

interface Pair {
  left: Value
  right: Value
}
const choose: Named<Pair> = create(({ left, right }: Pair) => (left.x > right.x ? left : right))
const left = new Value()
const right = new Value()
right.x = 2
console.log(choose({ left, right }) === right)
//! expect: true
export {}
