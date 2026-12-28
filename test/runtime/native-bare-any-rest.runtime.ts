//! expect: 0 1 1
//! expect: 0 3
export {}

function accept(this: void, ..._items: any) {}
accept(() => {})
accept(accept())
type Values = any
function count(...items: Values): number {
  return items.length
}
console.log(
  count(),
  count(() => {}),
  count(accept())
)
console.log(count(), count(0, undefined, 'a'))
