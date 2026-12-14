// The view must write the second allocation into the first one's nullable link.
export {}
interface Chain {
  next: Chain | null
}
let head: Chain | null = null
function push() {
  const next = { next: null, extra: 1 }
  if (head !== null) head.next = next
  head = next
  return head
}
const first = push()
const second = push()
console.log(first.next === second, second.next === null)
//! expect: true true
