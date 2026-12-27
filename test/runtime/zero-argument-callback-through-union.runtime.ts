//! expect: 0 0 true
//! expect: true
//! expect: 1 1 true
//! expect: true
//! expect: 0 0 true
//! expect: true
//! expect: rejected
//! expect: true
class Item {
  x = 7
}
class Context {
  y = 11
  item(): Item {
    return new Item()
  }
}
class Child extends Item {
  z = 13
}
type ContextBody = (context: Context) => Item

// A zero-argument body is assignable to either slot. The original function
// must remain callable through the array slot even when stored as ContextBody.
function create<R extends Item | void>(body: (args: Item[]) => R): (args: Item[]) => R
function create(body: ContextBody): (args: Item[]) => Item
function create(body: ContextBody | ((args: Item[]) => Item | void)): (args: Item[]) => Item | void {
  return (args) => {
    const positional = body as (args: Item[]) => Item | void
    console.log(body.length, positional.length, Object.is(positional, body))
    return positional(args)
  }
}
const captured = new Item()
const zero = () => captured
const call = create(zero)
console.log(call([]) === captured)
const item = new Item()
const first = create((args) => args[0] ?? captured)
console.log(first([item]) === item)
function capturedChild(child: Child): boolean {
  const callback = () => child
  const invoke = create<Item>(callback)
  return invoke([]) === child
}
console.log(capturedChild(new Child()))

// Function.length is zero here too, but the parameter is used. Discarding
// the array would trigger the default and make this invalid call succeed.
function invalid(body: ContextBody | ((args: Item[]) => Item | void)): void {
  try {
    const positional = body as (args: Item[]) => Item | void
    positional([])
  } catch {
    console.log('rejected')
  }
}
invalid((context: Context = new Context()) => context.item())
function invokeThroughZero(body: ContextBody | ((args: Item[]) => Item | void)): Item {
  const direct = body as () => Item
  return direct()
}
console.log(invokeThroughZero(zero) === captured)
export {}
