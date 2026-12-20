//! expect: true true
//! expect: true true
//! expect: true true
//! expect: rejected
class Item {
  x = 7
}
class Child extends Item {
  y = 11
}
class Context {
  item(): Item {
    return new Item()
  }
}
type ContextBody = (context: Context) => Item
type Body = ContextBody | ((args: Item[]) => Item | void) | ((named: never) => Item)

// Inline assertions on a captured binding and on a field select the call
// frame at the read. Neither assertion establishes the live union tag.
function captured(body: Body, args: Item[]): Item | void {
  let result: Item | void = undefined
  const run = () => {
    result = (body as (args: Item[]) => Item | void)(args)
  }
  run()
  return result
}
function field(body: Body, args: Item[]): Item | void {
  const holder = { body }
  return (holder.body as (args: Item[]) => Item | void)(args)
}
const item = new Item()
const zero = () => item
console.log(captured(zero, []) === item, field(zero, []) === item)
const child = new Child()
const derived = () => child
console.log(captured(derived, []) === child, field(derived, []) === child)
const first = (args: Item[]) => args[0] ?? new Item()
console.log(captured(first, [item]) === item, field(first, [item]) === item)
try {
  captured((context: Context = new Context()) => context.item(), [])
} catch {
  console.log('rejected')
}
export {}
