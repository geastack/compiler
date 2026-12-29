//! expect: true true 0
//! expect: abba 4
//! expect: 13 42
//! expect: 2
//! emitted-lacks: gea::Value::box
export {}

const empty: string[] = []
let steps = 0
function count(): void {
  steps++
}
console.log(empty.reduce(count, undefined) === undefined, empty.reduceRight(count, undefined) === undefined, steps)
let order = ''
function visit(previous: void, item: string): void {
  if (previous === undefined) steps++
  order += item
}
const items = ['a', 'b']
items.reduce<void>(visit, undefined)
items.reduceRight<void>(visit, undefined)
console.log(order, steps)
console.log(
  [1, 2, 3].reduce((previous) => previous + 1, 10),
  [1, 2].reduceRight(() => 42)
)
let caught = 0
try {
  empty.reduce((a, b) => a + b)
} catch (error) {
  if (error instanceof TypeError) caught++
}
try {
  empty.reduceRight((a, b) => a + b)
} catch (error) {
  if (error instanceof TypeError) caught++
}
console.log(caught)
